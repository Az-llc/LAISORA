import { fallbackTakesOverModel, foldModelFallback, isHistoryEvent, stampFallbackTurnOriginal } from "./protocol";
import type { ModelFallbackState, ModelInfo, RestoredAgent } from "./protocol";
import type { ClaudeConversation } from "./claudeHost";
import type { HostArtifactAccess } from "./artifact-access";
import type { HydrationJournalEntry } from "./resume-hydration";
import { applyActivityEvent, createBackgroundActivityState, type BackgroundActivityState } from "./background-activity";
import { attachTimeBucketRequestNumbers, foldTimeBuckets, inProgressStepOfDelegation } from "./time-buckets";
import { clearCancelledFirstHumanMessage, createEvidenceIndex, foldEvidence, type SemanticEvidenceIndex } from "./evidence-index";
import { windowEvents } from "./event-window";
import type { ChildTranscriptSpan } from "./spans";
import { createGuardrailState, foldGuardrail, isDelegationFoldEvent, pruneRetractedLiveIds, touchedSignalIds, type GuardrailState } from "./guardrail";
import {
  AuthStatus,
  EventProvenance,
  NormalizedEvent,
  NormalizedEventBody,
  SlashCommandInfo,
  isGuardrailOnlyEventKind,
  isInternalSlashCommand,
  isObservedTime,
  projectWorkEvent,
  requiresTimestamp,
  UNOBSERVED_TIME,
} from "./protocol";
import { foldSessionFacts, initialSessionFacts, type SessionFactsAccumulator } from "./session-facts";
import { backgroundAgentDispatch, backgroundTaskLaunchedSince, clearCancelledRequestHeadline, createWorkModelState, markEventLogTrimmed, noteChildUsage, reduceWorkModel, type WorkModelState } from "./work-model";
import { configuredEventLimit } from "./claude-settings";

export function trimEventLog(events: NormalizedEvent[], max = configuredEventLimit()): NormalizedEvent[] {
  return windowEvents(events, max).events;
}

export function reduceWorkModelSafely(
  previousState: WorkModelState,
  event: NormalizedEvent,
  reduce: typeof reduceWorkModel = reduceWorkModel
): { state: WorkModelState; error?: unknown } {
  try { return { state: reduce(previousState, event) }; }
  catch (error) {
    return {
      state: {
        ...previousState,
        coverage: {
          ...previousState.coverage,
          summary: "prefix-truncated",
          details: "prefix-truncated",
          reducerErrorCount: (previousState.coverage.reducerErrorCount ?? 0) + 1,
        },
      },
      error,
    };
  }
}

export type FoldEffect =
  | { type: "log"; message: string }
  | { type: "schedule_guardrail_refresh" }
  | { type: "schedule_guardrail_tick" }
  | { type: "post_commands"; tabId: string; commands: SlashCommandInfo[] }
  | { type: "resolve_owner"; sessionId: string; logicalGeneration: number }
  | { type: "refresh_tab_title" }
  | { type: "schedule_transcript_time_buckets" }
  | { type: "post_events"; tabId: string; events: NormalizedEvent[] }
  | { type: "schedule_work_model_post" }
  | { type: "schedule_semantic_model_post" };

export interface EventFoldDraft {
  tabId: string;
  title: string;
  generation: number;
  logicalGeneration: number;
  expectedConversationId: string | null;
  detachedConversationIds: ReadonlySet<string>;
  conversation?: ClaudeConversation | null;
  seq: number;
  lastEventTimestamp?: number;
  timestampContractViolations: number;
  carriedGapBoundaries: number[];
  sessionFacts: SessionFactsAccumulator;
  guardrail: GuardrailState;
  liveGuardrailSignalIds: Set<string>;
  guardrailLiveSince?: number;
  readonly cliStartedAt?: number;
  commands: SlashCommandInfo[];
  auth: AuthStatus | null;
  modelFallback?: ModelFallbackState;
  models?: ModelInfo[];
  appliedModel?: string;
  appliedEffort?: string | null;
  effectiveModel?: string | null;
  lastContextTotalTokens: number | null;
  liveDelegationAgentIds: Set<string>;
  liveDelegationRev: number;
  backgroundActivity: BackgroundActivityState;
  workModel: WorkModelState;
  evidenceIndex: SemanticEvidenceIndex;
  childSpans: readonly ChildTranscriptSpan[];
  restoredAgents?: readonly RestoredAgent[];
  events: NormalizedEvent[];
  titleRefreshed: boolean;
  titleRefreshing: boolean;
  resuming: boolean;
  closed: boolean;
}

export type FreshFoldState = Pick<EventFoldDraft,
  | "events" | "seq" | "lastEventTimestamp" | "timestampContractViolations" | "carriedGapBoundaries" | "sessionFacts"
  | "guardrail" | "liveGuardrailSignalIds" | "guardrailLiveSince" | "backgroundActivity" | "workModel" | "evidenceIndex">;

export function freshFoldState(): FreshFoldState {
  return {
    events: [],
    seq: 0,
    lastEventTimestamp: undefined,
    timestampContractViolations: 0,
    carriedGapBoundaries: [],
    sessionFacts: initialSessionFacts(),
    guardrail: createGuardrailState(),
    liveGuardrailSignalIds: new Set<string>(),
    guardrailLiveSince: undefined,
    backgroundActivity: createBackgroundActivityState(),
    workModel: createWorkModelState(),
    evidenceIndex: createEvidenceIndex(),
  };
}

export interface FoldEventResult {
  draft: EventFoldDraft;
  normalizedEvent: NormalizedEvent | null;
  effects: FoldEffect[];
}

export type EventMeta = {
  timestamp?: number;
  hostArtifacts?: HostArtifactAccess[];
  suppressPost?: boolean;
  gapBoundaries?: readonly number[];
  arrivalJudged?: boolean;
};

export function eventTime(partial: { kind: string; provenance?: EventProvenance }, own: number | undefined,
  last: number | undefined, arrivedAt: number): number | undefined {
  if (isObservedTime(own)) return own;
  if (partial.provenance?.path === "live") return Math.max(arrivedAt, last ?? UNOBSERVED_TIME);
  if (last === undefined) return arrivedAt;
  return requiresTimestamp(partial.kind) ? undefined : last;
}

export function stampEventMeta<M extends EventMeta>(partial: { kind: string; provenance?: EventProvenance }, meta: M | undefined,
  last: number | undefined, arrivedAt: number): (M & { timestamp: number }) | undefined {
  const at = eventTime(partial, meta?.timestamp, last, arrivedAt);
  return at === undefined ? undefined : { ...meta, timestamp: at } as M & { timestamp: number };
}

export function adoptFallbackModel(target: { appliedModel?: string; effectiveModel?: string | null },
  previous: ModelFallbackState | undefined, next: ModelFallbackState | undefined): void {
  if (next === undefined || !fallbackTakesOverModel(previous, next)) return;
  target.appliedModel = next.appliedModel;
  target.effectiveModel = next.appliedModel;
}

export type ConversationDrop = "detached" | "stale";

export function conversationDrop(conversationId: string | undefined, detached: ReadonlySet<string>,
  expected: string | null): ConversationDrop | undefined {
  if (conversationId !== undefined && detached.has(conversationId)) return "detached";
  return conversationId && expected && conversationId !== expected ? "stale" : undefined;
}

export function dropLogLine(title: string, drop: ConversationDrop, kind: string): string {
  return `[${title}] [drop] ${drop === "detached" ? "detached conversation event" : "stale event from old conversation"}: ${kind}`;
}

export function missingTimestampLogLine(title: string, kind: string): string {
  return `[${title}] [contract] ${kind} に timestamp が無い（実時計で補完しない・破棄）`;
}

export function envelopeEvent(
  source: { conversation?: ClaudeConversation | null; generation: number },
  partial: NormalizedEventBody & { provenance?: EventProvenance },
  conversationId: string | undefined,
  seq: number,
  timestamp: number
): NormalizedEvent {
  return {
    ...partial,
    backendId: "claude",
    conversationId: conversationId ?? source.conversation?.conversationId ?? "pending",
    generation: source.generation,
    seq,
    timestamp,
  } as NormalizedEvent;
}

function droppedEvent(draft: EventFoldDraft, effects: FoldEffect[], drop: ConversationDrop, kind: string): FoldEventResult {
  effects.push({ type: "log", message: dropLogLine(draft.title, drop, kind) });
  return { draft, normalizedEvent: null, effects };
}

export function replayJournalEntries(
  draft: EventFoldDraft,
  journal: readonly HydrationJournalEntry[],
  from: number,
  to: number,
  accept: (entry: HydrationJournalEntry, fold: () => FoldEventResult) => void
): number {
  let dropped = 0;
  for (let i = from; i < to; i++) {
    const entry = journal[i];
    if (entry.verdict !== "accepted") {
      if (entry.meta?.gapBoundaries !== undefined && entry.meta.gapBoundaries.length > 0) {
        draft.carriedGapBoundaries.push(...entry.meta.gapBoundaries);
      }
      if (entry.verdict === "dropped-timestamp") dropped += 1;
      continue;
    }
    accept(entry, () => foldEventState(draft, entry.partial, entry.conversationId, {
      ...(entry.meta ?? {}),
      suppressPost: true,
      arrivalJudged: true,
    }));
  }
  return dropped;
}

export function suggestableSlashCommands(commands: readonly SlashCommandInfo[]): SlashCommandInfo[] {
  return commands.filter((command) => !isInternalSlashCommand(command));
}

export function hiddenSlashCommandsLogLine(title: string, commands: readonly SlashCommandInfo[]): string | undefined {
  const hidden = commands.filter((command) => isInternalSlashCommand(command));
  if (hidden.length === 0) return undefined;
  return `[${title}] internal slash commands filtered from suggest: ${hidden.map((command) => command.name).join(", ")}`;
}

export function foldStatusEvent(
  target: { auth: AuthStatus | null; commands: SlashCommandInfo[]; lastContextTotalTokens: number | null },
  event: NormalizedEventBody
): void {
  if (event.kind === "auth_status") target.auth = event.auth;
  else if (event.kind === "commands_changed") target.commands = suggestableSlashCommands(event.commands);
  else if (event.kind === "context_usage") target.lastContextTotalTokens = event.totalTokens;
}

export function foldEventState(
  draft: EventFoldDraft,
  partial: NormalizedEventBody & { provenance?: EventProvenance },
  conversationId?: string,
  meta?: EventMeta
): FoldEventResult {
  const effects: FoldEffect[] = [];

  const drop = conversationDrop(conversationId, draft.detachedConversationIds, draft.expectedConversationId);
  if (drop === "detached") return droppedEvent(draft, effects, drop, partial.kind);
  if (meta?.gapBoundaries !== undefined && meta.gapBoundaries.length > 0) {
    draft.carriedGapBoundaries.push(...meta.gapBoundaries);
  }
  if (meta?.arrivalJudged !== true && drop === "stale") return droppedEvent(draft, effects, drop, partial.kind);
  const stamped = eventTime(partial, meta?.timestamp, draft.lastEventTimestamp, Date.now());
  const at = stamped ?? draft.lastEventTimestamp ?? UNOBSERVED_TIME;
  if (isGuardrailOnlyEventKind(partial.kind)) {
    const ev = envelopeEvent(draft, partial, conversationId, draft.seq, at);
    const timeBuckets = draft.evidenceIndex.timeBuckets;
    foldReaders(draft, ev, true, undefined, effects);
    effects.push({ type: "schedule_guardrail_refresh" });
    if (!meta?.suppressPost) effects.push({ type: "schedule_work_model_post" });
    if (!meta?.suppressPost && draft.evidenceIndex.timeBuckets !== timeBuckets) effects.push({ type: "schedule_semantic_model_post" });
    if (partial.provenance?.path === "live") effects.push({ type: "schedule_guardrail_tick" });
    return { draft, normalizedEvent: null, effects };
  }
  if (partial.kind === "commands_changed") {
    const hiddenLog = hiddenSlashCommandsLogLine(draft.title, partial.commands);
    if (hiddenLog !== undefined) effects.push({ type: "log", message: hiddenLog });
    foldStatusEvent(draft, partial);
    effects.push({
      type: "post_commands",
      tabId: draft.tabId,
      commands: draft.commands,
    });
    return { draft, normalizedEvent: null, effects };
  }
  if (
    meta?.arrivalJudged !== true &&
    stamped === undefined
  ) {
    draft.timestampContractViolations += 1;
    effects.push({
      type: "log",
      message: missingTimestampLogLine(draft.title, partial.kind),
    });
    return { draft, normalizedEvent: null, effects };
  }
  if (isObservedTime(meta?.timestamp) || partial.provenance?.path === "live") draft.lastEventTimestamp = Math.max(draft.lastEventTimestamp ?? at, at);
  draft.seq += 1;
  const previousFallback = draft.modelFallback;
  const ev = stampFallbackTurnOriginal(previousFallback, envelopeEvent(draft, partial, conversationId, draft.seq, at));
  draft.modelFallback = foldModelFallback(previousFallback, ev, draft.models);
  adoptFallbackModel(draft, previousFallback, draft.modelFallback);
  foldStatusEvent(draft, ev);
  if (ev.kind === "auth_status" && ev.auth?.sessionId) {
    effects.push({
      type: "resolve_owner",
      sessionId: ev.auth.sessionId,
      logicalGeneration: draft.logicalGeneration,
    });
  }
  if (ev.kind === "tool_call_finished" && !ev.isError && ev.provenance?.path === "live") {
    for (const agentId of [ev.asyncLaunchedAgentId, ev.resumedAgentId, ev.backgroundTaskId]) {
      if (agentId !== undefined && !draft.liveDelegationAgentIds.has(agentId)) {
        draft.liveDelegationAgentIds.add(agentId);
        draft.liveDelegationRev += 1;
      }
    }
  }
  if (ev.kind === "user_message_cancelled") noteCancelledUserMessages(draft, ev.uuids);
  foldReaders(draft, ev, false, meta?.hostArtifacts, effects);
  if (ev.provenance?.path === "live") {
    effects.push({ type: "schedule_guardrail_tick" });
  }
  effects.push({ type: "schedule_guardrail_refresh" });
  applyActivityEvent(draft.backgroundActivity, ev);
  const trimmed = trimEventLog([...draft.events, ev]);
  draft.workModel = markEventLogTrimmed(draft.workModel, draft.events.length + 1 - trimmed.length);
  draft.events = trimmed;
  if (
    ev.kind === "turn_completed" &&
    ev.provenance?.path === "live" &&
    !draft.titleRefreshed &&
    !draft.titleRefreshing &&
    !draft.resuming &&
    !draft.closed
  ) {
    draft.titleRefreshing = true;
    effects.push({ type: "refresh_tab_title" });
  }
  if (
    (ev.kind === "turn_started" ||
      ev.kind === "turn_completed" ||
      ev.kind === "turn_interrupted" ||
      ev.kind === "turn_failed") &&
    ev.provenance?.path === "live" &&
    !draft.resuming
  ) {
    effects.push({ type: "schedule_transcript_time_buckets" });
  }
  if (meta?.suppressPost !== true) {
    effects.push({
      type: "post_events",
      tabId: draft.tabId,
      events: [ev],
    });
    effects.push({ type: "schedule_work_model_post" });
    effects.push({ type: "schedule_semantic_model_post" });
  }
  return { draft, normalizedEvent: ev, effects };
}

export function cancelUserMessages(events: readonly NormalizedEvent[], uuids: readonly string[]): NormalizedEvent[] {
  const ids = new Set(uuids);
  return events.map((ev) => ev.kind === "user_message" && ev.cancelled !== true && ev.uuid !== undefined && ids.has(ev.uuid) && !isHistoryEvent(ev)
    ? { ...ev, cancelled: true as const }
    : ev);
}

function noteCancelledUserMessages(draft: EventFoldDraft, uuids: readonly string[]): void {
  draft.events = cancelUserMessages(draft.events, uuids);
  for (const uuid of uuids) {
    draft.workModel = clearCancelledRequestHeadline(draft.workModel, uuid);
    draft.evidenceIndex = clearCancelledFirstHumanMessage(draft.evidenceIndex, uuid);
  }
}

function foldGuardrailReader(draft: EventFoldDraft, ev: NormalizedEvent, previousWorkModel: WorkModelState,
  effects: FoldEffect[]): void {
  try {
    const before = draft.guardrail;
    draft.guardrail = foldGuardrail(draft.guardrail, { type: "event", event: ev });
    if (isDelegationFoldEvent(ev)) {
      const workModel = draft.workModel;
      const timeBuckets = draft.evidenceIndex.timeBuckets;
      draft.guardrail = foldGuardrail(draft.guardrail, { type: "delegation", event: ev, inProgressStep: () => {
        const dispatch = ev.kind === "tool_call_finished" && ev.taskNotification !== undefined
          ? backgroundAgentDispatch(workModel, ev.taskNotification.agentId) : undefined;
        return dispatch === undefined ? undefined : inProgressStepOfDelegation(timeBuckets, dispatch);
      } });
    }
    const notification = ev.kind === "tool_call_finished" ? ev.taskNotification : undefined;
    if (ev.provenance?.path === "live" && (notification === undefined ||
      backgroundTaskLaunchedSince(previousWorkModel, notification.agentId, draft.cliStartedAt))) {
      for (const id of touchedSignalIds(before, draft.guardrail)) draft.liveGuardrailSignalIds.add(id);
    }
    pruneRetractedLiveIds(draft.liveGuardrailSignalIds, before, draft.guardrail);
  } catch (error) {
    effects.push({ type: "log", message: `[${draft.title}] Guardrail fold failed: ${String(error)}` });
  }
}

function foldReaders(draft: EventFoldDraft, ev: NormalizedEvent, guardrailOnly: boolean,
  hostArtifacts: HostArtifactAccess[] | undefined, effects: FoldEffect[]): void {
  draft.sessionFacts = foldSessionFacts(draft.sessionFacts, ev);
  if (guardrailOnly) {
    if (ev.kind === "assistant_usage") {
      draft.workModel = noteChildUsage(draft.workModel, ev);
      const timeBuckets = foldTimeBuckets(draft.evidenceIndex.timeBuckets, ev);
      if (timeBuckets !== draft.evidenceIndex.timeBuckets) draft.evidenceIndex = { ...draft.evidenceIndex, timeBuckets };
    }
    foldGuardrailReader(draft, ev, draft.workModel, effects);
    return;
  }
  const previousWorkModel = draft.workModel;
  const previousPlanBlocks = draft.evidenceIndex.timeBuckets.blocks;
  const reduced = reduceWorkModelSafely(draft.workModel, ev);
  draft.workModel = reduced.state;
  if (reduced.error !== undefined) {
    effects.push({
      type: "log",
      message: `[${draft.title}] WorkModel reducer failed: ${String(reduced.error)}`,
    });
  }
  try {
    const boundaries = draft.carriedGapBoundaries;
    draft.carriedGapBoundaries = [];
    draft.evidenceIndex = foldEvidence(
      draft.evidenceIndex,
      ev,
      hostArtifacts,
      boundaries.length > 0 ? boundaries : undefined,
      isHistoryEvent(ev) ? undefined : { appliedEffort: draft.appliedEffort }
    );
    if (ev.kind === "turn_started" || ev.kind === "user_message") {
      const timeBuckets = attachTimeBucketRequestNumbers(draft.evidenceIndex.timeBuckets, draft.workModel.requests ?? []);
      if (timeBuckets !== draft.evidenceIndex.timeBuckets) draft.evidenceIndex = { ...draft.evidenceIndex, timeBuckets };
    }
  } catch (error) {
    draft.workModel = {
      ...draft.workModel,
      coverage: {
        ...draft.workModel.coverage,
        evidenceFoldErrorCount: (draft.workModel.coverage.evidenceFoldErrorCount ?? 0) + 1,
      },
    };
    effects.push({
      type: "log",
      message: `[${draft.title}] EvidenceIndex fold failed: ${String(error)}`,
    });
  }
  foldGuardrailReader(draft, ev, previousWorkModel, effects);
  if (draft.guardrailLiveSince === undefined && ev.provenance?.path === "live") {
    draft.guardrailLiveSince = ev.timestamp;
  }
  const work = projectWorkEvent(previousWorkModel, draft.workModel, ev,
    { previous: previousPlanBlocks, next: draft.evidenceIndex.timeBuckets.blocks }, draft.childSpans);
  if (work !== undefined) ev.work = work;
}
