import { runBehind } from "./background-pace";
import * as vscode from "vscode";
import * as l10n from "@vscode/l10n";

import { randomUUID } from "node:crypto";
import { basename, dirname, win32 } from "node:path";

import { claudeProjectDirName, PROJECT_DIR_ENCODE_MAX } from "./claude-env";
import { ClaudeConversation } from "./claudeHost";
import { conversationHistoryRegisteredLogLine, registerConversationHistory, releaseConversationHistory } from "./conversation-history";
import { cliStartOf, refreshFallbackAppliedModel, warmup } from "./conversation-lifecycle";
import { evidenceIndexHash } from "./evidence-index";
import {
  adoptFallbackModel,
  foldEventState,
  freshFoldState,
  replayJournalEntries,
  type EventFoldDraft,
  type EventMeta,
  type FoldEffect,
  type FoldEventResult,
} from "./event-fold";
import {
  handoffUnreadableLinesKey,
  restoredHandoffUnreadableLineCount,
} from "./handoff-envelope";
import { handoffContextUsage } from "./handoff-wiring";
import { extensionContext, output } from "./host-context";
import {
  EventProvenance,
  HandoffContextUsage,
  isHandoffContextMeasurement,
  isObservedTime,
  NormalizedEventBody,
  ResumeHydrationPhase,
  ResumePreviewMessage,
  handoffSourceSnapshot,
  WebviewToHost,
} from "./protocol";
import { isInSessionStore, lookupSessionFile } from "./session-files";
import { recordCwds } from "./session-display-title";
import { lastRelocatedCwd, readCwdWindowLines } from "./transcript-cwd";
import type { HandoffForkState } from "./handoff-runner";
import {
  handoffForkStateForOpen,
  holdsChosenTitle,
  noteHandoffForkTab,
  rememberSession,
  refreshTabTitle,
  sessionDisplayTitleOf,
  sessionSummaryOf,
  type PersistedOpenTab,
} from "./session-list-wiring";
import { currentGenerationRecords, markTimeBucketsUnconfirmed, seedUnknownLaunchers, timeBucketLastActivity, unknownLaunchers } from "./time-buckets";
import {
  captureResumeReadSet,
  claimParentParseTurn,
  createParseYielder,
  frontTabAwaitsParseTurn,
  parentRecordSource,
  REPLAY_MESSAGE_MAX,
  readConversationMessages,
  readResumePreviewTail,
  readSessionHistory,
  readSessionTranscript,
  readSubagentAgents,
  subagentReadGaps,
  type HistoryEvent,
  type ParentParseClaim,
  type ParentRecordSource,
  type ResumeReadSet,
  type SessionHistoryRead,
  type SessionTranscript,
  type SubagentRestore,
  type TranscriptMessage,
  type UsageScanOwner,
} from "./session-transcript";
import { childSpansOf } from "./transcript-time-buckets";
import { restoredWritesLostIn, type WritesLostLookup, type WritesLostShown } from "./session-writes-lost";
import { writesLostNoticeOn } from "./claude-settings";
import {
  Session,
  historyScopeKey,
  isUnusedSession,
  type StartMeasurement,
} from "./session";
import {
  SessionStore,
  type ActivationRequest,
  createSessionWithinTabLimit,
  currentScopeMax,
  sessionOpenInStore,
} from "./store-surfaces";
import {
  markHydrationUnconfirmed,
  markSubagentGaps,
  seedUnknownLauncherOwners,
  type WorkModelState,
} from "./work-model";
import { isObjectRecord } from "./object-record";

export function mergeHistoryCoverage(workModel: WorkModelState, history: Pick<SessionHistoryRead, "coverage">): WorkModelState {
  return {
    ...workModel,
    coverage: {
      ...workModel.coverage,
      ...(history.coverage.summary !== "complete" ? { summary: history.coverage.summary } : {}),
      ...(history.coverage.details !== "complete" ? { details: history.coverage.details } : {}),
      ...(history.coverage.omittedMessageCount
        ? { omittedMessageCount: history.coverage.omittedMessageCount }
        : {}),
      ...(history.coverage.omittedToolCount
        ? { omittedToolCount: history.coverage.omittedToolCount }
        : {}),
      ...(history.coverage.hierarchyIncomplete ? { hierarchyIncomplete: true as const } : {}),
      ...(history.coverage.ancestorUsageReadError !== undefined
        ? { ancestorUsageReadError: history.coverage.ancestorUsageReadError }
        : {}),
      ...(history.coverage.ancestorUsageReachesGeneration ? { ancestorUsageReachesGeneration: true as const } : {}),
      ...(history.coverage.historyReadError !== undefined
        ? { historyReadError: history.coverage.historyReadError }
        : {}),
      ...(history.coverage.historyMalformedLineCount
        ? { historyMalformedLineCount: history.coverage.historyMalformedLineCount }
        : {}),
      source: "provider-transcript",
    },
  };
}

export function markRestoredSubagentGaps(workModel: WorkModelState,
  history: Pick<SessionHistoryRead, "unreadSubagentIds" | "usageOnlySubagentIds" | "usagePendingSubagentIds" | "usageReadSubagentIds">,
  restored: Pick<SubagentRestore, "malformedMetaCount" | "readError" | "unreadAgentIds">): WorkModelState {
  return markSubagentGaps(workModel, subagentReadGaps(history, restored), restored.readError !== undefined || restored.malformedMetaCount > 0);
}

const HYDRATION_SWITCHOVER_MAX = 64;
const HYDRATION_DRAIN_BATCH = 512;

function encodedProjectDirName(cwd: string): string | undefined {
  const encoded = claudeProjectDirName(cwd);
  return encoded.length > PROJECT_DIR_ENCODE_MAX ? undefined : encoded;
}

function knownCwdMatchingStore(knownCwd: string | undefined, filePath: string): string | undefined {
  if (knownCwd === undefined || knownCwd.length === 0) return undefined;
  return encodedProjectDirName(knownCwd) === basename(dirname(filePath)) ? knownCwd : undefined;
}

function ancestorMatchingStore(dirName: string, candidate: string | undefined): string | undefined {
  if (candidate === undefined) return undefined;
  let current = candidate;
  for (let parent = win32.dirname(current); parent !== current; parent = win32.dirname(current)) {
    if (encodedProjectDirName(parent) === dirName) return parent;
    current = parent;
  }
  return undefined;
}

type RecordedCwdSource = "record-matched" | "ancestor-matched" | "unconfirmed";

export async function readRecordedSessionCwd(
  filePath: string
): Promise<{ cwd: string | undefined; source: RecordedCwdSource; malformedRelocationLines: number }> {
  const lines = await readCwdWindowLines(filePath);
  const relocation = lastRelocatedCwd(lines);
  const cwds = recordCwds(lines);
  const firstCwd = cwds[0];
  const dirName = basename(dirname(filePath));
  const matching = [...new Set([relocation.cwd, ...cwds])].filter(
    (candidate): candidate is string =>
      candidate !== undefined && encodedProjectDirName(candidate) === dirName
  );
  const ancestor =
    matching.length === 0 && relocation.cwd === undefined ? ancestorMatchingStore(dirName, firstCwd) : undefined;
  return {
    cwd: ancestor ?? (matching.length === 1 ? matching[0] : relocation.cwd ?? firstCwd),
    source: ancestor !== undefined ? "ancestor-matched" : matching.length === 1 ? "record-matched" : "unconfirmed",
    malformedRelocationLines: relocation.malformedLines,
  };
}

export type HydrationVerdict = "accepted" | "dropped-timestamp" | "dropped-stale";

export interface HydrationJournalEntry {
  journalEventId: string;
  partial: NormalizedEventBody & { provenance?: EventProvenance };
  conversationId?: string;
  meta?: EventMeta;
  verdict: HydrationVerdict;
  displayed: boolean;
  clientToken?: string;
}

function hydrationCommitted(h: ResumeHydration): boolean {
  return h.phase === "complete";
}

function failUncommittedHydration(st: SessionStore, s: Session, h: ResumeHydration, error: unknown): void {
  if (s.hydration !== h || hydrationCommitted(h)) return;
  s.finalizeHydrationFailure(h, String(error), sessionOpenInStore(st, s));
}

export interface ResumeHydration {
  attemptId: string;
  logicalGeneration: number;
  sessionId: string;
  filePath: string;
  readSet: ResumeReadSet | undefined;
  previewMessages: ResumePreviewMessage[];
  phase: ResumeHydrationPhase;
  failureReason?: string;
  buffering: boolean;
  journal: HydrationJournalEntry[];
  journalSeq: number;
  arrivalTimestamp: number | undefined;
  liveSeqBase: number;
  acceptedSinceBuffering: number;
  liveCommitCursor: number;
  liveTitleCandidate?: string;
  summary: Promise<string | undefined>;
  titleAtResolve?: ResumeTitleState;
  workPostDirty: boolean;
  semanticPostDirty: boolean;
}

type HydrationAttemptStart = Pick<ResumeHydration,
  | "attemptId" | "logicalGeneration" | "phase" | "failureReason" | "buffering" | "liveSeqBase" | "acceptedSinceBuffering"
  | "workPostDirty" | "semanticPostDirty">;

function hydrationAttemptStart(s: Session): HydrationAttemptStart {
  return {
    attemptId: randomUUID(),
    logicalGeneration: s.logicalGeneration,
    phase: "loading",
    failureReason: undefined,
    buffering: true,
    liveSeqBase: s.seq,
    acceptedSinceBuffering: 0,
    workPostDirty: false,
    semanticPostDirty: false,
  };
}

interface ResumeOpenOutcome {
  tabPosted: boolean;
  session: Session | undefined;
  handoffFork?: HandoffForkState;
}

function restoredHandoffContextUsage(value: unknown): HandoffContextUsage | undefined {
  if (!isObjectRecord(value)) return undefined;
  const { before, after } = value;
  if (before !== null && !isHandoffContextMeasurement(before)) return undefined;
  return after === null || isHandoffContextMeasurement(after) ? { before, after } : { before };
}

export async function openSessionById(
  st: SessionStore,
  sender: vscode.Webview,
  sessionId: string
): Promise<"activated" | "opened" | "not_opened" | "not_found" | "scan_failed"> {
  const existing = [...st.sessions.values()].find(
    (s) => !s.closed && (s.resumeSessionId === sessionId || s.auth?.sessionId === sessionId)
  );
  if (existing) {
    st.activateExisting(sender, existing.tabId);
    return "activated";
  }
  const lookup = lookupSessionFile(sessionId);
  if (lookup.reason === "not_found") return "not_found";
  if (lookup.reason === "scan_failed") {
    output.appendLine(`[resume] session lookup failed: ${sessionId}: ${lookup.detail}`);
    return "scan_failed";
  }
  if (!lookup.path) return "not_opened";
  const opened = await openResumedSession(st, { sessionId, filePath: lookup.path, activate: true, activateIn: sender });
  return opened.tabPosted ? "opened" : "not_opened";
}

function sessionSuperseded(st: SessionStore, s: Session, logicalGeneration: number): boolean {
  return !sessionOpenInStore(st, s) || s.logicalGeneration !== logicalGeneration;
}

function hydrationInvalidated(st: SessionStore, s: Session, h: ResumeHydration): boolean {
  return sessionSuperseded(st, s, h.logicalGeneration) || s.hydration !== h;
}

export async function openResumedSession(
  st: SessionStore,
  req: {
    sessionId: string;
    filePath: string;
    intoTabId?: string;
    activate: boolean;
    activateIn?: ActivationRequest;
    inherit?: { model: string | null | undefined; effort: Session["effortOverride"] };
    knownCwd?: string;
    startMeasurement?: StartMeasurement;
    restoreEntry?: PersistedOpenTab;
  }
): Promise<ResumeOpenOutcome> {
  let tabPosted = false;
  if (!isInSessionStore(req.filePath)) {
    output.appendLine(`[drop] resume outside session store: ${req.filePath}`);
    void vscode.window.showWarningMessage(l10n.t("LAISORA: Logs outside the session store cannot be restored."));
    return { tabPosted, session: undefined };
  }
  const forkState = await handoffForkStateForOpen(req.sessionId, req.restoreEntry);
  if (forkState !== undefined) {
    output.appendLine(`[drop] resume of a handoff copy (${forkState}): ${req.sessionId}`);
    if (req.restoreEntry === undefined) {
      void vscode.window.showWarningMessage(forkState === "handing_off"
        ? l10n.t("LAISORA: This conversation is still being handed off. Open it after the handoff finishes.")
        : l10n.t("LAISORA: This conversation is a copy left by a handoff that did not finish, so it cannot be opened."));
    }
    return { tabPosted, session: undefined, handoffFork: forkState };
  }
  const inFlight = [...st.sessions.values()].find(
    (t) => t.resuming && t.resumeSessionId === req.sessionId
  );
  if (inFlight) {
    output.appendLine(`[${inFlight.title}] resume 重複要求を無視: ${req.sessionId}`);
    return { tabPosted, session: undefined };
  }
  const reuse = req.intoTabId ? st.sessions.get(req.intoTabId) : undefined;
  const canReuse = !!reuse && !reuse.awaitingLaisoraInput && isUnusedSession(reuse);
  const s = canReuse ? reuse! : createSessionWithinTabLimit(st);
  if (s === undefined) return { tabPosted, session: undefined };
  const resumeT0 = Date.now();
  s.resuming = true;
  const inFront = req.activate && (req.restoreEntry === undefined || st.seedRestoredFront(s.tabId));
  const parseClaim = claimParentParseTurn(inFront ? RESUME_FOREGROUND_PARSE_RESERVE_MS : 0);
  s.resumeParseClaim = parseClaim;
  let hydration: ResumeHydration | null = null;
  let preparation: ReturnType<Session["beginResumePreparation"]> | undefined;
  let resumeGeneration = s.logicalGeneration;
  let readSetT0 = resumeT0;
  let captureDoneT = resumeT0;
  let readSetCpu0 = 0;
  let captureDoneCpu = 0;
  let detached: ClaudeConversation | null = null;
  const lagProbe = startLoopLagProbe();
  try {
    if (canReuse) {
      s.clearing = true;
      try {
        detached = s.detachConversation();
        s.resetLogicalSession();
        s.remoteControl.choice = undefined;
        s.resetDiscardedProfileForResume();
      } finally {
        s.clearing = false;
      }
    }
    preparation = s.beginResumePreparation();
    resumeGeneration = s.logicalGeneration;
    s.resumeSessionId = req.sessionId;
    if (req.inherit !== undefined) {
      s.modelOverride = req.inherit.model;
      s.effortOverride = req.inherit.effort;
    }
    if (req.startMeasurement !== undefined) s.startMeasurement = req.startMeasurement;
    s.resumeFilePath = req.filePath;
    s.ownerState = {
      kind: "pinned",
      ownerId: req.sessionId,
      logicalGeneration: s.logicalGeneration,
      source: "resume",
    };
    s.semantic.loadExternalRuns(s.conversation);
    s.semantic.scheduleSemanticModelPost();
    if (canReuse) {
      void s
        .disposeDetachedConversation(detached)
        .catch((e) => output.appendLine(`[${s.title}] 旧 CLI の破棄に失敗: ${String(e)}`));
    }
    let readSet: ResumeReadSet | undefined;
    let recordedModel: string | undefined;
    let recordedCwd = knownCwdMatchingStore(req.knownCwd, req.filePath);
    const titleRequest = requestResumeTitle(s, req.sessionId, recordedCwd);
    if (recordedCwd !== undefined) {
      output.appendLine(`[${s.title}] resume cwd=${recordedCwd} source=known`);
    }
    try {
      readSetT0 = Date.now();
      readSetCpu0 = hostCpuMs();
      readSet = await captureResumeReadSet(req.filePath);
      recordedModel = readSet.recordedModel;
      if (recordedCwd === undefined) {
        const recorded = await readRecordedSessionCwd(req.filePath);
        recordedCwd = recorded.cwd;
        output.appendLine(
          `[${s.title}] resume cwd=${recordedCwd ?? "(none)"} source=${recorded.source}` +
            ` malformedRelocation=${recorded.malformedRelocationLines}`
        );
      }
    } catch (error) {
      output.appendLine(`[${s.title}] resume read-set / cwd 捕捉に失敗: ${String(error)}`);
    }
    captureDoneT = Date.now();
    captureDoneCpu = hostCpuMs();
    if (sessionSuperseded(st, s, resumeGeneration) || s.resumePreparation !== preparation) {
      s.resuming = false;
      return { tabPosted, session: undefined };
    }
    s.recordedModel = recordedModel;
    if (recordedCwd !== undefined && recordedCwd.length > 0) s.cwd = recordedCwd;
    hydration = {
      ...hydrationAttemptStart(s),
      sessionId: req.sessionId,
      filePath: req.filePath,
      readSet,
      previewMessages: [],
      journal: [],
      journalSeq: 0,
      arrivalTimestamp: readSet?.lastCompleteParentTimestamp,
      liveCommitCursor: 0,
      summary: titleRequest.pending,
    };
    s.hydration = hydration;
    s.hydrationCoverageUnconfirmed = false;
    const preview = s.resumePreviewSnapshot(hydration);
    if (canReuse) st.post({ type: "tabCleared", tab: preview, replaced: true });
    else if (inFront && (req.restoreEntry === undefined || st.lastShownTabId === s.tabId)) st.postActivating(req.activateIn, s.tabId, activate => ({ type: "tabCreated", tab: preview, activate }));
    else st.post({ type: "tabCreated", tab: preview, activate: false });
    tabPosted = !canReuse;
    noteHandoffForkTab({ kind: "opened", sessionId: req.sessionId });
    trackResumeTitle(st, s, hydration, titleRequest);
    output.appendLine(
      `[${s.title}] resume phase1 描画: ${Date.now() - resumeT0}ms` +
        `（準備 ${readSetT0 - resumeT0}ms / read-set ${captureDoneT - readSetT0}ms）`
    );
    let previewMessages: ResumePreviewMessage[] = [];
    const previewT0 = Date.now();
    const previewCpu0 = hostCpuMs();
    try {
      previewMessages = await readResumePreviewTail(req.filePath, req.sessionId);
    } catch (error) {
      output.appendLine(`[${s.title}] resume preview 取得に失敗: ${String(error)}`);
    }
    const previewDoneT = Date.now();
    const previewCpuMs = hostCpuMs() - previewCpu0;
    if (sessionSuperseded(st, s, resumeGeneration) || s.resumePreparation !== preparation) {
      if (s.hydration === hydration) s.hydration = null;
      s.resuming = false;
      return { tabPosted, session: undefined };
    }
    hydration.previewMessages = previewMessages;
    let transcript: SessionTranscript | undefined;
    let transcriptMs: number | undefined;
    let transcriptCpuMs = 0;
    if (s.recordedModel === undefined && readSet?.recordedModelSettled !== true) {
      const transcriptT0 = Date.now();
      const transcriptCpu0 = hostCpuMs();
      transcript = await readSessionTranscript(req.filePath, isInSessionStore, readSet, req.sessionId);
      transcriptMs = Date.now() - transcriptT0;
      transcriptCpuMs = hostCpuMs() - transcriptCpu0;
      if (hydrationInvalidated(st, s, hydration)) {
        output.appendLine(`[${s.title}] resume aborted: the session changed while reading the recorded model`);
        if (s.hydration === hydration) s.finalizeHydrationFailure(hydration, "cancelled", false);
        else if (s.hydration === null) s.resuming = false;
        return { tabPosted, session: undefined };
      }
      s.recordedModel = transcript.recordedModel;
      if (s.recordedModel !== undefined) st.post({ type: "tabCleared", tab: s.resumePreviewSnapshot(hydration) });
    }
    if (previewMessages.length > 0) {
      st.post({
        type: "resumeHydrationState",
        tabId: s.tabId,
        phase: "loading",
        previewMessages: s.hydrationPreviewMessages(hydration),
      });
    }
    output.appendLine(
      `[${s.title}] resume phase1: ${previewDoneT - resumeT0}ms` +
        `（準備 ${readSetT0 - resumeT0}ms / read-set ${captureDoneT - readSetT0}ms (cpu ${captureDoneCpu - readSetCpu0}ms)` +
        ` / preview ${previewDoneT - previewT0}ms (cpu ${previewCpuMs}ms)` +
        (transcriptMs === undefined ? "" : ` / transcript ${transcriptMs}ms (cpu ${transcriptCpuMs}ms)`) +
        ` / loop lag 最大 ${lagProbe.maxLagMs()}ms）`
    );
    lagProbe.stop();
    const timed = hydration.arrivalTimestamp !== undefined;
    if (timed) s.finishResumePreparation(preparation);
    const pendingPreparation = preparation;
    const cliStart = cliStartOf(s);
    const cliFirst: CliFirst = {
      started: Promise.race([cliStart, warmup(s)]),
      ...(timed ? {} : { releaseAfterReads: () => s.finishResumePreparation(pendingPreparation) }),
    };
    const started = hydration;
    const hydrate = (): Promise<void> => runResumeHydration(st, s, started, transcript, resumeT0, cliFirst, parseClaim);
    await (req.restoreEntry === undefined ? hydrate() : runBehind(() => !st.isTabShown(s.tabId) && !frontTabAwaitsParseTurn(), hydrate));
  } catch (e) {
    output.appendLine(`[${s.title}] resume 失敗: ${String(e)}`);
    if (hydration === null || s.hydration === null) {
      s.resuming = false;
    } else {
      failUncommittedHydration(st, s, hydration, e);
    }
  } finally {
    endParseClaim(s, parseClaim);
    if (preparation !== undefined) s.finishResumePreparation(preparation);
    lagProbe.stop();
  }
  void rememberSession(s);
  return { tabPosted, session: s };
}

export async function handleResumeMessage(
  st: SessionStore,
  msg: Extract<WebviewToHost, { type: "resumeSession" | "resumeHydrationRetry" }>,
  target: Session | undefined,
  sender?: vscode.Webview
): Promise<void> {
  switch (msg.type) {
    case "resumeSession": {
      await openResumedSession(st, {
        sessionId: msg.sessionId,
        filePath: msg.filePath,
        ...(msg.intoTabId !== undefined ? { intoTabId: msg.intoTabId } : {}),
        activate: true,
        activateIn: sender ?? null,
      });
      break;
    }
    case "resumeHydrationRetry": {
      const s = target!;
      const h = s.hydration;
      if (h === null || h.phase !== "failed" || s.resuming || s.closed) break;
      Object.assign(h, hydrationAttemptStart(s));
      trackResumeTitle(st, s, h, requestResumeTitle(s, h.sessionId, knownCwdMatchingStore(s.cwd, h.filePath)));
      s.resuming = true;
      st.post({ type: "resumeHydrationState", tabId: s.tabId, phase: "loading" });
      try {
        await runResumeHydration(st, s, h);
      } catch (e) {
        output.appendLine(`[${s.title}] resume retry 失敗: ${String(e)}`);
        failUncommittedHydration(st, s, h, e);
      }
      break;
    }
  }
}

interface DraftEffectSink {
  guardrailRefresh: boolean;
  guardrailTick: boolean;
  resolveOwner: { sessionId: string; logicalGeneration: number } | null;
  commandsTouched: boolean;
  liveTurnCompleted: boolean;
}

function applyDraftEffects(effects: readonly FoldEffect[], sink: DraftEffectSink): void {
  for (const effect of effects) {
    switch (effect.type) {
      case "log":
        output.appendLine(effect.message);
        break;
      case "schedule_guardrail_refresh":
        sink.guardrailRefresh = true;
        break;
      case "schedule_guardrail_tick":
        sink.guardrailTick = true;
        break;
      case "post_commands":
        sink.commandsTouched = true;
        break;
      case "resolve_owner":
        sink.resolveOwner = {
          sessionId: effect.sessionId,
          logicalGeneration: effect.logicalGeneration,
        };
        break;
      case "refresh_tab_title":
      case "schedule_transcript_time_buckets":
        break;
      case "post_events":
      case "schedule_work_model_post":
      case "schedule_semantic_model_post":
        output.appendLine(`[hydration] draft fold が抑止対象の effect を出した: ${effect.type}`);
        break;
      default: {
        const unhandled: never = effect;
        output.appendLine(`[hydration] 未知の FoldEffect を破棄: ${JSON.stringify(unhandled)}`);
        break;
      }
    }
  }
}

export function createHydrationDraft(s: Session): EventFoldDraft {
  return {
    tabId: s.tabId,
    title: s.title,
    generation: s.generation,
    logicalGeneration: s.logicalGeneration,
    expectedConversationId: s.expectedConversationId,
    detachedConversationIds: s.detachedConversationIds,
    conversation: s.conversation,
    ...freshFoldState(),
    get cliStartedAt() { return s.cliStartedAt; },
    commands: [...s.commands],
    auth: s.auth,
    models: s.models,
    lastContextTotalTokens: s.lastContextTotalTokens,
    liveDelegationAgentIds: new Set<string>(),
    liveDelegationRev: s.liveDelegationRev,
    childSpans: s.childSpans,
    titleRefreshed: s.titleRefreshed,
    titleRefreshing: s.titleRefreshing,
    resuming: true,
    closed: false,
  };
}

function commitHydrationDraft(s: Session, draft: EventFoldDraft, commandsTouched: boolean): void {
  s.seq = draft.seq;
  s.lastEventTimestamp = draft.lastEventTimestamp;
  s.timestampContractViolations = draft.timestampContractViolations;
  s.carriedGapBoundaries = draft.carriedGapBoundaries;
  s.sessionFacts = draft.sessionFacts;
  s.guardrail = draft.guardrail;
  s.liveGuardrailSignalIds = draft.liveGuardrailSignalIds;
  s.guardrailLiveSince = draft.guardrailLiveSince;
  s.auth = draft.auth;
  adoptFallbackModel(s, s.modelFallback, draft.modelFallback);
  s.modelFallback = draft.modelFallback;
  s.lastContextTotalTokens = draft.lastContextTotalTokens;
  if (commandsTouched) s.commands = draft.commands;
  s.liveDelegationAgentIds = draft.liveDelegationAgentIds;
  s.liveDelegationRev = draft.liveDelegationRev;
  s.backgroundActivity = draft.backgroundActivity;
  s.workModel = draft.workModel;
  s.evidenceIndex = draft.evidenceIndex;
  s.events = draft.events;
}

function restoredRecordUuid(body: NormalizedEventBody): string | undefined {
  if (body.kind === "assistant_message_uuid") return body.uuid;
  if (body.kind === "user_message") return body.uuid;
  return undefined;
}

export function restoredMessagePlan(
  messages: readonly TranscriptMessage[],
  history: { readonly events: readonly HistoryEvent[] }
): { head: TranscriptMessage[]; after: Map<string, TranscriptMessage[]>; atTurnStart: Map<HistoryEvent, TranscriptMessage[]>; tail: TranscriptMessage[] } {
  const drawnOrder: string[] = [];
  const laisoraTurns = new Map<number, HistoryEvent>();
  const ownTurnUuids = new Set<string>();
  const current = new Set(currentGenerationRecords(history.events));
  for (const ev of history.events) {
    if (current.has(ev) && ev.body.kind === "turn_started" && ev.body.laisoraInput === true && ev.body.laisoraWake !== true) laisoraTurns.set(ev.timestamp, ev);
    if (ev.body.kind === "local_command_output" && ev.body.handoffNotice === undefined && ev.body.uuid !== undefined) ownTurnUuids.add(ev.body.uuid);
    const uuid = restoredRecordUuid(ev.body);
    if (uuid !== undefined && !("priorGeneration" in ev.body && ev.body.priorGeneration === true)) drawnOrder.push(uuid);
  }
  const drawn = new Set(drawnOrder);
  let head: TranscriptMessage[] = [];
  const after = new Map<string, TranscriptMessage[]>();
  const atTurnStart = new Map<HistoryEvent, TranscriptMessage[]>();
  let pending = head;
  for (const m of messages) {
    if (m.role !== "system" && m.restoredApproval === undefined && m.uuid !== undefined && drawn.has(m.uuid)) {
      if (pending === head && head.length > 0) {
        const preceding = drawnOrder[drawnOrder.indexOf(m.uuid) - 1];
        if (preceding !== undefined) {
          after.set(preceding, [...(after.get(preceding) ?? []), ...head]);
          head = [];
        }
      }
      pending = after.get(m.uuid) ?? [];
      after.set(m.uuid, pending);
      continue;
    }
    const start = drawn.size > 0 && m.role === "system" && (m.uuid === undefined || !ownTurnUuids.has(m.uuid)) ? laisoraTurns.get(m.timestamp) : undefined;
    if (start !== undefined) {
      pending = atTurnStart.get(start) ?? [];
      atTurnStart.set(start, pending);
    }
    pending.push(m);
  }
  return { head: drawn.size === 0 ? [] : head, after, atTurnStart, tail: drawn.size === 0 ? messages.slice(-REPLAY_MESSAGE_MAX) : [] };
}

function replayedMessageEvent(m: TranscriptMessage): NormalizedEventBody {
  return {
    kind: "replayed_message",
    role: m.role,
    text: m.text,
    uuid: m.uuid,
    ...(m.restoredApproval ? { restoredApproval: m.restoredApproval } : {}),
    ...(m.imageRefs && m.imageRefs.length > 0 ? { imageRefs: m.imageRefs } : {}),
    ...(m.model ? { model: m.model } : {}),
    ...(m.timestamp > 0 ? { recordedAt: m.timestamp } : {}),
    ...(m.remote ? { remote: true } : {}),
  };
}

async function visitYielding<T>(
  items: readonly T[],
  visit: (item: T) => "continue" | "stop",
  invalidated: () => boolean
): Promise<"complete" | "stopped" | "invalidated"> {
  const maybeYield = createParseYielder();
  for (const item of items) {
    if (visit(item) === "stop") return "stopped";
    const pending = maybeYield();
    if (pending) {
      await pending;
      if (invalidated()) return "invalidated";
    }
  }
  return "complete";
}

export async function foldHistoryEvents(
  draft: EventFoldDraft,
  history: { events: readonly HistoryEvent[] },
  visit: (step: FoldEventResult, ev: HistoryEvent) => "continue" | "stop",
  invalidated: () => boolean,
  untimedAt?: number
): Promise<"complete" | "stopped" | "invalidated"> {
  return visitYielding(currentGenerationRecords(history.events), (ev) => {
    const step = foldEventState(draft, ev.body, undefined, {
      timestamp: isObservedTime(ev.timestamp) || draft.lastEventTimestamp !== undefined ? ev.timestamp : untimedAt ?? ev.timestamp,
      hostArtifacts: ev.hostArtifacts,
      gapBoundaries: ev.gapBoundaries,
      suppressPost: true,
    });
    return visit(step, ev);
  }, invalidated);
}

export function hydrationLastActivity(draft: Pick<EventFoldDraft, "evidenceIndex" | "lastEventTimestamp">): number {
  return timeBucketLastActivity(draft.evidenceIndex.timeBuckets) ?? draft.lastEventTimestamp ?? Date.now();
}

export function markHydrationEnd(draft: Pick<EventFoldDraft, "evidenceIndex" | "lastEventTimestamp" | "workModel">): void {
  const lastActivity = hydrationLastActivity(draft);
  draft.workModel = markHydrationUnconfirmed(draft.workModel, lastActivity);
  draft.evidenceIndex = { ...draft.evidenceIndex, timeBuckets: markTimeBucketsUnconfirmed(draft.evidenceIndex.timeBuckets, lastActivity) };
}

export function earliestRecordedTime(
  messages: readonly TranscriptMessage[],
  history: { readonly events: readonly HistoryEvent[] }
): number | undefined {
  let earliest: number | undefined;
  for (const at of [...messages.map((m) => m.timestamp), ...currentGenerationRecords(history.events).map((ev) => ev.timestamp)]) {
    if (isObservedTime(at) && (earliest === undefined || at < earliest)) earliest = at;
  }
  return earliest;
}

export async function readRestoredRecords(
  filePath: string,
  sessionId: string,
  readSet: ResumeReadSet | undefined,
  parentRecords: ParentRecordSource | undefined,
  capturedTranscript?: SessionTranscript,
  usageRead: { usageScanOwner?: UsageScanOwner; largeChildUsage?: "defer" } = {}
): Promise<{ transcript: SessionTranscript; history: SessionHistoryRead }> {
  const transcript = capturedTranscript ?? await readSessionTranscript(filePath, isInSessionStore, readSet, sessionId, parentRecords);
  const history = await readSessionHistory(filePath, isInSessionStore, {
    ...usageRead,
    ...(readSet === undefined ? {} : { resumeReadSet: readSet }),
    generationSessionId: sessionId,
    parentRecords,
  });
  return { transcript, history };
}

function restoredReadNotices(
  transcript: Pick<SessionTranscript, "messages" | "readError" | "malformedLineCount">,
  history: Pick<SessionHistoryRead, "events" | "readError" | "subagentsReadError" | "malformedLineCount">
): NormalizedEventBody[] {
  if (transcript.readError || history.readError) {
    const err = transcript.readError ?? history.readError;
    const nothingRead = history.events.length === 0 && transcript.messages.length === 0;
    return [{
      kind: "error",
      message: nothingRead
        ? l10n.t("Could not read the past log ({0}). Resuming without history (the CLI-side resume continues).", String(err))
        : l10n.t(
            "Could not read the past log ({0}). Resuming with only the part that could be read (the CLI-side resume continues).",
            String(err)
          ),
      fatal: false,
    }];
  }
  if (history.subagentsReadError) {
    return [{
      kind: "error",
      message: l10n.t(
        "Could not read the subagent record list ({0}). Subagent work is not included in the history (the CLI-side resume continues).",
        history.subagentsReadError
      ),
      fatal: false,
    }];
  }
  if (transcript.malformedLineCount > 0 || history.malformedLineCount > 0) {
    const count = Math.max(transcript.malformedLineCount, history.malformedLineCount);
    return [{
      kind: "error",
      message: l10n.t("{0} lines of the past log could not be read. Part of the history is missing.", count),
      fatal: false,
    }];
  }
  return [];
}

export async function foldRestoredRecords(
  draft: EventFoldDraft,
  transcript: Pick<SessionTranscript, "messages" | "readError" | "malformedLineCount">,
  history: Pick<SessionHistoryRead, "events" | "readError" | "subagentsReadError" | "malformedLineCount">,
  visit: (step: FoldEventResult) => "continue" | "stop",
  invalidated: () => boolean,
  writesLost: WritesLostShown | undefined
): Promise<"complete" | "stopped" | "invalidated"> {
  const launchers = unknownLaunchers(draft.restoredAgents ?? [], currentGenerationRecords(history.events));
  draft.workModel = seedUnknownLauncherOwners(draft.workModel, launchers);
  draft.evidenceIndex = { ...draft.evidenceIndex, timeBuckets: seedUnknownLaunchers(draft.evidenceIndex.timeBuckets, launchers) };
  const plan = restoredMessagePlan(transcript.messages, history);
  const untimedAt = earliestRecordedTime(transcript.messages, history);
  const foldBody = (body: NormalizedEventBody, own?: number): "continue" | "stop" => {
    const timestamp = isObservedTime(own) ? own : draft.lastEventTimestamp === undefined ? untimedAt : undefined;
    return visit(foldEventState(draft, body, undefined, {
      ...(timestamp === undefined ? {} : { timestamp }),
      suppressPost: true,
    }));
  };
  const foldMessages = (messages: readonly TranscriptMessage[]): "continue" | "stop" => {
    for (const m of messages) if (foldBody(replayedMessageEvent(m), m.timestamp) === "stop") return "stop";
    return "continue";
  };
  if (foldMessages(plan.head) === "stop") return "stopped";
  const folded = await foldHistoryEvents(
    draft,
    history,
    (step, ev) => {
      if (visit(step) === "stop") return "stop";
      const starting = plan.atTurnStart.get(ev);
      if (starting !== undefined) {
        plan.atTurnStart.delete(ev);
        if (foldMessages(starting) === "stop") return "stop";
      }
      const uuid = restoredRecordUuid(ev.body);
      const following = uuid === undefined ? undefined : plan.after.get(uuid);
      if (uuid === undefined || following === undefined) return "continue";
      plan.after.delete(uuid);
      return foldMessages(following);
    },
    invalidated,
    untimedAt
  );
  if (folded !== "complete") return folded;
  for (const notice of restoredReadNotices(transcript, history)) if (foldBody(notice) === "stop") return "stopped";
  const rest = await visitYielding([...[...plan.atTurnStart.values(), ...plan.after.values()].flat(), ...plan.tail], (m) => foldMessages([m]), invalidated);
  if (rest !== "complete") return rest;
  if (writesLost !== undefined && foldBody({ kind: "session_writes_lost", ...writesLost }) === "stop") return "stopped";
  return "complete";
}

function restoredWritesLostOf(lookups: readonly WritesLostLookup[]): WritesLostShown | undefined {
  return writesLostNoticeOn() ? restoredWritesLostIn(extensionContext?.globalState, lookups) : undefined;
}

function replayJournalInto(
  draft: EventFoldDraft,
  journal: readonly HydrationJournalEntry[],
  from: number,
  to: number,
  sink: DraftEffectSink
): number {
  if (journal.slice(from, to).some((e) => e.partial.provenance?.path === "live" && e.partial.kind === "turn_completed")) {
    sink.liveTurnCompleted = true;
  }
  return replayJournalEntries(draft, journal, from, to, (_entry, fold) => applyDraftEffects(fold().effects, sink));
}

interface CliFirst {
  started: Promise<void>;
  releaseAfterReads?: () => void;
}

const RESUME_CLI_FIRST_WAIT_MS = 3000;
const RESUME_FOREGROUND_PARSE_RESERVE_MS = RESUME_CLI_FIRST_WAIT_MS + 2000;
const resumeCliStarts = new Map<Promise<void>, number>();

async function afterResumeCliStarts(own: Promise<void>): Promise<"started" | "timeout"> {
  let ownSettled = false;
  const ownUntil = Date.now() + RESUME_CLI_FIRST_WAIT_MS;
  resumeCliStarts.set(own, ownUntil);
  void own.then(() => {
    ownSettled = true;
    resumeCliStarts.delete(own);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    for (;;) {
      const now = Date.now();
      for (const [start, until] of resumeCliStarts) if (until <= now) resumeCliStarts.delete(start);
      if (resumeCliStarts.size === 0 || now >= ownUntil) break;
      const nearest = Math.min(ownUntil, ...resumeCliStarts.values());
      await Promise.race([
        Promise.allSettled(resumeCliStarts.keys()),
        new Promise<void>((resolve) => { timer = setTimeout(resolve, nearest - now); }),
      ]);
      clearTimeout(timer);
    }
  } finally {
    clearTimeout(timer);
  }
  return ownSettled ? "started" : "timeout";
}

function lastObservedTime(events: readonly HistoryEvent[]): number | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    if (isObservedTime(events[i].timestamp)) return events[i].timestamp;
  }
  return undefined;
}

interface ResumeTitleState {
  title: string;
  autoTitled: boolean;
}

interface ResumeTitleRequest {
  pending: Promise<string | undefined>;
  issued: ResumeTitleState;
  issuedWhileHeld: boolean;
}

function titleStateOf(s: Session): ResumeTitleState {
  return { title: s.title, autoTitled: s.autoTitled };
}

function requestResumeTitle(s: Session, sessionId: string, likelyDir: string | undefined): ResumeTitleRequest {
  return {
    pending: sessionSummaryOf(sessionId, likelyDir).catch((error: unknown) => {
      output.appendLine(`[${s.title}] resume title lookup failed: ${String(error)}`);
      return undefined;
    }),
    issued: titleStateOf(s),
    issuedWhileHeld: holdsChosenTitle(s),
  };
}

function trackResumeTitle(st: SessionStore, s: Session, h: ResumeHydration, request: ResumeTitleRequest): void {
  const { pending, issued, issuedWhileHeld } = request;
  h.summary = pending;
  h.titleAtResolve = undefined;
  void pending.then((summary) => {
    if (h.summary !== pending || issuedWhileHeld || s.title !== issued.title || s.autoTitled !== issued.autoTitled) return;
    h.titleAtResolve = issued;
    try {
      if (summary === undefined || hydrationInvalidated(st, s, h) || holdsChosenTitle(s)) return;
      s.adoptAutoTitle(summary, h.sessionId);
      h.titleAtResolve = titleStateOf(s);
      st.post({ type: "tabRenamed", tabId: s.tabId, title: s.title });
    } catch (error) {
      output.appendLine(`[${s.title}] resume early title failed: ${String(error)}`);
    }
  });
}

function endParseClaim(s: Session, claim: ParentParseClaim): void {
  if (s.resumeParseClaim === claim) s.resumeParseClaim = undefined;
  claim.drop();
}

export function bringResumeForward(s: Session): void {
  s.resumeParseClaim?.bringForward(RESUME_FOREGROUND_PARSE_RESERVE_MS);
}

async function runResumeHydration(
  st: SessionStore,
  s: Session,
  h: ResumeHydration,
  capturedTranscript?: SessionTranscript,
  startedAt = Date.now(),
  cliFirst?: CliFirst,
  parseClaim: ParentParseClaim = claimParentParseTurn(0)
): Promise<void> {
  const lagProbe = startLoopLagProbe();
  s.resumeParseClaim = parseClaim;
  try {
    await runResumeHydrationStages(st, s, h, capturedTranscript, startedAt, lagProbe, cliFirst, parseClaim);
  } finally {
    endParseClaim(s, parseClaim);
    lagProbe.stop();
  }
}

async function fillHandoffSourceTitle(st: SessionStore, s: Session, likelyDir: string | undefined): Promise<void> {
  const source = s.handoffSource;
  if (source === undefined) return;
  try {
    const title = await sessionDisplayTitleOf(source.sessionId, likelyDir);
    if (title === undefined || s.closed || s.handoffSource !== source) return;
    s.handoffSource = { ...source, title };
    st.post({ type: "handoffSourceTitle", tabId: s.tabId, sourceSessionId: source.sessionId, title });
  } catch (error) {
    output.appendLine(`[${s.title}] handoff source title failed: ${String(error)}`);
  }
}

async function runResumeHydrationStages(
  st: SessionStore,
  s: Session,
  h: ResumeHydration,
  capturedTranscript: SessionTranscript | undefined,
  startedAt: number,
  lagProbe: LoopLagProbe,
  cliFirst: CliFirst | undefined,
  parseClaim: ParentParseClaim
): Promise<void> {
  const stages: string[] = [];
  let stageT0 = Date.now();
  let stageCpu0 = hostCpuMs();
  const stage = (name: string): void => {
    const now = Date.now();
    const cpu = hostCpuMs();
    stages.push(`${name} ${now - stageT0}ms (cpu ${cpu - stageCpu0}ms)`);
    stageT0 = now;
    stageCpu0 = cpu;
  };
  const invalidated = (): boolean => hydrationInvalidated(st, s, h);
  const abort = (why: string): void => {
    output.appendLine(`[${s.title}] resume 中止: ${why}`);
    if (s.hydration !== h) {
      if (s.hydration === null) s.resuming = false;
      return;
    }
    s.finalizeHydrationFailure(h, "cancelled", sessionOpenInStore(st, s));
  };
  const yieldToCli = async (started: Promise<void>): Promise<boolean> => {
    stage(`cli(${await afterResumeCliStarts(started)})`);
    if (!invalidated()) return true;
    abort("CLI の起動を待つ間にセッションが変化しました");
    return false;
  };

  if (cliFirst !== undefined && cliFirst.releaseAfterReads === undefined && !await yieldToCli(cliFirst.started)) return;
  const contextUsageRead = handoffContextUsage().read(h.sessionId).catch((error) => {
    output.appendLine(`[${s.title}] handoff context usage could not be read: ${String(error)}`);
    return undefined;
  });
  let parentRecords: ParentRecordSource | undefined;
  let transcript: SessionTranscript;
  let history: SessionHistoryRead;
  let conversation: Awaited<ReturnType<typeof readConversationMessages>>;
  try {
    const turn = await parentRecordSource(h.filePath, h.readSet, parseClaim);
    parentRecords = turn.source;
    if (h.readSet !== undefined) stage("parse-turn");
    if (turn.timedOut) {
      output.appendLine(`[${s.title}] resume shared parse turn not reached after ${turn.waitedMs}ms; reading unshared`);
    }
    if (invalidated()) return abort("読み取りの順番待ちの間にセッションが変化しました");
    ({ transcript, history } = await readRestoredRecords(h.filePath, h.sessionId, h.readSet, parentRecords, capturedTranscript,
      { usageScanOwner: s.semantic.usageOwner, largeChildUsage: "defer" }));
    stage(capturedTranscript === undefined ? "transcript+history" : "history");
    if (invalidated()) return abort("履歴読み取り中にセッションが変化しました");
    conversation = await readConversationMessages(h.filePath, isInSessionStore, h.readSet, h.sessionId, parentRecords);
    stage("conversation");
    if (invalidated()) return abort("会話履歴読み取り中にセッションが変化しました");
  } finally {
    // Frees the parsed parent: this async frame stays alive through the fold.
    parentRecords?.release();
    parseClaim.parsed();
  }
  const forkEnvelope = conversation.handoffEnvelope?.snapshot.forkSessionId === h.sessionId ? conversation.handoffEnvelope : undefined;

  const { title, messages } = transcript;
  s.recordedModel = transcript.recordedModel ?? s.recordedModel;
  if (transcript.readError) {
    output.appendLine(`[${s.title}] resume transcript read failed: ${transcript.readError}`);
  } else if (
    transcript.coverage.summary !== "complete" ||
    transcript.coverage.details !== "complete"
  ) {
    output.appendLine(
      `[${s.title}] resume transcript incomplete: malformed=${transcript.malformedLineCount} ` +
        `omittedMessages=${transcript.coverage.omittedMessageCount ?? 0}`
    );
  }
  const resolvedTitle = (await h.summary) ?? title;
  stage("title");
  if (invalidated()) return abort("タイトル解決中にセッションが変化しました");

  if (history.readError) {
    output.appendLine(`[${s.title}] resume history read failed: ${history.readError}`);
  } else if (history.subagentsReadError) {
    output.appendLine(`[${s.title}] resume history subagents/ read failed: ${history.subagentsReadError}`);
  } else if (history.coverage.summary !== "complete" || history.coverage.details !== "complete") {
    output.appendLine(`[${s.title}] resume history incomplete: malformed=${history.malformedLineCount}`);
  }
  if (history.coverage.ancestorUsageReadError !== undefined) {
    output.appendLine(
      `[${s.title}] resume history earlier-conversation record read failed (child usage not counted, ` +
        `reachesGeneration=${history.coverage.ancestorUsageReachesGeneration === true}): ${history.coverage.ancestorUsageReadError}`
    );
  }

  const restored = await readSubagentAgents(h.filePath, isInSessionStore);
  stage("subagents");
  if (invalidated()) return abort("階層読み取り中にセッションが変化しました");
  output.appendLine(
    `[${s.title}] resume subagents: meta=${restored.metaCount} malformed=${restored.malformedMetaCount} ` +
      `transcripts=${restored.transcriptsRead} readFailed=${restored.transcriptReadFailureCount} ` +
      `omitted=${restored.omittedTranscriptCount} bytes=${restored.bytesRead} ` +
      `${restored.elapsedMs}ms${restored.readError ? ` error=${restored.readError}` : ""}`
  );

  if (cliFirst?.releaseAfterReads !== undefined) {
    h.arrivalTimestamp ??= lastObservedTime(history.events);
    if (h.arrivalTimestamp !== undefined) {
      cliFirst.releaseAfterReads();
      if (!await yieldToCli(cliFirst.started)) return;
    }
  }

  const forkCapturedAt = forkEnvelope === undefined ? Number.NaN : Date.parse(forkEnvelope.snapshot.capturedAt);
  const writesLost = restoredWritesLostOf([
    { sessionId: h.sessionId },
    ...(forkEnvelope !== undefined && Number.isFinite(forkCapturedAt) ? [{ sessionId: forkEnvelope.snapshot.sourceSessionId, markedBy: forkCapturedAt }] : []),
  ]);
  const draft = createHydrationDraft(s);
  draft.childSpans = childSpansOf(restored.agents, restored.readAt);
  draft.restoredAgents = restored.agents;
  const sink: DraftEffectSink = {
    guardrailRefresh: false,
    guardrailTick: false,
    resolveOwner: null,
    commandsTouched: false,
    liveTurnCompleted: false,
  };
  const folded = await foldRestoredRecords(
    draft,
    transcript,
    history,
    (step) => {
      applyDraftEffects(step.effects, sink);
      return "continue";
    },
    invalidated,
    writesLost
  );
  stage("fold");
  if (folded === "invalidated") return abort("履歴集計中にセッションが変化しました");
  draft.workModel = mergeHistoryCoverage(draft.workModel, history);
  draft.evidenceIndex = { ...draft.evidenceIndex, hash: evidenceIndexHash(draft.evidenceIndex) };
  stage("evidence");

  draft.workModel = markRestoredSubagentGaps(draft.workModel, history, restored);
  markHydrationEnd(draft);

  const anchors = messages
    .map((m) => m.uuid)
    .filter((u): u is string => typeof u === "string" && u.length > 0);

  if (forkEnvelope !== undefined) {
    const restoredContextUsage = restoredHandoffContextUsage(await contextUsageRead);
    stage("handoff-source");
    if (invalidated()) return abort("引き継ぎ元の情報の読み取り中にセッションが変化しました");
    const unreadableLineCount = restoredHandoffUnreadableLineCount(extensionContext?.globalState.get(handoffUnreadableLinesKey(h.sessionId)));
    s.handoffSource = handoffSourceSnapshot(h.sessionId, {
      sessionId: forkEnvelope.snapshot.sourceSessionId,
      compact: forkEnvelope.snapshot.compact,
      contextUsage: restoredContextUsage,
      utteranceCount: forkEnvelope.userUtterances.length,
      unreadableLineCount,
    });
  }

  draft.generation = s.generation;

  let cursor = 0;
  let dropped = 0;
  while (h.journal.length - cursor > HYDRATION_SWITCHOVER_MAX) {
    const end = Math.min(h.journal.length - HYDRATION_SWITCHOVER_MAX, cursor + HYDRATION_DRAIN_BATCH);
    dropped += replayJournalInto(draft, h.journal, cursor, end, sink);
    cursor = end;
    await new Promise<void>((resolve) => setImmediate(resolve));
    if (invalidated()) return abort("journal 整理中にセッションが変化しました");
  }

  dropped += replayJournalInto(draft, h.journal, cursor, h.journal.length, sink);
  stage(`journal(${h.journal.length})`);
  draft.timestampContractViolations += dropped;
  h.buffering = false;
  h.phase = "complete";
  h.liveCommitCursor = h.journal.length;
  commitHydrationDraft(s, draft, sink.commandsTouched);
  if (conversation.continuedWorkSummary === true && !invalidated()) s.continuedWorkSummary = true;
  refreshFallbackAppliedModel(st, s);
  s.restoredAgents = restored.agents;
  s.childSpans = draft.childSpans;
  s.restoredWritesLost = { sessionId: h.sessionId, notice: writesLost };
  s.hydrationCoverageUnconfirmed = false;
  s.conversationAnchorUuids = anchors;
  h.journal.length = 0;
  h.liveCommitCursor = 0;
  try {
    registerConversationHistory(historyScopeKey(s), conversation.messages, currentScopeMax());
    output.appendLine(conversationHistoryRegisteredLogLine(s.title, conversation));
  } catch (error) {
    releaseConversationHistory(historyScopeKey(s));
    output.appendLine(`[${s.title}] 会話履歴の登録に失敗: ${String(error)}`);
  }
  const titleAtResolve = h.titleAtResolve;
  if (
    titleAtResolve !== undefined &&
    s.title === titleAtResolve.title &&
    s.autoTitled === titleAtResolve.autoTitled &&
    !holdsChosenTitle(s)
  ) {
    if (resolvedTitle) {
      s.adoptAutoTitle(resolvedTitle, h.sessionId);
    } else if (h.liveTitleCandidate) {
      s.adoptAutoTitle(h.liveTitleCandidate);
    }
  }
  stage("commit");
  s.semantic.setRosterSources(h.sessionId, history.rosterSources ?? []);
  const snapshot = s.snapshot();
  stage("snapshot");
  st.post({ type: "tabCleared", tab: snapshot });
  stage("post");
  output.appendLine(
    `[${s.title}] resume 全文表示: ${Date.now() - startedAt}ms（${stages.join(" / ")}` +
      ` / loop lag 最大 ${lagProbe.maxLagMs()}ms 計 ${lagProbe.blockedMs()}ms）`
  );
  s.resuming = false;
  if (forkEnvelope !== undefined) void fillHandoffSourceTitle(st, s, knownCwdMatchingStore(s.cwd, h.filePath));

  s.flushHydrationPosts(h);
  if (sink.guardrailRefresh) s.guardrailRunner.scheduleGuardrailRefresh();
  if (sink.guardrailTick) s.guardrailRunner.scheduleGuardrailTick();
  if (sink.resolveOwner !== null) {
    s.resolveOwnerFromAuthStatus(sink.resolveOwner.sessionId, sink.resolveOwner.logicalGeneration);
  }
  s.semantic.seedTranscriptTimeBuckets(h.filePath, h.sessionId, history, restored);
  s.semantic.scheduleTranscriptTimeBuckets();
  void s.semantic.loadDeferredChildUsage(history.deferredChildUsage ?? [])
    .catch((error: unknown) => output.appendLine(`[${s.title}] deferred child usage failed: ${String(error)}`));
  if (sink.liveTurnCompleted && !s.titleRefreshed && !s.titleRefreshing && !s.closed) {
    s.titleRefreshing = true;
    void refreshTabTitle(s);
  }
}

const RESUME_LOOP_LAG_TICK_MS = 20;
export interface LoopLagProbe {
  maxLagMs: () => number;
  blockedMs: () => number;
  stop: () => void;
}
export function startLoopLagProbe(onTick?: (lagMs: number, at: number) => void): LoopLagProbe {
  let maxLag = 0;
  let blocked = 0;
  let last = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    const lag = now - last - RESUME_LOOP_LAG_TICK_MS;
    if (lag > maxLag) maxLag = lag;
    if (lag > RESUME_LOOP_LAG_TICK_MS) blocked += lag;
    last = now;
    onTick?.(lag, now);
  }, RESUME_LOOP_LAG_TICK_MS);
  timer.unref?.();
  return { maxLagMs: () => maxLag, blockedMs: () => blocked, stop: () => clearInterval(timer) };
}

export function hostCpuMs(): number {
  const used = process.cpuUsage();
  return Math.round((used.user + used.system) / 1000);
}
