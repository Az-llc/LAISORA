import { CACHE_TTL_MS, cacheWriteTtl } from "./cache-ttl-cost";
import type { CacheTtl } from "./claude-prices";
import { appendRecordPart, joinRecordTexts, withoutRetracted, type RecordTextPart } from "./commit-boundary";
import { resolveSettingGroup } from "./configuration-defaults";
import { askBlocksIn } from "./markdown-ast";
import { planCurrentSteps } from "./plan-steps";
import type { HandoffNoticeFacts } from "./steering-envelope";
import {
  HANDOFF_AUTO_SETTING_KEYS,
  isHandoffAutoSettingValue,
  type AssistantUsage,
  type HandoffContextUsage,
  type HandoffAutoSettings,
  type HandoffAutoNotice,
  type HandoffAutoStart,
  type NormalizedEvent,
} from "./protocol";

export const CACHE_EXPIRY_LEAD_MS = 5 * 60_000;
export const CACHE_EXPIRY_MIN_TOTAL_TOKENS = 100_000;

export function resolveHandoffAutoSettings(read: (key: string) => unknown): HandoffAutoSettings {
  return resolveSettingGroup<HandoffAutoSettings>(HANDOFF_AUTO_SETTING_KEYS, isHandoffAutoSettingValue, read);
}

const measured = (value: number | undefined): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

export function autoHandoffThreshold(settings: Pick<HandoffAutoSettings, "mode" | "percent" | "tokens">, autoCompactThreshold: number | undefined): number | undefined {
  if (!measured(autoCompactThreshold)) return undefined;
  return settings.mode === "ratio" ? Math.floor(autoCompactThreshold * settings.percent / 100) : Math.min(settings.tokens, autoCompactThreshold);
}

export type HandoffOrigin = { postTokens: number | undefined } | undefined;

export type SizeAutoDecision =
  | { action: "start"; start: Extract<HandoffAutoStart, { trigger: "size" }> }
  | { action: "origin_too_large"; postTokens: number; threshold: number };

export function sizeAutoDecision(settings: HandoffAutoSettings, usage: { totalTokens?: number; autoCompactThreshold?: number }, origin: HandoffOrigin): SizeAutoDecision | undefined {
  if (!settings.enabled || !measured(usage.totalTokens)) return undefined;
  const threshold = autoHandoffThreshold(settings, usage.autoCompactThreshold);
  if (threshold === undefined || usage.totalTokens < threshold) return undefined;
  if (origin !== undefined) {
    if (origin.postTokens === undefined) return undefined;
    if (origin.postTokens > threshold / 2) return { action: "origin_too_large", postTokens: origin.postTokens, threshold };
  }
  return { action: "start", start: { trigger: "size", totalTokens: usage.totalTokens, threshold } };
}

export function sizeAutoStart(settings: HandoffAutoSettings, usage: { totalTokens?: number; autoCompactThreshold?: number }, origin: HandoffOrigin): Extract<HandoffAutoStart, { trigger: "size" }> | undefined {
  const decision = sizeAutoDecision(settings, usage, origin);
  return decision?.action === "start" ? decision.start : undefined;
}

export function handoffOriginOf(source: { contextUsage?: HandoffContextUsage } | undefined): HandoffOrigin {
  if (source === undefined) return undefined;
  const after = source.contextUsage?.after;
  return { postTokens: typeof after === "object" && after !== null ? after.totalTokens : undefined };
}

export function postTurnMeasurement(measuredAfterTurnEnds: number, turnEnds: number): boolean {
  return measuredAfterTurnEnds === turnEnds;
}

export function cacheTtlOfUsage(usage: AssistantUsage | undefined): CacheTtl | undefined {
  return usage === undefined ? undefined : cacheWriteTtl([usage]) ?? undefined;
}

export function cacheExpiryDeadline(response: { at: number; usage: AssistantUsage } | undefined): { at: number; expiresAt: number } | undefined {
  if (response === undefined || cacheTtlOfUsage(response.usage) !== "1h") return undefined;
  const expiresAt = response.at + CACHE_TTL_MS["1h"];
  return { at: expiresAt - CACHE_EXPIRY_LEAD_MS, expiresAt };
}

export function cacheExpiryWindow(
  settings: HandoffAutoSettings,
  response: { at: number; usage: AssistantUsage } | undefined,
  totalTokens: number | undefined,
): { at: number; expiresAt: number; totalTokens: number } | undefined {
  const deadline = cacheExpiryDeadline(response);
  if (!settings.cacheExpiryEnabled || deadline === undefined || !measured(totalTokens) || totalTokens < CACHE_EXPIRY_MIN_TOTAL_TOKENS) return undefined;
  return { ...deadline, totalTokens };
}

export function cacheExpiryAutoStart(input: {
  settings: HandoffAutoSettings;
  totalTokens: number | undefined;
  response: { at: number; usage: AssistantUsage } | undefined;
  lastUserSendAt: number | undefined;
  unfinishedWork: boolean;
  now: number;
}): Extract<HandoffAutoStart, { trigger: "cache_expiry" }> | undefined {
  const window = cacheExpiryWindow(input.settings, input.response, input.totalTokens);
  if (window === undefined || !input.unfinishedWork) return undefined;
  if (input.lastUserSendAt !== undefined && input.lastUserSendAt >= input.response!.at) return undefined;
  if (input.now < window.at || input.now >= window.expiresAt) return undefined;
  return { trigger: "cache_expiry", totalTokens: window.totalTokens, expiresAt: window.expiresAt };
}

export interface CurrentAutoStartInput {
  settings: HandoffAutoSettings;
  usage: { totalTokens?: number; autoCompactThreshold?: number };
  origin: HandoffOrigin;
  noticeSent: boolean;
  now: number;
}

export function currentAutoStart(candidate: HandoffAutoStart, input: CurrentAutoStartInput): HandoffAutoStart | undefined {
  if (candidate.trigger === "size") return sizeAutoStart(input.settings, input.usage, input.origin);
  if (!input.settings.cacheExpiryEnabled || !measured(input.usage.totalTokens)) return undefined;
  const expiresAt = candidate.expiresAt !== undefined && input.now < candidate.expiresAt ? candidate.expiresAt : undefined;
  if (!input.noticeSent && expiresAt === undefined) return undefined;
  return { trigger: "cache_expiry", totalTokens: input.usage.totalTokens, ...(expiresAt === undefined ? {} : { expiresAt }) };
}

export function noticedTurnEndCandidate(noticed: HandoffAutoStart["trigger"], usage: { totalTokens: number }, nextCacheExpiresAt: number | undefined): HandoffAutoStart {
  return noticed === "size"
    ? { trigger: "size", totalTokens: usage.totalTokens, threshold: 0 }
    : { trigger: "cache_expiry", totalTokens: usage.totalTokens, ...(nextCacheExpiresAt === undefined ? {} : { expiresAt: nextCacheExpiresAt }) };
}

export function planHasUnfinishedStep(blocks: Parameters<typeof planCurrentSteps>[0]): boolean {
  return planCurrentSteps(blocks).some((step) => step.status === "pending" || step.status === "in_progress");
}

export interface ContinueAfterHandoffInput {
  trigger: HandoffAutoStart["trigger"];
  planUnfinished: boolean;
  decisionPending: boolean;
}

export function continueAfterHandoff(input: ContinueAfterHandoffInput): boolean {
  return input.trigger === "size" && input.planUnfinished && !input.decisionPending;
}

export type HandoffContinueBlock = "not_started" | "setting_off" | "generation_changed" | "handed_off" | "gate_closed" | "turn_ran";

export function handoffContinueBlock(input: {
  firstStartSucceeded: boolean;
  settingOn: boolean;
  sameGeneration: boolean;
  handedOff: boolean;
  gate: AutoHandoffGateInput;
  turnsEnded: number;
}): HandoffContinueBlock | undefined {
  if (!input.firstStartSucceeded) return "not_started";
  if (!input.settingOn) return "setting_off";
  if (!input.sameGeneration) return "generation_changed";
  if (input.handedOff) return "handed_off";
  if (!autoHandoffGateOpen(input.gate)) return "gate_closed";
  if (input.turnsEnded !== 0) return "turn_ran";
  return undefined;
}

export function continueMissedLineShown(input: {
  settingOn: boolean;
  sent: boolean;
  sameGeneration: boolean;
  closed: boolean;
}): boolean {
  return input.settingOn && !input.sent && input.sameGeneration && !input.closed;
}

export type SourceTabCloseBlock = "setting_off" | "closed" | "draft" | "busy" | "background";

export function sourceTabCloseBlock(input: {
  settingOn: boolean;
  closed: boolean;
  gate: Pick<AutoHandoffGateInput, "composerHasText">;
  busy: boolean;
  background: BackgroundWork;
}): SourceTabCloseBlock | undefined {
  if (!input.settingOn) return "setting_off";
  if (input.closed) return "closed";
  if (input.gate.composerHasText) return "draft";
  if (input.busy) return "busy";
  if (backgroundWorkRunning(input.background)) return "background";
  return undefined;
}

export function decisionPendingSinceUserSend(events: readonly NormalizedEvent[]): boolean {
  const resolved = new Set<string>();
  const isUserSend = (ev: NormalizedEvent): boolean => (ev.kind === "user_message" && ev.cancelled !== true) || (ev.kind === "replayed_message" && ev.role === "user");
  let from = events.length;
  while (from > 0 && !isUserSend(events[from - 1])) from--;
  const since = events.slice(from);
  const wakeTurns = new Set(since.flatMap((ev) => ev.kind === "turn_started" && ev.laisoraWake === true ? [ev.turnId] : []));
  for (let i = since.length - 1; i >= 0; i--) {
    const ev = since[i];
    if (ev.kind === "approval_resolved") resolved.add(ev.requestId);
    else if (ev.kind === "approval_request" && ev.questions !== undefined && !resolved.has(ev.requestId)) return true;
  }
  const turns: RecordTextPart[][] = [];
  let parts: RecordTextPart[] = [];
  let turnId: string | undefined;
  const enterTurn = (next: string | undefined): void => {
    if (next === turnId) return;
    if (parts.length > 0) turns.push(parts);
    parts = [];
    turnId = next;
  };
  for (const ev of since) {
    if (ev.kind === "replayed_message" && ev.role === "assistant") {
      enterTurn(undefined);
      appendRecordPart(parts, { text: ev.text, uuid: ev.uuid ?? null, complete: true });
    } else if (ev.kind === "assistant_message_uuid" && !wakeTurns.has(ev.turnId)) {
      enterTurn(ev.turnId);
      appendRecordPart(parts, { text: "", uuid: ev.uuid });
    } else if (ev.kind === "assistant_text_delta" && ev.priorGeneration !== true && !wakeTurns.has(ev.turnId)) {
      enterTurn(ev.turnId);
      appendRecordPart(parts, ev.recordUuid === undefined ? { text: ev.text, uuid: null } : { text: ev.text, uuid: ev.recordUuid, complete: true });
    } else if (ev.kind === "assistant_retracted") {
      parts = withoutRetracted(parts, ev.uuids);
      for (let i = 0; i < turns.length; i++) turns[i] = withoutRetracted(turns[i], ev.uuids);
    }
  }
  if (parts.length > 0) turns.push(parts);
  return askBlocksIn(joinRecordTexts(turns.flat().map((part) => part.text))).some((ask) => ask.kind === "decide");
}

export interface CliActivity {
  idle: boolean;
  runningAgents: number;
  runningBackgroundTasks: number;
  runningExternalRuns: number;
  queuedMessages: number;
}

export interface AutoHandoffGateInput extends CliActivity {
  composerHasText: boolean;
  handoffRunning: boolean;
}

export type BackgroundWork = Pick<CliActivity, "runningAgents" | "runningBackgroundTasks" | "runningExternalRuns">;

export function backgroundWorkRunning(work: BackgroundWork): boolean {
  return work.runningAgents !== 0 || work.runningBackgroundTasks !== 0 || work.runningExternalRuns !== 0;
}

export function cliReplaceable(activity: CliActivity): boolean {
  return activity.idle && !backgroundWorkRunning(activity) && activity.queuedMessages === 0;
}

export function autoHandoffGateOpen(gate: AutoHandoffGateInput): boolean {
  return cliReplaceable(gate) && !gate.composerHasText && !gate.handoffRunning;
}

export type HeldCandidateStep = { action: "fire" } | { action: "hold"; heldByBackground: boolean } | { action: "drop" };

export function heldCandidateStep(heldByBackground: boolean, gate: AutoHandoffGateInput): HeldCandidateStep {
  if (autoHandoffGateOpen(gate)) return heldByBackground ? { action: "drop" } : { action: "fire" };
  const relayed = gate.runningAgents > 0 || gate.runningBackgroundTasks > 0;
  return { action: "hold", heldByBackground: heldByBackground || relayed };
}

const QUIET_AUTO_REFUSALS: readonly string[] = ["source_busy", "already_running"];

export function quietAutoRefusal(automatic: boolean, reason: string): boolean {
  return automatic && QUIET_AUTO_REFUSALS.includes(reason);
}

export interface AutoHandoffMemory {
  readonly generation: number;
  readonly started: boolean;
  readonly blocked: boolean;
  readonly userSentWhileBlocked: boolean;
  readonly notice?: { readonly facts: HandoffNoticeFacts; readonly at: number };
}

export function autoHandoffMemoryFor(memory: AutoHandoffMemory | undefined, generation: number): AutoHandoffMemory {
  return memory !== undefined && memory.generation === generation
    ? memory
    : { generation, started: false, blocked: false, userSentWhileBlocked: false };
}

export function autoHandoffAllowed(memory: AutoHandoffMemory): boolean {
  return !memory.started && !memory.blocked;
}

export function noteAutoHandoffStarted(memory: AutoHandoffMemory): AutoHandoffMemory {
  return { ...memory, started: true };
}

function withinNoticeLifetime(from: number, to: number): boolean {
  return to - from < CACHE_TTL_MS["1h"];
}

export function activeNotice(memory: AutoHandoffMemory, now: number): HandoffNoticeFacts | undefined {
  const notice = memory.notice;
  return notice !== undefined && withinNoticeLifetime(notice.at, now) ? notice.facts : undefined;
}

export function autoStartAction(memory: AutoHandoffMemory, now: number): "notice" | "handoff" {
  return activeNotice(memory, now) === undefined ? "notice" : "handoff";
}

export function noticeTrigger(facts: HandoffNoticeFacts): HandoffAutoStart["trigger"] {
  return facts.reason === "size" ? "size" : "cache_expiry";
}

export function noteHandoffNoticeSent(memory: AutoHandoffMemory, facts: HandoffNoticeFacts, at: number): AutoHandoffMemory {
  return { ...memory, notice: { facts, at } };
}

export function noteTurnEndAfterNotice(memory: AutoHandoffMemory, at: number): AutoHandoffMemory {
  const notice = memory.notice;
  if (notice === undefined || notice.at >= at) return memory;
  if (!withinNoticeLifetime(notice.at, at)) {
    const { notice: _stale, ...rest } = memory;
    return rest;
  }
  return { ...memory, notice: { ...notice, at } };
}

export function noticeInEvents(events: readonly NormalizedEvent[]): { facts: HandoffNoticeFacts; at: number; stopped: boolean } | undefined {
  let index = -1;
  for (let i = events.length - 1; i >= 0 && index < 0; i--) {
    const ev = events[i];
    if (ev.kind === "local_command_output" && ev.priorGeneration !== true && ev.handoffNotice !== undefined) index = i;
  }
  if (index < 0) return undefined;
  const card = events[index] as Extract<NormalizedEvent, { kind: "local_command_output" }>;
  let at = card.timestamp;
  for (let i = index + 1; i < events.length; i++) {
    const ev = events[i];
    if (ev.kind !== "turn_completed" || ev.timestamp <= at) continue;
    if (!withinNoticeLifetime(at, ev.timestamp)) break;
    at = ev.timestamp;
  }
  return { facts: card.handoffNotice!, at, stopped: card.handoffNoticeStopped === true };
}

export function autoStartDisplay(start: HandoffAutoStart, notice: HandoffNoticeFacts | undefined, noticeReason: (facts: HandoffNoticeFacts) => string): HandoffAutoStart | HandoffAutoNotice {
  return notice !== undefined && noticeTrigger(notice) === start.trigger ? { trigger: "notice", reason: noticeReason(notice) } : start;
}

export function noteNoticeFromEvents(memory: AutoHandoffMemory, events: readonly NormalizedEvent[]): AutoHandoffMemory {
  const found = noticeInEvents(events);
  if (found === undefined) return memory;
  const known = memory.notice !== undefined && memory.notice.at >= found.at ? memory : noteHandoffNoticeSent(memory, found.facts, found.at);
  return found.stopped ? noteNoticeTurnInterrupted(known) : known;
}

export function noteNoticeTurnInterrupted(memory: AutoHandoffMemory): AutoHandoffMemory {
  return { ...memory, started: true };
}

export function handoffNoticeFactsOf(start: HandoffAutoStart, todoItemId: string | undefined): HandoffNoticeFacts | undefined {
  const item = todoItemId === undefined ? {} : { todoItemId };
  if (start.trigger === "size") return { reason: "size", totalTokens: Math.round(start.totalTokens), threshold: Math.round(start.threshold), ...item };
  return start.expiresAt === undefined ? undefined : { reason: "cache_expiry", totalTokens: Math.round(start.totalTokens), expiresAt: Math.round(start.expiresAt), ...item };
}

export function noteAutoHandoffRefused(memory: AutoHandoffMemory): AutoHandoffMemory {
  return { ...memory, started: false };
}

export function noteHandoffSettled(memory: AutoHandoffMemory, completed: boolean): AutoHandoffMemory {
  return completed ? { ...memory, started: true } : { ...memory, blocked: true, userSentWhileBlocked: false };
}

export function autoHandoffPermitted(memory: AutoHandoffMemory, sessionId: string | undefined, handedOffSources: readonly string[]): boolean {
  return autoHandoffAllowed(memory) && sessionId !== undefined && !handedOffSources.includes(sessionId);
}

export const HANDED_OFF_SOURCES_KEY = "laisora.handoff.handedOffSources.v1";
export const HANDED_OFF_SOURCES_MAX = 2000;

export function handedOffSourcesOf(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string" && id.length > 0) : [];
}

export function rememberHandedOffSource(raw: unknown, sessionId: string, max = HANDED_OFF_SOURCES_MAX): { list: string[]; dropped: string[] } {
  const list = [...handedOffSourcesOf(raw).filter((id) => id !== sessionId), sessionId];
  const dropped = list.length > max ? list.splice(0, list.length - max) : [];
  return { list, dropped };
}

export function noteUserSend(memory: AutoHandoffMemory): AutoHandoffMemory {
  return memory.blocked ? { ...memory, userSentWhileBlocked: true } : memory;
}

export function noteTurnCompleted(memory: AutoHandoffMemory): AutoHandoffMemory {
  return memory.blocked && memory.userSentWhileBlocked ? { ...memory, blocked: false, userSentWhileBlocked: false } : memory;
}
