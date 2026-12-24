import { restAfter } from "./background-pace";
import { captureToolIntentInput } from "./tool-intent";
import { escapeRegExp } from "./regexp-escape";
import type { RosterSource } from "./roster-evidence";
import { apiRetryEvent, localCommandOutput, nextTaskNotificationFields, taskNotificationDisplayFields } from "./transcript-display";
import type { HostArtifactAccess } from "./artifact-access";
import type { AssistantUsage, AskUserQuestionSpec, EventProvenance, ImageRefInfo, NormalizedEventBody, RestoredAgent, RestoredApprovalCard, ResumePreviewMessage, TaskNotificationInfo } from "./protocol";
import type { ConversationMessage } from "./conversation-history";
import { assistantUsageFromRaw, CONVERSATION_TEXT_MAX, isObservedTime, RESUME_PREVIEW_MESSAGE_MAX, summarizeToolInput } from "./protocol";
import { surrogateSafeEnd } from "./text-clip";
import type { WorkCoverage } from "./work-model";
import { addTranscriptGapCount, type TranscriptGapCount } from "./transcript-gap-count";
import { compactBoundaryTime } from "./time-buckets";
import { extractResumeSignals, extractStage0ToolFields, isResumeSignalToolName, noteObservedResumeSignals, parseTaskNotification, toolCallFinishedBody, toolResultText, type Stage0ToolFields } from "./tool-observation";
import { redactAbsolutePaths, redactOptional } from "./path-redaction";
import { advanceRunRoot, countFileEdit, singleToolUseResult, type RunRootState } from "./edit-summary";
import { askUnansweredOf, askUnansweredQuestions, isAskUnansweredKind, parseAskUserQuestionInput, type AskUnansweredKind } from "./ask-unanswered";
import { isFileWritingTool } from "./file-writing-tools";
import { fileIdentityOf, sameFileIdentity, type FileIdentity } from "./path-containment";
import {
  formatRefusalMessage,
  extractAssistantTextBlocks,
  isRefusalErrorProse,
  assistantMessageIdOf,
  isReplacedErrorProse,
  isCliUnansweredPlaceholder,
  recordedModelOf,
  accountErrorEvent,
  parseRefusalNotice,
  refusalFallbackEvent,
  parseRefusalStop,
  isRemoteHumanRecord,
} from "./claude-normalizer";
import { HANDOFF_TAG, parseHandoffEnvelope, type HandoffEnvelopeV2, type HandoffParseResult, type HandoffUtterance } from "./handoff-envelope";
import { capVerbatimText } from "./verbatim-cap";
import { autoResumeLine, isLaisoraInputText, laisoraInputLine, laisoraInputOf, type LaisoraInput } from "./laisora-input";
import { continuedWorkSummaryIn } from "./closing-summary";
import { ASK_QUALITY_DENIAL_HEAD, feedbackRejectedTitles, resolveRejectedAsks, type AskRejection } from "./markdown-ast";
import {
  CLI_USER_INTERRUPTED_TEXTS,
  isGapBoundaryText,
  joinTextBlocks,
  STEER_TAG_RE,
  QUEUED_COMMAND_TYPE,
  contentText as extractText,
  extractCliInsertedUserText,
  extractHumanUserText,
  extractImageRefs,
  extractQueuedPromptRecord,
  readInputSource,
} from "./human-input-vocabulary";
export { extractCliInsertedUserText, extractHumanUserText, extractImageRefs, extractQueuedPromptRecord } from "./human-input-vocabulary";
import { isCliRejectionText, isLaisoraDenialText } from "./tool-result-signals";
import { TASK_NOTIFICATION_ORIGIN_KIND } from "./task-notification-origin";
import { handoffNoticeCardText, handoffNoticeOf, type HandoffNoticeFacts } from "./steering-envelope";
import { PUSH_NOTIFICATION_TOOL, isWaitNotifyRewake, waitNotifyLine, wakeLineAfterCall, type WakeLine } from "./wait-notify";
import { toolInputPreview } from "./tool-input-preview";
import { agentIdOfMetaName, agentIdOfTranscriptName, forkCopiedCount, forkCopiedLineCount, forkLaunchOf, forkOwnStart, handleLines, withoutForkLaunchAnswer, type ForkLaunch, isSubagentMetaName, readSubagentMeta, subagentDirOf, subagentLaunchToolUseId, subagentMetaName, subagentTranscriptName, SUBAGENTS_DIR_NAME } from "./subagent-files";
import { isObjectRecord } from "./object-record";
import { parsedTimestamp } from "./parsed-timestamp";
import { isNonNegativeSafeInteger } from "./number-guards";

export interface HistoryEvent {
  body: NormalizedEventBody & { provenance: EventProvenance };
  timestamp: number;
  hostArtifacts?: HostArtifactAccess[];
  gapBoundaries?: number[];
}

export interface SessionTranscript {
  title: string;
  recordedModel?: string;
  messages: TranscriptMessage[];
  coverage: WorkCoverage;
  malformedLineCount: number;
  boundaryPartialExcludedCount?: number;
  readError?: string;
  claudeCodeVersion?: string;
}

export type TranscriptMessage = Omit<ConversationMessage, "uuid"> & { uuid?: string };

export const REPLAY_MESSAGE_MAX = 80;
const PRIOR_GENERATION_KINDS: ReadonlySet<NormalizedEventBody["kind"]> = new Set(["compact_boundary", "local_command_output", "user_message", "assistant_text_delta", "model_observed", "tool_call_started", "tool_call_finished", "account_error"]);
export const MAX_SUBAGENT_TRANSCRIPT_BYTES = 8 * 1024 * 1024;
const RESUME_TAIL_MAX_BYTES = 1024 * 1024;
const RESUME_TAIL_MAX_RECORDS = 1500;
const RESUME_CAPTURE_CHUNK_BYTES = 64 * 1024;
const AGENT_WAKE_ORIGIN_KINDS: ReadonlySet<string> = new Set([TASK_NOTIFICATION_ORIGIN_KIND, "peer"]);

export function isLaisoraWakeRecord(obj: Record<string, unknown>): boolean {
  return obj.type === "user" && asRecord(obj.origin)?.kind === TASK_NOTIFICATION_ORIGIN_KIND
    && isWaitNotifyRewake(joinTextBlocks(asRecord(obj.message)?.content));
}
const EARLIER_GENERATION_TURN_ID = "replay-earlier-generation";
const TOOL_RESULT_TYPE = "tool_result";
const APPROVAL_RESOLVED_TYPE = "approval_resolved";
// A record whose JSON line lacks the quoted value cannot carry it: JSON.stringify writes ASCII string values verbatim.
const QUEUED_COMMAND_MARK = JSON.stringify(QUEUED_COMMAND_TYPE);
const TOOL_RESULT_MARK = JSON.stringify(TOOL_RESULT_TYPE);
const APPROVAL_RESOLVED_MARK = JSON.stringify(APPROVAL_RESOLVED_TYPE);

export interface ResumeReadSet {
  parentEndOffset: number;
  lastCompleteParentTimestamp: number | undefined;
  recordedModel?: string;
  recordedModelSettled?: boolean;
  subagents: Array<{ path: string; size: number }>;
}

type FileStamp = FileIdentity | null;

interface ReadInputs {
  files: Map<string, FileStamp>;
  dirs: Map<string, string[] | null>;
  allowed: Map<string, boolean>;
}

const readInputsByResult = new WeakMap<object, ReadInputs>();

function createReadInputs(): ReadInputs {
  return { files: new Map(), dirs: new Map(), allowed: new Map() };
}

function mergeReadInputs(into: ReadInputs, from: ReadInputs): void {
  for (const [p, value] of from.files) into.files.set(p, value);
  for (const [p, value] of from.dirs) into.dirs.set(p, value);
  for (const [p, value] of from.allowed) into.allowed.set(p, value);
}

async function recordFileStamp(inputs: ReadInputs, filePath: string): Promise<FileStamp | undefined> {
  const current = await fileStamp(filePath).catch(() => undefined);
  if (current !== undefined) inputs.files.set(filePath, current);
  return current;
}

async function readStampedSubagentMeta(metaPath: string, stamp: (p: string) => Promise<unknown>, readFile: typeof import("node:fs/promises").readFile): Promise<{ meta: Record<string, unknown> | null; toolUseId: string | undefined }> {
  await stamp(metaPath);
  const meta = await readSubagentMeta(metaPath, (p) => readFile(p, "utf8"));
  return { meta, toolUseId: subagentLaunchToolUseId(meta) };
}

async function fileStamp(filePath: string): Promise<FileStamp> {
  const { stat } = await import("node:fs/promises");
  try {
    return fileIdentityOf(await stat(filePath));
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT") return null;
    throw error;
  }
}

async function dirListing(dirPath: string): Promise<string[] | null> {
  const { readdir } = await import("node:fs/promises");
  try {
    return (await readdir(dirPath)).sort();
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT") return null;
    throw error;
  }
}

function boundaryPartialField(resumeReadSet: ResumeReadSet | undefined, count: number): { boundaryPartialExcludedCount?: number } {
  return resumeReadSet ? { boundaryPartialExcludedCount: count } : {};
}

async function recordDirListing(inputs: ReadInputs, dirPath: string): Promise<{ listing: string[] | null; readError?: string }> {
  try {
    const listing = await dirListing(dirPath);
    inputs.dirs.set(dirPath, listing === null ? null : [...listing]);
    return { listing };
  } catch (error) {
    return { listing: null, readError: String(error) };
  }
}

async function readInputsCurrent(inputs: ReadInputs, isAllowedPath: (p: string) => boolean): Promise<boolean> {
  for (const [p, wasAllowed] of inputs.allowed) if (isAllowedPath(p) !== wasAllowed) return false;
  try {
    const dirs = await Promise.all([...inputs.dirs].map(async ([p, listing]) => {
      const now = await dirListing(p);
      return now === null || listing === null ? now === listing : now.length === listing.length && now.every((name, i) => name === listing[i]);
    }));
    if (dirs.includes(false)) return false;
    const files = await Promise.all([...inputs.files].map(async ([p, before]) => {
      const now = await fileStamp(p);
      return now === null || before === null ? now === before : sameFileIdentity(now, before);
    }));
    return !files.includes(false);
  } catch {
    return false;
  }
}

export async function transcriptReadStillCurrent(result: object, isAllowedPath: (p: string) => boolean): Promise<boolean> {
  const inputs = readInputsByResult.get(result);
  return inputs !== undefined && await readInputsCurrent(inputs, isAllowedPath);
}

async function readHandleRange(
  handle: import("node:fs/promises").FileHandle,
  position: number,
  length: number
): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const result = await handle.read(buffer, offset, length - offset, position + offset);
    if (result.bytesRead === 0) break;
    offset += result.bytesRead;
  }
  return offset === length ? buffer : buffer.subarray(0, offset);
}

const USAGE_MARKER = '"usage"';
const USAGE_MARKER_BYTES = Buffer.from(USAGE_MARKER);

async function scanUsageLines(handle: import("node:fs/promises").FileHandle, from: number, byteLength: number,
  visit: (line: string) => void): Promise<{ complete: number; partial?: string }> {
  let complete = from;
  const marked = (line: Buffer): boolean => line.indexOf(USAGE_MARKER_BYTES) !== -1;
  for await (const { line, end, terminated } of handleLines(handle, byteLength, from)) {
    if (terminated) {
      if (marked(line)) visit(line.toString("utf8"));
      complete = end;
    } else if (marked(line)) {
      return { complete, partial: line.toString("utf8") };
    }
  }
  return { complete };
}

const CHILD_USAGE_HASH_BYTES = 4096;

export interface ChildUsageScan {
  offset: number;
  prefixLength: number;
  prefixHash: string;
  tailHash: string;
  malformedLineCount: number;
  records: Record<string, unknown>[];
}

export type UsageScanOwner = object;

const usageScanOwners = new Map<UsageScanOwner, Set<string>>();
const childUsageScans = new Map<string, Map<string, ChildUsageScan>>();

export function openUsageScanOwner(): UsageScanOwner {
  const owner = {};
  usageScanOwners.set(owner, new Set());
  return owner;
}

export function releaseUsageScanOwner(owner: UsageScanOwner): void {
  const files = usageScanOwners.get(owner);
  usageScanOwners.delete(owner);
  for (const file of files ?? []) dropUnheldUsageScan(file);
}

function dropUnheldUsageScan(file: string): void {
  if (![...usageScanOwners.values()].some(held => held.has(file))) childUsageScans.delete(file);
}

export function heldChildUsageScans(filePath: string): boolean {
  return childUsageScans.has(filePath);
}

function usageScansOf(owner: UsageScanOwner | undefined, filePath: string): ReadonlyMap<string, ChildUsageScan> | undefined {
  return owner !== undefined && usageScanOwners.has(owner) ? childUsageScans.get(filePath) : undefined;
}

function storeUsageScans(owner: UsageScanOwner | undefined, filePath: string, scans: Map<string, ChildUsageScan>, merge = false): void {
  const files = owner === undefined ? undefined : usageScanOwners.get(owner);
  if (files === undefined) return;
  files.add(filePath);
  childUsageScans.set(filePath, merge ? new Map([...childUsageScans.get(filePath) ?? [], ...scans]) : scans);
}

function retainUsageScans(owner: UsageScanOwner | undefined, read: ReadonlySet<string>): void {
  const files = owner === undefined ? undefined : usageScanOwners.get(owner);
  for (const file of [...files ?? []]) {
    if (read.has(file)) continue;
    files!.delete(file);
    dropUnheldUsageScan(file);
  }
}

function usageRecordOf(line: string): Record<string, unknown> | "malformed" | undefined {
  if (!line.includes(USAGE_MARKER)) return undefined;
  const value = lineValue(line);
  if (value === NOT_OBJECT_LINE || value === UNPARSEABLE_LINE) return "malformed";
  const obj = recordOf(value);
  const message = asRecord(obj?.message);
  if (obj === null || obj.type !== "assistant" || typeof message?.id !== "string" || typeof message.usage !== "object" || message.usage === null) return undefined;
  const toolUses = Array.isArray(message.content)
    ? message.content.flatMap((block: unknown) => asRecord(block)?.type === "tool_use" ? [{ type: "tool_use", id: asRecord(block)!.id }] : []) : [];
  return { type: "assistant", ...(obj.uuid === undefined ? {} : { uuid: obj.uuid }), ...(obj.timestamp === undefined ? {} : { timestamp: obj.timestamp }),
    message: { id: message.id, usage: message.usage, ...(toolUses.length > 0 ? { content: toolUses } : {}) } };
}

export async function scanChildUsage(filePath: string, byteLength: number, previous: ChildUsageScan | undefined):
  Promise<{ scan: ChildUsageScan; records: Record<string, unknown>[]; malformedLineCount: number; scannedBytes: number }> {
  const { open } = await import("node:fs/promises");
  const { createHash } = await import("node:crypto");
  const handle = await open(filePath, "r");
  try {
    const hashOf = async (position: number, length: number): Promise<string> =>
      createHash("sha256").update(await readHandleRange(handle, position, length)).digest("hex");
    const tailOf = (offset: number): Promise<string> => hashOf(Math.max(0, offset - CHILD_USAGE_HASH_BYTES), Math.min(CHILD_USAGE_HASH_BYTES, offset));
    const reuse = previous !== undefined && previous.offset <= byteLength && previous.prefixLength <= byteLength
      && await hashOf(0, previous.prefixLength) === previous.prefixHash && await tailOf(previous.offset) === previous.tailHash;
    const from = reuse ? previous.offset : 0;
    const records = reuse ? [...previous.records] : [];
    let malformedLineCount = reuse ? previous.malformedLineCount : 0;
    const { complete, partial } = await scanUsageLines(handle, from, byteLength, (line) => {
      const record = usageRecordOf(line);
      if (record === "malformed") malformedLineCount++;
      else if (record) records.push(record);
    });
    const tail = partial === undefined ? undefined : usageRecordOf(partial);
    const prefixLength = Math.min(CHILD_USAGE_HASH_BYTES, complete);
    const prefixHash = reuse && previous.prefixLength === prefixLength ? previous.prefixHash : await hashOf(0, prefixLength);
    return { scan: { offset: complete, prefixLength, prefixHash, tailHash: await tailOf(complete), malformedLineCount, records },
      records: tail === undefined || tail === "malformed" ? records : [...records, tail], malformedLineCount, scannedBytes: byteLength - from };
  } finally {
    await handle.close();
  }
}

export interface DeferredChildUsage {
  transcriptFile: string;
  childPath: string;
  byteLength: number;
  parentToolUseId: string;
  fork?: ForkLaunch;
  through?: number;
  launchedAt?: number;
  gapThrough?: number;
  ancestorGap?: { reachesGeneration: boolean };
}

export interface LargeChildUsageOutcome {
  usageRead: boolean;
  malformedLineCount: number;
}

function largeChildGap({ usageRead, malformedLineCount }: LargeChildUsageOutcome): SubagentGap["cause"] | undefined {
  return !usageRead ? "unread" : malformedLineCount > 0 ? "malformed" : undefined;
}

function readLargeChildCount(usageRead: boolean): TranscriptGapCount {
  return usageRead ? "usageOnlyTranscriptCount" : "unreadableAgentCount";
}

function ancestorGapThrough(through: number, deeperThrough: number | undefined): number {
  return deeperThrough === undefined ? through : Math.min(through, deeperThrough);
}

function ancestorGapReachesGeneration(markedBoundaryAt: number | undefined, gapThrough: number | undefined): boolean {
  return markedBoundaryAt === undefined || gapThrough === undefined || gapThrough >= markedBoundaryAt;
}

function childGapMessage(counts: ReadonlyMap<SubagentGap["cause"], ReadonlySet<string>>): string | undefined {
  if (counts.size === 0) return undefined;
  return `subagent transcripts incomplete (${[...counts].map(([cause, ids]) => `${cause}=${ids.size}`).join(" ")})`;
}

export function foldDeferredChildCoverage(coverage: WorkCoverage,
  outcomes: ReadonlyArray<LargeChildUsageOutcome & { item: DeferredChildUsage }>): WorkCoverage {
  const next: WorkCoverage = { ...coverage };
  let malformedLineCount = 0;
  const ancestorGaps = new Map<SubagentGap["cause"], Set<string>>();
  let reachesGeneration = false;
  for (const outcome of outcomes) {
    if (outcome.item.through === undefined) {
      malformedLineCount += outcome.malformedLineCount;
      addTranscriptGapCount(next, "usagePendingTranscriptCount", -1);
      addTranscriptGapCount(next, readLargeChildCount(outcome.usageRead));
    }
    const cause = largeChildGap(outcome);
    if (cause === undefined || outcome.item.ancestorGap === undefined) continue;
    ancestorGaps.set(cause, (ancestorGaps.get(cause) ?? new Set<string>()).add(outcome.item.parentToolUseId));
    reachesGeneration ||= outcome.item.ancestorGap.reachesGeneration;
  }
  if (malformedLineCount > 0) {
    next.summary = "prefix-truncated";
    next.details = "prefix-truncated";
    next.historyMalformedLineCount = (next.historyMalformedLineCount ?? 0) + malformedLineCount;
  }
  const ancestorError = childGapMessage(ancestorGaps);
  if (ancestorError !== undefined) {
    next.ancestorUsageReadError ??= ancestorError;
    if (reachesGeneration) next.ancestorUsageReachesGeneration = true;
  }
  return next;
}

type ChildUsageItem = RawHistoryItem & { body: Extract<NormalizedEventBody, { kind: "assistant_usage" }> & { parentToolUseId: string } };

function childUsageEvents(records: readonly Record<string, unknown>[], parentToolUseId: string, fork: ForkLaunch | undefined, turnOf: (recordTime: number) => string,
  sourcePriority: number): { events: ChildUsageItem[]; launchMissing: boolean } {
  const events: ChildUsageItem[] = [];
  const accept = createRecordUuidFilter();
  let lastTimestamp = 0;
  const copies = forkCopiedCount(records, fork, (record) => record);
  for (const obj of records.slice(copies.copied)) {
    if (!accept(obj)) continue;
    const recordTime = parsedTimestamp(obj.timestamp) ?? lastTimestamp;
    lastTimestamp = recordTime;
    const event = childUsageEvent(obj, parentToolUseId, recordTime, () => turnOf(recordTime), sourcePriority, events.length);
    if (event) events.push(event as ChildUsageItem);
  }
  return { events, launchMissing: copies.launchMissing };
}

export interface DeferredChildUsageRead extends LargeChildUsageOutcome {
  item: DeferredChildUsage;
  events: Array<{ timestamp: number; body: ChildUsageItem["body"] }>;
}

export async function readDeferredChildUsage(items: readonly DeferredChildUsage[], owner: UsageScanOwner | undefined): Promise<DeferredChildUsageRead[]> {
  const reads: DeferredChildUsageRead[] = [];
  for (const item of items) {
    try {
      const { scan, records, malformedLineCount } = await scanChildUsage(item.childPath, item.byteLength, usageScansOf(owner, item.transcriptFile)?.get(item.childPath));
      storeUsageScans(owner, item.transcriptFile, new Map([[item.childPath, scan]]), true);
      const usage = childUsageEvents(records, item.parentToolUseId, item.fork, () => "", 0);
      const events = usage.events
        .filter(({ timestamp }) => item.through === undefined || timestamp <= item.through).map(({ timestamp, body }) => ({ timestamp, body }));
      reads.push({ item, events, usageRead: true, malformedLineCount: malformedLineCount + (usage.launchMissing ? 1 : 0) });
    } catch {
      reads.push({ item, events: [], usageRead: false, malformedLineCount: 0 });
    }
  }
  return reads;
}

function childUsageEvent(obj: Record<string, unknown>, parentToolUseId: string, recordTime: number, turnOf: () => string,
  sourcePriority: number, fileOrder: number): RawHistoryItem | undefined {
  const message = asRecord(obj.message);
  if (obj.type !== "assistant" || typeof message?.id !== "string" || typeof message.usage !== "object" || message.usage === null) return undefined;
  return { body: { kind: "assistant_usage", turnId: turnOf(), parentToolUseId, messageId: message.id,
    usage: assistantUsageFromRaw(message.usage, true), provenance: { path: "history" } }, timestamp: recordTime, sourcePriority, fileOrder };
}

async function readUtf8Prefix(filePath: string, byteLength: number): Promise<string> {
  const { open } = await import("node:fs/promises");
  const handle = await open(filePath, "r");
  try {
    const buffer = await readHandleRange(handle, 0, byteLength);
    if (buffer.length !== byteLength) throw new Error("captured-prefix-short-read");
    return buffer.toString("utf8");
  } finally {
    await handle.close();
  }
}

async function captureParentBoundary(
  handle: import("node:fs/promises").FileHandle,
  size: number,
  sessionId: string | undefined
): Promise<Omit<ResumeReadSet, "subagents">> {
  let position = size;
  let boundaryFound = false;
  let parentEndOffset = 0;
  let suffix = Buffer.alloc(0);
  let lastCompleteParentTimestamp: number | undefined;
  let recordedModel: string | undefined;
  let assistantFound = false;
  const observeLine = (line: Buffer): void => {
    const record = parseRecord(line.toString("utf8"));
    if (!record) return;
    lastCompleteParentTimestamp ??= parsedTimestamp(record.timestamp);
    if (!assistantFound && isHandoffGenerationBoundary(record, sessionId)) assistantFound = true;
    if (!assistantFound && record.type === "assistant" && record.isSidechain !== true) {
      assistantFound = true;
      recordedModel = recordedModelOf(asRecord(record.message));
    }
  };
  const scanFloor = Math.max(0, size - RESUME_TAIL_MAX_BYTES);

  while (position > 0) {
    if (boundaryFound && position <= scanFloor) {
      return { parentEndOffset, lastCompleteParentTimestamp, recordedModel, recordedModelSettled: assistantFound };
    }
    const start = Math.max(0, position - RESUME_CAPTURE_CHUNK_BYTES);
    const chunk = await readHandleRange(handle, start, position - start);
    if (chunk.length !== position - start) throw new Error("captured-parent-short-read");
    let scan = chunk;
    if (!boundaryFound) {
      const lastNewline = chunk.lastIndexOf(0x0a);
      if (lastNewline < 0) {
        position = start;
        continue;
      }
      boundaryFound = true;
      parentEndOffset = start + lastNewline + 1;
      scan = chunk.subarray(0, lastNewline + 1);
    }

    const combined = suffix.length > 0 ? Buffer.concat([scan, suffix]) : scan;
    let lineEnd = combined.length;
    for (let i = combined.length - 1; i >= 0; i--) {
      if (combined[i] !== 0x0a) continue;
      if (i + 1 < lineEnd) {
        observeLine(combined.subarray(i + 1, lineEnd));
        if (lastCompleteParentTimestamp !== undefined && assistantFound) {
          return { parentEndOffset, lastCompleteParentTimestamp, recordedModel, recordedModelSettled: true };
        }
      }
      lineEnd = i;
    }
    suffix = Buffer.from(combined.subarray(0, lineEnd));
    position = start;
  }

  if (boundaryFound && suffix.length > 0) {
    observeLine(suffix);
  }
  return { parentEndOffset, lastCompleteParentTimestamp, recordedModel, recordedModelSettled: boundaryFound };
}

export async function captureResumeReadSet(parentPath: string): Promise<ResumeReadSet> {
  const { open, readdir, stat } = await import("node:fs/promises");
  const handle = await open(parentPath, "r");
  let boundary: Omit<ResumeReadSet, "subagents">;
  try {
    boundary = await captureParentBoundary(handle, (await handle.stat()).size, recordFileSessionId(parentPath));
  } finally {
    await handle.close();
  }

  const subagentsDir = subagentDirOf(parentPath);
  const subagents: Array<{ path: string; size: number }> = [];
  if (subagentsDir !== undefined) {
    let names: string[] = [];
    try {
      names = (await readdir(subagentsDir))
        .filter((name) => agentIdOfTranscriptName(name) !== undefined)
        .sort();
    } catch (error) {
      if ((error as { code?: unknown }).code !== "ENOENT") throw error;
    }
    const sizes = await Promise.all(names.map((name) => stat(`${subagentsDir}/${name}`)));
    for (let i = 0; i < names.length; i++) {
      subagents.push({ path: `${subagentsDir}/${names[i]}`, size: sizes[i].size });
    }
  }
  return { ...boundary, subagents };
}

const PARSE_YIELD_RECORDS = 500;
const PARSE_YIELD_MS = 8;
let parseProgressAt = 0;

export function createParseYielder(): () => Promise<void> | undefined {
  let recordCount = 0;
  let startedAt = Date.now();
  return () => {
    recordCount++;
    if (recordCount < PARSE_YIELD_RECORDS && Date.now() - startedAt < PARSE_YIELD_MS) return;
    const yieldedAt = parseProgressAt = Date.now();
    const rest = restAfter(yieldedAt - startedAt);
    return new Promise<void>((resolve) => {
      const resume = (): void => {
        recordCount = 0;
        startedAt = Date.now();
        resolve();
      };
      if (rest !== undefined) setTimeout(() => { rest.slept(Date.now() - yieldedAt); resume(); }, rest.ms);
      else setImmediate(resume);
    });
  };
}

const NOT_OBJECT_LINE = Symbol("not-object-line");
const UNPARSEABLE_LINE = Symbol("unparseable-line");
type LineValue = Record<string, unknown> | typeof NOT_OBJECT_LINE | typeof UNPARSEABLE_LINE;

interface RecordGeneration {
  readonly start: number;
  queuedSources(): ReadonlyMap<string, string | undefined>;
  approvalResults(): ReadonlyMap<string, ApprovalResultRecord>;
}

interface RecordLines {
  readonly count: number;
  readonly endsAtBoundary: boolean;
  value(index: number): LineValue | undefined;
  generation(sessionId: string | undefined): RecordGeneration;
}

const COPIED_SESSION_ID = "[a-zA-Z0-9-]+";
const COPIED_SESSION_ID_RE = new RegExp(`^${COPIED_SESSION_ID}$`);
const COPIED_RECORD_TAIL_RE = new RegExp(`"forkedFrom":\\{"sessionId":"${COPIED_SESSION_ID}"(?:,"messageUuid":"[^"\\\\]*")?\\}\\}\\s*$`);
const COPIED_RECORD_TAIL_SCAN = 256;
const HANDOFF_ENVELOPE_MARK = `<${HANDOFF_TAG}`;
const COMPACT_BOUNDARY_SUBTYPE = "compact_boundary";
const COMPACT_BOUNDARY_MARK = JSON.stringify(COMPACT_BOUNDARY_SUBTYPE);

function isCopiedRecordLine(line: string): boolean {
  return COPIED_RECORD_TAIL_RE.test(line.length > COPIED_RECORD_TAIL_SCAN ? line.slice(-COPIED_RECORD_TAIL_SCAN) : line);
}

export const CLI_ROUTE_METADATA_TYPE = "api-request-route";

function isCliRouteMetadataLine(line: string): boolean {
  if (!line.includes(CLI_ROUTE_METADATA_TYPE)) return false;
  return recordOf(lineValue(line))?.type === CLI_ROUTE_METADATA_TYPE;
}

export function copiedRecordsEnd(lines: readonly string[]): number {
  let first = 0;
  while (first < lines.length && isCliRouteMetadataLine(lines[first])) first++;
  let end = first;
  while (end < lines.length && isCopiedRecordLine(lines[end])) end++;
  return end === first ? 0 : end;
}

function isCompactBoundaryRecord(record: Record<string, unknown>): boolean {
  return record.type === "system" && record.subtype === COMPACT_BOUNDARY_SUBTYPE;
}

function earlierGenerationEnd(
  lines: readonly string[],
  valueAt: (index: number) => LineValue | undefined,
  sessionId: string | undefined
): number {
  if (sessionId === undefined || sessionId.length === 0) return 0;
  const end = copiedRecordsEnd(lines);
  if (end === 0) return 0;
  let compacted = false;
  for (let i = end; i < lines.length; i++) {
    const compactCandidate = !compacted && lines[i].includes(COMPACT_BOUNDARY_MARK);
    if (!compactCandidate && !lines[i].includes(HANDOFF_ENVELOPE_MARK)) continue;
    const record = recordOf(valueAt(i));
    if (record === null || record.isSidechain === true) continue;
    if (compactCandidate && isCompactBoundaryRecord(record) && isObservedTime(parsedTimestamp(record.timestamp))) compacted = true;
    else if (isHandoffGenerationBoundary(record, sessionId)) return compacted ? end : 0;
  }
  return 0;
}

function lineValue(line: string): LineValue | undefined {
  if (!line.trim()) return undefined;
  try {
    const parsed: unknown = JSON.parse(line);
    return !isObjectRecord(parsed) ? NOT_OBJECT_LINE : parsed;
  } catch {
    return UNPARSEABLE_LINE;
  }
}

function recordOf(value: LineValue | undefined): Record<string, unknown> | null {
  return typeof value === "object" ? value : null;
}

function collectPrePass(
  lines: readonly string[],
  valueAt: (index: number) => LineValue | undefined,
  queued: Map<string, string | undefined> | undefined,
  approvals: Map<string, ApprovalResultRecord> | undefined,
  from = 0
): void {
  for (let i = from; i < lines.length; i++) {
    const line = lines[i];
    const forQueued = queued !== undefined && line.includes(QUEUED_COMMAND_MARK);
    const forApproval = approvals !== undefined && (line.includes(TOOL_RESULT_MARK) || line.includes(APPROVAL_RESOLVED_MARK));
    if (!forQueued && !forApproval) continue;
    const record = recordOf(valueAt(i));
    if (record === null) continue;
    if (forQueued) addQueuedPromptSource(queued, record);
    if (forApproval) addApprovalResults(approvals, record);
  }
}

function recordLinesOver(
  lines: readonly string[],
  endsAtBoundary: boolean,
  values?: Array<LineValue | undefined>
): RecordLines {
  const value = values === undefined
    ? (index: number) => lineValue(lines[index])
    : (index: number) => values[index] ??= lineValue(lines[index]);
  const generations = new Map<string | undefined, RecordGeneration>();
  return {
    count: lines.length,
    endsAtBoundary,
    value,
    generation: (sessionId) => {
      let generation = generations.get(sessionId);
      if (generation === undefined) {
        const start = earlierGenerationEnd(lines, value, sessionId);
        let queued: Map<string, string | undefined> | undefined;
        let approvals: Map<string, ApprovalResultRecord> | undefined;
        generation = {
          start,
          queuedSources: () => {
            if (queued === undefined) collectPrePass(lines, value, queued = new Map(), undefined, start);
            return queued;
          },
          approvalResults: () => {
            if (approvals === undefined) collectPrePass(lines, value, undefined, approvals = new Map(), start);
            return approvals;
          },
        };
        generations.set(sessionId, generation);
      }
      return generation;
    },
  };
}

async function parsedRecordLines(text: string, sessionId: string | undefined): Promise<RecordLines> {
  const lines = text.split("\n");
  const values: Array<LineValue | undefined> = new Array(lines.length);
  const records = recordLinesOver(lines, text.endsWith("\n"), values);
  const own = records.generation(sessionId);
  const maybeYield = createParseYielder();
  for (let i = own.start; i < lines.length; i++) {
    const line = lines[i];
    if (values[i] !== undefined || !line.trim()) continue;
    const pendingYield = maybeYield();
    if (pendingYield) await pendingYield;
    values[i] = lineValue(line);
  }
  own.queuedSources();
  own.approvalResults();
  return records;
}

async function readParentText(filePath: string, resumeReadSet: ResumeReadSet | undefined): Promise<string> {
  if (resumeReadSet) return readUtf8Prefix(filePath, resumeReadSet.parentEndOffset);
  const { readFile } = await import("node:fs/promises");
  return readFile(filePath, "utf8");
}

async function readRecordLines(filePath: string, resumeReadSet: ResumeReadSet | undefined): Promise<RecordLines> {
  const text = await readParentText(filePath, resumeReadSet);
  return recordLinesOver(text.split("\n"), text.endsWith("\n"));
}

export class ParentRecordSource {
  private pending: Promise<RecordLines> | undefined;
  private released = false;

  constructor(readonly filePath: string, readonly readSet: ResumeReadSet | undefined) {}

  records(filePath: string, resumeReadSet: ResumeReadSet | undefined): Promise<RecordLines> {
    if (this.released || filePath !== this.filePath || resumeReadSet !== this.readSet) {
      return readRecordLines(filePath, resumeReadSet);
    }
    if (this.pending === undefined) {
      const pending = readParentText(this.filePath, this.readSet)
        .then((text) => parsedRecordLines(text, recordFileSessionId(this.filePath)));
      this.pending = pending;
      pending.catch(() => {
        if (this.pending === pending) this.pending = undefined;
      });
    }
    return this.pending;
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    this.pending = undefined;
  }
}

// One parsed parent at a time: several tabs restore concurrently (src/extension.ts#restorePersistedTabs). The tab in front keeps its turn until it is shown in full.
const SHARED_PARSE_WAIT_MAX_MS = 30_000;

export type { ParseTurnClaim as ParentParseClaim };

class ParseTurnClaim {
  requestSeq: number | undefined;
  grant: (() => void) | undefined;
  reserved: boolean;
  firstInLine = false;
  inFront: boolean;
  hold: ReturnType<typeof setTimeout> | undefined;
  constructor(private reserveMs: number) {
    this.reserved = this.inFront = reserveMs > 0;
  }
  private parseEnded = false;
  bringForward(reserveMs: number): void {
    const holder = parseTurnHolder;
    if (holder !== undefined) holder.inFront = holder === this;
    if (parseTurnClaims.includes(this)) this.takeLead(reserveMs);
    if (holder?.parseEnded === true && !holder.inFront) endParseTurn(holder);
    else grantParseTurn();
  }
  private takeLead(reserveMs: number): void {
    for (const claim of parseTurnClaims) {
      claim.endReservation();
      claim.firstInLine = false;
      claim.inFront = false;
    }
    this.inFront = true;
    this.reserveMs = reserveMs;
    if (this.requestSeq === undefined) this.reserved = true;
    else this.firstInLine = true;
  }
  parsed(): void {
    this.parseEnded = true;
    if (!this.inFront) endParseTurn(this);
  }
  drop(): void {
    endParseTurn(this);
  }
  requestTurn(): void {
    this.requestSeq = ++parseTurnRequestSeq;
    this.firstInLine = this.reserved;
    this.endReservation();
  }
  endReservation(): void {
    this.reserved = false;
    clearTimeout(this.hold);
    this.hold = undefined;
  }
  startHold(): void {
    if (this.hold !== undefined) return;
    this.hold = setTimeout(() => {
      this.hold = undefined;
      this.reserved = false;
      grantParseTurn();
    }, this.reserveMs);
    this.hold.unref?.();
  }
}

const parseTurnClaims: ParseTurnClaim[] = [];
let parseTurnHolder: ParseTurnClaim | undefined;
let parseTurnRequestSeq = 0;

export function frontTabAwaitsParseTurn(): boolean {
  return parseTurnClaims.some((claim) => claim.inFront && claim.requestSeq !== undefined);
}

function nextParseTurn(): ParseTurnClaim | undefined {
  let next: ParseTurnClaim | undefined;
  for (const claim of parseTurnClaims) {
    if (claim.requestSeq === undefined) continue;
    if (
      next === undefined ||
      (claim.firstInLine && !next.firstInLine) ||
      (claim.firstInLine === next.firstInLine && claim.requestSeq < next.requestSeq!)
    ) next = claim;
  }
  return next;
}

function grantParseTurn(): void {
  if (parseTurnHolder !== undefined) return;
  const next = nextParseTurn();
  if (next === undefined) return;
  const reserved = parseTurnClaims.filter((claim) => claim.reserved);
  if (reserved.length > 0 && !next.firstInLine) {
    for (const claim of reserved) claim.startHold();
    return;
  }
  parseTurnClaims.splice(parseTurnClaims.indexOf(next), 1);
  parseTurnHolder = next;
  next.grant?.();
}

function endParseTurn(claim: ParseTurnClaim): void {
  claim.endReservation();
  const queued = parseTurnClaims.indexOf(claim);
  if (queued >= 0) parseTurnClaims.splice(queued, 1);
  if (parseTurnHolder === claim) parseTurnHolder = undefined;
  grantParseTurn();
}

export function claimParentParseTurn(reserveMs: number): ParseTurnClaim {
  const claim = new ParseTurnClaim(reserveMs);
  parseTurnClaims.push(claim);
  return claim;
}

export function unturnedParentRecordSource(filePath: string, readSet: ResumeReadSet | undefined): ParentRecordSource {
  return new ParentRecordSource(filePath, readSet);
}

export async function parentRecordSource(
  filePath: string,
  readSet: ResumeReadSet | undefined,
  claim: ParseTurnClaim
): Promise<{ source: ParentRecordSource | undefined; waitedMs: number; timedOut: boolean }> {
  if (readSet === undefined) {
    claim.drop();
    return { source: undefined, waitedMs: 0, timedOut: false };
  }
  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reached = await Promise.race([
    new Promise<true>((resolve) => {
      claim.grant = () => resolve(true);
      claim.requestTurn();
      grantParseTurn();
    }),
    new Promise<false>((resolve) => {
      const waitFrom = (since: number): void => {
        timer = setTimeout(() => {
          if (parseProgressAt > since) waitFrom(parseProgressAt);
          else resolve(false);
        }, since + SHARED_PARSE_WAIT_MAX_MS - Date.now());
      };
      waitFrom(startedAt);
    }),
  ]);
  clearTimeout(timer);
  const waitedMs = Date.now() - startedAt;
  if (!reached) {
    claim.drop();
    return { source: undefined, waitedMs, timedOut: true };
  }
  return { source: new ParentRecordSource(filePath, readSet), waitedMs, timedOut: false };
}

function recordLinesOf(
  source: ParentRecordSource | undefined,
  filePath: string,
  resumeReadSet: ResumeReadSet | undefined
): Promise<RecordLines> {
  return source ? source.records(filePath, resumeReadSet) : readRecordLines(filePath, resumeReadSet);
}

export function isHandoffGenerationBoundary(
  record: Record<string, unknown>,
  sessionId: string | undefined
): boolean {
  if (sessionId === undefined || sessionId.length === 0) return false;
  if (record.type !== "user") return false;
  if (record.isSidechain === true) return false;
  const parsed = parseHandoffEnvelope(verbatimTextOf(record));
  return parsed.ok && parsed.version === "2" && parsed.envelope.snapshot.forkSessionId === sessionId;
}

export async function readResumePreviewTail(
  parentPath: string,
  sessionId?: string
): Promise<ResumePreviewMessage[]> {
  const { open } = await import("node:fs/promises");
  const handle = await open(parentPath, "r");
  let buffer: Buffer;
  let start: number;
  try {
    const size = (await handle.stat()).size;
    start = Math.max(0, size - RESUME_TAIL_MAX_BYTES);
    buffer = await readHandleRange(handle, start, size - start);
  } finally {
    await handle.close();
  }

  if (start > 0) {
    const firstNewline = buffer.indexOf(0x0a);
    if (firstNewline < 0) return [];
    buffer = buffer.subarray(firstNewline + 1);
  }

  const lastNewline = buffer.lastIndexOf(0x0a);
  if (lastNewline < 0) return [];
  buffer = buffer.subarray(0, lastNewline + 1);

  const lines = buffer.toString("utf8").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  const acceptRecord = createRecordUuidFilter();
  const queuedSources = queuedPromptSources(lines);
  const seenQueuedPrompts = new Set<string>();
  const messages: ResumePreviewMessage[] = [];
  const maybeYield = createParseYielder();
  let recordsScanned = 0;
  for (let i = lines.length - 1; i >= 0 && recordsScanned < RESUME_TAIL_MAX_RECORDS; i--) {
    const line = lines[i];
    if (!line.trim()) continue;
    recordsScanned++;
    const pendingYield = maybeYield();
    if (pendingYield) await pendingYield;
    const obj = parseRecord(line);
    if (!obj) continue;
    if (isHandoffGenerationBoundary(obj, sessionId)) break;
    if (!acceptRecord(obj) || obj.isSidechain === true) continue;
    const uuid = typeof obj.uuid === "string" ? obj.uuid : "";
    if (obj.type === "user" || obj.type === "attachment") {
      const prompt = extractHumanUserPrompt(obj, queuedSources, seenQueuedPrompts);
      if (prompt) {
        const { text, imageRefs, uuid } = prompt;
        if (!uuid) continue;
        messages.push({
          uuid,
          role: "user",
          text,
          ...(imageRefs && imageRefs.length > 0 ? { imageRefs } : {}),
        });
      }
    } else if (obj.type === "assistant") {
      if (!uuid) continue;
      const message = asRecord(obj.message);
      const text = shownAssistantText(obj, message).text;
      if (text) {
        const model = recordedModelOf(message);
        messages.push({ uuid, role: "assistant", text, ...(model ? { model } : {}) });
      }
    }
    if (messages.length >= RESUME_PREVIEW_MESSAGE_MAX) break;
  }
  messages.reverse();
  return messages;
}

interface RawHistoryItem {
  body: NormalizedEventBody & { provenance: EventProvenance };
  timestamp: number;
  hostArtifacts?: HostArtifactAccess[];
  sourcePriority: number;
  fileOrder: number;
}

function historyToolStartedItem(
  toolUse: Record<string, any>, toolUseId: string, turnId: string, parentToolUseId: string | null, messageId: string | null,
  stage0: Stage0ToolFields, timestamp: number, sourcePriority: number, fileOrder: number
): RawHistoryItem {
  return {
    body: {
      kind: "tool_call_started",
      turnId,
      toolUseId,
      parentToolUseId,
      toolName: toolUse.name,
      ...(messageId === null ? {} : { messageId }),
      inputPreview: toolInputPreview(toolUse.name, toolUse.input),
      inputSummary: redactOptional(summarizeToolInput(toolUse.name, toolUse.input) ?? undefined),
      intentInput: captureToolIntentInput(toolUse.name, toolUse.input),
      isBackground: stage0.delegation?.isBackground,
      subagentType: stage0.delegation?.subagentType,
      subagentModel: stage0.delegation?.subagentModel,
      delegation: stage0.delegation,
      taskIntentStructured: stage0.taskIntentStructured,
      artifacts: stage0.artifacts,
      effectCoverage: stage0.effectCoverage,
      progressEmission: stage0.progressEmission,
      provenance: { path: "history" },
    },
    timestamp,
    hostArtifacts: stage0.hostArtifacts.length > 0 ? stage0.hostArtifacts : undefined,
    sourcePriority,
    fileOrder,
  };
}

function historyToolFinishedItem(
  turnId: string, toolUseId: string, toolResult: Record<string, any>, resumeSignals: ReturnType<typeof toolResultSignals>,
  fileEdit: ReturnType<typeof countFileEdit>, timestamp: number, sourcePriority: number, fileOrder: number
): RawHistoryItem {
  return {
    body: { ...toolCallFinishedBody(turnId, toolUseId, toolResult, resumeSignals, fileEdit), provenance: { path: "history" } },
    timestamp,
    sourcePriority,
    fileOrder,
  };
}

function recordCwd(record: Record<string, unknown>, fallback: string): string {
  return typeof record.cwd === "string" && record.cwd.length > 0 ? record.cwd : fallback;
}

function historyTurnTexts(rawEvents: readonly RawHistoryItem[], turnId: string): RawHistoryItem[] {
  return rawEvents.filter((item) => item.body.kind === "assistant_text_delta" && item.body.turnId === turnId);
}

function applyHistoryAskRejections(rawEvents: RawHistoryItem[], rejections: readonly (AskRejection & { turnId: string })[]): void {
  for (const turnId of new Set(rejections.map((rejection) => rejection.turnId))) {
    const items = historyTurnTexts(rawEvents, turnId);
    const resolved = resolveRejectedAsks(items.map((item) => (item.body as { text: string }).text), rejections.filter((rejection) => rejection.turnId === turnId));
    items.forEach((item, index) => {
      const text = resolved[index];
      const at = rawEvents.indexOf(item);
      if (text === null) rawEvents.splice(at, 1);
      else if (text !== (item.body as { text: string }).text) rawEvents[at] = { ...item, body: { ...item.body, text } as RawHistoryItem["body"] };
    });
  }
}

function resolveMessageAskRejections(messages: ConversationMessage[], from: number, rejections: readonly AskRejection[]): void {
  if (rejections.length === 0) return;
  const assistants = messages.slice(from).filter((message) => message.role === "assistant");
  const resolved = resolveRejectedAsks(assistants.map((message) => message.text), rejections);
  assistants.forEach((message, index) => {
    const text = resolved[index];
    const at = messages.indexOf(message);
    if (text === null) messages.splice(at, 1);
    else if (text !== message.text) messages[at] = { ...message, text };
  });
}

interface ParentTurnSpan {
  turnId: string;
  startedAt: number;
  endedAt: number;
}

export function createRecordUuidFilter(): (record: { uuid?: unknown }) => boolean {
  const seen = new Set<string>();
  return (record) => {
    const uuid = record.uuid;
    if (typeof uuid !== "string" || uuid.length === 0) return true;
    if (seen.has(uuid)) return false;
    seen.add(uuid);
    return true;
  };
}

function findTurnIdForTimestamp(
  turns: readonly ParentTurnSpan[],
  timestamp: number
): string {
  if (turns.length === 0) return "replay-turn-1";

  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.startedAt <= timestamp && timestamp <= t.endedAt) {
      return t.turnId;
    }
  }

  let closestTurn = turns[0];
  let minDistance = Infinity;
  for (const t of turns) {
    const dist = timestamp < t.startedAt
      ? t.startedAt - timestamp
      : timestamp > t.endedAt
      ? timestamp - t.endedAt
      : 0;
    if (dist < minDistance) {
      minDistance = dist;
      closestTurn = t;
    }
  }
  return closestTurn.turnId;
}

export interface SessionHistoryRead {
  events: HistoryEvent[];
  rosterSources?: RosterSource[];
  coverage: WorkCoverage;
  claudeCodeVersion?: string;
  generationStartAt?: number;
  sentUserUuids: ReadonlySet<string>;
  recordAssistantUuids: ReadonlySet<string>;
  malformedLineCount: number;
  droppedTaskNotificationCount: number;
  boundaryPartialExcludedCount?: number;
  readError?: string;
  subagentsReadError?: string;
  subagentGaps?: SubagentGap[];
  unreadSubagentIds?: string[];
  usageOnlySubagentIds?: string[];
  usagePendingSubagentIds?: string[];
  usageReadSubagentIds?: string[];
  ancestorUsageReadThrough?: number;
  deferredChildUsage?: DeferredChildUsage[];
}

const INLINE_SIDECHAIN_UNREAD_ID = "inline-sidechain";

export type SubagentReadGaps = Pick<WorkCoverage, "unreadableAgentCount" | "usagePendingTranscriptCount" | "usageOnlyTranscriptCount">;

type SubagentReadSources = [history: Pick<SessionHistoryRead, "unreadSubagentIds" | "usageOnlySubagentIds" | "usagePendingSubagentIds" | "usageReadSubagentIds"> | undefined,
  restored: Pick<SubagentRestore, "unreadAgentIds"> | undefined];

export function subagentReadCategories(...[history, restored]: SubagentReadSources): { unread: ReadonlySet<string>; pending: ReadonlySet<string>; usageOnly: ReadonlySet<string> } {
  const pending = new Set(history?.usagePendingSubagentIds ?? []);
  const usageRead = new Set(history?.usageReadSubagentIds ?? []);
  const usageOnly = new Set([...history?.usageOnlySubagentIds ?? [], ...(restored?.unreadAgentIds ?? []).filter(id => usageRead.has(id))].filter(id => !pending.has(id)));
  const unread = new Set([...history?.unreadSubagentIds ?? [], ...restored?.unreadAgentIds ?? []].filter(id => !pending.has(id) && !usageOnly.has(id)));
  return { unread, pending, usageOnly };
}

export function subagentReadGaps(...sources: SubagentReadSources): SubagentReadGaps {
  const { unread, pending, usageOnly } = subagentReadCategories(...sources);
  return { ...(unread.size > 0 ? { unreadableAgentCount: unread.size } : {}), ...(pending.size > 0 ? { usagePendingTranscriptCount: pending.size } : {}),
    ...(usageOnly.size > 0 ? { usageOnlyTranscriptCount: usageOnly.size } : {}) };
}

interface SessionHistoryOptions {
  subagentsDir?: string;
  resumeReadSet?: ResumeReadSet;
  generationSessionId?: string;
  usageAncestors?: readonly string[];
  parentRecords?: ParentRecordSource;
  usageScanOwner?: UsageScanOwner;
  largeChildUsage?: "defer" | "read";
}

export async function readSessionHistory(
  parentFilePath: string,
  isAllowedPath: (p: string) => boolean,
  opts?: SessionHistoryOptions
): Promise<SessionHistoryRead> {
  const read = await readHistory(parentFilePath, isAllowedPath, opts ?? {}, false);
  if (read.inputs !== undefined) readInputsByResult.set(read.history, read.inputs);
  return read.history;
}

function completeTranscriptCoverage(): WorkCoverage {
  return {
    summary: "complete",
    details: "complete",
    source: "provider-transcript",
    phaseHistory: "complete",
    compactedPhaseCount: 0,
  };
}

interface HistoryReadOutcome {
  history: SessionHistoryRead;
  launchedAt: ReadonlyMap<string, number>;
  inputs: ReadInputs | undefined;
}

async function readHistory(
  parentFilePath: string,
  isAllowedPath: (p: string) => boolean,
  opts: SessionHistoryOptions,
  usageOnly: boolean,
  usageScanFiles = new Set<string>()
): Promise<HistoryReadOutcome> {
  const inputs = createReadInputs();
  const previousUsageScans = usageScansOf(opts.usageScanOwner, parentFilePath);
  const nextUsageScans = new Map<string, ChildUsageScan>();
  const deferredChildUsage: DeferredChildUsage[] = [];
  let reusable = true;
  const allowed = (p: string): boolean => {
    const ok = isAllowedPath(p);
    inputs.allowed.set(p, ok);
    return ok;
  };
  const stamp = async (p: string): Promise<FileStamp | undefined> => {
    const current = await recordFileStamp(inputs, p);
    if (current === undefined) reusable = false;
    return current;
  };
  const launchedAt = new Map<string, number>();
  const coverage = completeTranscriptCoverage();
  let malformedLineCount = 0;
  let readError: string | undefined;
  let subagentsReadError: string | undefined;
  let ancestorUsageReadError: string | undefined;
  let ancestorUsageReadThrough: number | undefined;
  let claudeCodeVersion: string | undefined;
  let cwd = "";
  let boundaryPartialExcludedCount = 0;
  const generationSessionId = opts?.generationSessionId;
  const boundaryOwnerId = generationSessionId ?? (usageOnly ? undefined : recordFileSessionId(parentFilePath));
  let generationEnvelopeSeen = false;
  let generationBoundaryAt: number | undefined;
  let generationStartAt: number | undefined;

  if (!allowed(parentFilePath)) {
    return { history: {
      events: [],
      coverage: {
        ...coverage,
        summary: "prefix-truncated",
        details: "prefix-truncated",
        historyReadError: "outside-session-store",
      },
      malformedLineCount: 0,
      droppedTaskNotificationCount: 0,
      ...boundaryPartialField(opts?.resumeReadSet, 0),
      readError: "outside-session-store",
      sentUserUuids: new Set(),
      recordAssistantUuids: new Set(),
    }, launchedAt, inputs: undefined };
  }

  const rawEvents: RawHistoryItem[] = [];
  const sentUserUuids = new Set<string>();
  const recordAssistantUuids = new Set<string>();
  const askRejections: (AskRejection & { turnId: string })[] = [];
  const usageSources = new Map<string, number>();
  const usageOwnerSources = new Set<string>();
  const parentTurns: ParentTurnSpan[] = [];
  const seenToolUseIds = new Set<string>();
  const seenToolResultIds = new Set<string>();

  const notificationOrdinals = new Map<string, number>();
  const observedAsyncAgentIds = new Set<string>();
  const ownAgentLaunches = new Map<string, string>();
  const unreadSubagents = new Set<string>();
  const usageOnlySubagents = new Set<string>();
  const usagePendingSubagents = new Set<string>();
  const usageReadSubagents = new Set<string>();
  const subagentGaps: SubagentGap[] = [];
  const observedBackgroundTaskIds = new Set<string>();
  const resumeSignalToolNames = new Map<string, string>();
  const editToolNames = new Map<string, string>();
  let runRoot: RunRootState = { shellInTurn: false };
  let droppedTaskNotificationCount = 0;
  const makeNotificationFields = (text: string | TaskNotificationInfo, record?: Record<string, unknown>) => {
    const notification = typeof text === "string" ? parseTaskNotification(text, {
      trustedOrigin: asRecord(record?.origin)?.kind === TASK_NOTIFICATION_ORIGIN_KIND,
    }) : text;
    if (!notification) return null;
    if (!observedAsyncAgentIds.has(notification.agentId) && !observedBackgroundTaskIds.has(notification.agentId)) {
      droppedTaskNotificationCount++;
      return null;
    }
    return nextTaskNotificationFields(notificationOrdinals, notification);
  };
  const collectNotificationTexts = (content: unknown): string[] => {
    if (typeof content === "string") return [content];
    if (!Array.isArray(content)) return [];
    const texts: string[] = [];
    for (const block of content) {
      const b = asRecord(block);
      if (b?.type === "text" && typeof b.text === "string") texts.push(b.text);
    }
    return texts;
  };
  const pushNotifications = (content: unknown, record: Record<string, unknown>, turnOf: () => string, timestamp: number, sourcePriority: number, nextOrder: () => number): void => {
    for (const text of collectNotificationTexts(content)) {
      const fields = makeNotificationFields(text, record);
      if (!fields) continue;
      rawEvents.push({
        body: { kind: "tool_call_finished", turnId: turnOf(), isError: false, ...fields, provenance: { path: "history" } },
        timestamp,
        sourcePriority,
        fileOrder: nextOrder(),
      });
    }
  };
  const firstBlocks = (content: unknown, type: "tool_use" | "tool_result"): { id: string; block: Record<string, any> }[] => {
    const out: { id: string; block: Record<string, any> }[] = [];
    if (!Array.isArray(content)) return out;
    const seen = type === "tool_use" ? seenToolUseIds : seenToolResultIds;
    for (const raw of content) {
      const block = asRecord(raw);
      if (block?.type !== type) continue;
      const id = type === "tool_result" ? block.tool_use_id : typeof block.name === "string" ? block.id : undefined;
      if (typeof id !== "string" || id.length === 0 || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, block });
    }
    return out;
  };
  const observeToolResult = (toolUseId: string, content: unknown, ownLaunch: boolean) => {
    const resumeSignals = toolResultSignals(resumeSignalToolNames.get(toolUseId), content);
    noteObservedResumeSignals(resumeSignals, observedAsyncAgentIds, observedBackgroundTaskIds);
    if (ownLaunch) noteOwnAgentLaunch(ownAgentLaunches, resumeSignals, toolUseId);
    return resumeSignals;
  };
  const observeToolUse = (toolUseId: string, name: string, at: number): void => {
    if (isResumeSignalToolName(name)) resumeSignalToolNames.set(toolUseId, name);
    launchedAt.set(toolUseId, at);
  };

  let turnOrdinal = 0;
  let currentTurnId: string | null = null;
  let lastTurnActivityTimestamp = 0;
  let pendingSilentTurn = true;
  let turnEndedByInterrupt = false;
  const closeTurn = (turnId: string, fallbackTime: number): void => {
    const completedTime = lastTurnActivityTimestamp || fallbackTime;
    rawEvents.push({
      body: { kind: "turn_completed", turnId, ...(turnEndedByInterrupt ? { endedByInterrupt: true as const } : {}), provenance: { path: "history" } },
      timestamp: completedTime,
      sourcePriority: 0,
      fileOrder: parentOrderCounter++,
    });
    turnEndedByInterrupt = false;
    if (parentTurns.length > 0) parentTurns[parentTurns.length - 1].endedAt = completedTime;
  };
  const historyUserMessage = (turnId: string, prompt: NonNullable<ReturnType<typeof extractHumanUserPrompt>>, absorbed: boolean): RawHistoryItem["body"] => ({
    kind: "user_message",
    turnId,
    ...(absorbed ? { absorbedInto: turnId } : {}),
    text: prompt.text,
    ...(prompt.uuid ? { uuid: prompt.uuid } : {}),
    ...(prompt.imageRefs ? { imageRefs: prompt.imageRefs } : {}),
    ...(prompt.remote ? { remote: true } : {}),
    provenance: { path: "history" },
  });
  let openNoticeCard: RawHistoryItem | undefined;
  const openPendingSilentTurn = (at: number): void => {
    if (!pendingSilentTurn) return;
    pendingSilentTurn = false;
    openNoticeCard = undefined;
    turnOrdinal++;
    currentTurnId = "replay-turn-" + turnOrdinal;
    lastTurnActivityTimestamp = at;
    parentTurns.push({ turnId: currentTurnId, startedAt: at, endedAt: at });
    rawEvents.push({
      body: { kind: "turn_started", turnId: currentTurnId, provenance: { path: "history" } },
      timestamp: at,
      sourcePriority: 0,
      fileOrder: parentOrderCounter++,
    });
  };
  let lastParentTimestamp = 0;
  let parentOrderCounter = 0;
  let inlineSidechainSkipped = 0;
  const gapBoundaries: number[] = [];
  let subagentTranscriptsRead = 0;
  const listedSubagentAgentIds = new Set<string>();
  const seenAssistantUsageMessageIds = new Set<string>();
  let lastRootModel: string | null = null;
  let pendingUsage: {
    messageId: string;
    turnId: string;
    usage: AssistantUsage;
    timestamp: number;
  } | null = null;
  const flushPendingUsage = () => {
    if (!pendingUsage) return;
    rawEvents.push({
      body: {
        kind: "assistant_usage",
        turnId: pendingUsage.turnId,
        messageId: pendingUsage.messageId,
        parentToolUseId: null,
        usage: pendingUsage.usage,
        provenance: { path: "history" },
      },
      timestamp: pendingUsage.timestamp,
      sourcePriority: 0,
      fileOrder: parentOrderCounter++,
    });
    pendingUsage = null;
  };

  try {
    const { readFile } = await import("node:fs/promises");
    const parentStamp = await stamp(parentFilePath);
    if (opts.resumeReadSet && parentStamp?.size !== opts.resumeReadSet.parentEndOffset) reusable = false;
    const parentRecords = await recordLinesOf(opts.parentRecords, parentFilePath, opts.resumeReadSet);
    const generation = parentRecords.generation(generationSessionId);
    let earlierTurnOpen = generation.start > 0;
    if (earlierTurnOpen) {
      currentTurnId = EARLIER_GENERATION_TURN_ID;
      pendingSilentTurn = false;
      parentTurns.push({ turnId: EARLIER_GENERATION_TURN_ID, startedAt: Number.NEGATIVE_INFINITY, endedAt: Number.NEGATIVE_INFINITY });
    }
    const acceptParentRecord = createRecordUuidFilter();
    const queuedSources = generation.queuedSources();
    const seenQueuedPrompts = new Set<string>();
    const maybeYieldParent = createParseYielder();

    for (let parentLineIndex = generation.start; parentLineIndex < parentRecords.count; parentLineIndex++) {
      const value = parentRecords.value(parentLineIndex);
      if (value === undefined) continue;
      const pendingYield = maybeYieldParent();
      if (pendingYield) await pendingYield;
      const obj = recordLineOutcome(value, opts?.resumeReadSet !== undefined && !parentRecords.endsAtBoundary && parentLineIndex === parentRecords.count - 1);
      if (obj === "partial") {
        boundaryPartialExcludedCount++;
        continue;
      }
      if (obj === "malformed") {
        malformedLineCount++;
        continue;
      }

      if (!acceptParentRecord(obj)) continue;

      if (typeof obj.version === "string" && obj.version.length > 0) {
        claudeCodeVersion = obj.version;
      }
      if (!cwd && typeof obj.cwd === "string" && obj.cwd.length > 0) {
        cwd = obj.cwd;
      }

      if (obj.isSidechain === true) {
        inlineSidechainSkipped++;
        continue;
      }
      if (!usageOnly) runRoot = advanceRunRoot(runRoot, obj);

      const ownTime = parsedTimestamp(obj.timestamp);
      const recordTime = ownTime ?? lastParentTimestamp;
      lastParentTimestamp = recordTime;
      if (earlierTurnOpen && ownTime !== undefined) {
        earlierTurnOpen = false;
        lastTurnActivityTimestamp = recordTime;
        rawEvents.push({
          body: { kind: "turn_started", turnId: EARLIER_GENERATION_TURN_ID, provenance: { path: "history" } },
          timestamp: recordTime,
          sourcePriority: 0,
          fileOrder: parentOrderCounter++,
        });
      }
      const sourceSession = asRecord(obj.forkedFrom)?.sessionId;
      const copiedFrom = typeof sourceSession === "string" && COPIED_SESSION_ID_RE.test(sourceSession) ? sourceSession : undefined;
      if (copiedFrom !== undefined) {
        usageSources.set(copiedFrom, Math.max(usageSources.get(copiedFrom) ?? 0, recordTime));
      }

      if (boundaryOwnerId !== undefined && isHandoffGenerationBoundary(obj, boundaryOwnerId)) {
        if (!generationEnvelopeSeen) {
          generationEnvelopeSeen = true;
          for (const item of rawEvents) {
            const at = compactBoundaryTime(item.body, item.timestamp);
            if (at !== undefined && (generationBoundaryAt === undefined || at > generationBoundaryAt)) generationBoundaryAt = at;
            if (generationSessionId !== undefined && PRIOR_GENERATION_KINDS.has(item.body.kind)) {
              item.body = { ...item.body, priorGeneration: true as const } as typeof item.body;
            }
          }
        }
        if (generationSessionId !== undefined) {
          generationStartAt = recordTime;
          sentUserUuids.clear();
          recordAssistantUuids.clear();
          lastRootModel = null;
          malformedLineCount = 0;
          inlineSidechainSkipped = 0;
          droppedTaskNotificationCount = 0;
        }
      }
      const sentUuid = sentUserUuidOf(obj);
      if (sentUuid !== undefined) sentUserUuids.add(sentUuid);
      if (obj.type === "assistant" && typeof obj.uuid === "string" && obj.uuid.length > 0) recordAssistantUuids.add(obj.uuid);

      const message = asRecord(obj.message);
      const content = message?.content;
      turnEndedByInterrupt = endsByInterruptAfter(turnEndedByInterrupt, obj, currentTurnId !== null);
      const assistantMessageId =
        obj.type === "assistant" ? assistantMessageIdOf(message) : null;
      if (pendingUsage && pendingUsage.messageId !== assistantMessageId) {
        flushPendingUsage();
      }

      const localOutput = localCommandOutput(obj);
      if (localOutput !== undefined) {
        const item: RawHistoryItem = {
          body: { kind: "local_command_output", text: localOutput,
            ...(typeof obj.uuid === "string" ? { uuid: obj.uuid } : {}), provenance: { path: "history" } },
          timestamp: recordTime, sourcePriority: 0, fileOrder: parentOrderCounter++,
        };
        rawEvents.push(item);
        continue;
      }

      if (obj.type === "user" || extractQueuedPromptRecord(obj) !== null) {
        if (isGapBoundaryText(joinTextBlocks(content))) {
          gapBoundaries.push(recordTime);
        }
        const prompt = extractHumanUserPrompt(obj, queuedSources, seenQueuedPrompts);
        const { closesTurn, startsTurn, absorbed, askFeedback, insertedText, laisoraWake, handoffNotice } = userRecordTurn(obj, prompt, currentTurnId !== null);
        if (openNoticeCard !== undefined && obj.type === "user" && isInterruptMarker(content)) {
          (openNoticeCard.body as Extract<NormalizedEventBody, { kind: "local_command_output" }>).handoffNoticeStopped = true;
        }
        if (closesTurn && currentTurnId !== null) {
          closeTurn(currentTurnId, recordTime);
          currentTurnId = null;
          pendingSilentTurn = true;
          openNoticeCard = undefined;
        }
        if (askFeedback !== null && currentTurnId !== null) {
          const texts = historyTurnTexts(rawEvents, currentTurnId).map((item) => (item.body as { text: string }).text);
          askRejections.push({ turnId: currentTurnId, upTo: texts.length, titles: feedbackRejectedTitles(texts.join("\n\n"), askFeedback) });
        }
        if (absorbed && prompt !== null && currentTurnId !== null) {
          rawEvents.push({
            body: historyUserMessage(currentTurnId, prompt, true),
            timestamp: recordTime, sourcePriority: 0, fileOrder: parentOrderCounter++,
          });
          lastTurnActivityTimestamp = recordTime;
        }
        if (startsTurn) {
          pendingSilentTurn = false;
          if (currentTurnId !== null) closeTurn(currentTurnId, recordTime);

          turnOrdinal++;
          currentTurnId = `replay-turn-${turnOrdinal}`;
          lastTurnActivityTimestamp = recordTime;
          parentTurns.push({
            turnId: currentTurnId,
            startedAt: recordTime,
            endedAt: recordTime,
          });

          rawEvents.push({
            body: {
              kind: "turn_started",
              turnId: currentTurnId,
              ...(insertedText !== null ? { cliInserted: true as const } : {}),
              ...(insertedText !== null && (handoffNotice !== undefined || laisoraWake || isLaisoraInputText(insertedText)) ? { laisoraInput: true as const } : {}),
              ...(laisoraWake ? { laisoraWake: true as const } : {}),
              provenance: { path: "history" },
            },
            timestamp: recordTime,
            sourcePriority: 0,
            fileOrder: parentOrderCounter++,
          });
          openNoticeCard = undefined;
          if (handoffNotice !== undefined) {
            openNoticeCard = {
              body: { kind: "local_command_output", text: handoffNoticeCardText(handoffNotice), handoffNotice,
                ...(typeof obj.uuid === "string" ? { uuid: obj.uuid } : {}), provenance: { path: "history" } },
              timestamp: recordTime, sourcePriority: 0, fileOrder: parentOrderCounter++,
            };
            rawEvents.push(openNoticeCard);
          }

          if (prompt !== null) {
            rawEvents.push({
              body: historyUserMessage(currentTurnId, prompt, false),
              timestamp: recordTime,
              sourcePriority: 0,
              fileOrder: parentOrderCounter++,
            });
          }
        }

        for (const { id: toolUseId, block: toolResult } of firstBlocks(content, "tool_result")) {
          openPendingSilentTurn(recordTime);
          lastTurnActivityTimestamp = recordTime;
          const resumeSignals = observeToolResult(toolUseId, toolResult.content, copiedFrom === undefined);
          if (usageOnly) continue;
          const editToolName = editToolNames.get(toolUseId);
          const fileEdit = editToolName !== undefined && toolResult.is_error !== true
            ? countFileEdit(editToolName, singleToolUseResult(content, obj.toolUseResult), runRoot.root ?? cwd)
            : undefined;
          rawEvents.push(historyToolFinishedItem(currentTurnId ?? "replay-turn-1", toolUseId, toolResult, resumeSignals, fileEdit, recordTime, 0, parentOrderCounter++));
        }

        pushNotifications(content, obj, () => currentTurnId ?? "replay-turn-1", recordTime, 0, () => parentOrderCounter++);
      } else if (obj.type === "assistant") {
        openPendingSilentTurn(recordTime);
        const { text, narration } = assistantRecordText(content, obj.narration_block_indexes);
        const refusalStop = parseRefusalStop(message);
        const refusalIsErrorProse = isRefusalErrorProse(obj, message);
        const turnId = currentTurnId ?? "replay-turn-1";
        const accountError = accountErrorEvent(obj, turnId);
        const messageId = assistantMessageIdOf(message);
        if (messageId && !seenAssistantUsageMessageIds.has(messageId)) {
          if (typeof message?.usage === "object" && message.usage !== null) {
            seenAssistantUsageMessageIds.add(messageId);
            pendingUsage = {
              messageId,
              turnId,
              usage: assistantUsageFromRaw(message.usage, true),
              timestamp: recordTime,
            };
          }
        } else if (pendingUsage && pendingUsage.messageId === messageId) {
          pendingUsage.timestamp = recordTime;
        }
        const model = recordedModelOf(message) ?? null;
        if (model !== null && model !== lastRootModel) {
          lastRootModel = model;
          rawEvents.push({
            body: {
              kind: "model_observed",
              turnId,
              model,
              provenance: { path: "history" },
            },
            timestamp: recordTime,
            sourcePriority: 0,
            fileOrder: parentOrderCounter++,
          });
        }
        if (refusalStop !== null) {
          rawEvents.push({
            body: {
              kind: "error",
              message: formatRefusalMessage({
                content: refusalIsErrorProse && text ? text : null,
                explanation: refusalStop.explanation,
                category: refusalStop.category,
              }),
              fatal: false,
              provenance: { path: "history" },
            },
            timestamp: recordTime,
            sourcePriority: 0,
            fileOrder: parentOrderCounter++,
          });
        }
        if (accountError !== undefined) {
          rawEvents.push({
            body: { ...accountError, provenance: { path: "history" } },
            timestamp: recordTime,
            sourcePriority: 0,
            fileOrder: parentOrderCounter++,
          });
        }
        if (text && !refusalIsErrorProse && accountError === undefined && !isCliUnansweredPlaceholder(obj)) {
          lastTurnActivityTimestamp = recordTime;
          rawEvents.push({
            body: {
              kind: "assistant_text_delta",
              turnId,
              text,
              ...(narration ? { recordUuid: typeof obj.uuid === "string" && obj.uuid.length > 0 ? obj.uuid : null } : {}),
              provenance: { path: "history" },
            },
            timestamp: recordTime,
            sourcePriority: 0,
            fileOrder: parentOrderCounter++,
          });
          if (typeof obj.uuid === "string" && obj.uuid.length > 0) {
            rawEvents.push({
              body: {
                kind: "assistant_message_uuid",
                turnId,
                uuid: obj.uuid,
                provenance: { path: "history" },
              },
              timestamp: recordTime,
              sourcePriority: 0,
              fileOrder: parentOrderCounter++,
            });
          }
        }

        for (const { id: toolUseId, block: toolUse } of firstBlocks(content, "tool_use")) {
          observeToolUse(toolUseId, toolUse.name, recordTime);
          if (isFileWritingTool(toolUse.name)) editToolNames.set(toolUseId, toolUse.name);
          lastTurnActivityTimestamp = recordTime;
          if (usageOnly && copiedFrom === undefined) continue;
          const stage0 = extractStage0ToolFields(toolUse.name, asRecord(toolUse.input) ?? undefined, toolUseId, recordCwd(obj, cwd));
          if (stage0.delegation !== undefined && copiedFrom !== undefined) usageOwnerSources.add(copiedFrom);
          if (usageOnly) continue;
          rawEvents.push(historyToolStartedItem(toolUse, toolUseId, turnId, null, messageId, stage0, recordTime, 0, parentOrderCounter++));
        }
      } else if (isCompactBoundaryRecord(obj)) {
        const compactMeta = asRecord(obj.compactMetadata);
        const preTokens = compactMeta?.preTokens;
        const item: RawHistoryItem = {
          body: {
            kind: "compact_boundary",
            trigger: compactMeta?.trigger === "auto" ? "auto" : "manual",
            ...(typeof preTokens === "number" && Number.isFinite(preTokens) ? { preTokens } : {}),
            provenance: { path: "history" },
          },
          timestamp: recordTime,
          sourcePriority: 0,
          fileOrder: parentOrderCounter++,
        };
        rawEvents.push(item);
      } else if (obj.type === "system") {
        const retry = apiRetryEvent(obj, currentTurnId);
        if (retry) {
          openPendingSilentTurn(recordTime);
          lastTurnActivityTimestamp = recordTime;
          rawEvents.push({ body: { ...retry, turnId: currentTurnId, provenance: { path: "history" } },
            timestamp: recordTime, sourcePriority: 0, fileOrder: parentOrderCounter++ });
        }
        if (obj.subtype === "task_notification" && typeof obj.task_id === "string" && obj.task_id) {
          const tokens = asRecord(obj.usage)?.total_tokens;
          const fields = makeNotificationFields({ agentId: obj.task_id,
            ...(typeof obj.tool_use_id === "string" && obj.tool_use_id ? { toolUseId: obj.tool_use_id } : {}),
            ...(typeof obj.status === "string" && obj.status ? { status: obj.status } : {}),
            ...(isNonNegativeSafeInteger(tokens) ? { tokens } : {}),
            ...taskNotificationDisplayFields(obj.summary, obj.result) });
          if (fields) rawEvents.push({ body: { kind: "tool_call_finished", turnId: currentTurnId ?? "replay-turn-1",
            isError: false, ...fields, provenance: { path: "history" } },
            timestamp: recordTime, sourcePriority: 0, fileOrder: parentOrderCounter++ });
        }
        const notice = parseRefusalNotice(obj);
        if (notice) {
          const fallback = refusalFallbackEvent(notice, currentTurnId);
          if (fallback?.scope === "session") lastRootModel = fallback.fallbackModel;
          if (fallback) rawEvents.push({
            body: { ...fallback, provenance: { path: "history" } },
            timestamp: recordTime, sourcePriority: 0, fileOrder: parentOrderCounter++,
          });
          if (!fallback) rawEvents.push({
            body: {
              kind: "error",
              message: formatRefusalMessage(notice),
              fatal: false,
              provenance: { path: "history" },
            },
            timestamp: recordTime,
            sourcePriority: 0,
            fileOrder: parentOrderCounter++,
          });
        }
      } else if (obj.type === "attachment") {
        const prompt = asRecord(obj.attachment)?.prompt;
        if (typeof prompt === "string") {
          for (const text of collectNotificationTexts(prompt)) {
            const fields = makeNotificationFields(text, obj);
            if (!fields) continue;
            rawEvents.push({
              body: {
                kind: "tool_call_finished",
                turnId: currentTurnId ?? "replay-turn-1",
                isError: false,
                ...fields,
                provenance: { path: "history" },
              },
              timestamp: recordTime,
              sourcePriority: 0,
              fileOrder: parentOrderCounter++,
            });
          }
        }
      }
    }

    flushPendingUsage();
    applyHistoryAskRejections(rawEvents, askRejections);

    if (currentTurnId !== null) closeTurn(currentTurnId, lastParentTimestamp || 0);

    const subagentsDir = opts?.subagentsDir ?? subagentDirOf(parentFilePath) ?? `${parentFilePath}/${SUBAGENTS_DIR_NAME}`;

    if (allowed(subagentsDir)) {
      let entries: string[] = [];
      const capturedSubagents = opts?.resumeReadSet?.subagents;
      const capturedByName = new Map<string, { path: string; size: number }>();
      if (capturedSubagents) {
        for (const captured of capturedSubagents) {
          const name = captured.path.split(/[\\/]/).pop() ?? "";
          const agentId = agentIdOfTranscriptName(name);
          if (agentId === undefined) continue;
          capturedByName.set(name, captured);
          entries.push(name, subagentMetaName(agentId));
        }
        const listing = await dirListing(subagentsDir).catch(() => undefined);
        if (listing === undefined) reusable = false;
        else {
          inputs.dirs.set(subagentsDir, listing);
          const listed = (listing ?? []).filter((name) => agentIdOfTranscriptName(name) !== undefined);
          if (listed.length !== capturedByName.size || listed.some((name) => !capturedByName.has(name))) reusable = false;
        }
      } else {
        const read = await recordDirListing(inputs, subagentsDir);
        if (read.readError !== undefined) subagentsReadError = read.readError;
        entries = read.listing ?? [];
      }

      if (entries.length > 0) {
        const metaMap = new Map<string, string>();
        const forkLaunches = new Map<string, ForkLaunch>();
        for (const metaName of entries) {
          const agentId = agentIdOfMetaName(metaName);
          if (agentId === undefined) continue;
          const { meta, toolUseId } = await readStampedSubagentMeta(`${subagentsDir}/${metaName}`, stamp, readFile);
          if (toolUseId !== undefined) metaMap.set(agentId, toolUseId);
          const forkLaunch = forkLaunchOf(meta);
          if (forkLaunch !== undefined) forkLaunches.set(agentId, forkLaunch);
        }

        const agentJsonlFiles = entries
          .filter((name) => agentIdOfTranscriptName(name) !== undefined)
          .sort();

        let childFileIndex = 0;
        const markSubagentUnread = (agentId: string, parentToolUseId: string | null): void => {
          coverage.details = "prefix-truncated";
          unreadSubagents.add(agentId);
          if (parentToolUseId !== null) subagentGaps.push({ toolUseId: parentToolUseId, cause: "unread" });
        };
        for (const jsonlName of agentJsonlFiles) {
          childFileIndex++;
          const agentId = agentIdOfTranscriptName(jsonlName)!;
          listedSubagentAgentIds.add(agentId);
          const childFilePath = `${subagentsDir}/${jsonlName}`;
          const captured = capturedByName.get(jsonlName);
          const effectiveChildPath = captured?.path ?? childFilePath;
          const parentToolUseId = metaMap.get(agentId) ?? null;
          const fork = parentToolUseId === null ? undefined : forkLaunches.get(agentId);

          const childStamp = await stamp(childFilePath);
          let fileSize: number;
          if (captured) {
            fileSize = captured.size;
            if (captured.path !== childFilePath || childStamp?.size !== captured.size) reusable = false;
          } else if (childStamp) {
            fileSize = childStamp.size;
          } else {
            markSubagentUnread(agentId, parentToolUseId);
            continue;
          }

          if (fileSize > MAX_SUBAGENT_TRANSCRIPT_BYTES || !allowed(effectiveChildPath)) {
            coverage.details = "prefix-truncated";
            const outcome: LargeChildUsageOutcome = { usageRead: false, malformedLineCount: 0 };
            if (parentToolUseId !== null && allowed(effectiveChildPath) && opts.largeChildUsage === "defer") {
              deferredChildUsage.push({ transcriptFile: parentFilePath, childPath: effectiveChildPath, byteLength: fileSize, parentToolUseId, ...(fork === undefined ? {} : { fork }) });
              const held = previousUsageScans?.get(effectiveChildPath);
              if (held !== undefined) nextUsageScans.set(effectiveChildPath, held);
              usagePendingSubagents.add(agentId);
              continue;
            } else if (parentToolUseId !== null && allowed(effectiveChildPath) && opts.largeChildUsage === "read") {
              try {
                const { scan, records, malformedLineCount: scanned } = await scanChildUsage(effectiveChildPath, fileSize, previousUsageScans?.get(effectiveChildPath));
                nextUsageScans.set(effectiveChildPath, scan);
                const usage = childUsageEvents(records, parentToolUseId, fork, recordTime => findTurnIdForTimestamp(parentTurns, recordTime), childFileIndex);
                const malformed = scanned + (usage.launchMissing ? 1 : 0);
                malformedLineCount += malformed;
                rawEvents.push(...usage.events);
                Object.assign(outcome, { usageRead: true, malformedLineCount: malformed });
              } catch {
                reusable = false;
              }
            }
            (outcome.usageRead ? usageOnlySubagents : unreadSubagents).add(agentId);
            const cause = largeChildGap(outcome);
            if (cause !== undefined && parentToolUseId !== null) subagentGaps.push({ toolUseId: parentToolUseId, cause });
            continue;
          }

          let childText: string;
          try {
            childText = captured
              ? await readUtf8Prefix(effectiveChildPath, captured.size)
              : await readFile(childFilePath, "utf8");
            subagentTranscriptsRead++;
            if (parentToolUseId !== null) usageReadSubagents.add(agentId);
          } catch {
            reusable = false;
            markSubagentUnread(agentId, parentToolUseId);
            continue;
          }

          let childLastTimestamp = 0;
          let childOrderCounter = 0;
          const acceptChildRecord = createRecordUuidFilter();
          const childLines = childText.split("\n");
          const childEndsAtBoundary = childText.endsWith("\n");
          const maybeYieldChild = createParseYielder();
          const copies = forkCopiedLineCount(childLines, fork);
          if (copies.launchMissing) {
            malformedLineCount++;
            subagentGaps.push({ toolUseId: parentToolUseId!, cause: "malformed" });
          }

          for (let childLineIndex = copies.copied; childLineIndex < childLines.length; childLineIndex++) {
            const value = lineValue(childLines[childLineIndex]);
            if (value === undefined) continue;
            const pendingYield = maybeYieldChild();
            if (pendingYield) await pendingYield;
            if (value === NOT_OBJECT_LINE) {
              malformedLineCount++;
              if (parentToolUseId !== null) subagentGaps.push({ toolUseId: parentToolUseId, cause: "malformed" });
              continue;
            }
            if (value === UNPARSEABLE_LINE) {
              if (captured && !childEndsAtBoundary && childLineIndex === childLines.length - 1) {
                boundaryPartialExcludedCount++;
                continue;
              }
              malformedLineCount++;
              const trailingPartial = !childEndsAtBoundary && childLineIndex === childLines.length - 1;
              if (parentToolUseId !== null && !trailingPartial) subagentGaps.push({ toolUseId: parentToolUseId, cause: "malformed" });
              continue;
            }
            const obj = withoutForkLaunchAnswer(value, fork);

            if (!acceptChildRecord(obj)) continue;

            const recordTime = parsedTimestamp(obj.timestamp) ?? childLastTimestamp;
            childLastTimestamp = recordTime;

            let recordTurnId: string | undefined;
            const turnOf = (): string => recordTurnId ??= findTurnIdForTimestamp(parentTurns, recordTime);
            const message = asRecord(obj.message);
            const content = message?.content;

            const usageEvent = parentToolUseId === null ? undefined : childUsageEvent(obj, parentToolUseId, recordTime, turnOf, childFileIndex, childOrderCounter);
            if (usageEvent) {
              rawEvents.push(usageEvent);
              childOrderCounter++;
            }

            const nextChildOrder = (): number => childOrderCounter++;
            if (obj.type === "user") {
              for (const { id: toolUseId, block: toolResult } of firstBlocks(content, "tool_result")) {
                const resumeSignals = observeToolResult(toolUseId, toolResult.content, true);
                if (usageOnly) continue;
                rawEvents.push(historyToolFinishedItem(turnOf(), toolUseId, toolResult, resumeSignals, undefined, recordTime, childFileIndex, nextChildOrder()));
              }
              pushNotifications(content, obj, turnOf, recordTime, childFileIndex, nextChildOrder);
            } else if (obj.type === "assistant") {
              for (const { id: toolUseId, block: toolUse } of firstBlocks(content, "tool_use")) {
                observeToolUse(toolUseId, toolUse.name, recordTime);
                if (usageOnly) continue;
                const stage0 = extractStage0ToolFields(toolUse.name, asRecord(toolUse.input) ?? undefined, toolUseId, recordCwd(obj, cwd));
                rawEvents.push(historyToolStartedItem(toolUse, toolUseId, turnOf(), parentToolUseId, null, stage0, recordTime, childFileIndex, nextChildOrder()));
              }
            } else if (obj.type === "attachment") {
              const prompt = asRecord(obj.attachment)?.prompt;
              if (typeof prompt === "string") pushNotifications(prompt, obj, turnOf, recordTime, childFileIndex, nextChildOrder);
            }
          }
        }
      }
    }
  } catch (error) {
    readError = String(error);
  }
  storeUsageScans(opts.usageScanOwner, parentFilePath, nextUsageScans);
  usageScanFiles.add(parentFilePath);

  const copiedBeforeGeneration = generationBoundaryAt !== undefined && [...usageSources.values()].every((through) => through < generationBoundaryAt!);
  const rosterSources: RosterSource[] = [];
  const usageAncestors = [...opts?.usageAncestors ?? [], parentFilePath];
  for (const [sessionId, through] of copiedBeforeGeneration ? [] : usageSources) {
    const sourcePath = parentFilePath.replace(/[^\\/]+$/, `${sessionId}.jsonl`);
    if (usageAncestors.includes(sourcePath) || !allowed(sourcePath)) continue;
    const source = await readUsageSource(sourcePath, isAllowedPath, usageAncestors, opts, usageScanFiles);
    if (source.inputs === undefined) reusable = false;
    else mergeReadInputs(inputs, source.inputs);
    rosterSources.push({ sessionId, through }, ...source.rosterSources.map(s => ({ ...s, through: Math.min(through, s.through) })));
    const { unreadError, deeperError } = source;
    const childGap = unreadError === undefined ? copiedChildGap(source.gaps, seenToolUseIds, through) : undefined;
    const sourceError = unreadError ?? deeperError ?? childGap;
    if (sourceError !== undefined && usageOwnerSources.has(sessionId)) {
      ancestorUsageReadError ??= sourceError;
      const gapThrough = ancestorGapThrough(through,
        deeperError === undefined || unreadError !== undefined || childGap !== undefined ? undefined : source.ancestorUsageReadThrough);
      ancestorUsageReadThrough = Math.max(ancestorUsageReadThrough ?? gapThrough, gapThrough);
    }
    for (const event of source.childUsage) {
      if (!seenToolUseIds.has(event.body.parentToolUseId) || event.timestamp > through) continue;
      rawEvents.push({ body: { ...event.body }, timestamp: event.timestamp, sourcePriority: 0, fileOrder: parentOrderCounter++ });
    }
    for (const item of source.deferredChildUsage) {
      if (!seenToolUseIds.has(item.parentToolUseId)) continue;
      const direct = item.through === undefined;
      const counted = usageOwnerSources.has(sessionId)
        && (direct ? item.launchedAt !== undefined && item.launchedAt <= through : item.gapThrough !== undefined);
      const { launchedAt: _launchedAt, gapThrough: _gapThrough, ...rest } = item;
      deferredChildUsage.push({ ...rest, through: Math.min(through, item.through ?? through),
        ...(counted ? { gapThrough: ancestorGapThrough(through, direct ? undefined : item.gapThrough) } : {}) });
    }
  }
  if (!usageOnly) retainUsageScans(opts.usageScanOwner, usageScanFiles);
  const markedBoundaryAt = generationSessionId === undefined ? undefined : generationBoundaryAt;
  if (!usageOnly) {
    for (const [index, item] of deferredChildUsage.entries()) {
      if (item.through === undefined) continue;
      const { gapThrough, ...rest } = item;
      deferredChildUsage[index] = gapThrough === undefined ? rest
        : { ...rest, ancestorGap: { reachesGeneration: ancestorGapReachesGeneration(markedBoundaryAt, gapThrough) } };
    }
  }

  rawEvents.sort((a, b) => {
    if (a.timestamp !== b.timestamp) {
      return a.timestamp - b.timestamp;
    }
    if (a.sourcePriority !== b.sourcePriority) {
      return a.sourcePriority - b.sourcePriority;
    }
    return a.fileOrder - b.fileOrder;
  });

  const events: HistoryEvent[] = rawEvents.map((item) => {
    const ev: HistoryEvent = {
      body: item.body,
      timestamp: item.timestamp,
    };
    if (item.hostArtifacts && item.hostArtifacts.length > 0) {
      ev.hostArtifacts = item.hostArtifacts;
    }
    return ev;
  });

  if (malformedLineCount > 0 || readError || subagentsReadError) {
    coverage.summary = "prefix-truncated";
    coverage.details = "prefix-truncated";
  }
  if (readError) coverage.historyReadError = readError;
  if (malformedLineCount > 0) coverage.historyMalformedLineCount = malformedLineCount;
  if (subagentsReadError) coverage.hierarchyIncomplete = true;
  if (ancestorUsageReadError !== undefined) {
    coverage.ancestorUsageReadError = ancestorUsageReadError;
    if (ancestorGapReachesGeneration(markedBoundaryAt, ancestorUsageReadThrough)) coverage.ancestorUsageReachesGeneration = true;
  }

  gapBoundaries.sort((a, b) => a - b);
  let boundaryCursor = 0;
  for (const ev of events) {
    const attached: number[] = [];
    while (boundaryCursor < gapBoundaries.length && gapBoundaries[boundaryCursor] <= ev.timestamp) {
      attached.push(gapBoundaries[boundaryCursor++]);
    }
    if (attached.length > 0) ev.gapBoundaries = attached;
  }

  if (inlineSidechainSkipped > 0 && subagentTranscriptsRead === 0) {
    coverage.details = "prefix-truncated";
    unreadSubagents.add(INLINE_SIDECHAIN_UNREAD_ID);
  }

  const missingAnnouncedTranscripts = [...ownAgentLaunches].filter(([id]) => !listedSubagentAgentIds.has(id));
  for (const [agentId, toolUseId] of missingAnnouncedTranscripts) {
    unreadSubagents.add(agentId);
    subagentGaps.push({ toolUseId, cause: "unlisted" });
  }

  if (readError !== undefined || subagentsReadError !== undefined || boundaryPartialExcludedCount > 0) reusable = false;
  return { history: {
    events,
    rosterSources,
    coverage,
    claudeCodeVersion,
    ...(generationStartAt !== undefined ? { generationStartAt } : {}),
    sentUserUuids,
    recordAssistantUuids,
    malformedLineCount,
    droppedTaskNotificationCount,
    ...boundaryPartialField(opts?.resumeReadSet, boundaryPartialExcludedCount),
    readError,
    subagentsReadError,
    ...(subagentGaps.length > 0 ? { subagentGaps } : {}),
    ...(unreadSubagents.size > 0 ? { unreadSubagentIds: [...unreadSubagents] } : {}),
    ...(usageOnlySubagents.size > 0 ? { usageOnlySubagentIds: [...usageOnlySubagents] } : {}),
    ...(usagePendingSubagents.size > 0 ? { usagePendingSubagentIds: [...usagePendingSubagents] } : {}),
    ...(usageReadSubagents.size > 0 ? { usageReadSubagentIds: [...usageReadSubagents] } : {}),
    ...(deferredChildUsage.length > 0 ? { deferredChildUsage } : {}),
    ancestorUsageReadThrough,
  }, launchedAt, inputs: reusable ? inputs : undefined };
}

interface SubagentGap {
  toolUseId: string;
  cause: "unread" | "unlisted" | "malformed";
}

interface UsageSource {
  rosterSources: RosterSource[];
  unreadError?: string;
  deeperError?: string;
  ancestorUsageReadThrough?: number;
  gaps: Array<SubagentGap & { launchedAt?: number }>;
  childUsage: Array<{ body: Extract<HistoryEvent["body"], { kind: "assistant_usage" }> & { parentToolUseId: string }; timestamp: number }>;
  deferredChildUsage: DeferredChildUsage[];
  inputs?: ReadInputs;
}

function recordFileSessionId(filePath: string): string | undefined {
  return /([^\\/]+)\.jsonl$/i.exec(filePath)?.[1];
}

function usageSourceOf(read: HistoryReadOutcome): UsageSource {
  const { history, launchedAt, inputs } = read;
  const childUsage: UsageSource["childUsage"] = [];
  for (const event of history.events) {
    if (event.body.kind === "assistant_usage" && event.body.parentToolUseId !== null) {
      childUsage.push({ body: event.body as UsageSource["childUsage"][number]["body"], timestamp: event.timestamp });
    }
  }
  return {
    rosterSources: history.rosterSources ?? [],
    unreadError: history.readError ?? history.subagentsReadError,
    deeperError: history.coverage.ancestorUsageReadError,
    ancestorUsageReadThrough: history.ancestorUsageReadThrough,
    gaps: (history.subagentGaps ?? []).map((gap) => ({ ...gap, launchedAt: launchedAt.get(gap.toolUseId) })),
    childUsage,
    deferredChildUsage: (history.deferredChildUsage ?? []).map(item => {
      const at = item.through === undefined ? launchedAt.get(item.parentToolUseId) : undefined;
      return at === undefined ? item : { ...item, launchedAt: at };
    }),
    ...(inputs !== undefined ? { inputs } : {}),
  };
}

async function readUsageSource(
  sourcePath: string,
  isAllowedPath: (p: string) => boolean,
  usageAncestors: readonly string[],
  { usageScanOwner, largeChildUsage }: SessionHistoryOptions,
  usageScanFiles: Set<string>
): Promise<UsageSource> {
  return usageSourceOf(await readHistory(sourcePath, isAllowedPath, { usageAncestors, ...(usageScanOwner === undefined ? {} : { usageScanOwner }),
    ...(largeChildUsage === undefined ? {} : { largeChildUsage }) }, true, usageScanFiles));
}

function toolResultSignals(toolName: string | undefined, content: unknown): ReturnType<typeof extractResumeSignals> {
  if (toolName === undefined) return undefined;
  return extractResumeSignals(toolName, toolResultText(content));
}

function noteOwnAgentLaunch(launches: Map<string, string>, signals: { asyncLaunchedAgentId?: string; resumedAgentId?: string } | undefined, toolUseId: string): void {
  if (signals?.asyncLaunchedAgentId) launches.set(signals.asyncLaunchedAgentId, toolUseId);
  if (signals?.resumedAgentId) launches.set(signals.resumedAgentId, toolUseId);
}

function copiedChildGap(gaps: UsageSource["gaps"], copiedToolUseIds: ReadonlySet<string>, through: number): string | undefined {
  const counts = new Map<SubagentGap["cause"], Set<string>>();
  for (const gap of gaps) {
    const at = gap.launchedAt;
    if (!copiedToolUseIds.has(gap.toolUseId) || at === undefined || at > through) continue;
    counts.set(gap.cause, (counts.get(gap.cause) ?? new Set<string>()).add(gap.toolUseId));
  }
  return childGapMessage(counts);
}

interface UserRecordTurn {
  readonly closesTurn: boolean;
  readonly startsTurn: boolean;
  readonly absorbed: boolean;
  readonly askFeedback: string | null;
  readonly insertedText: string | null;
  readonly laisoraWake: boolean;
  readonly handoffNotice?: HandoffNoticeFacts;
}

function userRecordTurn(obj: Record<string, unknown>, prompt: ReturnType<typeof extractHumanUserPrompt>, turnOpen: boolean): UserRecordTurn {
  if (prompt !== null) {
    const absorbed = turnOpen && extractQueuedPromptRecord(obj) !== null;
    return { closesTurn: false, startsTurn: !absorbed, absorbed, askFeedback: null, insertedText: null, laisoraWake: false };
  }
  const joinedText = joinTextBlocks(asRecord(obj.message)?.content);
  const cliInsertedText = obj.type === "user" ? extractCliInsertedUserText(obj) : null;
  const agentWake = obj.type === "user" && AGENT_WAKE_ORIGIN_KINDS.has(String(asRecord(obj.origin)?.kind));
  const laisoraWake = isLaisoraWakeRecord(obj);
  const handoffNotice = recordHandoffNotice(obj);
  const closesTurn = turnOpen && handoffNotice === undefined && (STEER_TAG_RE.test(joinedText) || agentWake);
  const askFeedback = turnOpen && !closesTurn && cliInsertedText?.includes(ASK_QUALITY_DENIAL_HEAD) ? cliInsertedText : null;
  const insertedText = askFeedback === null ? cliInsertedText ?? (handoffNotice !== undefined || laisoraWake ? joinedText : null) : null;
  return { closesTurn, startsTurn: insertedText !== null, absorbed: false, askFeedback, insertedText, laisoraWake, handoffNotice };
}

function laisoraSentRecord(obj: Record<string, unknown>, timestamp: number): { input?: LaisoraInput; message?: ConversationMessage } | undefined {
  const inserted = obj.type === "user" ? extractCliInsertedUserText(obj) : null;
  const input = inserted === null ? undefined : laisoraInputOf(inserted);
  const notice = input === undefined ? recordHandoffNotice(obj) : undefined;
  if (input === undefined && notice === undefined) return undefined;
  const text = input === undefined ? handoffNoticeCardText(notice!) : input.kind === "resume" ? autoResumeLine("fired") : laisoraInputLine(input);
  const uuid = typeof obj.uuid === "string" ? obj.uuid : "";
  return { input, ...(text !== undefined && uuid.length > 0 ? { message: { uuid, role: "system" as const, text, timestamp } } : {}) };
}

export interface ConversationMessageParser {
  push(lines: readonly string[], options?: { lastLineMayBePartial?: boolean }): Promise<void>;
  result(): ReturnType<ConversationRecordParser["result"]>;
}

interface ConversationRecordParser {
  pushRecords(records: RecordLines, options?: { lastLineMayBePartial?: boolean; wholeRecord?: boolean }): Promise<void>;
  result(): {
    messages: ConversationMessage[];
    malformedLineCount: number;
    droppedWithoutUuidCount: number;
    boundaryPartialExcludedCount: number;
    handoffEnvelope?: HandoffEnvelopeV2;
    continuedWorkSummary?: true;
    lastTimestamp: number;
  };
}

interface WakeTrack { readonly uuid: string; readonly timestamp: number; readonly calls: ReadonlyMap<string, string>; readonly line?: WakeLine }

function wakeTrackStep(open: WakeTrack | undefined, obj: Record<string, unknown>, timestamp: number): { open: WakeTrack | undefined; step: "wake" | "hide" | "pass" | "end"; ended?: WakeTrack } {
  if (isLaisoraWakeRecord(obj)) return { open: { uuid: typeof obj.uuid === "string" ? obj.uuid : "", timestamp, calls: new Map() }, step: "wake", ended: open };
  if (open === undefined) return { open, step: "pass" };
  if (extractQueuedPromptRecord(obj) !== null) return { open: undefined, step: "end", ended: open };
  const content = asRecord(obj.message)?.content;
  if (obj.type === "assistant") {
    const calls = new Map(open.calls);
    for (const block of Array.isArray(content) ? content : []) {
      const b = asRecord(block);
      if (b?.type === "tool_use" && b.name === PUSH_NOTIFICATION_TOOL && typeof b.id === "string") calls.set(b.id, toolInputPreview(PUSH_NOTIFICATION_TOOL, b.input));
    }
    return { open: { ...open, calls }, step: "hide" };
  }
  if (obj.type !== "user") return { open, step: "pass" };
  if (obj.isMeta === true) return { open, step: "hide" };
  if (!Array.isArray(content) || !content.some((block) => asRecord(block)?.type === TOOL_RESULT_TYPE)) return { open: undefined, step: "end", ended: open };
  let line = open.line;
  for (const block of content) {
    const b = asRecord(block);
    const input = b?.type === TOOL_RESULT_TYPE && typeof b.tool_use_id === "string" ? open.calls.get(b.tool_use_id) : undefined;
    if (input !== undefined) line = wakeLineAfterCall(line, input, joinTextBlocks(b!.content), b!.is_error === true);
  }
  return { open: { ...open, line }, step: "hide" };
}

function wakeTrackMessage(track: WakeTrack | undefined): ConversationMessage | undefined {
  if (track === undefined || track.uuid.length === 0) return undefined;
  return { uuid: track.uuid, role: "system", text: waitNotifyLine(track.line?.message, track.line?.sent === true), timestamp: track.timestamp };
}

interface WakeLineTracker {
  step(obj: Record<string, unknown>, timestamp: number): { step: "wake" | "hide" | "pass" | "end"; line?: ConversationMessage };
  end(): ConversationMessage | undefined;
  pending(): ConversationMessage | undefined;
}

function createWakeLineTracker(): WakeLineTracker {
  let open: WakeTrack | undefined;
  return {
    step(obj, timestamp) {
      const tracked = wakeTrackStep(open, obj, timestamp);
      open = tracked.open;
      const line = wakeTrackMessage(tracked.ended);
      return line === undefined ? { step: tracked.step } : { step: tracked.step, line };
    },
    end() {
      const line = wakeTrackMessage(open);
      open = undefined;
      return line;
    },
    pending: () => wakeTrackMessage(open),
  };
}

export function createConversationMessageParser(sessionId?: string, keep?: (message: ConversationMessage) => boolean): ConversationMessageParser {
  const parser = createConversationRecordParser(sessionId, keep);
  return {
    push: (lines, options) => parser.pushRecords(recordLinesOver(lines, lines[lines.length - 1] === ""), options),
    result: () => parser.result(),
  };
}

function createConversationRecordParser(sessionId?: string, keep?: (message: ConversationMessage) => boolean): ConversationRecordParser {
  let messages: ConversationMessage[] = [];
  let malformedLineCount = 0;
  let droppedWithoutUuidCount = 0;
  let boundaryPartialExcludedCount = 0;
  let handoffEnvelope: HandoffEnvelopeV2 | undefined;
  let continuedWorkSummary = false;
  let cutFrom = 0;
  const acceptRecord = createRecordUuidFilter();
  const queuedSources = new Map<string, string | undefined>();
  const seenQueuedPrompts = new Set<string>();
  const approvalIndex = new Map<string, ApprovalResultRecord>();
  const approvalResults: ApprovalRestoreIndex = { results: approvalIndex, seen: new Set() };
  let lastTimestamp = 0;
  let askTurnFrom = 0;
  let turnOpen = false;
  const askRejections: AskRejection[] = [];
  const wake = createWakeLineTracker();
  let interruptLine: ConversationMessage | undefined;
  const withdrawInterruptLine = (): ConversationMessage | undefined => {
    const line = interruptLine;
    if (line !== undefined) messages.splice(messages.lastIndexOf(line), 1);
    interruptLine = undefined;
    return line;
  };
  const placeInterruptLine = (line: ConversationMessage | undefined): void => {
    if (line !== undefined) messages.push(line);
    interruptLine = line;
  };
  const compactBeforeTurn = (): void => {
    if (keep === undefined) return;
    messages = messages.slice(cutFrom).filter(keep);
    cutFrom = 0;
  };
  const endAskTurn = (): void => {
    interruptLine = undefined;
    resolveMessageAskRejections(messages, askTurnFrom, askRejections.splice(0));
    compactBeforeTurn();
    askTurnFrom = messages.length;
  };
  return {
    async pushRecords(records, options = {}) {
      const generation = records.generation(options.wholeRecord ? sessionId : undefined);
      for (const [source, uuid] of generation.queuedSources()) if (!queuedSources.has(source)) queuedSources.set(source, uuid);
      for (const [id, result] of generation.approvalResults()) approvalIndex.set(id, result);
      if (generation.start > 0) turnOpen = true;
      const maybeYield = createParseYielder();
      for (let i = generation.start; i < records.count; i++) {
        const value = records.value(i);
        if (value === undefined) continue;
        const pendingYield = maybeYield();
        if (pendingYield) await pendingYield;
        const obj = recordLineOutcome(value, options.lastLineMayBePartial === true && i === records.count - 1);
        if (obj === "partial") {
          boundaryPartialExcludedCount++;
          continue;
        }
        if (obj === "malformed") {
          malformedLineCount++;
          continue;
        }
        if (!acceptRecord(obj)) continue;
        if (obj.isSidechain === true) continue;
        if (isHandoffGenerationBoundary(obj, sessionId)) {
          const sourceWakeLine = wake.end();
          if (sourceWakeLine !== undefined) messages.push(sourceWakeLine);
          cutFrom = messages.length;
          askTurnFrom = messages.length;
          interruptLine = undefined;
          askRejections.length = 0;
          malformedLineCount = 0;
          droppedWithoutUuidCount = 0;
          continuedWorkSummary = false;
        }
        lastTimestamp = recordTimestamp(obj.timestamp, lastTimestamp);
        const interrupted = endsByInterruptAfter(interruptLine !== undefined, obj, turnOpen);
        if (!interrupted) withdrawInterruptLine();
        const localOutput = localCommandOutput(obj);
        if (localOutput !== undefined) {
          const uuid = typeof obj.uuid === "string" ? obj.uuid : "";
          if (!uuid) { droppedWithoutUuidCount++; continue; }
          messages.push({ uuid, role: "system", text: localOutput, timestamp: lastTimestamp });
          continue;
        }
        const tracked = wake.step(obj, lastTimestamp);
        if (tracked.line !== undefined) {
          const line = withdrawInterruptLine();
          messages.push(tracked.line);
          placeInterruptLine(line);
        }
        if (interrupted && interruptLine === undefined) {
          if (typeof obj.uuid === "string" && obj.uuid.length > 0) {
            placeInterruptLine({ uuid: obj.uuid, role: "system", text: "", timestamp: lastTimestamp, interrupted: true });
          } else droppedWithoutUuidCount++;
        }
        if (tracked.step === "wake") {
          endAskTurn();
          turnOpen = true;
        }
        if (tracked.step === "wake" || tracked.step === "hide") continue;
        const approvalMessages = extractRestoredApprovalMessages(obj, approvalResults, lastTimestamp);
        const prompt = extractHumanUserPrompt(obj, queuedSources, seenQueuedPrompts);
        const uuid = prompt?.uuid ?? (typeof obj.uuid === "string" ? obj.uuid : "");
        if (obj.type === "user" || obj.type === "attachment") {
          const { closesTurn, startsTurn, askFeedback } = userRecordTurn(obj, prompt, turnOpen);
          if (closesTurn || startsTurn) {
            turnOpen = startsTurn;
            endAskTurn();
          }
          if (prompt === null) {
            const sent = laisoraSentRecord(obj, lastTimestamp);
            if (sent !== undefined) {
              if (sent.input !== undefined && continuedWorkSummaryIn(sent.input)) continuedWorkSummary = true;
              if (sent.message !== undefined) messages.push(sent.message);
              continue;
            }
            if (askFeedback !== null) {
              const texts = messages.slice(askTurnFrom).filter((message) => message.role === "assistant").map((message) => message.text);
              askRejections.push({ upTo: texts.length, titles: feedbackRejectedTitles(texts.join("\n\n"), askFeedback) });
            }
            {
              const raw = verbatimTextOf(obj);
              if (raw.startsWith(HANDOFF_ENVELOPE_MARK)) {
                const parsed = parseHandoffEnvelope(raw);
                if (parsed.ok && parsed.version === "2") {
                  handoffEnvelope = parsed.envelope;
                }
              }
            }
            continue;
          }
          if (uuid.length === 0) {
            droppedWithoutUuidCount++;
            continue;
          }
          const earlier = obj.type === "attachment" ? messages.findIndex((message) => message.role === "user" && message.uuid === uuid) : -1;
          if (earlier >= 0) {
            messages.splice(earlier, 1);
            if (earlier < cutFrom) cutFrom--;
            if (earlier < askTurnFrom) askTurnFrom--;
          }
          const { text: body, imageRefs, remote } = prompt;
          const line = withdrawInterruptLine();
          messages.push({
            uuid,
            role: "user",
            text: body,
            timestamp: lastTimestamp,
            ...(imageRefs ? { imageRefs } : {}),
            ...(remote ? { remote } : {}),
          });
          placeInterruptLine(line);
        } else if (obj.type === "assistant") {
          turnOpen = true;
          const message = asRecord(obj.message);
          const body = shownAssistantText(obj, message).text;
          if (!body) {
            messages.push(...approvalMessages);
            continue;
          }
          if (uuid.length === 0) {
            droppedWithoutUuidCount++;
            messages.push(...approvalMessages);
            continue;
          }
          const model = recordedModelOf(message);
          messages.push({
            uuid,
            role: "assistant",
            text: body,
            timestamp: lastTimestamp,
            ...(model ? { model } : {}),
          });
        }
        messages.push(...approvalMessages);
      }
    },
    result() {
      const settled = messages.slice();
      const openWakeLine = wake.pending();
      if (openWakeLine !== undefined) settled.push(openWakeLine);
      resolveMessageAskRejections(settled, askTurnFrom, askRejections);
      return {
        messages: settled.slice(cutFrom),
        malformedLineCount,
        droppedWithoutUuidCount,
        boundaryPartialExcludedCount,
        ...(handoffEnvelope ? { handoffEnvelope } : {}),
        ...(continuedWorkSummary ? { continuedWorkSummary: true as const } : {}),
        lastTimestamp,
      };
    },
  };
}

export async function readConversationMessages(
  filePath: string,
  isAllowedPath: (filePath: string) => boolean,
  resumeReadSet?: ResumeReadSet,
  sessionId?: string,
  parentRecords?: ParentRecordSource
): Promise<{
  messages: ConversationMessage[];
  malformedLineCount: number;
  droppedWithoutUuidCount: number;
  boundaryPartialExcludedCount?: number;
  readError?: string;
  handoffEnvelope?: HandoffEnvelopeV2;
  continuedWorkSummary?: true;
}> {
  const failed = (readError: string) => ({
    messages: [], malformedLineCount: 0, droppedWithoutUuidCount: 0,
    ...boundaryPartialField(resumeReadSet, 0), readError,
  });
  if (!isAllowedPath(filePath)) return failed("outside-session-store");
  let records: RecordLines;
  try {
    records = await recordLinesOf(parentRecords, filePath, resumeReadSet);
  } catch (error) {
    return failed(error instanceof Error ? error.message : String(error));
  }
  const parser = createConversationRecordParser(sessionId);
  await parser.pushRecords(records, { lastLineMayBePartial: resumeReadSet !== undefined && !records.endsAtBoundary, wholeRecord: true });
  const { boundaryPartialExcludedCount, lastTimestamp: _last, ...read } = parser.result();
  return { ...read, ...boundaryPartialField(resumeReadSet, boundaryPartialExcludedCount) };
}

function replayedMessages(messages: readonly TranscriptMessage[]): TranscriptMessage[] {
  const from = messages.length - REPLAY_MESSAGE_MAX;
  const kept = new Set<number>();
  let anchor: number | undefined;
  messages.forEach((message, index) => {
    const anchors = message.role !== "system" && message.restoredApproval === undefined && !!message.uuid;
    if (index >= from || message.role === "system" || message.restoredApproval !== undefined || (anchors && anchor === undefined && kept.size > 0)) {
      kept.add(index);
      // src/resume-hydration.ts#restoredMessagePlan places a line after the message kept before it, so dropping that message moves the line.
      if (!anchors && anchor !== undefined) kept.add(anchor);
    }
    if (anchors) anchor = index;
  });
  return messages.filter((_, index) => kept.has(index));
}

export async function readSessionTranscript(
  filePath: string,
  isAllowedPath: (filePath: string) => boolean,
  resumeReadSet?: ResumeReadSet,
  sessionId?: string,
  parentRecords?: ParentRecordSource
): Promise<SessionTranscript> {
  const acceptNarrationRecord = createRecordUuidFilter();
  const acceptWakeRecord = createRecordUuidFilter();
  const wake = createWakeLineTracker();
  const messages: TranscriptMessage[] = [];
  let lastTimestamp = 0;
  let claudeCodeVersion: string | undefined;
  let recordedModel: string | undefined;
  const coverage = completeTranscriptCoverage();
  let title = "";
  let malformedLineCount = 0;
  let boundaryPartialExcludedCount = 0;
  let readError: string | undefined;
  let cutFrom = 0;

  if (!isAllowedPath(filePath)) {
    readError = "outside-session-store";
  } else {
    try {
      const records = await recordLinesOf(parentRecords, filePath, resumeReadSet);
      const generation = records.generation(sessionId);
      title = earlierGenerationTitle(records, generation.start);
      const queuedSources = generation.queuedSources();
      const seenQueuedPrompts = new Set<string>();
      const approvalResults: ApprovalRestoreIndex = { results: generation.approvalResults(), seen: new Set() };
      const maybeYield = createParseYielder();
      for (let lineIndex = generation.start; lineIndex < records.count; lineIndex++) {
        const value = records.value(lineIndex);
        if (value === undefined) continue;
        const pendingYield = maybeYield();
        if (pendingYield) await pendingYield;
        const obj = recordLineOutcome(value, resumeReadSet !== undefined && !records.endsAtBoundary && lineIndex === records.count - 1);
        if (obj === "partial") {
          boundaryPartialExcludedCount++;
          continue;
        }
        if (obj === "malformed") {
          malformedLineCount++;
          continue;
        }
        if (typeof obj.version === "string" && obj.version.length > 0) {
          claudeCodeVersion = obj.version;
        }
        const message = asRecord(obj.message);
        lastTimestamp = recordTimestamp(obj.timestamp, lastTimestamp);
        if (isHandoffGenerationBoundary(obj, sessionId)) {
          const sourceWakeLine = wake.end();
          if (sourceWakeLine !== undefined) messages.push(sourceWakeLine);
          cutFrom = messages.length;
          recordedModel = undefined;
          malformedLineCount = 0;
        }
        const localOutput = localCommandOutput(obj);
        if (localOutput !== undefined) {
          messages.push({ role: "system", text: localOutput,
            uuid: typeof obj.uuid === "string" ? obj.uuid : undefined, timestamp: lastTimestamp });
          continue;
        }
        if (obj.isSidechain !== true && acceptWakeRecord(obj)) {
          const { step, line: wakeLine } = wake.step(obj, lastTimestamp);
          if (wakeLine !== undefined) messages.push(wakeLine);
          const sent = step === "wake" || step === "hide" ? undefined : laisoraSentRecord(obj, lastTimestamp)?.message;
          if (sent !== undefined) messages.push(sent);
        }
        if (obj.type === "user" || obj.type === "attachment") {
          const prompt = extractHumanUserPrompt(obj, queuedSources, seenQueuedPrompts);
          if (prompt !== null) {
            const { text, uuid, imageRefs, remote } = prompt;
            if (!title) title = text.split("\n")[0];
            messages.push({
              role: "user",
              text,
              uuid,
              ...(imageRefs ? { imageRefs } : {}),
              ...(remote ? { remote } : {}),
              timestamp: lastTimestamp,
            });
          }
        } else if (obj.type === "assistant") {
          if (obj.isSidechain !== true) recordedModel = recordedModelOf(message);
          const shown = shownAssistantText(obj, message);
          const text = obj.isSidechain === true || (shown.narration && !acceptNarrationRecord(obj)) ? "" : shown.text;
          if (text) {
            const model = recordedModelOf(message);
            messages.push({
              role: "assistant",
              text,
              uuid: typeof obj.uuid === "string" ? obj.uuid : undefined,
              ...(model ? { model } : {}),
              timestamp: lastTimestamp,
            });
          }
        }
        messages.push(...extractRestoredApprovalMessages(obj, approvalResults, lastTimestamp));
      }
      const openWakeLine = wake.end();
      if (openWakeLine !== undefined) messages.push(openWakeLine);
    } catch (error) {
      readError = String(error);
    }
  }

  if (malformedLineCount > 0 || readError) {
    coverage.summary = "prefix-truncated";
    coverage.details = "prefix-truncated";
  }
  const generationMessages = messages.slice(cutFrom);
  const replayed = replayedMessages(generationMessages);
  const omittedMessageCount = generationMessages.length - replayed.length;
  if (omittedMessageCount > 0) {
    coverage.details = "prefix-truncated";
    coverage.omittedMessageCount = (coverage.omittedMessageCount ?? 0) + omittedMessageCount;
  }
  return {
    title,
    messages: replayed,
    coverage,
    malformedLineCount,
    ...boundaryPartialField(resumeReadSet, boundaryPartialExcludedCount),
    readError,
    claudeCodeVersion,
    recordedModel,
  };
}

function earlierGenerationTitle(records: RecordLines, end: number): string {
  if (end === 0) return "";
  const queuedSources = records.generation(undefined).queuedSources();
  const seenQueuedPrompts = new Set<string>();
  for (let i = 0; i < end; i++) {
    const record = recordOf(records.value(i));
    if (record === null || (record.type !== "user" && record.type !== "attachment")) continue;
    const title = extractHumanUserPrompt(record, queuedSources, seenQueuedPrompts)?.text.split("\n")[0];
    if (title) return title;
  }
  return "";
}

function recordTimestamp(value: unknown, previous: number): number {
  const parsed = parsedTimestamp(value);
  if (parsed === undefined) return previous;
  return Math.max(previous, parsed);
}

export const SUBAGENT_TRANSCRIPT_MAX = 64;
const SUBAGENT_HEAD_SCAN_BYTES = 256 * 1024;
const SUBAGENT_TAIL_SCAN_BYTES = 64 * 1024;
const SUBAGENT_HEAD_SCAN_LINES = 200;
const SUBAGENT_TAIL_SCAN_LINES = 40;

export interface SubagentRestore {
  agents: RestoredAgent[];
  readAt: number;
  metaCount: number;
  malformedMetaCount: number;
  transcriptsRead: number;
  transcriptReadFailureCount: number;
  omittedTranscriptCount: number;
  unreadAgentIds: string[];
  bytesRead: number;
  elapsedMs: number;
  readError?: string;
}

export async function readSubagentAgents(
  sessionFilePath: string,
  isAllowedPath: (filePath: string) => boolean
): Promise<SubagentRestore> {
  const startedAt = Date.now();
  const result: SubagentRestore = {
    agents: [],
    readAt: startedAt,
    metaCount: 0,
    malformedMetaCount: 0,
    transcriptsRead: 0,
    transcriptReadFailureCount: 0,
    omittedTranscriptCount: 0,
    unreadAgentIds: [],
    bytesRead: 0,
    elapsedMs: 0,
  };
  const inputs = createReadInputs();
  let reusable = true;
  const stamp = async (p: string): Promise<void> => {
    if (await recordFileStamp(inputs, p) === undefined) reusable = false;
  };
  const finish = (): SubagentRestore => {
    result.elapsedMs = Date.now() - startedAt;
    if (reusable && result.readError === undefined && result.transcriptReadFailureCount === 0) readInputsByResult.set(result, inputs);
    return result;
  };
  const dir = subagentDirOf(sessionFilePath);
  if (dir === undefined || !isAllowedPath(dir)) {
    result.readError = "outside-session-store";
    result.elapsedMs = Date.now() - startedAt;
    return result;
  }
  inputs.allowed.set(dir, true);
  const { open, readFile } = await import("node:fs/promises");
  const read = await recordDirListing(inputs, dir);
  if (read.readError !== undefined) result.readError = read.readError;
  if (read.listing === null) return finish();
  const names = read.listing.filter(isSubagentMetaName);
  const forkLaunches = new Map<string, ForkLaunch>();
  for (const name of names) {
    result.metaCount++;
    const agentId = agentIdOfMetaName(name);
    if (agentId === undefined) {
      result.malformedMetaCount++;
      result.unreadAgentIds.push(`meta:${name}`);
      continue;
    }
    const { meta, toolUseId } = await readStampedSubagentMeta(`${dir}/${name}`, stamp, readFile);
    if (!meta || toolUseId === undefined || typeof meta.spawnDepth !== "number") {
      result.malformedMetaCount++;
      result.unreadAgentIds.push(agentId);
      continue;
    }
    const forkLaunch = forkLaunchOf(meta);
    if (forkLaunch !== undefined) forkLaunches.set(agentId, forkLaunch);
    result.agents.push({
      agentId,
      parentAgentId: typeof meta.parentAgentId === "string" ? meta.parentAgentId : null,
      toolUseId,
      spawnDepth: meta.spawnDepth,
      agentType: typeof meta.agentType === "string" ? meta.agentType : undefined,
      description: typeof meta.description === "string" ? meta.description : "",
      modelDeclared: typeof meta.model === "string" ? meta.model : undefined,
    });
  }

  for (const agent of result.agents) {
    if (result.transcriptsRead >= SUBAGENT_TRANSCRIPT_MAX) {
      result.omittedTranscriptCount++;
      result.unreadAgentIds.push(agent.agentId);
      continue;
    }
    let edges: TranscriptEdges;
    await stamp(`${dir}/${subagentTranscriptName(agent.agentId)}`);
    try {
      edges = await readTranscriptEdges(open, `${dir}/${subagentTranscriptName(agent.agentId)}`, forkLaunches.get(agent.agentId));
    } catch {
      result.transcriptReadFailureCount++;
      result.unreadAgentIds.push(agent.agentId);
      continue;
    }
    result.transcriptsRead++;
    result.bytesRead += edges.bytesRead;
    applyTranscriptAttributes(agent, edges.head, edges.tail);
  }
  return finish();
}

interface TranscriptEdges {
  head: string[];
  tail: string[];
  bytesRead: number;
}

async function readTranscriptEdges(
  open: typeof import("node:fs/promises").open,
  filePath: string,
  forkLaunch: ForkLaunch | undefined
): Promise<TranscriptEdges> {
  const handle = await open(filePath, "r");
  try {
    const size = (await handle.stat()).size;
    const { offset: start } = await forkOwnStart(handle, size, forkLaunch);
    const own = size - start;
    if (own <= SUBAGENT_HEAD_SCAN_BYTES + SUBAGENT_TAIL_SCAN_BYTES) {
      const buffer = await readHandleRange(handle, start, own);
      const lines = buffer.toString("utf8").split("\n");
      return { head: lines, tail: lines, bytesRead: start + buffer.length };
    }
    const head = await readHandleRange(handle, start, SUBAGENT_HEAD_SCAN_BYTES);
    const tail = await readHandleRange(handle, size - SUBAGENT_TAIL_SCAN_BYTES, SUBAGENT_TAIL_SCAN_BYTES);
    const headLines = head.toString("utf8").split("\n");
    headLines.pop();
    const tailLines = tail.toString("utf8").split("\n").slice(1);
    return { head: headLines, tail: tailLines, bytesRead: start + head.length + tail.length };
  } finally {
    await handle.close();
  }
}

function applyTranscriptAttributes(
  agent: RestoredAgent,
  head: readonly string[],
  tail: readonly string[]
): void {
  const headLimit = Math.min(head.length, SUBAGENT_HEAD_SCAN_LINES);
  for (let i = 0; i < headLimit; i++) {
    const record = parseRecord(head[i]);
    if (!record) continue;
    if (agent.startedAt === undefined) {
      const parsed = recordTimestamp(record.timestamp, 0);
      if (parsed > 0) agent.startedAt = parsed;
    }
    if (typeof record.effort === "string" && agent.effortMeasured === undefined) {
      agent.effortMeasured = record.effort;
    }
    const model = asRecord(record.message)?.model;
    if (typeof model === "string" && agent.modelMeasured === undefined) agent.modelMeasured = model;
    if (agent.startedAt !== undefined && agent.effortMeasured !== undefined && agent.modelMeasured !== undefined) {
      break;
    }
  }
  const tailLimit = Math.max(0, tail.length - SUBAGENT_TAIL_SCAN_LINES);
  let last = true;
  for (let i = tail.length - 1; i >= tailLimit; i--) {
    if (tail[i].trim() === "") continue;
    const record = parseRecord(tail[i]);
    const parsed = record ? recordTimestamp(record.timestamp, 0) : 0;
    if (parsed <= 0) {
      last = false;
      continue;
    }
    agent.endedAt = parsed;
    if (last && endsTurn(record!)) agent.endedTurn = true;
    break;
  }
}

function endsTurn(record: Record<string, any>): boolean {
  const message = asRecord(record.message);
  const content: unknown = message?.content;
  return record.type === "assistant" && message?.stop_reason === "end_turn"
    && !(Array.isArray(content) && content.some(block => asRecord(block)?.type === "tool_use"));
}

function parseRecord(line: string): Record<string, any> | null {
  return recordOf(lineValue(line));
}

function asRecord(value: unknown): Record<string, any> | null {
  return typeof value === "object" && value !== null ? value as Record<string, any> : null;
}

interface ApprovalResultRecord {
  text: string;
  answers?: Record<string, string>;
  behavior?: "allow" | "deny" | "withdrawn";
  isError?: boolean;
  detailText?: string;
  unanswered?: AskUnansweredKind;
}

function stringAnswers(value: unknown): Record<string, string> | undefined {
  const obj = asRecord(value);
  if (!obj || Array.isArray(value) || !Object.values(obj).every((answer) => typeof answer === "string")) return undefined;
  return Object.keys(obj).length > 0 ? { ...obj } as Record<string, string> : undefined;
}

function approvalBehavior(value: unknown): ApprovalResultRecord["behavior"] {
  return value === "allow" || value === "deny" || value === "withdrawn" ? value : undefined;
}

interface ApprovalRestoreIndex {
  results: ReadonlyMap<string, ApprovalResultRecord>;
  seen: Set<string>;
  unresolved?: Array<{ id: string; messageId: string | undefined; result: ApprovalResultRecord | undefined; card: RestoredApprovalCard }>;
}

function isRejectionInResultText(result: ApprovalResultRecord | undefined): boolean {
  return result?.isError === true && isCliRejectionText(result.text);
}

function isCliRejectedResult(result: ApprovalResultRecord | undefined): boolean {
  return isRejectionInResultText(result) || (result?.isError === true && isCliRejectionText(result.detailText ?? ""));
}

function isLaisoraDeniedResult(result: ApprovalResultRecord | undefined): boolean {
  return result?.isError === true && (isLaisoraDenialText(result.text) || isLaisoraDenialText(result.detailText ?? ""));
}

export type ApprovalFollowUp = "interrupt" | "turn";

export function restoredApprovalResolution(
  result: ApprovalResultRecord | undefined,
  answers: Record<string, string> | undefined,
  followUp: ApprovalFollowUp | undefined
): RestoredApprovalCard["resolution"] {
  if (result?.unanswered !== undefined) return "unanswered";
  if (result?.behavior === "allow") return "allowed";
  if (result?.behavior === "deny" || isLaisoraDeniedResult(result)) return "denied";
  if (result?.behavior === "withdrawn") return "withdrawn";
  if (isCliRejectedResult(result)) return followUp === "interrupt" ? "withdrawn" : "denied";
  if (answers) return "answered";
  if (result?.isError) return "failed";
  return result === undefined && followUp !== undefined ? "withdrawn" : "unknown";
}

function endsByInterruptAfter(ended: boolean, obj: Record<string, unknown>, turnOpen: boolean): boolean {
  if (obj.type === "assistant") return false;
  return ended || (obj.type === "user" && turnOpen && isInterruptMarker(asRecord(obj.message)?.content));
}

function isInterruptMarker(content: unknown): boolean {
  const blocks = Array.isArray(content) ? content : [content];
  return blocks.some((block) => {
    const b = typeof block === "string" ? { type: "text", text: block } : asRecord(block);
    const text = b?.type === "text" ? b.text : b?.type === "tool_result" ? joinTextBlocks(b.content) : undefined;
    return typeof text === "string" && CLI_USER_INTERRUPTED_TEXTS.includes(text.trim());
  });
}

export function approvalFollowUpOf(record: Record<string, unknown>, pendingMessageId: string | undefined): ApprovalFollowUp | undefined {
  if (record.isSidechain === true) return undefined;
  if (record.type === "assistant") {
    const messageId = asRecord(record.message)?.id;
    return typeof messageId === "string" && pendingMessageId !== undefined && messageId !== pendingMessageId ? "turn" : undefined;
  }
  if (record.type !== "user") return undefined;
  if (isInterruptMarker(asRecord(record.message)?.content)) return "interrupt";
  return extractHumanUserText(record) !== null ? "turn" : undefined;
}

function settleFollowedApprovals(index: ApprovalRestoreIndex, record: Record<string, unknown>): void {
  if (!index.unresolved?.length) return;
  index.unresolved = index.unresolved.filter(({ id, messageId, result, card }) => {
    if (result === undefined && index.results.has(id)) return false;
    const followUp = approvalFollowUpOf(record, messageId);
    if (followUp === undefined) return true;
    card.resolution = restoredApprovalResolution(result, card.answers, followUp);
    return false;
  });
}

function addApprovalResults(results: Map<string, ApprovalResultRecord>, record: Record<string, any>): void {
  if (record.isSidechain === true) return;
  if (record.type === APPROVAL_RESOLVED_TYPE && typeof record.requestId === "string") {
    const unanswered = isAskUnansweredKind(record.unanswered) ? record.unanswered : undefined;
    results.set(record.requestId, { text: "", answers: stringAnswers(record.answers), behavior: approvalBehavior(record.behavior), ...(unanswered ? { unanswered } : {}) });
  }
  if (record.type !== "user") return;
  const content = asRecord(record.message)?.content;
  if (!Array.isArray(content)) return;
  const single = content.filter((block) => asRecord(block)?.type === TOOL_RESULT_TYPE).length === 1;
  const detail = single ? asRecord(record.toolUseResult) : null;
  const detailText = single && typeof record.toolUseResult === "string" ? record.toolUseResult : undefined;
  const unanswered = single ? askUnansweredOf(record.toolUseResult) : undefined;
  for (const block of content) {
    const result = asRecord(block);
    if (result?.type !== TOOL_RESULT_TYPE || typeof result.tool_use_id !== "string") continue;
    results.set(result.tool_use_id, {
      text: joinTextBlocks(result.content),
      answers: stringAnswers(detail?.answers),
      behavior: approvalBehavior(detail?.behavior),
      isError: result.is_error === true,
      ...(detailText !== undefined ? { detailText } : {}),
      ...(unanswered !== undefined ? { unanswered } : {}),
    });
  }
}

function redactCardValue(value: unknown): unknown {
  if (typeof value === "string") return redactAbsolutePaths(value);
  if (Array.isArray(value)) return value.map(redactCardValue);
  const record = asRecord(value);
  return record ? Object.fromEntries(Object.entries(record).map(([key, entry]) => [redactAbsolutePaths(key), redactCardValue(entry)])) : value;
}

function recordedQuestionAnswers(text: string, questions: AskUserQuestionSpec): Record<string, string> | undefined {
  const prefix = "User has answered your questions: ";
  const suffix = /\. You can now continue(?: with the user's answers in mind)?\.$/.exec(text);
  if (!text.startsWith(prefix) || !suffix) return undefined;
  const body = text.slice(prefix.length, suffix.index);
  const names = questions.questions.map((q) => escapeRegExp(q.question));
  const entries = [...body.matchAll(new RegExp(`(?:^|, )"(${names.join("|")})"="`, "g"))];
  if (!entries.length || entries[0].index !== 0 || new Set(entries.map((e) => e[1])).size !== entries.length) return undefined;
  const answers: Record<string, string> = {};
  for (let i = 0; i < entries.length; i++) {
    const end = i + 1 < entries.length ? entries[i + 1].index : body.length;
    if (body[end - 1] !== '"') return undefined;
    answers[entries[i][1]] = body.slice(entries[i].index! + entries[i][0].length, end - 1);
  }
  return answers;
}

export function clipRestoredApprovalInput(inputJson: string): Pick<RestoredApprovalCard, "inputJson" | "inputClipped"> {
  if (inputJson.length <= CONVERSATION_TEXT_MAX) return { inputJson };
  return { inputJson: inputJson.slice(0, surrogateSafeEnd(inputJson, CONVERSATION_TEXT_MAX)), inputClipped: true };
}

function extractRestoredApprovalMessages(
  record: Record<string, unknown>,
  index: ApprovalRestoreIndex,
  timestamp: number
): ConversationMessage[] {
  if (record.isSidechain === true) return [];
  settleFollowedApprovals(index, record);
  const content = asRecord(record.message)?.content;
  const uses = record.type === "approval_request"
    ? [{ id: record.requestId, name: record.toolName, input: record.input ?? record.inputJson ?? record.rawInputJson }]
    : record.type === "assistant" && Array.isArray(content) ? content.filter((b) => asRecord(b)?.type === "tool_use") : [];
  const messages: ConversationMessage[] = [];
  for (const raw of uses) {
    const use = asRecord(raw);
    if (!use || typeof use.id !== "string" || !use.id || typeof use.name !== "string") continue;
    if (index.seen.has(use.id)) continue;
    const result = index.results.get(use.id);
    if (record.type !== "approval_request" && use.name !== "AskUserQuestion" && use.name !== "ExitPlanMode" && !result?.behavior && !isRejectionInResultText(result)) continue;
    index.seen.add(use.id);
    let input = use.input;
    if (typeof input === "string") {
      try { input = JSON.parse(input); } catch { input = { recordedInput: input }; }
    }
    const questions = use.name === "AskUserQuestion" ? parseAskUserQuestionInput(asRecord(input) ?? {}) : undefined;
    const unanswered = result?.unanswered;
    let answers = unanswered ? undefined : result?.answers;
    if (!answers && !unanswered && questions && result?.text) answers = recordedQuestionAnswers(result.text, questions);
    const resolution = restoredApprovalResolution(result, answers, undefined);
    const restoredApproval = redactCardValue({
      requestId: use.id, toolName: use.name, ...clipRestoredApprovalInput(JSON.stringify(redactCardValue(input ?? {}))),
      ...(questions ? { questions } : {}), ...(answers ? { answers } : {}), resolution, ...(unanswered ? { unanswered } : {}),
    }) as RestoredApprovalCard;
    if (result === undefined || (isCliRejectedResult(result) && !result.behavior)) {
      const messageId = record.type === "assistant" ? asRecord(record.message)?.id : undefined;
      (index.unresolved ??= []).push({ id: use.id, messageId: typeof messageId === "string" ? messageId : undefined, result, card: restoredApproval });
    }
    messages.push({ uuid: `approval:${use.id}`, role: "assistant", text: "", timestamp, restoredApproval });
  }
  return messages;
}

function assistantRecordText(content: unknown, narrationBlockIndexes?: unknown): { text: string; narration: boolean } {
  const texts = extractAssistantTextBlocks(content, narrationBlockIndexes);
  const narration = Array.isArray(content) && content.some((block, index) => asRecord(block)?.type === "thinking" && texts[index].length > 0);
  return { text: narration ? texts.join("") : extractText(content), narration };
}

function sentUserUuidOf(obj: Record<string, unknown>): string | undefined {
  const { queued, human } = readInputSource(obj);
  if (obj.type !== "user" && !queued) return undefined;
  if (!human) return undefined;
  const uuid = queued ? queued.source_uuid : obj.uuid;
  return typeof uuid === "string" && uuid.length > 0 ? uuid : undefined;
}

export function extractHumanUserPrompt(obj: Record<string, unknown>, queuedSources?: ReadonlyMap<string, string | undefined>, seenQueuedPrompts?: Set<string>): {
  text: string; uuid?: string; imageRefs?: ImageRefInfo[]; content: unknown; remote?: true;
} | null {
  const queued = extractQueuedPromptRecord(obj);
  const record = queued ?? obj;
  const text = extractHumanUserText(record);
  if (text === null) return null;
  const recordUuid = typeof obj.uuid === "string" && obj.uuid.length > 0 ? obj.uuid : undefined;
  if (!queued && recordUuid && queuedSources?.has(recordUuid)) return null;
  const sourceUuid = asRecord(obj.attachment)?.source_uuid;
  const uuid = queued && typeof sourceUuid === "string" && sourceUuid.length > 0 ? sourceUuid : recordUuid;
  if (queued && uuid && queuedSources?.has(uuid) && queuedSources.get(uuid) !== recordUuid) return null;
  if (queued && uuid && seenQueuedPrompts) {
    if (seenQueuedPrompts.has(uuid)) return null;
    seenQueuedPrompts.add(uuid);
  }
  const content = asRecord(record.message)?.content;
  const rawText = queued ? extractText(content, false) : "";
  return { text: queued && rawText.trim() === text ? rawText : text,
    uuid, content, imageRefs: extractImageRefs(content, recordUuid), ...(isRemoteHumanRecord(record) || isRemoteHumanRecord(obj) ? { remote: true as const } : {}) };
}

function addQueuedPromptSource(sources: Map<string, string | undefined>, record: Record<string, any>): void {
  if (!extractQueuedPromptRecord(record) || !extractHumanUserPrompt(record)) return;
  const source = asRecord(record.attachment)?.source_uuid;
  if (typeof source === "string" && source.length > 0 && !sources.has(source)) {
    sources.set(source, typeof record.uuid === "string" ? record.uuid : undefined);
  }
}

function queuedPromptSources(lines: readonly string[]): Map<string, string | undefined> {
  const sources = new Map<string, string | undefined>();
  collectPrePass(lines, (index) => lineValue(lines[index]), sources, undefined);
  return sources;
}

export type VerbatimUtterance = HandoffUtterance;

export function verbatimTextOf(record: Record<string, unknown>): string {
  const message = record.message;
  const content =
    isObjectRecord(message)
      ? message.content
      : undefined;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => {
      const value =
        isObjectRecord(block)
          ? block
          : undefined;
      return value?.type === "text" && typeof value.text === "string" ? value.text : "";
    })
    .join("");
}

function recordHandoffNotice(record: Record<string, unknown>): HandoffNoticeFacts | undefined {
  return record.type === "user" ? handoffNoticeOf(verbatimTextOf(record)) : undefined;
}

function shownAssistantText(record: Record<string, any>, message: Record<string, any> | null): { text: string; narration: boolean } {
  const read = assistantRecordText(message?.content, record.narration_block_indexes);
  return isReplacedErrorProse(record, message) || isCliUnansweredPlaceholder(record) ? { ...read, text: "" } : read;
}

function recordLineOutcome(value: LineValue, partialTail: boolean): Record<string, unknown> | "malformed" | "partial" {
  if (value === NOT_OBJECT_LINE) return "malformed";
  if (value === UNPARSEABLE_LINE) return partialTail ? "partial" : "malformed";
  return value;
}

type RecordedHandoffEnvelope = { index: number; parsed: Extract<HandoffParseResult, { ok: true }> };

function* handoffEnvelopesNewestFirst(records: readonly Record<string, unknown>[]): Generator<RecordedHandoffEnvelope> {
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i];
    if (record.type !== "user") continue;
    const parsed = parseHandoffEnvelope(verbatimTextOf(record));
    if (parsed.ok && parsed.version === "2") yield { index: i, parsed };
  }
}

export interface CarriedEnvelope {
  index: number;
  singleGeneration: boolean;
  utterances: readonly VerbatimUtterance[];
}

function carriesEveryEarlierGeneration(envelope: CarriedEnvelope): boolean {
  return !envelope.singleGeneration && envelope.utterances.length > 0;
}

export function verbatimCarried<E extends CarriedEnvelope>(newestFirst: Iterable<E>): {
  start: number; carried: VerbatimUtterance[]; used: E[];
} {
  const used: E[] = [];
  for (const envelope of newestFirst) {
    used.push(envelope);
    if (carriesEveryEarlierGeneration(envelope)) break;
  }
  if (used.length === 0) return { start: 0, carried: [], used };
  return { start: used[0].index + 1, carried: used.slice().reverse().flatMap((envelope) => envelope.utterances), used };
}

type RecordedCarriedEnvelope = CarriedEnvelope & { parsed: RecordedHandoffEnvelope["parsed"] };

function* carriedEnvelopesNewestFirst(records: readonly Record<string, unknown>[]): Generator<RecordedCarriedEnvelope> {
  for (const { index, parsed } of handoffEnvelopesNewestFirst(records)) {
    yield { index, singleGeneration: parsed.singleGeneration === true, utterances: parsed.envelope.userUtterances, parsed };
  }
}

export interface VerbatimExtraction {
  utterances: VerbatimUtterance[];
  carriedCount: number;
  carriedFrom: readonly RecordedHandoffEnvelope["parsed"][];
}

export function extractVerbatimUserUtterances(
  records: readonly Record<string, unknown>[]
): VerbatimUtterance[] {
  return extractVerbatim(records).utterances;
}

export function extractVerbatim(records: readonly Record<string, unknown>[]): VerbatimExtraction {
  const { start: generationStart, carried, used } = verbatimCarried(carriedEnvelopesNewestFirst(records));
  const utterances: VerbatimUtterance[] = carried.map((utterance, index) =>
    ({ ...utterance, n: index + 1, ...(utterance.kind === "typed" ? { text: capVerbatimText(utterance.text) } : {}) }));
  let lastAt = "";
  const queuedSources = queuedPromptSources(records.map((record) => JSON.stringify(record)));
  const seenQueuedPrompts = new Set<string>();
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    if (record.isSidechain === true) continue;
    if (index < generationStart) {
      if (typeof record.timestamp === "string") lastAt = record.timestamp;
      continue;
    }
    if (isCompactBoundaryRecord(record)) continue;
    if (typeof record.timestamp === "string") lastAt = record.timestamp;

    const toolUseResult = record.type === "user" ? record.toolUseResult : undefined;
    const answers =
      isObjectRecord(toolUseResult)
        ? toolUseResult.answers
        : undefined;
    if (isObjectRecord(answers)) {
      let entries = Object.entries(answers);
      if (!entries.every(([question, answer]) => typeof question === "string" && typeof answer === "string")) {
        throw new TypeError("AskUserQuestion answers must contain only string keys and values");
      }
      const unanswered = askUnansweredQuestions(toolUseResult);
      entries = entries.filter(([question]) => !unanswered.has(question));
      if (entries.length === 0) continue;
      utterances.push({
        n: utterances.length + 1,
        at: lastAt,
        kind: "answer",
        questions: entries.map(([question]) => question),
        text: entries.map(([, answer]) => capVerbatimText(answer as string)).join("\n"),
      });
      continue;
    }

    const prompt = extractHumanUserPrompt(record, queuedSources, seenQueuedPrompts);
    if (prompt !== null) {
      utterances.push({ n: utterances.length + 1, at: lastAt, kind: "typed", text: capVerbatimText(prompt.text),
        ...(prompt.imageRefs ? { imageRefs: prompt.imageRefs } : {}) });
    }
  }
  return { utterances, carriedCount: carried.length, carriedFrom: used.map((envelope) => envelope.parsed) };
}
