import { SKIP_PROMPT_HISTORY_ENV } from "./skip-prompt-history-env";
import { clipText } from "./text-clip";
import { isToolIntentInput, type ToolIntentInput } from "./tool-intent";
import { isAccentSettings, isAccentSettingValue, type AccentSettings, type AccentSetting } from "./accent";
import { isDisplayName } from "./display-name";
import { isWorkStageCast, isWorkStageCastSettingValue, isWorkStageChoice, type WorkStageCast, type WorkStageCastSetting, type WorkStageChoice } from "./work-stage-cast";
import { isEventLimit } from "./event-limits";
import { isTranscriptRetentionDays, isTranscriptRetentionFallback, type TranscriptRetentionFallback } from "./transcript-retention";
import { configurationBound } from "./configuration-defaults";
import { normalizeSystemAppExtension } from "./file-link-open-mode";
import { isMigrationCategory, MIGRATION_OPERATIONS, MIGRATION_PROGRESS_PHASES, type MigrationCategory, type MigrationProgress } from "./migration-categories";
import type { MigrationScan } from "./migration";
import type { MainTokenTotal } from "./plan-usage";
import type { FailureSummaryView } from "./exec-log-marks";
import type { HandoffCompactStats } from "./handoff-envelope";
import type { HandoffNoticeFacts } from "./steering-envelope";
import type { AnalysisPlansView, RoleSummaryView } from "./role-summary";
import { EXECUTORS, externalRunStatus, isExecutorId, isExternalRunOutcome, isOrchestrationEffort, type ExecutorId, type ExternalRunOutcome, type OrchestrationEffort } from "./orchestration-executors";
import { isDelegationTool } from "./claude-tool-names";
import { isAskUnansweredKind, type AskUnansweredKind } from "./ask-unanswered";
import { ELICITATION_CONTENT_LIMITS, elicitationTextLength, type ElicitationAction, type ElicitationSpec, type ElicitationValue } from "./elicitation";
import { isWritesLostErrorCode, isWritesLostKind, type WritesLostShown } from "./session-writes-lost";
import { CONFIG_FILE_INVALID, INVALID_CONFIG_OPEN_TARGETS, isInvalidConfigEventRef, isInvalidConfigShown, type InvalidConfigOpenTarget, type InvalidConfigShown } from "./invalid-config-file";
import { isAccountErrorReason, type AccountErrorReason } from "./account-error";
import { isExternalTimeout, isExternalDetection, isExternalModels, type ExternalModels, type ExternalDetection } from "./orchestration-roster";
import { isOrchestrationSettingRoster, type OrchestrationSettingRow, type RecommendedRosterChange } from "./orchestration-roster";
import { isOrchestrationView, type OrchestrationView } from "./orchestration-view";
export type { OrchestrationView } from "./orchestration-view";
import * as l10n from "@vscode/l10n";
import { FILE_LINK_TARGET_MAX_LEN } from "./file-link-target";
export { FILE_LINK_TARGET_MAX_LEN } from "./file-link-target";
import { agentRuns, backgroundCommandViews, findToolPlacement, findWorkSegment, phaseStateOf, runningMainPlacement } from "./work-model";
import { ANALYSIS_TIME_PART_KEYS, MAIN_PROCESSING_BUCKETS, planCurrentSteps, type PlanStepMarks } from "./plan-steps";
import { BACKGROUND_ACTIVITY_LIST_MAX, type BackgroundActivitySnapshot } from "./background-activity";
import { isTodoAskIdentity, isTodoGenerationChain, isTodoGenerationId, type TodoGeneration, isTodoTime, isTodoDocLabel, isTodoImageName, isTodoGroupName, isTodoFolderPath, isTodoLinkTarget, TODO_ITEM_SHAPES, TODO_CHANGE_FIELDS, isTodoChangeRecord, isTodoGroupAlias, isTodoBriefText, isTodoDocFields, isTodoGuessReason, isTodoId, isTodoMemoEntry, isTodoMemoText, isTodoSessionId, todoItemFieldValid, TODO_OPERATION_ERRORS, TODO_REVERT_BLOCKS, type TodoPlacementBasis, type TodoChangePlace, type TodoCaptured, TODO_ASK_PLACES, type TodoAskPlace, TODO_ASK_SOURCE_MESSAGES_MAX, TODO_ASK_SOURCE_TEXT_MAX, TODO_BATCH_MAX, type TodoBatchStep, TODO_GROUP_COLOR_COUNT, TODO_TEMPLATE_NAME_MAX, TODO_ACKNOWLEDGE_MAX, TODO_CHANGE_LOG_LIMIT, TODO_IMAGE_EXTENSIONS, TODO_TITLE_MAX, WORK_MEMO_SECTIONS, TODO_START_KINDS, type TodoStartKind, type TodoAuthor, type TodoCompletion, type TodoDocKind, type TodoImageMediaType, type TodoOperationError, type TodoPriority, type TodoRevertBlock, type TodoState, type WorkMemoSection, type TodoDecision, type TodoItemBy, type TodoChange } from "./todo-model";
export { BACKGROUND_ACTIVITY_LIST_MAX } from "./background-activity";
export type { BackgroundActivitySnapshot } from "./background-activity";
import type {
  BackgroundCommandView,
  OperationKind,
  PhaseOperation,
  TaskIntent,
  TaskStatus,
  WorkCoverage,
  WorkModelState,
  WorkPhaseState,
  WorkStatus,
  WorkTotals,
} from "./work-model";
import type { EffectCoverage, ProjectedArtifactAccess } from "./artifact-access";
import type { AgentSpanView, TimeBucket, TimeBucketView } from "./time-buckets";
import { currentRunStart, launchlessRunSpan, memberRunTimes, runElapsedMs, type ChildTranscriptSpan, type Span } from "./spans";
import type { AnalysisFactsView, SummaryAnalysisView } from "./analysis-facts-view";
import type { ExecutionAttemptNode, SemanticModel, SemanticNode } from "./semantic-model";

export const PROTOCOL_VERSION = 5;

export type BackendId = "claude" | "codex";

export type IngestionPath = "live" | "history" | "snapshot";

export interface EventProvenance {
  path: IngestionPath;
  unavailableFields?: string[];
}

export function isHistoryEvent(event: { provenance?: EventProvenance }): boolean {
  return event.provenance?.path === "history";
}

export interface DelegationInfo {
  subagentType?: string;
  description?: string;
  subagentModel?: string;
  subagentEffort?: string;
  isBackground?: boolean;
}

export interface TaskNotificationInfo {
  agentId: string;
  toolUseId?: string;
  status?: string;
  tokens?: number;
  summary?: string;
  result?: string;
}

export type ProgressState = "active" | "blocked" | "review" | "done";

export interface ProgressEmission {
  pp: "pp1";
  taskId?: string;
  state: ProgressState;
  activity?: string;
  blocker?: string;
  evidence?: string[];
  next?: string;
}

export interface EventEnvelope {
  backendId: BackendId;
  conversationId: string;
  generation: number;
  seq: number;
  timestamp: number;
  work?: WorkEventInfo;
  provenance?: EventProvenance;
}

export type NormalizedEvent = EventEnvelope & NormalizedEventBody;

export function userMessageTurnId(ev: { readonly turnId?: string | null; readonly absorbedInto?: string }): string | null {
  return ev.absorbedInto ?? ev.turnId ?? null;
}

export interface ModelRefusalFallback {
  originalModel: string;
  fallbackModel: string;
  category: string | null;
  explanation: string | null;
  scope: "session" | "local";
  turnId: string | null;
  refusedUserMessageUuid: string | null;
  message: string;
  autoRevert?: FallbackAutoRevertStart;
  turnOriginalModel?: string;
}

export const FALLBACK_AUTO_REVERT_STARTS = ["pending", "off"] as const;
export type FallbackAutoRevertStart = (typeof FALLBACK_AUTO_REVERT_STARTS)[number];
export const FALLBACK_REVERT_OUTCOMES = ["applied", "deferred", "failed", "chosen"] as const;
export type FallbackRevertOutcome = (typeof FALLBACK_REVERT_OUTCOMES)[number];
export const FALLBACK_NOTICE_OUTCOMES = ["pending", "resolved", "failed", "unknown"] as const;
export type FallbackNoticeOutcome = (typeof FALLBACK_NOTICE_OUTCOMES)[number];

function turnIdKey(turnId: string): string {
  return JSON.stringify(turnId);
}

export function fallbackTurnKey(notice: Extract<NormalizedEvent, { kind: "model_refusal_fallback" }>): string {
  return notice.turnId !== null ? turnIdKey(notice.turnId) : `notice:${fallbackNoticeKey(notice)}`;
}

function fallbackRowKey(row: Extract<NormalizedEvent, { kind: "model_fallback_revert" }>): string | undefined {
  return row.fallbackKey ?? (row.turnId !== null ? turnIdKey(row.turnId) : undefined);
}

export function fallbackCoalesces(state: ModelFallbackState | undefined, notice: Pick<ModelRefusalFallback, "turnId">): boolean {
  return notice.turnId !== null && state !== undefined && state.resolvedAt === undefined &&
    fallbackTurnKey(state.notice) === turnIdKey(notice.turnId);
}

function fallbackIsLive(state: ModelFallbackState): boolean {
  return state.notice.provenance?.path === "live";
}

function withTurnOutcome(state: ModelFallbackState, outcome: FallbackNoticeOutcome): ModelFallbackState {
  return { ...state, turnOutcomes: { ...state.turnOutcomes, [fallbackTurnKey(state.notice)]: outcome } };
}

export function fallbackNoticeOutcome(state: ModelFallbackState | undefined,
  notice: Extract<NormalizedEvent, { kind: "model_refusal_fallback" }>): FallbackNoticeOutcome {
  return state?.turnOutcomes?.[fallbackTurnKey(notice)] ?? "unknown";
}

export function sameModel(a: string | null | undefined, b: string | null | undefined, models: readonly ModelInfo[] = []): boolean {
  if (!a || !b) return false;
  const resolved = (id: string): string => models.find(row => row.id === id)?.resolvedModel ?? id;
  return resolved(a) === resolved(b);
}

export function applyFallbackModel(state: ModelFallbackState | undefined, model: string | null | undefined,
  at: number, models: readonly ModelInfo[] = []): ModelFallbackState | undefined {
  if (!state || !model) return state;
  if (state.resolvedAt === undefined && sameModel(model, fallbackOriginalModel(state), models)) {
    return withTurnOutcome({ ...state, appliedModel: model, resolvedAt: at }, "resolved");
  }
  if (state.resolvedAt !== undefined && sameModel(model, state.notice.fallbackModel, models) &&
    !sameModel(model, state.appliedModel, models)) {
    const { resolvedAt: _resolvedAt, autoRevert: _autoRevert, ...open } = state;
    return withTurnOutcome({ ...open, appliedModel: model, reopenedAt: at }, "failed");
  }
  return model === state.appliedModel ? state : { ...state, appliedModel: model };
}

export function resolveFallbackByChoice(state: ModelFallbackState | undefined, model: string | null | undefined,
  at: number, models: readonly ModelInfo[] = []): ModelFallbackState | undefined {
  if (!state) return state;
  const appliedModel = model === null ? models.find(row => row.id === "default")?.resolvedModel || state.appliedModel
    : model || state.appliedModel;
  const resolved = { ...state, appliedModel, resolvedAt: state.resolvedAt ?? at };
  return fallbackIsLive(state) ? withTurnOutcome(resolved, "resolved") : resolved;
}

export function fallbackOriginalModel(state: ModelFallbackState): string {
  return state.turnOriginalModel ?? state.notice.originalModel;
}

function fallbackStateOf(state: ModelFallbackState | undefined,
  notice: Extract<NormalizedEvent, { kind: "model_refusal_fallback" }>): ModelFallbackState | undefined {
  return state !== undefined && fallbackNoticeKey(state.notice) === fallbackNoticeKey(notice) ? state : undefined;
}

function fallbackNoticeKey(notice: Pick<NormalizedEvent, "conversationId" | "generation" | "seq">): string {
  return `${notice.conversationId}|${notice.generation}|${notice.seq}`;
}

export function fallbackNoticeOriginal(state: ModelFallbackState | undefined,
  notice: Extract<NormalizedEvent, { kind: "model_refusal_fallback" }>): string {
  const own = fallbackStateOf(state, notice);
  return notice.turnOriginalModel ?? (own !== undefined ? fallbackOriginalModel(own) : notice.originalModel);
}

function coalescedTurnOriginal(state: ModelFallbackState | undefined, notice: ModelRefusalFallback): string | undefined {
  return fallbackCoalesces(state, notice) ? fallbackOriginalModel(state!) : undefined;
}

export function stampFallbackTurnOriginal(state: ModelFallbackState | undefined, event: NormalizedEvent): NormalizedEvent {
  if (event.kind !== "model_refusal_fallback" || event.scope !== "session") return event;
  const turnOriginalModel = coalescedTurnOriginal(state, event);
  return turnOriginalModel === undefined ? event : { ...event, turnOriginalModel };
}

export function foldModelFallback(state: ModelFallbackState | undefined, event: NormalizedEvent,
  models: readonly ModelInfo[] = []): ModelFallbackState | undefined {
  if (event.kind === "model_refusal_fallback" && event.scope === "session") {
    const turnOriginalModel = event.turnOriginalModel ?? coalescedTurnOriginal(state, event);
    const turnKey = fallbackTurnKey(event);
    const earlier = Object.fromEntries(Object.entries(state?.turnOutcomes ?? {})
      .map(([key, outcome]) => [key, key !== turnKey && outcome === "pending" ? "unknown" : outcome]));
    const outcome: FallbackNoticeOutcome = event.autoRevert === "pending" ? "pending" : event.autoRevert === "off" ? "failed" : "unknown";
    return { notice: event, appliedModel: event.fallbackModel, ...(event.autoRevert ? { autoRevert: event.autoRevert } : {}),
      ...(turnOriginalModel !== undefined ? { turnOriginalModel } : {}), turnOutcomes: { ...earlier, [turnKey]: outcome } };
  }
  if (event.kind === "model_fallback_revert") {
    if (!state || fallbackTurnKey(state.notice) !== fallbackRowKey(event)) return state;
    if (event.outcome === "failed") return withTurnOutcome({ ...state, autoRevert: event.outcome }, "failed");
    const resolved = resolveFallbackByChoice(state, event.outcome === "chosen" ? undefined : event.originalModel, event.timestamp)!;
    return { ...resolved, autoRevert: event.outcome };
  }
  if (event.kind === "model_observed") return applyFallbackModel(state, event.model, event.timestamp, models);
  if (event.kind === "auth_status") return applyFallbackModel(state, event.auth.model, event.timestamp, models);
  return state;
}

export type UnresolvedFallbackState = ModelFallbackState & { resolvedAt?: undefined };

export function fallbackUnresolved(state: ModelFallbackState | undefined): state is UnresolvedFallbackState {
  return state !== undefined && state.resolvedAt === undefined && fallbackIsLive(state);
}

export function fallbackTakesOverModel(previous: ModelFallbackState | undefined, next: ModelFallbackState | undefined): boolean {
  return next !== previous && fallbackUnresolved(next);
}

export interface ModelFallbackState {
  notice: Extract<NormalizedEvent, { kind: "model_refusal_fallback" }>;
  appliedModel: string;
  resolvedAt?: number;
  reopenedAt?: number;
  turnOriginalModel?: string;
  autoRevert?: FallbackAutoRevertStart | FallbackRevertOutcome;
  turnOutcomes?: Record<string, FallbackNoticeOutcome>;
}

export interface FileEdit {
  file: string;
  key: string;
  added: number;
  removed: number;
  created: boolean;
}

export const TIMESTAMP_REQUIRED_KINDS: readonly string[] = [
  "turn_started",
  "turn_completed",
  "turn_interrupted",
  "turn_failed",
  "tool_call_started",
  "tool_call_finished",
];

export function requiresTimestamp(kind: string): boolean {
  return TIMESTAMP_REQUIRED_KINDS.includes(kind);
}

export const UNOBSERVED_TIME = 0;

export function isSyntheticModel(model: unknown): boolean {
  return typeof model === "string" && model.startsWith("<");
}

export function isObservedTime(at: number | undefined): at is number {
  return typeof at === "number" && Number.isFinite(at) && at > UNOBSERVED_TIME;
}

export type NormalizedEventBody =
  (
    | { kind: "conversation_opened"; cwd: string; model?: string }
    | { kind: "conversation_closed"; reason: string; stopped?: true }
    | { kind: "turn_started"; turnId: string; cliInserted?: true; laisoraInput?: true; laisoraWake?: true }
    | { kind: "auto_resume"; state: "pending"; at: number }
    | { kind: "auto_resume"; state: "cancelled" | "fired" | "exhausted" }
    | { kind: "turn_completed"; turnId: string; usage?: UsageSnapshot; endedByInterrupt?: true }
    | { kind: "turn_interrupted"; turnId: string }
    | {
        kind: "turn_failed";
        turnId: string;
        reason: string;
        errorKind?: "usage_limit" | "account" | typeof CONFIG_FILE_INVALID;
        resetsAt?: number | null;
        detail?: string;
      }
    | { kind: "account_error"; turnId: string | null; reason: AccountErrorReason; detail?: string; priorGeneration?: true }
    | {
        kind: "api_retry";
        turnId: string | null;
        attempt: number;
        maxRetries: number;
        retryDelayMs: number;
        errorStatus?: number;
        errorType?: string;
      }
    | { kind: "assistant_text_delta"; turnId: string; text: string; recordUuid?: string | null; priorGeneration?: true }
    | { kind: "assistant_message_uuid"; turnId: string; uuid: string }
    | { kind: "ask_rejected"; turnId: string; titles: string[] }
    | { kind: "assistant_retracted"; turnId: string | null; uuids: string[] }
    | { kind: "local_command_output"; text: string; uuid?: string; priorGeneration?: true; handoffNotice?: HandoffNoticeFacts; handoffNoticeStopped?: true }
    | ({ kind: "model_refusal_fallback" } & ModelRefusalFallback)
    | { kind: "model_fallback_revert"; turnId: string | null; fallbackKey?: string; originalModel: string; outcome: FallbackRevertOutcome }
    | {
        kind: "user_message";
        turnId: string | null;
        absorbedInto?: string;
        text: string;
        // The message uuid: sent with the message to the CLI, which keeps it as the transcript record uuid.
        uuid?: string;
        images?: ImageAttachment[];
        imageRefs?: ImageRefInfo[];
        sentAt?: number;
        priorGeneration?: true;
        cancelled?: true;
        remote?: true;
      }
    | { kind: "user_message_cancelled"; uuids: string[] }
    | {
        kind: "replayed_message";
        role: "user" | "assistant" | "system";
        text: string;
        uuid?: string;
        imageRefs?: ImageRefInfo[];
        model?: string;
        recordedAt?: number;
        sentAt?: number;
        restoredApproval?: RestoredApprovalCard;
        remote?: true;
      }
    | {
        kind: "tool_call_started";
        priorGeneration?: true;
        turnId: string;
        toolUseId: string;
        parentToolUseId: string | null;
        toolName: string;
        // The API id of the assistant message that issued the call; calls of one message share it.
        messageId?: string;
        inputPreview: string;
        inputSummary?: string;
        intentInput?: ToolIntentInput;
        isBackground?: boolean;
        subagentType?: string;
        subagentModel?: string;
        subagentEffort?: string;
        delegation?: DelegationInfo;
        taskIntentStructured?: TaskIntent;
        artifacts?: ProjectedArtifactAccess[];
        effectCoverage?: EffectCoverage;
        progressEmission?: ProgressEmission;
      }
    | { kind: "subagent_info"; turnId: string | null; toolUseId: string; model?: string; agentId?: string }
    | { kind: "model_observed"; turnId: string | null; model: string; priorGeneration?: true }
    | { kind: "compact_boundary"; trigger: "auto" | "manual"; preTokens?: number; priorGeneration?: true }
    | ({ kind: "session_writes_lost" } & WritesLostShown)
    | ({ kind: typeof CONFIG_FILE_INVALID } & InvalidConfigShown)
    | {
        kind: "tool_call_finished";
        priorGeneration?: true;
        turnId: string;
        toolUseId: string;
        isError: boolean;
        resultPreview: string;
        asyncLaunchedAgentId?: string;
        resumedAgentId?: string;
        backgroundTaskId?: string;
        taskNotification?: TaskNotificationInfo;
        fileEdit?: FileEdit;
      }
    | {
        kind: "approval_request";
        turnId: string | null;
        requestId: string;
        toolName: string;
        rawInputJson: string;
        inputJson?: string;
        inputSummary?: string;
        expiresAt: number | null;
        questions?: AskUserQuestionSpec;
        elicitation?: ElicitationSpec;
      }
    | {
        kind: "approval_resolved";
        requestId: string;
        behavior: "allow" | "deny" | "withdrawn";
        resolvedBy: string;
        answers?: Record<string, string>;
        unanswered?: AskUnansweredKind;
        elicitation?: { mode: ElicitationSpec["mode"]; action: ElicitationAction };
      }
    | { kind: "permission_denied"; turnId: string | null; toolName: string; toolUseId?: string; inDelegate?: true; reason: string; classifierUnavailable?: boolean; hookChangedAfterReview?: true }
    | { kind: "usage_update"; scope: "turn" | "conversation"; turnId: string | null; usage: UsageSnapshot }
    | {
        kind: "assistant_usage";
        turnId: string;
        messageId: string;
        parentToolUseId: string | null;
        usage: AssistantUsage;
      }
    | {
        kind: "context_usage";
        percentage: number;
        totalTokens: number;
        maxTokens: number;
        autoCompactThreshold?: number;
        isAutoCompactEnabled: boolean;
      }
    | { kind: "auth_status"; auth: AuthStatus }
    | { kind: "permission_mode_reported"; mode: string }
    | { kind: "commands_changed"; commands: SlashCommandInfo[] }
    | {
        kind: "background_tasks";
        tasks: Array<{ id: string; type: string; description: string; ambient?: true }>;
      }
    | {
        kind: "error";
        message: string;
        fatal: boolean;
      }
    | {
        kind: "rate_limit";
        status: string;
        rateLimitType: string;
        utilization: number;
        resetsAt: number | null;
        isUsingOverage: boolean;
        overageInUse?: boolean;
      }
  );

export const GUARDRAIL_ONLY_EVENT_KINDS: ReadonlySet<NormalizedEventBody["kind"]> = new Set(["assistant_usage"]);

export function isGuardrailOnlyEventKind(kind: NormalizedEventBody["kind"]): boolean {
  return GUARDRAIL_ONLY_EVENT_KINDS.has(kind);
}

export interface AskUserQuestionOption {
  label: string;
  description?: string;
}
export interface AskUserQuestionItem {
  question: string;
  header?: string;
  multiSelect?: boolean;
  options: AskUserQuestionOption[];
}
export interface AskUserQuestionSpec {
  questions: AskUserQuestionItem[];
}

export interface RestoredApprovalCard {
  requestId: string;
  toolName: string;
  inputJson: string;
  inputClipped?: true;
  questions?: AskUserQuestionSpec;
  answers?: Record<string, string>;
  resolution: typeof RESTORED_APPROVAL_RESOLUTIONS[number];
  unanswered?: AskUnansweredKind;
}

export const RESTORED_APPROVAL_RESOLUTIONS = ["answered", "allowed", "denied", "withdrawn", "unanswered", "failed", "unknown"] as const;

export interface AssistantUsage {
  inputTokens?: number;
  cacheCreationInputTokens?: number;
  cacheReadInputTokens?: number;
  outputTokens?: number;
  cacheCreation5mInputTokens?: number;
  cacheCreation1hInputTokens?: number;
}

export function assistantUsageFromRaw(raw: unknown, includeOutput: boolean): AssistantUsage {
  const r = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const pickFrom = (source: Record<string, unknown>, key: string): number | undefined =>
    typeof source[key] === "number" && Number.isFinite(source[key]) ? (source[key] as number) : undefined;
  const pick = (key: string): number | undefined => pickFrom(r, key);
  const split = typeof r.cache_creation === "object" && r.cache_creation !== null ? r.cache_creation as Record<string, unknown> : {};
  const out: AssistantUsage = {};
  const input = pick("input_tokens");
  const creation = pick("cache_creation_input_tokens");
  const read = pick("cache_read_input_tokens");
  const output = includeOutput ? pick("output_tokens") : undefined;
  if (input !== undefined) out.inputTokens = input;
  if (creation !== undefined) out.cacheCreationInputTokens = creation;
  if (read !== undefined) out.cacheReadInputTokens = read;
  if (output !== undefined) out.outputTokens = output;
  const write5m = pickFrom(split, "ephemeral_5m_input_tokens");
  const write1h = pickFrom(split, "ephemeral_1h_input_tokens");
  if (write5m !== undefined) out.cacheCreation5mInputTokens = write5m;
  if (write1h !== undefined) out.cacheCreation1hInputTokens = write1h;
  return out;
}

export interface UsageSnapshot {
  inputTokens?: number;
  outputTokens?: number;
  cacheCreationInputTokens?: number;
  cacheReadInputTokens?: number;
  totalCostUsd?: number;
  raw?: unknown;
}

export interface RuntimeCapability {
  claudeCodeVersion?: string;
  tools?: string[];
}

export interface AuthStatus {
  provider: BackendId;
  credentialSource: "oauth-subscription" | "api-key" | "cloud" | "helper" | "unknown";
  billingRealm: "subscription" | "api" | "cloud" | "unknown";
  apiKeySource?: string;
  apiProvider?: string;
  tokenSource?: string;
  model?: string;
  effort?: OrchestrationEffort | null;
  sessionId?: string;
  verifiedAt: number;
  status: "verified" | "pending" | "error";
  detail?: string;
  runtime?: RuntimeCapability;
}

export interface ImageAttachment {
  mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  data: string;
}

export interface FileSuggestRow {
  text: string;
  workspaceRelative: string;
  insideCwd: boolean;
}

export type SessionImageRef =
  | { kind: "record"; uuid: string; index: number }
  | { kind: "event"; generation: number; seq: number; index: number };

export interface ImageRefInfo {
  ref: SessionImageRef;
  mediaType: ImageAttachment["mediaType"];
}

export interface PendingAttachmentInfo {
  id: string;
  mediaType: ImageAttachment["mediaType"];
  data: string;
}
export const ATTACHMENT_ID_RE = /^att-[0-9]+$/;
export const IMAGE_MAX_COUNT = 600;
export const RENAME_TITLE_MAX = 2000;
export const IMAGE_MAX_BASE64_LEN = 10_000_000;
export const IMAGE_MAX_SIDE_PX = 8000;
export const IMAGE_SEND_MAX_BASE64_TOTAL = 128_000_000;
export const TODO_IMAGE_MAX_BASE64_LEN = 8_000_000;
export const SEND_TEXT_MAX_LEN = 1_000_000;
export const SESSION_ID_RE = /^[A-Za-z0-9._-]+$/;
export const PICKED_FILE_MAX_COUNT = 20;

export type PermissionModeId =
  | "default"
  | "acceptEdits"
  | "plan"
  | "bypassPermissions"
  | "auto"
  | "dontAsk";
export const PERMISSION_MODES: PermissionModeId[] = [
  "default",
  "auto",
  "acceptEdits",
  "plan",
  "dontAsk",
  "bypassPermissions",
];

export function isPermissionModeId(value: unknown): value is PermissionModeId {
  return typeof value === "string" && (PERMISSION_MODES as string[]).includes(value);
}

export interface PermissionModeRequest {
  mode: PermissionModeId;
  responded: boolean;
}

export function reportedPermissionMode(
  current: PermissionModeId,
  request: PermissionModeRequest | undefined,
  reported: string
): { mode: PermissionModeId | undefined; request: PermissionModeRequest | undefined; save: PermissionModeId | undefined } {
  if (!isPermissionModeId(reported) || request?.responded === false) return { mode: undefined, request, save: undefined };
  const applied = request !== undefined && reported === request.mode;
  return {
    mode: reported === current ? undefined : reported,
    request: applied ? undefined : request,
    save: applied ? reported : undefined,
  };
}

export const BRIDGE_CONNECTIONS = ["ready", "connected", "failed", "policy_disabled"] as const;
export type BridgeConnection = (typeof BRIDGE_CONNECTIONS)[number];

export interface RemoteControlView {
  available: boolean;
  pending: boolean;
  sessionUrl?: string;
  connection?: BridgeConnection;
  auto?: true;
}

export function isRemoteControlSessionUrl(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("https://");
}

export function isRemoteControlView(value: unknown): value is RemoteControlView {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.available === "boolean" && typeof v.pending === "boolean"
    && (v.sessionUrl === undefined || isRemoteControlSessionUrl(v.sessionUrl))
    && (v.connection === undefined || (BRIDGE_CONNECTIONS as readonly unknown[]).includes(v.connection))
    && (v.auto === undefined || v.auto === true)
    && hasOnlyKeys(v, ["available", "pending", "sessionUrl", "connection", "auto"]);
}

export interface SlashCommandInfo {
  name: string;
  description: string;
  aliases?: string[];
}

const KNOWN_HIDDEN_COMMANDS = new Set([
  "__remote-workflow",
  "workflow-launch-exec",
  "design-consent",
  "design-revoke",
  "extra-usage",
  "heapdump",
]);

const INTERNAL_COMMAND_DESC_HINTS = [
  /\bevent sessions? only\b/i,
  /\bserver-launched\b/i,
  /\binternal use only\b/i,
  /\bdo not (?:use|invoke|call)\b/i,
  /^renamed to\b/i,
];

export function isInternalSlashCommand(cmd: SlashCommandInfo): boolean {
  if (KNOWN_HIDDEN_COMMANDS.has(cmd.name)) return true;
  if (cmd.name.startsWith("__")) return true;
  return INTERNAL_COMMAND_DESC_HINTS.some((re) => re.test(cmd.description));
}

export const TOOL_SUMMARY_MAX = 60;

export function clipSummary(s: string, n = TOOL_SUMMARY_MAX): string {
  return clipText(s, n);
}

export function summarizeToolInput(toolName: string, input: unknown): string | null {
  if (typeof input !== "object" || input === null) return null;
  const obj = input as Record<string, unknown>;
  const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
  const baseName = (fp: string): string => {
    const parts = fp.split(/[\\/]/);
    return parts[parts.length - 1] || fp;
  };
  if (isDelegationTool(toolName)) {
    const desc = str(obj.description) ?? str(obj.subject);
    if (desc) return desc;
    const prompt = str(obj.prompt);
    return prompt ? clipSummary(prompt) : null;
  }
  switch (toolName) {
    case "Bash": {
      const desc = str(obj.description);
      if (desc) return desc;
      const cmd = str(obj.command);
      return cmd ? clipSummary(cmd) : null;
    }
    case "Read":
    case "Write":
    case "Edit":
    case "NotebookEdit": {
      const fp = str(obj.file_path);
      return fp ? baseName(fp) : null;
    }
    case "Grep":
    case "Glob":
      return str(obj.pattern);
    case "Skill":
      return str(obj.skill);
    case "WebFetch":
      return str(obj.url);
    case "WebSearch":
      return str(obj.query);
    case "TaskUpdate":
      return str(obj.subject) ?? str(obj.status);
    case "ExitPlanMode":
      return l10n.t("Approve the implementation plan");
    default:
      return null;
  }
}

export const HOST_ACTIONS = ["openSettings", "addClaudeModel", "signInAgain", "openInvalidConfigFile"] as const;
export type HostAction = (typeof HOST_ACTIONS)[number];

export const SETTINGS_REVEAL_TARGETS = ["handoffAuto", "orchestration", "appearance", "todo"] as const;
export type SettingsRevealTarget = (typeof SETTINGS_REVEAL_TARGETS)[number];
export function isSettingsRevealTarget(v: unknown): v is SettingsRevealTarget {
  return (SETTINGS_REVEAL_TARGETS as readonly unknown[]).includes(v);
}

export const WELCOME_SETTINGS = ["showNews", "showTips"] as const;
export type WelcomeSetting = (typeof WELCOME_SETTINGS)[number];
export type WelcomeSettings = Record<WelcomeSetting, boolean>;
export interface WelcomeState extends WelcomeSettings { dismissedNewsVersion?: string }
export interface WelcomeOpen { openedAt: number; roll: number; newsVersion?: string; tipId?: string }
export type WelcomeTab = WelcomeOpen & WelcomeSettings;
export interface WelcomeTipMark { id: string; index: number }
export const WELCOME_TEXT_MAX = 64;

export function isWelcomeText(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= WELCOME_TEXT_MAX;
}

export function isWelcomeTipMark(v: unknown): v is WelcomeTipMark {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  return isWelcomeText(m.id) && typeof m.index === "number" && Number.isSafeInteger(m.index) && m.index >= 0 && hasOnlyKeys(m, ["id", "index"]);
}

function isWelcomeSettings(v: unknown, extraKeys: readonly string[] = []): v is WelcomeSettings {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  return WELCOME_SETTINGS.every((key) => typeof m[key] === "boolean") && hasOnlyKeys(m, [...WELCOME_SETTINGS, ...extraKeys]);
}

function isWelcomeState(v: unknown): v is WelcomeState {
  return isWelcomeSettings(v, ["dismissedNewsVersion"])
    && ((v as Record<string, unknown>).dismissedNewsVersion === undefined || isWelcomeText((v as Record<string, unknown>).dismissedNewsVersion));
}

function isWelcomeTab(v: unknown): v is WelcomeTab {
  if (!isWelcomeSettings(v, ["openedAt", "roll", "newsVersion", "tipId"])) return false;
  const m = v as unknown as Record<string, unknown>;
  return typeof m.openedAt === "number" && Number.isFinite(m.openedAt) && typeof m.roll === "number" && m.roll >= 0 && m.roll < 1
    && (m.newsVersion === undefined || isWelcomeText(m.newsVersion)) && (m.tipId === undefined || isWelcomeText(m.tipId));
}

export const API_KEY_POLICIES = ["inherit", "subscriptionOnly"] as const;
export type ApiKeyPolicy = (typeof API_KEY_POLICIES)[number];
export function normalizeApiKeyPolicy(v: unknown): ApiKeyPolicy {
  return v === "subscriptionOnly" ? "subscriptionOnly" : "inherit";
}

export const ACCOUNT_USAGE_REUSE_MS = 60_000;
export const ACCOUNT_USAGE_TIMEOUT_MS = 15_000;
export const ACCOUNT_USAGE_REPLY_WAIT_MS = 2 * ACCOUNT_USAGE_TIMEOUT_MS + 5_000;
export const ACCOUNT_USAGE_ROWS_MAX = 32;
export const ACCOUNT_USAGE_STATES = ["ok", "unavailable", "failed"] as const;
export type AccountUsageState = (typeof ACCOUNT_USAGE_STATES)[number];
export interface AccountUsageRow {
  kind: string;
  percent: number;
  resetsAt: number | null;
  scope?: string;
  severity?: string;
}
export interface AccountUsageSnapshot {
  seq: number;
  fetchedAtMs: number;
  state: AccountUsageState;
  rows: AccountUsageRow[];
}

export function isCurrentAccountUsageRow(row: AccountUsageRow, nowMs: number): boolean {
  return row.resetsAt === null || row.resetsAt > nowMs;
}

function isRenameRequestId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 100;
}

function isAccountUsageRequestId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 100;
}

function isAccountUsageRow(value: unknown): value is AccountUsageRow {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.kind === "string" &&
    row.kind.length > 0 &&
    row.kind.length <= 100 &&
    typeof row.percent === "number" &&
    Number.isFinite(row.percent) &&
    (row.resetsAt === null || (typeof row.resetsAt === "number" && Number.isFinite(row.resetsAt))) &&
    (row.scope === undefined || (typeof row.scope === "string" && row.scope.length <= 100)) &&
    (row.severity === undefined || (typeof row.severity === "string" && row.severity.length <= 50)) &&
    Object.keys(row).every((key) => key === "kind" || key === "percent" || key === "resetsAt" || key === "scope" || key === "severity")
  );
}

export const COMPOSER_SEND_KEYS = ["enter", "shiftEnter"] as const;
export type ComposerSendKey = (typeof COMPOSER_SEND_KEYS)[number];
export function normalizeComposerSendKey(v: unknown): ComposerSendKey {
  return v === "shiftEnter" ? "shiftEnter" : "enter";
}

export const FILE_LINK_BOOLEAN_SETTINGS = ["fileLinkInstruction", "planInstruction", "closingSummary", "chromeIntegration", "mcpElicitation", "writesLostNotice", "revealInExplorer", "allowOutsideWorkspace", "confirmOutsideWorkspace", "openOutsideReadOnly"] as const;
export const FILE_LINK_SETTINGS = [...FILE_LINK_BOOLEAN_SETTINGS, "openWithSystemApp"] as const;
export type FileLinkBooleanSetting = (typeof FILE_LINK_BOOLEAN_SETTINGS)[number];
export type FileLinkSetting = (typeof FILE_LINK_SETTINGS)[number];

export const HANDOFF_AUTO_MODES = ["ratio", "tokens"] as const;
export type HandoffAutoMode = typeof HANDOFF_AUTO_MODES[number];
export const HANDOFF_AUTO_PERCENT_MIN = configurationBound("handoff.auto.percent", "minimum");
export const HANDOFF_AUTO_PERCENT_MAX = configurationBound("handoff.auto.percent", "maximum");
export const HANDOFF_AUTO_TOKENS_MIN = configurationBound("handoff.auto.tokens", "minimum");

export const HANDOFF_AUTO_SETTING_KEYS = {
  enabled: "handoff.auto.enabled",
  mode: "handoff.auto.mode",
  percent: "handoff.auto.percent",
  tokens: "handoff.auto.tokens",
  cacheExpiryEnabled: "handoff.cacheExpiry.enabled",
  continueWork: "handoff.auto.continueWork",
  closingSummary: "handoff.auto.closingSummary",
  closeSourceTab: "handoff.closeSourceTab",
} as const;

export interface HandoffAutoSettings {
  enabled: boolean;
  mode: HandoffAutoMode;
  percent: number;
  tokens: number;
  cacheExpiryEnabled: boolean;
  continueWork: boolean;
  closingSummary: boolean;
  closeSourceTab: boolean;
}

export type HandoffAutoSettingName = keyof HandoffAutoSettings;

export function handoffContinuesWork(settings: Pick<HandoffAutoSettings, "enabled" | "continueWork">): boolean {
  return settings.enabled && settings.continueWork;
}

export function closingSummaryAfterHandoffOn(settings: Pick<HandoffAutoSettings, "enabled" | "continueWork" | "closingSummary">): boolean {
  return handoffContinuesWork(settings) && settings.closingSummary;
}

export function isHandoffAutoSettingValue(setting: unknown, value: unknown): boolean {
  switch (setting) {
    case "enabled":
    case "cacheExpiryEnabled":
    case "continueWork":
    case "closingSummary":
    case "closeSourceTab":
      return typeof value === "boolean";
    case "mode":
      return (HANDOFF_AUTO_MODES as readonly unknown[]).includes(value);
    case "percent":
      return isBoundedInteger(value, HANDOFF_AUTO_PERCENT_MIN, HANDOFF_AUTO_PERCENT_MAX);
    case "tokens":
      return isBoundedInteger(value, HANDOFF_AUTO_TOKENS_MIN, undefined);
    default:
      return false;
  }
}

function isSettingsGroup<T>(value: unknown, keys: Record<string, string>, isValue: (setting: unknown, value: unknown) => boolean): value is T {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const names = Object.keys(keys);
  return hasOnlyKeys(value as Record<string, unknown>, names)
    && names.every((name) => isValue(name, (value as Record<string, unknown>)[name]));
}

function isBoundedInteger(value: unknown, min: number | undefined, max: number | undefined): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && (min === undefined || value >= min) && (max === undefined || value <= max);
}

export const WAIT_NOTIFY_MINUTES_MIN = configurationBound("remoteControl.waitNotify.minutes", "minimum");
export const WAIT_NOTIFY_MINUTES_MAX = configurationBound("remoteControl.waitNotify.minutes", "maximum");

export const WAIT_NOTIFY_SETTING_KEYS = {
  enabled: "remoteControl.waitNotify.enabled",
  minutes: "remoteControl.waitNotify.minutes",
} as const;

export interface WaitNotifySettings {
  enabled: boolean;
  minutes: number;
}

export type WaitNotifySettingName = keyof WaitNotifySettings;

export function isWaitNotifySettingValue(setting: unknown, value: unknown): boolean {
  switch (setting) {
    case "enabled":
      return typeof value === "boolean";
    case "minutes":
      return isBoundedInteger(value, WAIT_NOTIFY_MINUTES_MIN, WAIT_NOTIFY_MINUTES_MAX);
    default:
      return false;
  }
}

export const WAIT_REPORT_ITEMS_MAX = 50;
export const WAIT_REPORT_TITLE_MAX = 500;

export interface WaitReportItem { title: string; createdAt: number }

function isWaitReportItem(value: unknown): value is WaitReportItem {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return hasOnlyKeys(m, ["title", "createdAt"]) && typeof m.title === "string" && m.title.length <= WAIT_REPORT_TITLE_MAX
    && typeof m.createdAt === "number" && Number.isFinite(m.createdAt) && m.createdAt >= 0;
}

export type HandoffAutoStart =
  | { trigger: "size"; totalTokens: number; threshold: number }
  | { trigger: "cache_expiry"; totalTokens: number; expiresAt?: number };

export type HandoffAutoNotice = { trigger: "notice"; reason: string };
export const HANDOFF_AUTO_REASON_MAX = 500;

function isHandoffAutoStart(value: unknown): value is HandoffAutoStart | HandoffAutoNotice {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  const count = (n: unknown): boolean => typeof n === "number" && Number.isFinite(n) && n >= 0;
  if (m.trigger === "notice") return hasOnlyKeys(m, ["trigger", "reason"]) && typeof m.reason === "string" && m.reason.length > 0 && m.reason.length <= HANDOFF_AUTO_REASON_MAX;
  return m.trigger === "size"
    ? hasOnlyKeys(m, ["trigger", "totalTokens", "threshold"]) && count(m.totalTokens) && count(m.threshold)
    : m.trigger === "cache_expiry" && hasOnlyKeys(m, ["trigger", "totalTokens", "expiresAt"]) && count(m.totalTokens) && (m.expiresAt === undefined || count(m.expiresAt));
}

export type SettingsPageToHost =
  | { type: "settingsPageReady" }
  | { type: "recheckExternalExecutors" }
  | { type: "proposeRecommendedRoster" }
  | { type: "applyRecommendedRoster"; requestId: number; revision: string }
  | { type: "previewConductorInstruction"; requestId: number; policy: string }
  | { type: "setAccentSetting"; requestId: number; setting: AccentSetting; value: string }
  | { type: "setDisplayName"; requestId: number; value: string }
  | { type: "setComposerSendKey"; requestId: number; sendKey: ComposerSendKey }
  | { type: "setApiKeyPolicy"; requestId: number; policy: ApiKeyPolicy }
  | { type: "setAutoContinueAtUsageLimit"; requestId: number; enabled: boolean }
  | { type: "setInitialModel"; requestId: number; model: string }
  | { type: "setRestoreTabsOnStartup"; requestId: number; enabled: boolean }
  | { type: "setCliAutoUpdate"; requestId: number; executor: ExecutorId; enabled: boolean }
  | { type: "setEventLimit"; requestId: number; value: number }
  | { type: "setTranscriptRetentionDays"; requestId: number; value: number | null }
  | { type: "setGuardEnabled"; requestId: number; enabled: boolean }
  | { type: "setMemoryBlockProjectType"; requestId: number; enabled: boolean }
  | { type: "setTodoEnabled"; requestId: number; enabled: boolean }
  | { type: "setWorkStageEnabled"; requestId: number; enabled: boolean }
  | { type: "setWorkStageCast"; requestId: number; setting: WorkStageCastSetting; value: unknown }
  | { type: "setEditSummaryEnabled"; requestId: number; enabled: boolean }
  | { type: "setRemoteControlCard"; requestId: number; enabled: boolean }
  | { type: "setImprovementMenu"; requestId: number; enabled: boolean }
  | { type: "setWelcomeSetting"; requestId: number; setting: WelcomeSetting; enabled: boolean }
  | { type: "setHandoffAutoSetting"; requestId: number; setting: HandoffAutoSettingName; value: boolean | number | string }
  | { type: "setWaitNotifySetting"; requestId: number; setting: WaitNotifySettingName; value: boolean | number }
  | { type: "setOrchestrationSetting"; requestId: number; setting: "enabled" | "agents" | "conductorPolicy" | "externalTimeoutMinutes"; value: unknown }
  | { type: "setFileLinkSetting"; requestId: number; setting: FileLinkBooleanSetting; enabled: boolean }
  | { type: "setFileLinkSetting"; requestId: number; setting: "openWithSystemApp"; value: string[] }
  | { type: "openVsCodeSettings" }
  | { type: "settingWriteFailureAction"; action: SettingWriteFailureAction }
  | { type: "migrationScan" }
  | { type: "migrationExport"; categories: MigrationCategory[] }
  | { type: "migrationImport" };

export type MigrationNotice = { ok: boolean; text: string };

function isMigrationNotice(v: unknown): v is MigrationNotice {
  return typeof v === "object" && v !== null && hasOnlyKeys(v as Record<string, unknown>, ["ok", "text"])
    && typeof (v as MigrationNotice).ok === "boolean" && typeof (v as MigrationNotice).text === "string";
}

function isMigrationScan(v: unknown): v is MigrationScan {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  const count = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
  const todo = m.todo as Record<string, unknown> | undefined;
  const env = m.claudeEnv as Record<string, unknown> | undefined;
  const conversations = m.conversations as Record<string, unknown> | undefined;
  const memory = m.memory as Record<string, unknown> | undefined;
  return hasOnlyKeys(m, ["todo", "laisoraSettings", "claudeEnv", "conversations", "memory"]) && count(m.laisoraSettings)
    && typeof conversations === "object" && conversations !== null && hasOnlyKeys(conversations, ["sessions", "bytes"]) && count(conversations.sessions) && count(conversations.bytes)
    && typeof memory === "object" && memory !== null && hasOnlyKeys(memory, ["files", "bytes"]) && count(memory.files) && count(memory.bytes)
    && (todo === undefined || typeof todo === "object" && todo !== null && hasOnlyKeys(todo, ["items", "bytes"]) && count(todo.items) && count(todo.bytes))
    && typeof env === "object" && env !== null && hasOnlyKeys(env, ["files", "bytes", "mcpServers", "mcpKeyServers", "settingsKeyFiles"]) && count(env.files) && count(env.bytes) && count(env.mcpServers)
    && isStringList(env.mcpKeyServers) && isStringList(env.settingsKeyFiles);
}

function isMigrationProgress(v: unknown): v is MigrationProgress {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  const count = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
  return hasOnlyKeys(m, ["operation", "phase", "startedAt", "done", "total"]) && (MIGRATION_OPERATIONS as readonly unknown[]).includes(m.operation)
    && (MIGRATION_PROGRESS_PHASES as readonly unknown[]).includes(m.phase) && count(m.startedAt)
    && (m.done === undefined || count(m.done)) && (m.total === undefined || count(m.total));
}

export const SETTING_WRITE_FAILURE_KINDS = ["unregistered", "other"] as const;
export type SettingWriteFailure = { kind: typeof SETTING_WRITE_FAILURE_KINDS[number]; reason: string };
export const SETTING_WRITE_FAILURE_ACTIONS = ["reloadWindow", "openSettingsJson"] as const;
export type SettingWriteFailureAction = typeof SETTING_WRITE_FAILURE_ACTIONS[number];

function isSettingWriteFailure(v: unknown): v is SettingWriteFailure {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  return (
    (SETTING_WRITE_FAILURE_KINDS as readonly string[]).includes(m.kind as string) &&
    typeof m.reason === "string" &&
    hasOnlyKeys(m, ["kind", "reason"])
  );
}

export interface SettingsProfileProjection {
  conductorPreview?: { text: string; tokens: number };
  recommendedRosterSame?: boolean;
}
export type HostToSettingsPage =
  | { type: "conductorPreview"; requestId: number; text: string; tokens: number }
  | { type: "recommendedRoster"; revision: string; changes: RecommendedRosterChange[] }
  | { type: "revealSetting"; target: SettingsRevealTarget }
  | { type: "migrationState"; scan?: MigrationScan; busy: boolean; notice?: MigrationNotice }
  | { type: "migrationProgress"; progress: MigrationProgress }
  | ({ type: "settingsState"; appearance?: AccentSettings; displayName?: string; eventLimit?: number; transcriptRetentionDays?: number; transcriptRetentionFallback: TranscriptRetentionFallback; composerSendKey: ComposerSendKey; apiKeyPolicy: ApiKeyPolicy; restoreTabsOnStartup: boolean; cliAutoUpdate: Record<ExecutorId, boolean>; initialModel?: string; autoContinueAtUsageLimit: boolean; guardEnabled: boolean; memoryBlockProjectType: boolean; todoEnabled: boolean; workStage?: WorkStageSettings; editSummaryEnabled: boolean; remoteControlCard: boolean; improvementMenu: boolean; welcome?: WelcomeSettings; handoffAuto?: HandoffAutoSettings; waitNotify?: WaitNotifySettings; waitNotifyTelemetryOff?: true; reloadNeeded: boolean; replyTo?: number; writeFailure?: SettingWriteFailure }
    & SettingsProfileProjection & Record<FileLinkBooleanSetting, boolean> & { openWithSystemApp: string[] } & { orchestrationEnabled: boolean; orchestrationAgents: OrchestrationSettingRow[]; orchestrationDefaults: OrchestrationSettingRow[]; conductorPolicy: string; conductorPolicyDefault: string; externalTimeoutMinutes: number; externalDetection: Record<ExecutorId, ExternalDetection>; externalModels: ExternalModels });

function isSettingsRequestId(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0;
}

export function isSettingsPageToHost(v: unknown): v is SettingsPageToHost {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  const t = m.type as SettingsPageToHost["type"];
  if (t === "settingsPageReady" || t === "recheckExternalExecutors" || t === "openVsCodeSettings" || t === "proposeRecommendedRoster") return hasOnlyKeys(m, ["type"]);
  if (t === "applyRecommendedRoster") return hasOnlyKeys(m, ["type", "requestId", "revision"]) && isSettingsRequestId(m.requestId) && isRosterRevision(m.revision);
  if (t === "settingWriteFailureAction") {
    return hasOnlyKeys(m, ["type", "action"]) && (SETTING_WRITE_FAILURE_ACTIONS as readonly string[]).includes(m.action as string);
  }
  if (t === "migrationScan" || t === "migrationImport") return hasOnlyKeys(m, ["type"]);
  if (t === "migrationExport") {
    return hasOnlyKeys(m, ["type", "categories"]) && Array.isArray(m.categories) && m.categories.every(isMigrationCategory);
  }
  if (t === "previewConductorInstruction") return hasOnlyKeys(m, ["type", "requestId", "policy"]) && isSettingsRequestId(m.requestId) && typeof m.policy === "string";
  if (t === "setAccentSetting") {
    return isSettingsRequestId(m.requestId) && isAccentSettingValue(m.setting, m.value) && hasOnlyKeys(m, ["type", "requestId", "setting", "value"]);
  }
  if (t === "setDisplayName") {
    return isSettingsRequestId(m.requestId) && isDisplayName(m.value) && hasOnlyKeys(m, ["type", "requestId", "value"]);
  }
  if (t === "setEventLimit") {
    return isSettingsRequestId(m.requestId) && isEventLimit(m.value) && hasOnlyKeys(m, ["type", "requestId", "value"]);
  }
  if (t === "setTranscriptRetentionDays") {
    return isSettingsRequestId(m.requestId) && (m.value === null || isTranscriptRetentionDays(m.value)) && hasOnlyKeys(m, ["type", "requestId", "value"]);
  }
  if (t === "setComposerSendKey") {
    return isSettingsRequestId(m.requestId)
      && (COMPOSER_SEND_KEYS as readonly string[]).includes(m.sendKey as string) && hasOnlyKeys(m, ["type", "requestId", "sendKey"]);
  }
  if (t === "setInitialModel") {
    return isSettingsRequestId(m.requestId) && typeof m.model === "string" && m.model.length <= 200
      && (m.model === "" || /^[A-Za-z0-9][A-Za-z0-9_.:[\]-]*$/.test(m.model))
      && hasOnlyKeys(m, ["type", "requestId", "model"]);
  }
  if (t === "setApiKeyPolicy") {
    return isSettingsRequestId(m.requestId)
      && (API_KEY_POLICIES as readonly string[]).includes(m.policy as string) && hasOnlyKeys(m, ["type", "requestId", "policy"]);
  }
  if (t === "setAutoContinueAtUsageLimit" || t === "setRestoreTabsOnStartup" || t === "setGuardEnabled" || t === "setMemoryBlockProjectType" || t === "setTodoEnabled" || t === "setWorkStageEnabled" || t === "setEditSummaryEnabled" || t === "setRemoteControlCard" || t === "setImprovementMenu") {
    return isSettingsRequestId(m.requestId) && typeof m.enabled === "boolean" && hasOnlyKeys(m, ["type", "requestId", "enabled"]);
  }
  if (t === "setWorkStageCast") {
    return isSettingsRequestId(m.requestId) && isWorkStageCastSettingValue(m.setting, m.value) && hasOnlyKeys(m, ["type", "requestId", "setting", "value"]);
  }
  if (t === "setWelcomeSetting") {
    return isSettingsRequestId(m.requestId) && (WELCOME_SETTINGS as readonly unknown[]).includes(m.setting) && typeof m.enabled === "boolean"
      && hasOnlyKeys(m, ["type", "requestId", "setting", "enabled"]);
  }
  if (t === "setHandoffAutoSetting") {
    return isSettingsRequestId(m.requestId) && isHandoffAutoSettingValue(m.setting, m.value) && hasOnlyKeys(m, ["type", "requestId", "setting", "value"]);
  }
  if (t === "setWaitNotifySetting") {
    return isSettingsRequestId(m.requestId) && isWaitNotifySettingValue(m.setting, m.value) && hasOnlyKeys(m, ["type", "requestId", "setting", "value"]);
  }
  if (t === "setCliAutoUpdate") {
    return isSettingsRequestId(m.requestId) && isExecutorId(m.executor) && typeof m.enabled === "boolean" && hasOnlyKeys(m, ["type", "requestId", "executor", "enabled"]);
  }
  if (t === "setOrchestrationSetting") {
    return isSettingsRequestId(m.requestId) && ["enabled", "agents", "conductorPolicy", "externalTimeoutMinutes"].includes(m.setting as string)
      && Object.hasOwn(m, "value") && hasOnlyKeys(m, ["type", "requestId", "setting", "value"]);
  }
  if (t === "setFileLinkSetting") {
    return isSettingsRequestId(m.requestId)
      && (m.setting === "openWithSystemApp"
        ? Array.isArray(m.value) && m.value.every((item) => typeof item === "string" && normalizeSystemAppExtension(item) === item)
          && hasOnlyKeys(m, ["type", "requestId", "setting", "value"])
        : (FILE_LINK_BOOLEAN_SETTINGS as readonly string[]).includes(m.setting as string)
          && typeof m.enabled === "boolean" && hasOnlyKeys(m, ["type", "requestId", "setting", "enabled"]));
  }
  t satisfies never;
  return false;
}

function isCliAutoUpdate(value: unknown): value is Record<ExecutorId, boolean> {
  if (!isProfileObject(value)) return false;
  const ids = Object.keys(EXECUTORS);
  return hasOnlyKeys(value, ids) && ids.every((id) => typeof value[id] === "boolean");
}
function isProfileObject(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function isSettingsProfiles(m: Record<string, unknown>): boolean {
  const preview = m.conductorPreview as Record<string, unknown> | undefined;
  const checks: { [K in keyof SettingsProfileProjection]-?: () => boolean } = {
    conductorPreview: () => preview === undefined || isConductorPreview(preview),
    recommendedRosterSame: () => m.recommendedRosterSame === undefined || typeof m.recommendedRosterSame === "boolean",
  };
  return Object.values(checks).every(check => check());
}

function isRosterRevision(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}
const RECOMMENDED_ROSTER_CHANGE_KINDS = ["same", "add", "remove", "change"] as const;
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
function isRecommendedRosterChange(v: unknown): v is RecommendedRosterChange {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  return (
    typeof m.role === "string" &&
    typeof m.model === "string" &&
    isStringList(m.current) &&
    isStringList(m.recommended) &&
    (RECOMMENDED_ROSTER_CHANGE_KINDS as readonly string[]).includes(m.change as string) &&
    hasOnlyKeys(m, ["role", "model", "current", "recommended", "change"])
  );
}

export function isHostToSettingsPage(v: unknown): v is HostToSettingsPage {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  const t = m.type as HostToSettingsPage["type"];
  if (t === "conductorPreview") return hasOnlyKeys(m, ["type", "requestId", "text", "tokens"]) && isSettingsRequestId(m.requestId)
    && typeof m.text === "string" && typeof m.tokens === "number" && Number.isFinite(m.tokens);
  if (t === "recommendedRoster") return hasOnlyKeys(m, ["type", "revision", "changes"]) && isRosterRevision(m.revision) && Array.isArray(m.changes) && m.changes.every(isRecommendedRosterChange);
  if (t === "revealSetting") return hasOnlyKeys(m, ["type", "target"]) && isSettingsRevealTarget(m.target);
  if (t === "migrationState") {
    return hasOnlyKeys(m, ["type", "scan", "busy", "notice"]) && typeof m.busy === "boolean"
      && (m.scan === undefined || isMigrationScan(m.scan)) && (m.notice === undefined || isMigrationNotice(m.notice));
  }
  if (t === "migrationProgress") return hasOnlyKeys(m, ["type", "progress"]) && isMigrationProgress(m.progress);
  if (t === "settingsState") {
    return isSettingsProfiles(m) && (m.appearance === undefined || isAccentSettings(m.appearance))
      && (m.displayName === undefined || isDisplayName(m.displayName))
      && (m.eventLimit === undefined || isEventLimit(m.eventLimit))
      && (m.transcriptRetentionDays === undefined || isTranscriptRetentionDays(m.transcriptRetentionDays))
      && isTranscriptRetentionFallback(m.transcriptRetentionFallback)
      && (COMPOSER_SEND_KEYS as readonly string[]).includes(m.composerSendKey as string)
      && (API_KEY_POLICIES as readonly string[]).includes(m.apiKeyPolicy as string)
      && typeof m.restoreTabsOnStartup === "boolean" && isCliAutoUpdate(m.cliAutoUpdate)
      && (m.initialModel === undefined || typeof m.initialModel === "string")
      && typeof m.autoContinueAtUsageLimit === "boolean" && typeof m.guardEnabled === "boolean" && typeof m.memoryBlockProjectType === "boolean" && typeof m.todoEnabled === "boolean"
      && typeof m.editSummaryEnabled === "boolean" && typeof m.remoteControlCard === "boolean" && typeof m.improvementMenu === "boolean" && typeof m.reloadNeeded === "boolean"
      && (m.welcome === undefined || isWelcomeSettings(m.welcome))
      && (m.workStage === undefined || isWorkStageSettings(m.workStage))
      && (m.handoffAuto === undefined || isSettingsGroup<HandoffAutoSettings>(m.handoffAuto, HANDOFF_AUTO_SETTING_KEYS, isHandoffAutoSettingValue))
      && (m.waitNotify === undefined || isSettingsGroup<WaitNotifySettings>(m.waitNotify, WAIT_NOTIFY_SETTING_KEYS, isWaitNotifySettingValue))
      && (m.waitNotifyTelemetryOff === undefined || m.waitNotifyTelemetryOff === true)
      && typeof m.orchestrationEnabled === "boolean" && typeof m.conductorPolicy === "string"
      && typeof m.conductorPolicyDefault === "string"
      && isOrchestrationSettingRoster(m.orchestrationAgents) && isOrchestrationSettingRoster(m.orchestrationDefaults)
      && isExternalTimeout(m.externalTimeoutMinutes) && isExternalDetection(m.externalDetection) && isExternalModels(m.externalModels)
      && FILE_LINK_BOOLEAN_SETTINGS.every((key) => typeof m[key] === "boolean")
      && Array.isArray(m.openWithSystemApp) && m.openWithSystemApp.every((item) => typeof item === "string")
      && (m.replyTo === undefined || isSettingsRequestId(m.replyTo))
      && (m.writeFailure === undefined || m.replyTo !== undefined && isSettingWriteFailure(m.writeFailure))
      && hasOnlyKeys(m, ["type", "initialModel", "appearance", "displayName", "eventLimit", "transcriptRetentionDays", "transcriptRetentionFallback", "composerSendKey", "apiKeyPolicy", "restoreTabsOnStartup", "cliAutoUpdate", "autoContinueAtUsageLimit", "guardEnabled", "memoryBlockProjectType", "todoEnabled", "workStage", "editSummaryEnabled", "remoteControlCard", "improvementMenu", "welcome", "handoffAuto", "waitNotify", "waitNotifyTelemetryOff", "reloadNeeded", ...FILE_LINK_SETTINGS, "orchestrationEnabled", "orchestrationAgents", "orchestrationDefaults", "conductorPolicy", "conductorPolicyDefault", "externalTimeoutMinutes", "externalDetection", "externalModels", "replyTo", "writeFailure", "conductorPreview", "recommendedRosterSame"]);
  }
  t satisfies never;
  return false;
}

export interface WorkStageSettings {
  enabled: boolean;
  cast: WorkStageCast;
  characters: WorkStageChoice[];
  rooms: WorkStageChoice[];
}

function isWorkStageSettings(value: unknown): value is WorkStageSettings {
  return isProfileObject(value) && hasOnlyKeys(value, ["enabled", "cast", "characters", "rooms"]) && typeof value.enabled === "boolean"
    && isWorkStageCast(value.cast)
    && Array.isArray(value.characters) && value.characters.every(isWorkStageChoice)
    && Array.isArray(value.rooms) && value.rooms.every(isWorkStageChoice);
}

export interface AskMarks {
  readonly dismissed: readonly string[];
  readonly resolved: readonly string[];
  readonly checked: Readonly<Record<string, readonly boolean[]>>;
  readonly checkedTags: Readonly<Record<string, string>>;
  readonly checkedPosted: Readonly<Record<string, true>>;
}

export const EMPTY_ASK_MARKS: AskMarks = { dismissed: [], resolved: [], checked: {}, checkedTags: {}, checkedPosted: {} };

export const ASK_MARKS_MAX = 500;

export function isAskMarks(v: unknown): v is AskMarks {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const m = v as Record<string, unknown>;
  const record = (x: unknown, value: (y: unknown) => boolean): boolean =>
    typeof x === "object" && x !== null && !Array.isArray(x) && Object.keys(x).length <= ASK_MARKS_MAX && Object.values(x).every(value);
  return hasOnlyKeys(m, ["dismissed", "resolved", "checked", "checkedTags", "checkedPosted"])
    && isAskMarkStrings(m.dismissed) && isAskMarkStrings(m.resolved)
    && record(m.checked, (steps) => Array.isArray(steps) && steps.every((step) => typeof step === "boolean"))
    && record(m.checkedTags, (tag) => typeof tag === "string")
    && record(m.checkedPosted, (posted) => posted === true);
}

export interface AskStateKey { readonly message: string; readonly tag: string; readonly onlyInRecord: boolean }

export type AskMarkEdit =
  | { readonly kind: "check"; readonly key: AskStateKey; readonly steps: readonly boolean[]; readonly posted: boolean; readonly ifAbsent?: true }
  | { readonly kind: "dismiss"; readonly messages: readonly string[] }
  | { readonly kind: "resolve"; readonly records: readonly string[]; readonly withdrawn: readonly string[] }
  | { readonly kind: "legacy"; readonly marks: AskMarks };

export interface AskMarksOrigin { readonly client: string; readonly seq: number }

function isAskMarkStrings(x: unknown): x is string[] {
  return Array.isArray(x) && x.length <= ASK_MARKS_MAX && x.every((s) => typeof s === "string");
}

function isAskMarkEdit(v: unknown): v is AskMarkEdit {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const e = v as Record<string, unknown>;
  switch (e.kind) {
    case "check": {
      const key = e.key as Record<string, unknown> | null;
      return hasOnlyKeys(e, ["kind", "key", "steps", "posted", "ifAbsent"])
        && typeof key === "object" && key !== null && hasOnlyKeys(key, ["message", "tag", "onlyInRecord"])
        && typeof key.message === "string" && typeof key.tag === "string" && typeof key.onlyInRecord === "boolean"
        && Array.isArray(e.steps) && e.steps.length <= ASK_MARKS_MAX && e.steps.every((step) => typeof step === "boolean")
        && typeof e.posted === "boolean" && (e.ifAbsent === undefined || e.ifAbsent === true);
    }
    case "dismiss":
      return hasOnlyKeys(e, ["kind", "messages"]) && isAskMarkStrings(e.messages);
    case "resolve":
      return hasOnlyKeys(e, ["kind", "records", "withdrawn"]) && isAskMarkStrings(e.records) && isAskMarkStrings(e.withdrawn);
    case "legacy":
      return hasOnlyKeys(e, ["kind", "marks"]) && isAskMarks(e.marks);
    default:
      return false;
  }
}

function isAskMarksOrigin(v: unknown): v is AskMarksOrigin {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return hasOnlyKeys(o, ["client", "seq"]) && typeof o.client === "string" &&Number.isSafeInteger(o.seq) && (o.seq as number) > 0;
}

export type WebviewToHost =
  | { type: "ready"; cursor: { generation: number; seq: number } | null }
  | { type: "askMarkEdit"; client: string; seq: number; edit: AskMarkEdit }
  | { type: "send"; tabId: string; text: string; clientToken?: string; images?: ImageAttachment[] }
  | { type: "attachImage"; tabId: string; mediaType: ImageAttachment["mediaType"]; data: string }
  | { type: "removeAttachment"; tabId: string; attachmentId: string }
  | { type: "startHandoff"; tabId: string }
  | { type: "cancelHandoff"; tabId: string; runId: string }
  | { type: "getHandoffDetail"; tabId: string; runId: string; part: number; refresh?: true }
  | { type: "openHandoffSource"; tabId: string; sourceSessionId: string }
  | { type: "interrupt"; tabId: string }
  | { type: "cancelAutoResume"; tabId: string }
  | {
      type: "approvalDecision";
      tabId: string;
      requestId: string;
      behavior: "allow" | "deny";
      answers?: Record<string, string>;
      content?: Record<string, ElicitationValue>;
    }
  | { type: "newTab" }
  | { type: "composerFocus"; focused: boolean }
  | { type: "composerDrafts"; tabIds: string[] }
  | { type: "youWaiting"; tabId: string; generation: number; seq: number; items: WaitReportItem[] }
  | { type: "closeTab"; tabId: string }
  | { type: "clearTab"; tabId: string }
  | { type: "setMode"; tabId: string; mode: PermissionModeId }
  | { type: "setModel"; tabId: string; model: string | null }
  | { type: "setEffort"; tabId: string; effort: string | null }
  | { type: "queryFiles"; tabId: string; reqId: number; query: string }
  | { type: "pickFiles"; reqId: number; tabId: string }
  | { type: "openFile"; tabId: string; target: string }
  | { type: "openEditDiff"; tabId: string; firstToolUseId: string; lastToolUseId: string }
  | { type: "copyFilePath"; tabId: string; target: string; reqId: number }
  | { type: "exportTab"; tabId: string }
  | { type: "startImprovementAnalysis" }
  | { type: "setRemoteControl"; tabId: string; enabled?: boolean }
  | { type: "renameTab"; tabId: string; title: string }
  | { type: "listSessions"; source?: "laisora" | "claude"; cursor?: string; showHidden?: boolean }
  | { type: "renameSession"; sessionId: string; filePath: string; title: string; requestId?: string }
  | { type: "setSessionHidden"; sessionId: string; hidden: boolean }
  | { type: "summarizeSession"; tabId: string }
  | { type: "suggestSessionName"; tabId: string }
  | { type: "openThemePicker" }
  | { type: "runHostAction"; action: "openSettings"; target?: SettingsRevealTarget }
  | { type: "welcomeAction"; action: "dismissNews"; version: string }
  | { type: "welcomeAction"; action: "hideTips" }
  | { type: "runHostAction"; action: "addClaudeModel" | "signInAgain"; tabId: string }
  | { type: "runHostAction"; action: "openInvalidConfigFile"; tabId: string; generation: number; seq: number; file: InvalidConfigOpenTarget }
  | { type: "requestAccountUsage"; tabId: string; requestId: string }
  | { type: "requestAccountUsage"; requestId: string }
  | { type: "accountUsagePanelClosed" }
  | {
      type: "agentInspectorRequest";
      tabId: string;
      agentId: string;
      section: AgentInspectorSection;
      requestId: string;
      cursor?: string;
    }
  | {
      type: "historyChunkRequest";
      tabId: string;
      requestId: string;
      cursor?: string;
      anchor?: { generation: number; seq: number };
    }
  | {
      type: "worklogTranscriptRequest";
      tabId: string;
      requestId: string;
      cursor?: string;
      anchor?: { generation: number; seq: number };
    }
  | {
      type: "conversationHistoryRequest";
      tabId: string;
      requestId: string;
      cursor?: string;
      anchorUuids?: string[];
    }
  | {
      type: "conversationMessageTextRequest";
      tabId: string;
      requestId: string;
      uuid: string;
      offset: number;
    }
  | {
      type: "sessionImageRequest";
      tabId: string;
      requestId: string;
      ref: SessionImageRef;
    }
  | {
      type: "openSessionImage";
      tabId: string;
      ref?: SessionImageRef;
      inline?: { mediaType: ImageAttachment["mediaType"]; data: string };
    }
  | {
      type: "artifact/preview";
      lang: "html" | "svg";
      content: string;
      artifactId?: string;
    }
  | {
      type: "webviewDiagnostic";
      kind: "error" | "ready-retry" | "first-paint" | "orphan-turn-adopted";
      message: string;
    }
  | { type: "resumeSession"; sessionId: string; filePath: string; intoTabId?: string }
  | { type: "resumeHydrationRetry"; tabId: string }
  | { type: "activeTab"; tabId: string; user?: true }
  | { type: "conversationHidden" }
  | { type: "todoEdit"; requestId: string; edit: TodoEdit }
  | { type: "todoDetailRequest"; id: string }
  | { type: "todoLogRequest"; view: TodoLogView }
  | { type: "todoSectionOrder"; order: TodoDetailSection[] }
  | { type: "todoImageRequest"; name: string }
  | { type: "todoOpenDoc"; itemId: string; docId: string }
  | { type: "todoOpenConversation"; itemId: string; fresh: boolean }
  | { type: "todoFromReply"; tabId: string; replyId: string; start: boolean }
  | { type: "todoAskSourceRequest"; sessionId: string; requestId: number }
  | { type: "todoAskDismiss"; itemId: string; message: string; place: TodoAskPlace }
  | { type: "todoAskUntick"; itemId: string; message: string }
  | { type: "todoChangesRequest"; requestId: number; ids: string[]; revisions?: number[][] }
  | { type: "todoDrawerFocus"; focused: boolean }
  | { type: "reorderTabs"; order: string[] };

export const TODO_USER_MEMO_MAX = 20_000;
export { TODO_GROUP_MAX } from "./todo-model";
export const TODO_DETAIL_SECTIONS = ["fields", "note", "docs", "kids", "now", "memo", "info", "hist"] as const;
export const TODO_DETAIL_SECTIONS_PREVIOUS_DEFAULTS: readonly (readonly TodoDetailSection[])[] = [
  ["note", "now", "memo", "docs", "kids", "fields", "hist"],
  ["note", "fields", "kids", "docs", "now", "memo", "hist"],
  ["fields", "note", "docs", "kids", "now", "memo", "hist"],
];
export type TodoDetailSection = typeof TODO_DETAIL_SECTIONS[number];
export const TODO_LOG_VIEWS = ["claude", "deleted"] as const;
export type TodoLogView = typeof TODO_LOG_VIEWS[number];
export { TODO_CHANGE_FIELDS } from "./todo-model";
const TODO_EDIT_ERRORS: readonly TodoEditError[] = [...TODO_OPERATION_ERRORS, "invalid-doc", "link-too-long", "rejected", "disabled", "store"];

export type TodoEdit =
  | { kind: "add"; parentId: string | null; title: string; group?: string; due?: string; start?: string; priority?: TodoPriority; state?: TodoState; userMemo?: string; position?: number; templateId?: string;
      waiting?: string; repeat?: string; estimate?: string; tags?: string }
  | { kind: "update"; id: string; title?: string; group?: string | null; due?: string | null; start?: string | null; priority?: TodoPriority | null; userMemo?: string; state?: TodoState;
      waiting?: string | null; repeat?: string | null; estimate?: string | null; tags?: string | null }
  | { kind: "groupCreate"; name: string }
  | { kind: "groupRename"; name: string; to: string }
  | { kind: "groupColor"; name: string; color: number }
  | { kind: "groupMove"; name: string; direction: -1 | 1 }
  | { kind: "groupDelete"; name: string }
  | { kind: "groupFolderRemove"; name: string; path: string }
  | { kind: "groupFolderAdd"; name: string; path: string }
  | { kind: "groupAliasRemove"; name: string; words: string }
  | { kind: "templateSave"; id: string; name: string }
  | { kind: "docLabel"; id: string; docId: string; label: string }
  | { kind: "acknowledge"; changeIds: string[] }
  | { kind: "setState"; id: string; state: TodoState }
  | { kind: "move"; id: string; parentId: string | null; position?: number; before?: string | null }
  | { kind: "batch"; steps: TodoBatchStep[] }
  | { kind: "delete"; id: string }
  | { kind: "restore"; id: string }
  | { kind: "addLink"; id: string; target: string; label?: string }
  | { kind: "addImage"; id: string; mediaType: TodoImageMediaType; data: string; label?: string }
  | { kind: "removeDoc"; id: string; docId: string }
  | { kind: "undo"; revision: number; generation?: string }
  | { kind: "revertClaude"; changeId: string; generation?: string }
  | { kind: "revertClaude"; changeIds: string[]; generation?: string }
  | { kind: "revertClaude"; revisions: number[]; generation?: string };

const TODO_BATCH_KINDS: readonly unknown[] = ["update", "setState", "move", "delete"] satisfies ReadonlyArray<TodoBatchStep["kind"]>;

export type TodoEditError = TodoOperationError | "invalid-doc" | "link-too-long" | "rejected" | "disabled" | "store";

export interface TodoChangeView {
  readonly id: string;
  readonly generation?: string;
  readonly at: number;
  readonly author: TodoAuthor;
  readonly itemId: string;
  readonly itemTitle: string;
  readonly field: string;
  readonly before: string | null;
  readonly after: string | null;
  readonly cascade?: true;
  readonly revert?: "ok" | TodoRevertBlock;
  readonly acknowledged?: true;
  readonly basis?: TodoPlacementBasis;
  readonly by?: TodoChange["by"];
  readonly from?: TodoChangePlace;
  readonly to?: TodoChangePlace;
}

export interface TodoTurnRevert {
  readonly revisions: readonly number[];
  readonly revert: "ok" | TodoRevertBlock;
}

export interface TodoBatchRevert {
  readonly revision: number;
  readonly revert: "ok" | TodoRevertBlock;
}

export interface TodoMemoView {
  readonly text: string;
  readonly at: number;
}

export interface TodoGuessView {
  readonly due?: string;
  readonly priority?: string;
}

export interface TodoConversationView {
  readonly at: number;
  readonly handoffs: number;
}

export interface TodoBriefView {
  readonly at: number;
  readonly text: string;
}

export interface TodoWorkView {
  readonly ms: number;
  readonly withChildrenMs?: number;
}

export interface TodoTotalsView {
  readonly kids: number;
  readonly done: number;
  readonly firstStartedAt?: number;
  readonly lastDoneAt?: number;
}

export interface TodoDetailItem {
  readonly id: string;
  readonly parentId: string | null;
  readonly title: string;
  readonly state: TodoState;
  readonly completion?: TodoCompletion;
  readonly group?: string;
  readonly due?: string;
  readonly start?: string;
  readonly priority?: TodoPriority;
  readonly userMemo: string;
  readonly workMemo: Readonly<Partial<Record<WorkMemoSection, TodoMemoView>>>;
  readonly docs: readonly TodoDocView[];
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly changes: readonly TodoChangeView[];
  readonly memoStaleSince?: number;
  readonly waiting?: string;
  readonly repeat?: string;
  readonly estimate?: string;
  readonly tags?: string;
  readonly by?: TodoItemBy;
  readonly guesses?: TodoGuessView;
  readonly startedAt?: number;
  readonly doneAt?: number;
  readonly conversations: readonly TodoConversationView[];
  readonly briefs: readonly TodoBriefView[];
  readonly totals?: TodoTotalsView;
  readonly source?: TodoSourceView;
  readonly decisionLog?: readonly TodoDecision[];
}

export interface TodoSourceView {
  readonly sessionId: string;
  readonly title?: string;
}

export interface TodoDocView {
  readonly id: string;
  readonly kind: TodoDocKind;
  readonly target: string;
  readonly label?: string;
  readonly at: number;
}

export interface TodoDeletedView {
  readonly id: string;
  readonly title: string;
  readonly group?: string;
  readonly deletedAt: number;
  readonly expiresAt: number;
  readonly descendants: number;
}

export type TodoEditResultMessage = Extract<HostToWebview, { type: "todoEditResult" }>;

export function rejectedTodoEditId(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const message = value as Record<string, unknown>;
  return message.type === "todoEdit" && isTodoId(message.requestId) ? message.requestId : undefined;
}

export function rejectedSend(value: unknown): { tabId: string; clientToken: string; tooLong: boolean } | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const message = value as Record<string, unknown>;
  return message.type === "send" && typeof message.tabId === "string" && typeof message.clientToken === "string"
    ? { tabId: message.tabId, clientToken: message.clientToken, tooLong: typeof message.text === "string" && message.text.length > SEND_TEXT_MAX_LEN }
    : undefined;
}
export type TodoDetailMessage = Extract<HostToWebview, { type: "todoDetail" }>;
export type TodoWorkMessage = Extract<HostToWebview, { type: "todoWork" }>;
export type TodoLogMessage = Extract<HostToWebview, { type: "todoLog" }>;
export type TodoImageMessage = Extract<HostToWebview, { type: "todoImage" }>;

export interface SessionListItem {
  originUnverified?: boolean;
  hidden?: boolean;
  sessionId: string;
  filePath: string;
  title: string;
  cwd: string;
  mtime: number;
}

export const SESSION_LIST_ACTIONS = ["rename", "hide", "unhide"] as const;
export type SessionListAction = (typeof SESSION_LIST_ACTIONS)[number];

export interface SessionScanDegradation {
  rootFailed: boolean;
  unreadableProjects: number;
  statFailed: number;
  resolveFailed: number;
  unresolvedCandidates: number;
}

export interface ModelInfo {
  id: string;
  label: string;
  description: string;
  olderVersion?: boolean;
  resolvedModel?: string;
  supportsEffort?: boolean;
  supportedEffortLevels?: string[];
}

export const WORK_MODEL_VERSION = 3;

const AGENT_TREE_MAX_DEPTH = 16;

export const OPERATION_KIND_LIST: OperationKind[] = [
  "observe",
  "mutate",
  "verify",
  "delegated",
  "neutral",
  "unknown",
];

export type WorkAgentOrigin = "live" | "restored";

export interface WorkAgentNode {
  runStartedAt?: number;
  earlierRuns?: Span[];
  intentInput?: ToolIntentInput;
  agentId: string;
  transcriptAgentId?: string;
  parentAgentId: string | null;
  toolUseId: string;
  parentToolUseId: string | null;
  spawnDepth: number;
  agentType?: string;
  role?: string;
  description: string;
  modelDeclared?: string;
  modelMeasured?: string;
  effortDeclared?: string;
  effortMeasured?: string;
  status: WorkStatus;
  stopped?: true;
  startedAt?: number;
  endedAt?: number;
  elapsedMs: number;
  tokens?: number;
  roleRun?: WorkAgentRunMeasures;
  childCount: number;
  failCount: number;
  revision: number;
  origin: WorkAgentOrigin;
  launchUnknown?: true;
  children: WorkAgentNode[];
}

export interface WorkAgentRunMeasures { elapsedMs: number | null; tokens: number | null; cacheRead: number | null; outputTokens: number | null; tokensPartial?: boolean }

export function subagentModel(agent: { modelMeasured?: string; modelDeclared?: string }): string | undefined {
  return agent.modelMeasured ?? agent.modelDeclared;
}

export function withSubagentModels(view: TimeBucketView, agents: readonly WorkAgentNode[]): TimeBucketView {
  const models = new Map(agents.flatMap(agent => { const model = subagentModel(agent); return model === undefined ? [] : [[agent.toolUseId, model] as const]; }));
  const stale = (list: readonly AgentSpanView[] | undefined) => (list ?? []).some(agent => models.has(agent.toolUseId) && models.get(agent.toolUseId) !== agent.model);
  if (!stale(view.agents) && !stale(view.nestedAgents)) return view;
  const modelled = (list: readonly AgentSpanView[]) => list.map(agent => { const model = models.get(agent.toolUseId); return model === undefined ? agent : { ...agent, model }; });
  return { ...view, agents: modelled(view.agents), ...(view.nestedAgents === undefined ? {} : { nestedAgents: modelled(view.nestedAgents) }) };
}

export function launchedInGeneration(startedAt: number | undefined, generationBoundaryAt: number | undefined): boolean {
  return generationBoundaryAt === undefined || startedAt !== undefined && startedAt >= generationBoundaryAt;
}

export function unknownLauncherAgents(agents: readonly WorkAgentNode[], generationBoundaryAt: number | undefined): WorkAgentNode[] {
  return agents.filter(agent => agent.launchUnknown === true && launchedInGeneration(agent.startedAt, generationBoundaryAt));
}

export function flattenAgents(phases: readonly { agents: readonly WorkAgentNode[] }[], unlinkedAgents: readonly WorkAgentNode[] = []): WorkAgentNode[] {
  const out: WorkAgentNode[] = [];
  const visit = (node: WorkAgentNode): void => { out.push(node); node.children.forEach(visit); };
  for (const phase of phases) phase.agents.forEach(visit);
  unlinkedAgents.forEach(visit);
  return out;
}

export type AgentInspectorSection = "overview" | "tools" | "messages" | "report";

export type AgentInspectorTruncatedReason =
  | "read-limit"
  | "record-limit"
  | "malformed-record"
  | "meta-limit"
  | "preview-limit"
  | "response-limit";

export interface AgentInspectorCoverage {
  state: "complete" | "partial";
  returnedRecords: number;
  bytesRead: number;
  fileSize: number;
  malformedRecordCount: number;
  skippedRecordCount: number;
  previewTruncatedCount?: number;
  truncatedReasons: AgentInspectorTruncatedReason[];
}

export interface AgentInspectorOverview {
  agentType?: string;
  description: string;
  instruction: string;
  modelMeasured?: string;
  effortMeasured?: string;
  spawnedWithWorktree?: boolean;
  worktreeBranch?: string;
  recordStartedAt?: number;
}

export interface AgentInspectorToolItem {
  toolUseId: string;
  toolName: string;
  timestamp?: number;
  inputSummary?: string;
  inputPreview: string;
  isError?: boolean;
  backgroundLaunch?: true;
  resultPreview?: string;
}

export interface AgentInspectorMessageItem {
  role: "user" | "assistant";
  timestamp?: number;
  text: string;
}

interface AgentInspectorPageBase {
  coverage: AgentInspectorCoverage;
  nextCursor?: string;
}

export const AGENT_INSPECTOR_REPORT_SOURCES = ["handback", "text", "none"] as const;
export type AgentInspectorReportSource = typeof AGENT_INSPECTOR_REPORT_SOURCES[number];

export type AgentInspectorPage =
  | (AgentInspectorPageBase & { section: "overview"; overview: AgentInspectorOverview })
  | (AgentInspectorPageBase & { section: "tools"; tools: AgentInspectorToolItem[] })
  | (AgentInspectorPageBase & { section: "messages"; messages: AgentInspectorMessageItem[]; reportSource: AgentInspectorReportSource })
  | (AgentInspectorPageBase & { section: "report"; text: string });

export type AgentInspectorErrorReason =
  | "session-unavailable"
  | "session-scan-failed"
  | "agent-unavailable"
  | "transcript-unavailable"
  | "invalid-cursor"
  | "stale-request"
  | "read-failed"
  | "response-too-large"
  | "meta-limit";

export interface HistoryChunkCoveragePayload {
  returnedCount: number;
  remainingOlderCount: number;
  oldestReached: boolean;
  snapExtendedBy: number;
}

export interface HistoryChunkPagePayload {
  items: NormalizedEvent[];
  nextCursor?: string;
  hasMore: boolean;
  coverage: HistoryChunkCoveragePayload;
}

export type HistoryChunkErrorReason =
  | "invalid-cursor"
  | "unknown-anchor"
  | "history-unavailable"
  | "ambiguous-identity"
  | "invalid-request"
  | "stale-request"
  | "host-error";

export interface ConversationHistoryMessagePayload {
  uuid: string;
  role: "user" | "assistant" | "system";
  text: string;
  timestamp: number;
  imageRefs?: ImageRefInfo[];
  model?: string;
  restoredApproval?: RestoredApprovalCard;
  clipped?: true;
  asksPastCut?: true;
  remote?: true;
}

export interface ConversationHistoryPagePayload {
  items: ConversationHistoryMessagePayload[];
  nextCursor?: string;
  hasMore: boolean;
  coverage: {
    returnedCount: number;
    remainingOlderCount: number;
    oldestReached: boolean;
    malformedLineCount?: number;
    droppedWithoutUuidCount?: number;
  };
}

export type ConversationHistoryErrorReason =
  | "invalid-cursor"
  | "unknown-anchor"
  | "history-unavailable"
  | "invalid-request"
  | "session-unavailable"
  | "session-scan-failed"
  | "read-failed"
  | "stale-request"
  | "response-too-large"
  | "host-error";

export interface RestoredAgent {
  agentId: string;
  parentAgentId: string | null;
  toolUseId: string;
  spawnDepth: number;
  agentType?: string;
  description: string;
  modelDeclared?: string;
  modelMeasured?: string;
  effortMeasured?: string;
  startedAt?: number;
  endedAt?: number;
  endedTurn?: true;
}

export interface WorkPhaseView extends WorkTotals {
  phaseId: string;
  kind: "phase" | "rollup";
  taskKey?: string;
  occurrence?: number;
  operation: PhaseOperation;
  title: string;
  segmentIds: string[];
  segmentCount: number;
  turnIds: string[];
  turnCount: number;
  lastTurnId?: string;
  startedAt: number;
  endedAt?: number;
  isCurrent: boolean;
  state: WorkPhaseState;
  compactedPhaseCount?: number;
  agents: WorkAgentNode[];
}

export interface WorkPlacementView {
  phaseId: string;
  segmentId?: string;
  taskKey?: string;
  counted: boolean;
  ownerToolUseId?: string;
}

export interface WorkSegmentView {
  segmentId: string;
  phaseId: string;
  taskKey?: string;
  toolCount: number;
  failCount: number;
  childFailCount: number;
  elapsedMs: number;
  runningCount: number;
  staleCount: number;
  revision: number;
}

export interface WorkAgentStateView {
  runStartedAt?: number;
  earlierRuns?: Span[];
  toolUseId: string;
  status: WorkStatus;
  stopped?: true;
  childCount: number;
  failCount: number;
  elapsedMs: number;
  tokens?: number;
  modelMeasured?: string;
  revision: number;
}

export type WorkEndStatus = WorkStatus | "stopped";

export function workEndStatus(agent: { status: WorkStatus; stopped?: true }): WorkEndStatus {
  return agent.status === "stale" && agent.stopped === true ? "stopped" : agent.status;
}

export function workEndStatusWord(status: WorkEndStatus | "pending" | ExternalRunOutcome): string {
  switch (status) {
    case "running": return l10n.t("Running");
    case "completed": return l10n.t("Completed");
    case "failed": return l10n.t("Failed");
    case "stale": return l10n.t("Tracking stopped");
    case "stopped": return l10n.t("Stopped");
    case "unknown": return l10n.t("Unknown");
    case "pending": return l10n.t("Not started");
    case "ok": return l10n.t("Succeeded");
    case "timeout": return l10n.t("Timed out");
    case "refused": return l10n.t("Refused");
  }
}

export function externalRunStatusWord(run: { running: boolean; outcome: ExternalRunOutcome | null }): string {
  const end = externalRunEndStatus(run);
  return workEndStatusWord(end === "running" || end === "stale" || run.outcome === null ? end : run.outcome);
}

export function externalRunEndStatus(run: { running: boolean; outcome: ExternalRunOutcome | null }): WorkEndStatus {
  return run.running ? "running" : run.outcome === null ? "stale" : externalRunStatus(run.outcome);
}

type AgentRunFields = Pick<WorkAgentStateView, "elapsedMs" | "status" | "runStartedAt" | "earlierRuns"> & { startedAt?: number };

export function agentRunStart(agent: AgentRunFields): number | undefined {
  return currentRunStart(agent.runStartedAt, agent.startedAt);
}

export function agentElapsedMs(agent: AgentRunFields, now: number): number {
  const runStart = agent.status === "running" ? agentRunStart(agent) : undefined;
  return runStart === undefined ? agent.elapsedMs : runElapsedMs({ earlierRuns: agent.earlierRuns, runStart, runEnd: now });
}

export interface WorkTaskTotalsView {
  taskKey: string;
  toolCount: number;
  failCount: number;
  childFailCount: number;
  elapsedMs: number;
  agentTokens: number;
}

export interface WorkTaskItemView {
  taskKey: string;
  description: string;
  activeForm?: string;
  status: TaskStatus;
}

export interface WorkEventInfo {
  revision: number;
  currentSegmentId?: string | null;
  placement?: WorkPlacementView;
  segments?: WorkSegmentView[];
  agents?: WorkAgentStateView[];
  taskTotals?: WorkTaskTotalsView[];
  tasks?: WorkTaskItemView[];
  staled?: string[];
  reopened?: Array<{ toolUseId: string; agentId: string }>;
  pendingApprovalCount?: number;
  turnToolCount?: number;
}

export interface PlanContextStep extends PlanStepMarks {
  key: string; number: number; title: string; status: import("./work-model").TaskStatus; removed: boolean; startedAt: number | null; endedAt: number | null;
  period?: Pick<import("./plan-steps").PlanRowPeriod, "spans" | "running">;
  tokens?: PlanContextTokens | null;
  work?: PlanContextWork;
}

export interface PlanContextTokens { tokens: number; cacheRead: number | null; partial?: boolean }

export interface PlanContextWork { ms: number | null; partial?: boolean; provisional?: boolean }

export interface PlanContextExternalRun {
  toolUseId?: string; role: string; title: string; startedAt: number | null; durationMs: number | null;
  outcome: import("./orchestration-executors").ExternalRunOutcome | null; running: boolean;
  tokens: number | null; cacheRead: number | null; stepKey: string | null;
}

// stepKey null: the lane is not on a step of this PLAN. agentId names a delegation's subagent for lanes known only by it.
// resumes: present when a resume moved runs to another item (src/time-buckets.ts#RunPlacement). It lists only the resumes
// whose runs belong to this PLAN's block, each with its step or null; a resume it does not list is placed in another block.
// runTokens: present for a resumed delegation; only the runs this PLAN's block counts (src/role-summary.ts#countedRunTokens),
// from null for the launch's, else the resume's at; tokens null for a counted run that is not measured.
export type PlanRunTokens = { from: number | null; tokens: PlanContextTokens | null };
export interface PlanContextPlacement { toolUseId: string; agentId?: string; stepKey: string | null;
  resumes?: { at: number; stepKey: string | null }[]; runTokens?: PlanRunTokens[] }

export function planLaneTokens(runs: readonly PlanRunTokens[], drawnResumes: ReadonlySet<number>):
  { launch: PlanContextTokens | null; resume: (at: number) => PlanContextTokens | null } {
  const rest = runs.filter(run => run.from === null || !drawnResumes.has(run.from));
  const measured = rest.flatMap(run => run.tokens === null ? [] : [run.tokens]);
  const partial = measured.length < rest.length || measured.some(tokens => tokens.partial === true);
  const launch = measured.length === 0 ? null : { tokens: measured.reduce((sum, tokens) => sum + tokens.tokens, 0),
    cacheRead: measured.every(tokens => tokens.cacheRead !== null) ? measured.reduce((sum, tokens) => sum + tokens.cacheRead!, 0) : null, ...(partial ? { partial: true } : {}) };
  return { launch, resume: at => runs.find(run => run.from === at)?.tokens ?? null };
}

export interface PlanContext {
  blockId: string; start: number; end: number; durationMs?: number | null; workEndedAt?: number; provisional?: boolean; blockRunning?: boolean; text: string; goal?: string; running: boolean; steps?: PlanContextStep[];
  placements?: PlanContextPlacement[];
  tokens?: PlanContextTokens | null;
  work?: PlanContextWork | null;
  external?: PlanContextTokens | null;
  externalRuns?: PlanContextExternalRun[];
  counted?: string[];
}

export interface WorkModelPayload {
  requests?: import("./work-model").WorkRequestTotals[];
  planHistory?: import("./work-model").PlanHistoryEntry[];
  planHistoryLostThrough?: number;
  planContext?: PlanContext;
  requestOpen?: true;
  earlierPlans?: PlanContext[];
  blockTotals?: import("./role-summary").BlockTokenTotals[];
  unknownLaunchers?: Array<{ turnId: string; toolUseIds: string[]; foldCount?: number }>;
  externalRuns?: Array<{ label: string; run: import("./role-summary").RoleRunView }>;
  planTools?: Array<{ id: string; name: string; description: string; startedAt: number; intentInput?: ToolIntentInput }>;
  runningMainTools?: Array<{ id: string; name: string; startedAt: number; intentInput?: ToolIntentInput }>;
  backgroundCommands?: BackgroundCommandView[];
  version: number;
  revision: number;
  coverage: WorkCoverage;
  currentPhaseId?: string;
  ambiguity?: "multiple-active-tasks";
  phases: WorkPhaseView[];
  unlinkedAgents: WorkAgentNode[];
  tasks: WorkTaskItemView[];
  taskTotals: WorkTaskTotalsView[];
}

export type SemanticArtifactView = ProjectedArtifactAccess & { canonicalPath?: never };

export type SemanticAttemptNodeView = Omit<ExecutionAttemptNode, "artifacts"> & {
  artifacts: SemanticArtifactView[];
};

export type SemanticNodeView = Exclude<SemanticNode, ExecutionAttemptNode> | SemanticAttemptNodeView;

export interface L3ReportPayload {
  facts?: AnalysisFactsView;
}

export interface SemanticModelPayload extends Omit<SemanticModel, "nodes" | "progress"> {
  nodes: SemanticNodeView[];
  l3?: L3ReportPayload;
  timeBucketsCoverage?: TimeBucketsCoverage;
  roleSummary?: RoleSummaryView;
  analysisPlans?: AnalysisPlansView;
  failureSummary?: FailureSummaryView;
  summaryAnalysis?: SummaryAnalysisView;
  mainTokens?: MainTokenTotal | null;
}

export interface TimeBucketsCoverage {
  sessionReadError?: string;
  subagentReadError?: string;
  unreadSubagentCount?: number;
  ancestorUsageReadError?: string;
}

export function subagentDetailUnreadCount(gaps: { unreadableAgentCount?: number; usagePendingTranscriptCount?: number; usageOnlyTranscriptCount?: number }): number {
  return (gaps.unreadableAgentCount ?? 0) + (gaps.usagePendingTranscriptCount ?? 0) + (gaps.usageOnlyTranscriptCount ?? 0);
}

export function timeBucketsCoverageDegraded(coverage: TimeBucketsCoverage | undefined): boolean {
  return coverage !== undefined && (coverage.sessionReadError !== undefined || coverage.subagentReadError !== undefined
    || coverage.ancestorUsageReadError !== undefined || (coverage.unreadSubagentCount ?? 0) > 0);
}

export function displayedAncestorUsageGap(coverage: { ancestorUsageReadError?: string; ancestorUsageReachesGeneration?: true }): string | undefined {
  return coverage.ancestorUsageReachesGeneration === true ? coverage.ancestorUsageReadError : undefined;
}

export function isTimeBucketsCoverage(v: unknown): v is TimeBucketsCoverage {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const c = v as Record<string, unknown>;
  return (
    isOptionalString(c.sessionReadError) &&
    isOptionalString(c.subagentReadError) &&
    isOptionalString(c.ancestorUsageReadError) &&
    (c.unreadSubagentCount === undefined || isNumber(c.unreadSubagentCount))
  );
}

export type PlanTaskBlocks = Parameters<typeof planCurrentSteps>[0];

// The TASKS card lists the PLAN's current steps (src/plan-steps.ts#planCurrentSteps); the work model adds only activeForm.
function taskItemViews(state: WorkModelState, planBlocks: PlanTaskBlocks): WorkTaskItemView[] {
  return planCurrentSteps(planBlocks).map((step) => {
    const activeForm = state.tasks.find((task) => task.taskKey === step.taskKey)?.activeForm;
    return { taskKey: step.taskKey, description: step.title, ...(activeForm === undefined ? {} : { activeForm }), status: step.status };
  });
}

function sameTaskItemViews(a: readonly WorkTaskItemView[], b: readonly WorkTaskItemView[]): boolean {
  return a.length === b.length && a.every((item, i) => item.taskKey === b[i].taskKey && item.description === b[i].description
    && item.activeForm === b[i].activeForm && item.status === b[i].status);
}

function taskTotalsView(phase: {
  taskKey?: string;
  toolCount: number;
  failCount: number;
  childFailCount: number;
  elapsedMs: number;
  agentTokens: number;
}): WorkTaskTotalsView {
  return {
    taskKey: phase.taskKey ?? "",
    toolCount: phase.toolCount,
    failCount: phase.failCount,
    childFailCount: phase.childFailCount,
    elapsedMs: phase.elapsedMs,
    agentTokens: phase.agentTokens,
  };
}

function restoredToNode(agent: RestoredAgent): WorkAgentNode {
  const elapsedMs =
    agent.startedAt !== undefined && agent.endedAt !== undefined
      ? Math.max(0, agent.endedAt - agent.startedAt)
      : 0;
  return {
    agentId: agent.agentId,
    transcriptAgentId: agent.agentId,
    parentAgentId: agent.parentAgentId,
    toolUseId: agent.toolUseId,
    parentToolUseId: null,
    spawnDepth: agent.spawnDepth,
    agentType: agent.agentType,
    description: agent.description,
    modelDeclared: agent.modelDeclared,
    modelMeasured: agent.modelMeasured,
    effortMeasured: agent.effortMeasured,
    status: "unknown",
    startedAt: agent.startedAt,
    endedAt: agent.endedAt,
    elapsedMs,
    childCount: 0,
    failCount: 0,
    revision: 0,
    origin: "restored",
    children: [],
  };
}

function findCyclicRestoredIds(restoredAgents: readonly RestoredAgent[]): Set<string> {
  const byId = new Map<string, RestoredAgent>();
  for (const agent of restoredAgents) {
    if (!byId.has(agent.agentId)) byId.set(agent.agentId, agent);
  }
  const cyclic = new Set<string>();
  const settled = new Set<string>();
  const visiting = new Set<string>();
  for (const start of byId.keys()) {
    if (settled.has(start)) continue;
    const path: string[] = [];
    let current: string | undefined = start;
    while (current !== undefined && !settled.has(current) && !visiting.has(current)) {
      visiting.add(current);
      path.push(current);
      const parent: string | null = byId.get(current)?.parentAgentId ?? null;
      current = parent !== null && byId.has(parent) ? parent : undefined;
    }
    if (current !== undefined && visiting.has(current)) {
      for (let i = path.indexOf(current); i >= 0 && i < path.length; i++) cyclic.add(path[i]);
    }
    for (const id of path) {
      visiting.delete(id);
      settled.add(id);
    }
  }
  return cyclic;
}

function childSpanIndex(childSpans: readonly ChildTranscriptSpan[] | undefined): Map<string, ChildTranscriptSpan> {
  return new Map((childSpans ?? []).map(span => [span.toolUseId, span]));
}

function unknownLauncherRequests(state: WorkModelState, restoredAgents: readonly RestoredAgent[]): Pick<WorkModelPayload, "unknownLaunchers"> {
  const byRequest = new Map<string, string[]>();
  for (const agent of restoredAgents) {
    const placement = findToolPlacement(state, agent.toolUseId);
    if (!placement?.launchUnknown) continue;
    const index = placement.requestIndex;
    const turnId = index === undefined ? undefined : state.requests?.[index - (state.requestOffset ?? 0)]?.turnIds[0];
    if (turnId !== undefined) byRequest.set(turnId, [...byRequest.get(turnId) ?? [], agent.toolUseId]);
  }
  return byRequest.size === 0 ? {} : { unknownLaunchers: [...byRequest].map(([turnId, toolUseIds]) => ({ turnId, toolUseIds })) };
}

function backgroundCommandsOf(state: WorkModelState): Pick<WorkModelPayload, "backgroundCommands"> {
  const commands = backgroundCommandViews(state);
  return commands.length === 0 ? {} : { backgroundCommands: commands };
}

export function projectWorkModel(
  state: WorkModelState,
  restoredAgents: readonly RestoredAgent[] = [],
  planBlocks: PlanTaskBlocks,
  childSpans: readonly ChildTranscriptSpan[]
): WorkModelPayload {
  const childOf = childSpanIndex(childSpans);
  const restoredByToolUseId = new Map<string, RestoredAgent>();
  const restoredById = new Map(restoredAgents.map(agent => [agent.agentId, agent]));
  for (const agent of restoredAgents) {
    if (agent.toolUseId.length > 0 && !restoredByToolUseId.has(agent.toolUseId)) {
      restoredByToolUseId.set(agent.toolUseId, agent);
    }
  }
  const nodeByKey = new Map<string, WorkAgentNode>();
  const levelByNode = new Map<WorkAgentNode, number>();
  const matchedRestoredIds = new Set<string>();
  const phases: WorkPhaseView[] = [];
  const unlinkedAgents: WorkAgentNode[] = [];
  let depthLimitedCount = 0;

  const attach = (node: WorkAgentNode, parent: WorkAgentNode | undefined, roots: WorkAgentNode[]): void => {
    if (parent === undefined || parent === node) {
      levelByNode.set(node, 0);
      roots.push(node);
      return;
    }
    const parentLevel = levelByNode.get(parent) ?? 0;
    if (parentLevel >= AGENT_TREE_MAX_DEPTH) {
      levelByNode.set(node, 0);
      depthLimitedCount++;
      unlinkedAgents.push(node);
      return;
    }
    levelByNode.set(node, parentLevel + 1);
    parent.children.push(node);
  };

  if (state.rollup) {
    const { toolSpans: _toolSpans, confirmSpans: _confirmSpans, trimmedToolMs: _trimmedToolMs, trimmedUntil: _trimmedUntil, ...rollup } = state.rollup;
    phases.push({
      ...rollup,
      phaseId: rollup.phaseId,
      kind: "rollup",
      operation: "unknown",
      title: rollup.title,
      segmentIds: [],
      segmentCount: 0,
      turnIds: [],
      turnCount: 0,
      isCurrent: false,
      state: phaseStateOf(rollup, false, state.turnActive),
      compactedPhaseCount: rollup.compactedPhaseCount,
      agents: [],
    });
  }

  for (const phase of state.phases) {
    const created: WorkAgentNode[] = [];
    for (const agent of phase.agents) {
      const restored = restoredByToolUseId.get(agent.toolUseId) ?? restoredById.get(agent.transcriptAgentId ?? "");
      if (restored) matchedRestoredIds.add(restored.agentId);
      const node: WorkAgentNode = {
        agentId: agent.agentId,
        intentInput: findToolPlacement(state, agent.toolUseId)?.intentInput,
        transcriptAgentId: agent.transcriptAgentId ?? restored?.agentId,
        parentAgentId: agent.parentAgentId,
        toolUseId: agent.toolUseId,
        parentToolUseId: agent.parentToolUseId,
        spawnDepth: agent.spawnDepth,
        agentType: agent.agentType ?? restored?.agentType,
        description: agent.description.length > 0 ? agent.description : restored?.description ?? "",
        modelDeclared: agent.modelDeclared ?? restored?.modelDeclared,
        modelMeasured: agent.modelMeasured ?? restored?.modelMeasured,
        effortDeclared: agent.effortDeclared,
        effortMeasured: restored?.effortMeasured,
        status: agent.status,
        ...(agent.stopped ? { stopped: true as const } : {}),
        ...agentRuns(agent, childOf.get(agent.toolUseId)),
        startedAt: agent.startedAt,
        endedAt: agent.endedAt,
        tokens: agent.tokens,
        childCount: agent.childCount,
        failCount: agent.failCount,
        revision: agent.revision,
        origin: "live",
        children: [],
      };
      created.push(node);
      nodeByKey.set(agent.agentId, node);
      if (agent.transcriptAgentId) nodeByKey.set(agent.transcriptAgentId, node);
      if (restored) nodeByKey.set(restored.agentId, node);
    }
    const roots: WorkAgentNode[] = [];
    for (const node of created) {
      attach(node, node.parentAgentId === null ? undefined : nodeByKey.get(node.parentAgentId), roots);
    }
    const isCurrent = phase.phaseId === state.currentPhaseId;
    const { agents: _agents, toolSpans: _toolSpans, confirmSpans: _confirmSpans, trimmedToolMs: _trimmedToolMs, trimmedUntil: _trimmedUntil, ...rest } = phase;
    phases.push({
      ...rest,
      kind: "phase",
      isCurrent,
      state: phaseStateOf(phase, isCurrent, state.turnActive),
      agents: roots,
    });
  }

  const cyclicRestoredIds = findCyclicRestoredIds(restoredAgents);
  const pending = restoredAgents
    .filter((agent) => !matchedRestoredIds.has(agent.agentId))
    .slice()
    .sort((a, b) => a.spawnDepth - b.spawnDepth);
  for (const agent of pending) {
    const launcher = findToolPlacement(state, agent.toolUseId);
    const span = launcher?.launchUnknown ? launchlessRunSpan(childOf.get(agent.toolUseId), agent) : undefined;
    const node: WorkAgentNode = { ...restoredToNode(agent),
      ...(launcher?.launchUnknown ? { launchUnknown: true, childCount: launcher.childCount ?? 0, failCount: launcher.failCount ?? 0,
        ...(agent.endedTurn ? { status: "completed" as const } : {}),
        ...(span === undefined ? {} : { startedAt: span.start, endedAt: span.end, elapsedMs: runElapsedMs(memberRunTimes(span)) }) } : {}) };
    nodeByKey.set(agent.agentId, node);
    const parent =
      agent.parentAgentId === null || cyclicRestoredIds.has(agent.agentId)
        ? undefined
        : nodeByKey.get(agent.parentAgentId);
    attach(node, parent, unlinkedAgents);
  }

  return {
    version: WORK_MODEL_VERSION,
    requests: state.coverage.summary === "complete" && !state.coverage.hydrationUnconfirmed
      ? state.requests?.filter(request => !request.incomplete).map(({ command: _command, cliInserted: _cliInserted, incomplete: _incomplete, ...request }) => request) : undefined,
    planHistory: state.planHistory,
    planHistoryLostThrough: state.planHistoryLostThrough,
    planTools: state.runningToolUseIds.flatMap(id => {
      const tool = runningMainPlacement(state, id);
      return tool
        ? [{ id, name: tool.toolName, description: tool.description, startedAt: tool.startedAt, intentInput: tool.intentInput }] : [];
    }),
    runningMainTools: [...state.runningToolUseIds, ...state.runningAgentToolUseIds].flatMap(id => {
      const tool = runningMainPlacement(state, id);
      return tool && tool.background === undefined
        ? [{ id, name: tool.toolName, startedAt: tool.startedAt, intentInput: tool.intentInput }] : [];
    }).sort((a, b) => a.startedAt - b.startedAt),
    ...backgroundCommandsOf(state),
    revision: state.revision,
    coverage:
      depthLimitedCount > 0
        ? {
            ...state.coverage,
            details: "prefix-truncated",
            depthLimitedAgentCount: (state.coverage.depthLimitedAgentCount ?? 0) + depthLimitedCount,
          }
        : state.coverage,
    currentPhaseId: state.currentPhaseId,
    ambiguity: state.ambiguity,
    phases,
    unlinkedAgents,
    ...unknownLauncherRequests(state, restoredAgents),
    tasks: taskItemViews(state, planBlocks),
    taskTotals: state.phases
      .filter((phase) => phase.taskKey !== undefined)
      .map((phase) => taskTotalsView(phase)),
  };
}

export function projectWorkEvent(
  previousState: WorkModelState,
  nextState: WorkModelState,
  event: NormalizedEvent,
  planBlocks: { previous: PlanTaskBlocks; next: PlanTaskBlocks },
  childSpans: readonly ChildTranscriptSpan[]
): WorkEventInfo | undefined {
  if (event.kind === "assistant_text_delta" && nextState.currentSegmentId === previousState.currentSegmentId) {
    return undefined;
  }
  const revision = nextState.revision;
  const info: WorkEventInfo = { revision };
  let touched = false;

  if (nextState.currentSegmentId !== previousState.currentSegmentId) {
    info.currentSegmentId = nextState.currentSegmentId ?? null;
    touched = true;
  }

  if (event.kind === "tool_call_started") {
    touched = true;
    const placement = findToolPlacement(nextState, event.toolUseId);
    if (placement !== undefined && placement.phaseRef !== undefined) {
      const segment = findWorkSegment(nextState, placement.segmentId);
      info.placement = {
        phaseId: placement.phaseRef.kind === "rollup" ? "rollup" : placement.phaseRef.phaseId,
        segmentId: placement.segmentId,
        taskKey: segment?.taskKey,
        counted: placement.counted,
        ownerToolUseId:
          placement.ownerAgentId === undefined ? undefined : event.parentToolUseId ?? undefined,
      };
      touched = true;
    }
  }

  if (event.kind === "turn_completed") {
    const turnToolCount = nextState.segments
      .filter((segment) => segment.turnIds.includes(event.turnId))
      .reduce((sum, segment) => sum + segment.toolCount, 0);
    if (turnToolCount > 0) {
      info.turnToolCount = turnToolCount;
      touched = true;
    }
  }

  const segments = nextState.segments.filter((segment) => segment.revision === revision);
  if (segments.length > 0) {
    info.segments = segments.map((segment) => ({
      segmentId: segment.segmentId,
      phaseId: segment.phaseId,
      taskKey: segment.taskKey,
      toolCount: segment.toolCount,
      failCount: segment.failCount,
      childFailCount: segment.childFailCount,
      elapsedMs: segment.elapsedMs,
      runningCount: segment.runningCount,
      staleCount: segment.staleCount,
      revision: segment.revision,
    }));
    touched = true;
  }

  const agents: WorkAgentStateView[] = [];
  let childOf: Map<string, ChildTranscriptSpan> | undefined;
  const taskTotals: WorkTaskTotalsView[] = [];
  for (const phase of nextState.phases) {
    if (phase.revision !== revision) continue;
    if (phase.taskKey !== undefined) {
      taskTotals.push({
        taskKey: phase.taskKey,
        toolCount: phase.toolCount,
        failCount: phase.failCount,
        childFailCount: phase.childFailCount,
        elapsedMs: phase.elapsedMs,
        agentTokens: phase.agentTokens,
      });
    }
    for (const agent of phase.agents) {
      if (agent.revision !== revision) continue;
      agents.push({
        ...agentRuns(agent, (childOf ??= childSpanIndex(childSpans)).get(agent.toolUseId)),
        toolUseId: agent.toolUseId,
        status: agent.status,
        ...(agent.stopped ? { stopped: true as const } : {}),
        childCount: agent.childCount,
        failCount: agent.failCount,
        tokens: agent.tokens,
        modelMeasured: agent.modelMeasured,
        revision: agent.revision,
      });
    }
  }
  if (agents.length > 0) {
    info.agents = agents;
    touched = true;
  }
  if (taskTotals.length > 0) {
    info.taskTotals = taskTotals;
    touched = true;
  }

  if (planBlocks.next !== planBlocks.previous || nextState.tasks !== previousState.tasks) {
    const tasks = taskItemViews(nextState, planBlocks.next);
    if (!sameTaskItemViews(tasks, taskItemViews(previousState, planBlocks.previous))) {
      info.tasks = tasks;
      touched = true;
    }
  }

  const staled: string[] = [];
  for (const toolUseId of [...previousState.runningAgentToolUseIds, ...previousState.runningToolUseIds]) {
    if (findToolPlacement(previousState, toolUseId)?.stale === true) continue;
    if (findToolPlacement(nextState, toolUseId)?.stale !== true) continue;
    staled.push(toolUseId);
  }
  if (staled.length > 0) {
    info.staled = staled;
    touched = true;
  }

  if (event.kind === "tool_call_finished" && event.resumedAgentId !== undefined && event.isError !== true) {
    const before = previousState.backgroundTasks[event.resumedAgentId];
    const after = nextState.backgroundTasks[event.resumedAgentId];
    if (after !== undefined && after.terminal === undefined && (before === undefined || before.terminal !== undefined)) {
      info.reopened = [{ toolUseId: after.toolUseId, agentId: event.resumedAgentId }];
      touched = true;
    }
  }

  if (event.kind === "approval_request" || event.kind === "approval_resolved") {
    let pending = nextState.rollup?.pendingApprovalCount ?? 0;
    for (const phase of nextState.phases) pending += phase.pendingApprovalCount;
    info.pendingApprovalCount = pending;
    touched = true;
  }

  return touched ? info : undefined;
}

export function withLocalEventDrop(
  payload: WorkModelPayload | undefined,
  droppedCount: number
): WorkModelPayload | undefined {
  if (payload === undefined || droppedCount <= 0) return payload;
  return {
    ...payload,
    coverage: {
      ...payload.coverage,
      details: "prefix-truncated",
      droppedEventCount: (payload.coverage.droppedEventCount ?? 0) + droppedCount,
    },
  };
}

const COVERAGE_COMPLETENESS = ["complete", "prefix-truncated"];
const COVERAGE_SOURCES = ["live", "provider-transcript", "event-tail"];
const COVERAGE_PHASE_HISTORY = ["complete", "prefix-compacted"];
const COVERAGE_HYDRATION_UNCONFIRMED = ["loading", "failed"];
const COVERAGE_SEMANTIC_DERIVATION_FAILED = ["stale", "unavailable"];
const WORK_STATUSES = ["running", "completed", "failed", "stale", "unknown"];
const PHASE_OPERATIONS = ["unknown", "delegated", "observe", "mutate", "verify"];
const TASK_STATUSES = ["pending", "in_progress", "completed", "unknown"];
const PHASE_STATES = ["approval", "failed", "running", "stale", "done"];

function isNumber(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string";
}

function isStringArray(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isWorkCoverage(v: unknown): v is WorkCoverage {
  if (typeof v !== "object" || v === null) return false;
  const c = v as Record<string, unknown>;
  return (
    COVERAGE_COMPLETENESS.includes(c.summary as string) &&
    COVERAGE_COMPLETENESS.includes(c.details as string) &&
    COVERAGE_SOURCES.includes(c.source as string) &&
    COVERAGE_PHASE_HISTORY.includes(c.phaseHistory as string) &&
    isNumber(c.compactedPhaseCount) &&
    (c.droppedEventCount === undefined || isNumber(c.droppedEventCount)) &&
    (c.omittedMessageCount === undefined || isNumber(c.omittedMessageCount)) &&
    (c.omittedToolCount === undefined || isNumber(c.omittedToolCount)) &&
    (c.untrackedApprovalCount === undefined || isNumber(c.untrackedApprovalCount)) &&
    (c.untrackedBackgroundCount === undefined || isNumber(c.untrackedBackgroundCount)) &&
    (c.unreadableAgentCount === undefined || isNumber(c.unreadableAgentCount)) &&
    (c.usageOnlyTranscriptCount === undefined || isNumber(c.usageOnlyTranscriptCount)) &&
    (c.usagePendingTranscriptCount === undefined || isNumber(c.usagePendingTranscriptCount)) &&
    (c.depthLimitedAgentCount === undefined || isNumber(c.depthLimitedAgentCount)) &&
    (c.hierarchyIncomplete === undefined || c.hierarchyIncomplete === true) &&
    isOptionalString(c.ancestorUsageReadError) &&
    (c.ancestorUsageReachesGeneration === undefined || c.ancestorUsageReachesGeneration === true) &&
    (c.reducerErrorCount === undefined || isNumber(c.reducerErrorCount)) &&
    (c.hydrationUnconfirmed === undefined || COVERAGE_HYDRATION_UNCONFIRMED.includes(c.hydrationUnconfirmed as string)) &&
    isOptionalString(c.historyReadError) &&
    (c.historyMalformedLineCount === undefined || isNumber(c.historyMalformedLineCount)) &&
    (c.unparsedTaskInputCount === undefined || isNumber(c.unparsedTaskInputCount)) &&
    (c.evidenceFoldErrorCount === undefined || isNumber(c.evidenceFoldErrorCount)) &&
    (c.semanticDerivationFailed === undefined ||
      COVERAGE_SEMANTIC_DERIVATION_FAILED.includes(c.semanticDerivationFailed as string))
  );
}

function isOperationCounts(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const counts = v as Record<string, unknown>;
  return (
    isNumber(counts.observe) &&
    isNumber(counts.mutate) &&
    isNumber(counts.verify) &&
    isNumber(counts.delegated) &&
    isNumber(counts.neutral) &&
    isNumber(counts.unknown)
  );
}

function isWorkAgentNode(v: unknown, depth = 0): v is WorkAgentNode {
  if (depth > AGENT_TREE_MAX_DEPTH) return false;
  if (typeof v !== "object" || v === null) return false;
  const a = v as Record<string, unknown>;
  const checks: { [K in keyof WorkAgentNode]-?: () => boolean } = {
    intentInput: () => a.intentInput === undefined || isToolIntentInput(a.intentInput),
    agentId: () => typeof a.agentId === "string",
    parentAgentId: () => a.parentAgentId === null || typeof a.parentAgentId === "string",
    toolUseId: () => typeof a.toolUseId === "string",
    parentToolUseId: () => a.parentToolUseId === null || typeof a.parentToolUseId === "string",
    spawnDepth: () => isNumber(a.spawnDepth),
    agentType: () => isOptionalString(a.agentType),
    role: () => isOptionalString(a.role),
    description: () => typeof a.description === "string",
    modelDeclared: () => isOptionalString(a.modelDeclared),
    modelMeasured: () => isOptionalString(a.modelMeasured),
    effortDeclared: () => isOptionalString(a.effortDeclared),
    effortMeasured: () => isOptionalString(a.effortMeasured),
    status: () => WORK_STATUSES.includes(a.status as string),
    stopped: () => a.stopped === undefined || a.stopped === true,
    runStartedAt: () => a.runStartedAt === undefined || isNumber(a.runStartedAt),
    earlierRuns: () => a.earlierRuns === undefined || isSpanList(a.earlierRuns),
    startedAt: () => a.startedAt === undefined || isNumber(a.startedAt),
    endedAt: () => a.endedAt === undefined || isNumber(a.endedAt),
    elapsedMs: () => isNumber(a.elapsedMs),
    tokens: () => a.tokens === undefined || isNumber(a.tokens),
    roleRun: () => a.roleRun === undefined || isWorkAgentRunMeasures(a.roleRun),
    childCount: () => isNumber(a.childCount),
    failCount: () => isNumber(a.failCount),
    revision: () => isNumber(a.revision),
    origin: () => a.origin === "live" || a.origin === "restored",
    launchUnknown: () => a.launchUnknown === undefined || a.launchUnknown === true,
    children: () => (Array.isArray(a.children)) && ((a.children as unknown[]).every((child) => isWorkAgentNode(child, depth + 1))),
    transcriptAgentId: () => true,
  };
  return Object.values(checks).every(check => check());
}

function isWorkAgentRunMeasures(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  const count = (x: unknown) => x === null || isNumber(x) && (x as number) >= 0;
  return count(r.elapsedMs) && count(r.tokens) && count(r.cacheRead) && count(r.outputTokens)
    && (r.tokensPartial === undefined || typeof r.tokensPartial === "boolean");
}

function isWorkPhaseView(v: unknown): v is WorkPhaseView {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  return (
    typeof p.phaseId === "string" &&
    (p.kind === "phase" || p.kind === "rollup") &&
    isOptionalString(p.taskKey) &&
    (p.occurrence === undefined || isNumber(p.occurrence)) &&
    PHASE_OPERATIONS.includes(p.operation as string) &&
    typeof p.title === "string" &&
    isStringArray(p.segmentIds) &&
    isNumber(p.segmentCount) &&
    isStringArray(p.turnIds) &&
    isNumber(p.turnCount) &&
    isOptionalString(p.lastTurnId) &&
    isNumber(p.startedAt) &&
    (p.endedAt === undefined || isNumber(p.endedAt)) &&
    typeof p.isCurrent === "boolean" &&
    PHASE_STATES.includes(p.state as string) &&
    (p.compactedPhaseCount === undefined || isNumber(p.compactedPhaseCount)) &&
    isNumber(p.elapsedMs) &&
    isNumber(p.toolCount) &&
    isNumber(p.failCount) &&
    isOperationCounts(p.operationCounts) &&
    isNumber(p.taskCount) &&
    isNumber(p.agentCount) &&
    (p.externalRunCount === undefined || isNumber(p.externalRunCount)) &&
    isNumber(p.agentTokens) &&
    isNumber(p.childToolCount) &&
    isNumber(p.childFailCount) &&
    isNumber(p.staleCount) &&
    isNumber(p.runningCount) &&
    (p.backgroundRunningCount === undefined || isNumber(p.backgroundRunningCount)) &&
    isNumber(p.pendingApprovalCount) &&
    isNumber(p.revision) &&
    Array.isArray(p.agents) &&
    (p.agents as unknown[]).every((agent) => isWorkAgentNode(agent))
  );
}

export function isWorkModelPayload(v: unknown): v is WorkModelPayload {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  const checks: { [K in keyof WorkModelPayload]-?: () => boolean } = {
    requests: () => m.requests === undefined || isArrayOf(m.requests, isWorkRequestView),
    planHistory: () => m.planHistory === undefined || isArrayOf(m.planHistory, isWorkPlanHistoryEntry),
    planHistoryLostThrough: () => m.planHistoryLostThrough === undefined || isNumber(m.planHistoryLostThrough),
    planContext: () => m.planContext === undefined || isPlanContext(m.planContext),
    requestOpen: () => m.requestOpen === undefined || m.requestOpen === true,
    earlierPlans: () => m.earlierPlans === undefined || isArrayOf(m.earlierPlans, isPlanContext),
    blockTotals: () => m.blockTotals === undefined || isArrayOf(m.blockTotals, isBlockTokenTotals),
    unknownLaunchers: () => m.unknownLaunchers === undefined || isArrayOf(m.unknownLaunchers, value => typeof value === "object" && value !== null
      && typeof (value as Record<string, unknown>).turnId === "string" && isArrayOf((value as Record<string, unknown>).toolUseIds, item => typeof item === "string")
      && ((value as Record<string, unknown>).foldCount === undefined || Number.isSafeInteger((value as Record<string, unknown>).foldCount) && ((value as Record<string, unknown>).foldCount as number) >= 0)),
    externalRuns: () => m.externalRuns === undefined || isArrayOf(m.externalRuns, value => !!value && typeof value === "object"
      && typeof (value as { label?: unknown }).label === "string" && isRoleRunView((value as { run?: unknown }).run)),
    runningMainTools: () => m.runningMainTools === undefined || isArrayOf(m.runningMainTools, isRunningMainToolView),
    planTools: () => m.planTools === undefined || isArrayOf(m.planTools, isPlanToolView),
    backgroundCommands: () => m.backgroundCommands === undefined || isArrayOf(m.backgroundCommands, isBackgroundCommandView),
    version: () => isNumber(m.version),
    revision: () => isNumber(m.revision),
    coverage: () => isWorkCoverage(m.coverage),
    currentPhaseId: () => isOptionalString(m.currentPhaseId),
    ambiguity: () => m.ambiguity === undefined || m.ambiguity === "multiple-active-tasks",
    phases: () => (Array.isArray(m.phases)) && ((m.phases as unknown[]).every(isWorkPhaseView)),
    unlinkedAgents: () => (Array.isArray(m.unlinkedAgents)) && ((m.unlinkedAgents as unknown[]).every((agent) => isWorkAgentNode(agent))),
    tasks: () => isArrayOf(m.tasks, isWorkTaskItemView),
    taskTotals: () => isArrayOf(m.taskTotals, isWorkTaskTotalsView),
  };
  return Object.values(checks).every(check => check());
}

function planStepMarkChecks(row: Record<string, unknown>): { [K in keyof PlanStepMarks]-?: () => boolean } {
  return {
    activeForm: () => row.activeForm === undefined || typeof row.activeForm === "string",
    added: () => row.added === undefined || row.added === true,
    addedAt: () => row.addedAt === undefined || isNumber(row.addedAt),
  };
}

function isPlanContextStep(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  const checks: { [K in keyof PlanContextStep]-?: () => boolean } = {
    key: () => typeof row.key === "string",
    number: () => isNumber(row.number),
    title: () => typeof row.title === "string",
    ...planStepMarkChecks(row),
    status: () => TASK_STATUSES.includes(row.status as string),
    removed: () => typeof row.removed === "boolean",
    startedAt: () => row.startedAt === null || isNumber(row.startedAt),
    endedAt: () => row.endedAt === null || isNumber(row.endedAt),
    period: () => row.period === undefined || isPlanStepPeriod(row.period),
    tokens: () => row.tokens === undefined || row.tokens === null || isPlanContextTokens(row.tokens),
    work: () => row.work === undefined || isPlanContextWork(row.work),
  };
  return Object.values(checks).every(check => check());
}

function isPlanContextWork(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (row.ms === null || isNumber(row.ms) && (row.ms as number) >= 0) && (row.partial === undefined || typeof row.partial === "boolean") &&
    (row.provisional === undefined || typeof row.provisional === "boolean");
}

function isPlanContextTokens(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return isNumber(row.tokens) && (row.tokens as number) >= 0 && (row.cacheRead === null || isNumber(row.cacheRead) && (row.cacheRead as number) >= 0)
    && (row.partial === undefined || typeof row.partial === "boolean");
}

function isPlanContextExternalRun(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  const count = (x: unknown) => x === null || isNumber(x) && (x as number) >= 0;
  const checks: { [K in keyof PlanContextExternalRun]-?: () => boolean } = {
    toolUseId: () => row.toolUseId === undefined || typeof row.toolUseId === "string",
    role: () => typeof row.role === "string",
    title: () => typeof row.title === "string",
    startedAt: () => row.startedAt === null || isNumber(row.startedAt),
    durationMs: () => count(row.durationMs),
    outcome: () => row.outcome === null || isExternalRunOutcome(row.outcome),
    running: () => typeof row.running === "boolean",
    tokens: () => count(row.tokens),
    cacheRead: () => count(row.cacheRead),
    stepKey: () => row.stepKey === null || typeof row.stepKey === "string",
  };
  return Object.values(checks).every(check => check());
}

function isPlanSpan(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const span = value as Record<string, unknown>;
  return isNumber(span.start) && isNumber(span.end) && (span.end as number) >= (span.start as number);
}

function isPlanStepPeriod(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const period = value as Record<string, unknown>;
  return typeof period.running === "boolean" && isArrayOf(period.spans, isPlanSpan);
}

function isPlanContextPlacement(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.toolUseId === "string" && (row.agentId === undefined || typeof row.agentId === "string")
    && (row.stepKey === null || typeof row.stepKey === "string")
    && (row.resumes === undefined || isArrayOf(row.resumes, resume => typeof resume === "object" && resume !== null && isNumber((resume as Record<string, unknown>).at)
      && ((resume as Record<string, unknown>).stepKey === null || typeof (resume as Record<string, unknown>).stepKey === "string")))
    && (row.runTokens === undefined || isArrayOf(row.runTokens, run => typeof run === "object" && run !== null
      && ((run as Record<string, unknown>).from === null || isNumber((run as Record<string, unknown>).from))
      && ((run as Record<string, unknown>).tokens === null || isPlanContextTokens((run as Record<string, unknown>).tokens))));
}

function isPlanContext(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.blockId === "string" &&
    typeof row.text === "string" &&
    (row.goal === undefined || typeof row.goal === "string") &&
    isNumber(row.start) &&
    isNumber(row.end) &&
    (row.workEndedAt === undefined || isNumber(row.workEndedAt)) &&
    (row.durationMs === undefined || row.durationMs === null || isNumber(row.durationMs)) &&
    (row.provisional === undefined || typeof row.provisional === "boolean") &&
    (row.blockRunning === undefined || typeof row.blockRunning === "boolean") &&
    typeof row.running === "boolean" &&
    (row.steps === undefined || isArrayOf(row.steps, isPlanContextStep)) &&
    (row.placements === undefined || isArrayOf(row.placements, isPlanContextPlacement)) &&
    (row.tokens === undefined || row.tokens === null || isPlanContextTokens(row.tokens)) &&
    (row.work === undefined || row.work === null || isPlanContextWork(row.work)) &&
    (row.external === undefined || row.external === null || isPlanContextTokens(row.external)) &&
    (row.externalRuns === undefined || isArrayOf(row.externalRuns, isPlanContextExternalRun)) &&
    (row.counted === undefined || isArrayOf(row.counted, value => typeof value === "string"))
  );
}

const SEMANTIC_MODES = ["recorded", "fallback"];
const SEMANTIC_NODE_KINDS = ["goal", "stage", "task", "attempt", "agentRun"];
const SEMANTIC_EDGE_KINDS = [
  "contains",
  "executes",
  "observed_before",
  "overlaps",
  "observed_data_dep",
  "resource_conflict",
  "reviews",
];
const SEMANTIC_COVERAGES = ["complete", "partial", "unavailable"];
const SEMANTIC_SOURCES = ["observed", "derived", "fallback"];
const SEMANTIC_CERTAINTIES = ["confirmed", "candidate", "unknown"];
const SEMANTIC_RECONCILE_STATES = ["consistent", "conflict", "declared_only", "observed_only", "unknown"];
const SEMANTIC_ATTEMPT_ROLES = ["implement", "research", "review", "fix", "verify", "unknown"];
const SEMANTIC_ARTIFACT_MODES = ["read", "write", "exec", "unknown"];
const SEMANTIC_REOPEN_CAUSES = ["user-change", "unknown"];
const SEMANTIC_IDENTITY_STABILITIES = ["stable", "content-derived", "unknown"];
const SEMANTIC_OWNER_STATES = ["structural", "active-task", "undetermined"];
const SEMANTIC_DEFINITION_STATES = ["recorded", "undetermined"];
const SEMANTIC_DEFINITION_STATUSES = ["planned", "active", "completed", "cancelled", "unknown"];

function isSemanticDerivation(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    SEMANTIC_SOURCES.includes(d.source as string) &&
    SEMANTIC_CERTAINTIES.includes(d.certainty as string) &&
    isOptionalString(d.note)
  );
}

function isSemanticEvidenceRef(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  if (r.kind === "event") {
    return (
      isOptionalString(r.toolUseId) &&
      isOptionalString(r.agentId) &&
      (r.seq === undefined || isNumber(r.seq))
    );
  }
  if (r.kind === "aggregate") {
    return (
      isOptionalString(r.phaseId) &&
      isOptionalString(r.segmentId) &&
      isOptionalString(r.agentId) &&
      isOptionalString(r.taskKey)
    );
  }
  return false;
}

function isSemanticFootprint(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const f = v as Record<string, unknown>;
  return (
    isStringArray(f.readSet) &&
    isStringArray(f.writeSet) &&
    isStringArray(f.execSet) &&
    typeof f.unknownEffects === "boolean" &&
    SEMANTIC_COVERAGES.includes(f.coverage as string)
  );
}

function isSemanticArtifactView(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const a = v as Record<string, unknown>;
  return (
    typeof a.artifactId === "string" &&
    isOptionalString(a.displayName) &&
    SEMANTIC_ARTIFACT_MODES.includes(a.mode as string) &&
    !("canonicalPath" in a)
  );
}

function isSemanticWorkStatusRef(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return s.scope === "work" && WORK_STATUSES.includes(s.value as string);
}

function isSemanticTaskIdentity(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const i = v as Record<string, unknown>;
  return (
    typeof i.semanticTaskId === "string" &&
    isStringArray(i.taskKeys) &&
    SEMANTIC_IDENTITY_STABILITIES.includes(i.stability as string) &&
    SEMANTIC_COVERAGES.includes(i.identityCoverage as string)
  );
}

function isSemanticNodeView(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const n = v as Record<string, unknown>;
  const baseOk =
    typeof n.nodeId === "string" &&
    SEMANTIC_NODE_KINDS.includes(n.kind as string) &&
    isOptionalString(n.parentId) &&
    typeof n.title === "string" &&
    isArrayOf(n.evidence, isSemanticEvidenceRef) &&
    isSemanticDerivation(n.derivation) &&
    (n.drilldown === "available" || n.drilldown === "aggregate-only");
  if (!baseOk) return false;
  if (n.kind === "goal") return true;
  if (n.kind === "stage") {
    return n.stageState === "undetermined";
  }
  if (n.kind === "task") {
    const summary = n.executionSummary as Record<string, unknown> | undefined;
    const window = n.executionWindow as Record<string, unknown> | undefined;
    return (
      isSemanticTaskIdentity(n.identity) &&
      SEMANTIC_DEFINITION_STATES.includes(n.definitionState as string) &&
      SEMANTIC_DEFINITION_STATUSES.includes(n.definitionStatus as string) &&
      (summary === undefined ||
        isSemanticExecutionSummary(summary)) &&
      (window === undefined ||
        isSemanticExecutionWindow(window))
    );
  }
  if (n.kind === "attempt") {
    const reconciled = n.reconciledRole as Record<string, unknown> | undefined;
    const actor = n.actor as Record<string, unknown> | undefined;
    const anchors = n.anchors as Record<string, unknown> | undefined;
    const result = n.result as Record<string, unknown> | undefined;
    return (
      (n.agentTypeRole === undefined || SEMANTIC_ATTEMPT_ROLES.includes(n.agentTypeRole as string)) &&
      (n.observedRole === undefined || SEMANTIC_ATTEMPT_ROLES.includes(n.observedRole as string)) &&
      isSemanticReconciledRole(reconciled) &&
      SEMANTIC_OWNER_STATES.includes(n.ownerState as string) &&
      (n.ordinalWithinTask === undefined || isNumber(n.ordinalWithinTask)) &&
      (actor === undefined ||
        isSemanticActor(actor)) &&
      isSemanticAnchors(anchors) &&
      isNumber(n.startedAt) &&
      (n.endedAt === undefined || isNumber(n.endedAt)) &&
      isNumber(n.elapsedMs) &&
      isSemanticWorkStatusRef(n.status) &&
      (result === undefined ||
        isSemanticResult(result)) &&
      isArrayOf(n.artifacts, isSemanticArtifactView) &&
      isSemanticFootprint(n.footprint)
    );
  }
  return (
    typeof n.agentId === "string" &&
    isNumber(n.spawnDepth) &&
    isOptionalString(n.parentAgentRunId) &&
    isNumber(n.elapsedMs) &&
    isSemanticWorkStatusRef(n.status)
  );
}

function isSemanticEdgeView(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.edgeId === "string" &&
    typeof e.from === "string" &&
    typeof e.to === "string" &&
    SEMANTIC_EDGE_KINDS.includes(e.kind as string) &&
    isSemanticDerivation(e.derivation) &&
    (e.assertion === "observed" || e.assertion === "inferred") &&
    isArrayOf(e.evidence, isSemanticEvidenceRef)
  );
}

function isSemanticAssignment(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const a = v as Record<string, unknown>;
  return (
    typeof a.assignmentId === "string" &&
    typeof a.agentRunId === "string" &&
    typeof a.taskNodeId === "string" &&
    a.source === "delegation" &&
    isNumber(a.startedAt) &&
    (a.endedAt === undefined || isNumber(a.endedAt)) &&
    isArrayOf(a.evidence, isSemanticEvidenceRef) &&
    isSemanticDerivation(a.derivation)
  );
}

function isSemanticCoverage(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const c = v as Record<string, unknown>;
  return (
    isWorkCoverage(c.base) &&
    SEMANTIC_COVERAGES.includes(c.timing as string) &&
    SEMANTIC_COVERAGES.includes(c.dependency as string) &&
    SEMANTIC_COVERAGES.includes(c.artifact as string) &&
    SEMANTIC_COVERAGES.includes(c.identity as string) &&
    SEMANTIC_COVERAGES.includes(c.detail as string)
  );
}

function isSemanticTaskReopened(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const t = v as Record<string, unknown>;
  return (
    typeof t.taskKey === "string" &&
    isNumber(t.at) &&
    TASK_STATUSES.includes(t.from as string) &&
    TASK_STATUSES.includes(t.to as string) &&
    SEMANTIC_REOPEN_CAUSES.includes(t.cause as string) &&
    isArrayOf(t.evidence, isSemanticEvidenceRef)
  );
}

function isSemanticReworkCandidate(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.taskKey === "string" &&
    isNumber(r.at) &&
    typeof r.reason === "string" &&
    isArrayOf(r.evidence, isSemanticEvidenceRef)
  );
}


function isAnalysisFactsView(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const f = v as Record<string, unknown>;
  const checks: { [K in keyof AnalysisFactsView]-?: () => boolean } = {
    coverageNote: () => isOptionalString(f.coverageNote),
  };
  return Object.values(checks).every(check => check()) &&
    (hasOnlyKeys(f, ["coverageNote"]));
}

export function isL3ReportPayload(v: unknown): v is L3ReportPayload {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  return (p.facts === undefined || isAnalysisFactsView(p.facts)) && hasOnlyKeys(p, ["facts"]);
}

export function isSemanticModelPayload(v: unknown): v is SemanticModelPayload {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  const checks: { [K in keyof SemanticModelPayload]-?: () => boolean } = {
    version: () => isNumber(m.version),
    mode: () => SEMANTIC_MODES.includes(m.mode as string),
    revision: () => isNumber(m.revision),
    evidenceHash: () => typeof m.evidenceHash === "string",
    semanticHash: () => typeof m.semanticHash === "string",
    nodes: () => isArrayOf(m.nodes, isSemanticNodeView),
    edges: () => isArrayOf(m.edges, isSemanticEdgeView),
    coverage: () => isSemanticCoverage(m.coverage),
    degraded: () => typeof m.degraded === "boolean",
    conflictCount: () => isNumber(m.conflictCount),
    delegationMismatchCount: () => isNumber(m.delegationMismatchCount),
    taskReopened: () => isArrayOf(m.taskReopened, isSemanticTaskReopened),
    reworkCandidates: () => isArrayOf(m.reworkCandidates, isSemanticReworkCandidate),
    assignments: () => m.assignments === undefined || isArrayOf(m.assignments, isSemanticAssignment),
    l3: () => m.l3 === undefined || isL3ReportPayload(m.l3),
    timeBucketsCoverage: () => m.timeBucketsCoverage === undefined || isTimeBucketsCoverage(m.timeBucketsCoverage),
    timeBuckets: () => m.timeBuckets === undefined || isTimeBucketsPayload(m.timeBuckets),
    roleSummary: () => m.roleSummary === undefined || isRoleSummaryView(m.roleSummary),
    analysisPlans: () => m.analysisPlans === undefined || isAnalysisPlansView(m.analysisPlans),
    failureSummary: () => m.failureSummary === undefined || isFailureSummaryView(m.failureSummary),
    summaryAnalysis: () => m.summaryAnalysis === undefined || isSummaryAnalysisView(m.summaryAnalysis),
    mainTokens: () => m.mainTokens === undefined || m.mainTokens === null || isMainTokenTotal(m.mainTokens),
    attemptProgressStates: () => true,
    firstPromptText: () => true,
    execLogMarks: () => true,
    execLogFindings: () => true,
    execLogFindingsEmptyLabel: () => true,
  };
  return Object.values(checks).every(check => check());
}

const isNullableNumber = (v: unknown): boolean => v === null || isNumber(v);
const isNullableString = (v: unknown): boolean => v === null || typeof v === "string";

function isSummaryAnalysisView(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const s = v as Record<string, unknown>;
  const count = (n: unknown) => n === null || (Number.isSafeInteger(n) && (n as number) >= 0);
  const percent = (n: unknown) => isNumber(n) && (n as number) >= 0 && (n as number) <= 100;
  return (
    count(s.scriptFindingCount) &&
    count(s.scriptCandidateCount) &&
    (s.scriptCandidatePercent === null || percent(s.scriptCandidatePercent))
  );
}

const TIME_BUCKET_NAMES: Record<TimeBucket, true> = { generate: true, tool: true, delegation: true, confirm: true, reply: true };
const TAIL_MAIN_NAMES: Record<NonNullable<TimeBucketView["tail"]["main"]>, true> = { generate: true, tool: true, delegation: true, confirm: true };

function isTimeBucketsPayload(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const { blocks, agents, backgroundTasks, bars, main, intervals, tail } = v as Record<string, unknown>;
  const checks: { [K in keyof TimeBucketView]-?: () => boolean } = {
    subagentOnlySpans: () => (v as TimeBucketView).subagentOnlySpans === undefined || isSpanList((v as TimeBucketView).subagentOnlySpans),
    mainToolCallSpans: () => (v as TimeBucketView).mainToolCallSpans === undefined,
    backgroundOnlySpans: () => (v as TimeBucketView).backgroundOnlySpans === undefined || isSpanList((v as TimeBucketView).backgroundOnlySpans),
    unmeasuredSpans: () => (v as TimeBucketView).unmeasuredSpans === undefined || isSpanList((v as TimeBucketView).unmeasuredSpans),
    generationBoundaryAt: () => (v as TimeBucketView).generationBoundaryAt === undefined || isNumber((v as TimeBucketView).generationBoundaryAt),
    bars: () => isTimeBarsView(bars),
    main: () => main === undefined || isTimeMainView(main),
    intervals: () => intervals === undefined || isArrayOf(intervals, isTimeIntervalView),
    tail: () => tail === undefined || isTimeTailView(tail),
    mainModelSpans: () => (v as TimeBucketView).mainModelSpans === undefined || isArrayOf((v as TimeBucketView).mainModelSpans, value =>
      typeof value === "object" && value !== null && isNumber((value as Record<string, unknown>).start) && isNumber((value as Record<string, unknown>).end) &&
      typeof (value as Record<string, unknown>).model === "string" && isOptionalString((value as Record<string, unknown>).effort)),
    blocks: () => blocks === undefined || isArrayOf(blocks, isTimeRequestBlockView),
    fidelity: () => true,
    inheritedBoundaryCount: () => true,
    firstAt: () => true,
    lastAt: () => true,
    spanMs: () => true,
    sub: () => true,
    agentCount: () => true,
    maxParallelAgents: () => true,
    currentParallel: () => true,
    maxConcurrency: () => true,
    turnOpen: () => true,
    // Preserve the shared-array case: the original guard selected by array identity.
    agents: () => agents === undefined || isArrayOf(agents, agents === backgroundTasks ? isTimeBackgroundTaskView : isTimeAgentView),
    backgroundTasks: () => backgroundTasks === undefined || isArrayOf(backgroundTasks, isTimeBackgroundTaskView),
    externalRunCalls: () => (v as TimeBucketView).externalRunCalls === undefined || isArrayOf((v as TimeBucketView).externalRunCalls, isTimeExternalRunCallView),
    nestedAgents: () => (v as TimeBucketView).nestedAgents === undefined || isArrayOf((v as TimeBucketView).nestedAgents, isTimeAgentView),
    nestedExternalRuns: () => (v as TimeBucketView).nestedExternalRuns === undefined || isArrayOf((v as TimeBucketView).nestedExternalRuns, isTimeExternalRunCallView),
    unknownLaunchers: () => (v as TimeBucketView).unknownLaunchers === undefined || isArrayOf((v as TimeBucketView).unknownLaunchers, isTimeAgentView),
    droppedIntervalCount: () => true,
    droppedBlockCount: () => true,
  };
  return Object.values(checks).every(check => check());
}

function isTimeMainView(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const main = v as Record<string, unknown>;
  const duration = (value: unknown) => isNumber(value) && (value as number) >= 0;
  const checks: { [K in keyof TimeBucketView["main"]]-?: () => boolean } = {
    subagentWaitMs: () => main.subagentWaitMs === undefined || duration(main.subagentWaitMs),
    generateMs: () => true,
    toolMs: () => true,
    confirmMs: () => true,
    replyMs: () => true,
    subOnlyMs: () => true,
    backgroundOnlyMs: () => main.backgroundOnlyMs === undefined || main.backgroundOnlyMs === null || duration(main.backgroundOnlyMs),
    unmeasuredMs: () => main.unmeasuredMs === undefined,
    spanMs: () => true,
  };
  return Object.values(checks).every(check => check());
}

function isTimeIntervalView(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const interval = v as Record<string, unknown>;
  const checks: { [K in keyof TimeBucketView["intervals"][number]]-?: () => boolean } = {
    bucket: () => typeof interval.bucket === "string" && Object.hasOwn(TIME_BUCKET_NAMES, interval.bucket),
    lane: () => true,
    start: () => true,
    end: () => true,
    turnId: () => true,
    agentId: () => true,
    backgroundOverlapMs: () => true,
  };
  return Object.values(checks).every(check => check());
}

function isTimeTailView(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const tail = v as Record<string, unknown>;
  const checks: { [K in keyof TimeBucketView["tail"]]-?: () => boolean } = {
    main: () => tail.main === undefined || tail.main === null || typeof tail.main === "string" && Object.hasOwn(TAIL_MAIN_NAMES, tail.main),
    anyOpen: () => true,
  };
  return Object.values(checks).every(check => check());
}

function isTimeExternalRunCallView(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const call = v as Record<string, unknown>;
  const checks: { [K in keyof NonNullable<TimeBucketView["externalRunCalls"]>[number]]-?: () => boolean } = {
    toolUseId: () => typeof call.toolUseId === "string",
    turnId: () => typeof call.turnId === "string",
    blockId: () => call.blockId === undefined || typeof call.blockId === "string",
    stepKey: () => call.stepKey === undefined || typeof call.stepKey === "string",
    description: () => typeof call.description === "string",
    start: () => isNumber(call.start),
    end: () => isNumber(call.end) && (call.end as number) >= (call.start as number),
    open: () => typeof call.open === "boolean",
    parentToolUseId: () => call.parentToolUseId === undefined || typeof call.parentToolUseId === "string",
  };
  return Object.values(checks).every(check => check());
}

function isTimeBackgroundTaskView(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const lane = v as Record<string, unknown>;
  const checks: { [K in keyof TimeBucketView["backgroundTasks"][number]]-?: () => boolean } = {
    stepKey: () => lane.stepKey === undefined || typeof lane.stepKey === "string",
    subagent: () => lane.subagent === undefined || typeof lane.subagent === "boolean",
    toolUseId: () => true,
    taskId: () => true,
    turnId: () => true,
    blockId: () => true,
    description: () => true,
    start: () => true,
    end: () => true,
    open: () => true,
    endSource: () => true,
  };
  return Object.values(checks).every(check => check());
}

function isTimeRequestBlockView(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const block = v as Record<string, unknown>;
  const duration = (value: unknown) => isNumber(value) && (value as number) >= 0;
  const checks: { [K in keyof TimeBucketView["blocks"][number]]-?: () => boolean } = {
    usageSlices: () => block.usageSlices === undefined || isArrayOf(block.usageSlices, value => {
      if (typeof value !== "object" || value === null) return false;
      const slice = value as Record<string, unknown>;
      return duration(slice.start) && duration(slice.end) && (slice.end as number) >= (slice.start as number) &&
        duration(slice.tokens) && duration(slice.cacheRead) && (slice.outputTokens === undefined || duration(slice.outputTokens));
    }),
    kind: () => {
      if (block.kind !== undefined && !["say", "command", "interrupt", "plan"].includes(block.kind as string)) return false;
      return !(block.kind === "plan" && (!isArrayOf(block.steps, isPlanBlockStep) || !isPlanBlockMetrics(block.metrics)));
    },
    goal: () => block.goal === undefined || typeof block.goal === "string",
    workEndedAt: () => block.workEndedAt === undefined || isNumber(block.workEndedAt),
    steps: () => block.steps === undefined || isArrayOf(block.steps, isPlanBlockStep),
    conductorIntervals: () => block.conductorIntervals === undefined || isArrayOf(block.conductorIntervals, isTimeIntervalView),
    conductorTail: () => block.conductorTail === undefined || isNullableNumber(block.conductorTail),
    conductorAttribution: () => block.conductorAttribution === undefined || isArrayOf(block.conductorAttribution, value => {
      if (typeof value !== "object" || value === null) return false;
      const span = value as Record<string, unknown>;
      return isNumber(span.start) && isNumber(span.end) && (span.turnId === undefined || typeof span.turnId === "string")
        && Array.isArray(span.keys) && span.keys.every(key => typeof key === "string");
    }),
    metrics: () => block.metrics === undefined || isPlanBlockMetrics(block.metrics),
    requestNumber: () => block.requestNumber === undefined || block.requestNumber === null ||
      typeof block.requestNumber === "string" && /^\d+$/.test(block.requestNumber),
    processingMs: () => block.processingMs === undefined || block.processingMs === null ||
      isNumber(block.processingMs) && (block.processingMs as number) >= 0,
    subagentWaitMs: () => block.subagentWaitMs === undefined || duration(block.subagentWaitMs),
    blockId: () => true,
    text: () => true,
    start: () => true,
    end: () => true,
    anchorAt: () => true,
    durationMs: () => true,
    turnIds: () => true,
    toolCount: () => true,
    failCount: () => true,
    agentCount: () => true,
    generateMs: () => true,
    toolMs: () => true,
    confirmMs: () => true,
    replyMs: () => true,
    running: () => true,
  };
  return Object.values(checks).every(check => check());
}

function isTimeBarsView(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const b = v as Record<string, unknown>;
  const duration = (x: unknown) => isNumber(x) && (x as number) >= 0;
  const { totalMs, mainMs, cumulativeMs } = b;
  const checks: { [K in keyof TimeBucketView["bars"]]-?: () => boolean } = {
    totalMs: () => totalMs === null || duration(totalMs),
    mainMs: () => mainMs === null || duration(mainMs),
    subMs: () => duration(b.subMs),
    cumulativeMs: () => cumulativeMs === null || duration(cumulativeMs),
  };
  return Object.values(checks).every(check => check());
}

function isPlanBlockMetrics(v: unknown, withTokens = true): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const m = v as Record<string, unknown>;
  const duration = (x: unknown) => x === null || isNumber(x) && (x as number) >= 0;
  return (
    (m.provisional === undefined || typeof m.provisional === "boolean") &&
    duration(m.generateMs) &&
    duration(m.toolMs) &&
    duration(m.subagentWaitMs) &&
    duration(m.subagentOnlyMs) &&
    (m.backgroundOnlyMs === undefined || duration(m.backgroundOnlyMs)) &&
    duration(m.decisionWaitMs) &&
    duration(m.replyWaitMs) &&
    (!withTokens || m.tokens === null || isPlanTokenTotal(m.tokens))
  );
}

function isPlanBlockStep(v: unknown): boolean {
  if (!isPlanBlockMetrics(v, false)) return false;
  const step = v as Record<string, unknown>;
  const at = (x: unknown) => x === null || isNumber(x) && (x as number) >= 0;
  return (
    typeof step.key === "string" &&
    Number.isSafeInteger(step.number) &&
    (step.number as number) >= 0 &&
    typeof step.title === "string" &&
    Object.values(planStepMarkChecks(step)).every(check => check()) &&
    ["unknown", "pending", "in_progress", "completed"].includes(step.status as string) &&
    typeof step.removed === "boolean" &&
    typeof step.longest === "boolean" &&
    (step.parallel === undefined || typeof step.parallel === "boolean") &&
    (step.conductorIntervals === undefined || isArrayOf(step.conductorIntervals, isTimeIntervalView)) &&
    (step.conductorTail === undefined || at(step.conductorTail)) &&
    at(step.startedAt) &&
    at(step.endedAt) &&
    at(step.end) &&
    at(step.durationMs) &&
    (step.activeSpans === undefined || isArrayOf(step.activeSpans, isPlanSpan)) &&
    (step.settles === undefined || isArrayOf(step.settles, change => typeof change === "object" && change !== null && isNumber((change as Record<string, unknown>).at)
      && ((change as Record<string, unknown>).settled === undefined || (change as Record<string, unknown>).settled === true))) &&
    (step.carriedTo === undefined || typeof step.carriedTo === "string") &&
    (step.startedAt === null || step.end === null || (step.end as number) >= (step.startedAt as number))
  );
}

const isValueSource = (v: unknown): boolean => v === null || v === "measured" || v === "requested";

function isRoleRunView(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    (r.source === "subagent" || r.source === "external" || r.source === "conductor") &&
    isNullableString(r.blockId) && isOptionalString(r.toolUseId) && isNullableNumber(r.cacheRead) && isNullableNumber(r.outputTokens) && isTokenDisplay(r.tokenDisplay) &&
    typeof r.name === "string" &&
    typeof r.executor === "string" &&
    isNullableString(r.model) && isValueSource(r.modelSource) &&
    isNullableString(r.effort) && isValueSource(r.effortSource) &&
    typeof r.variantLabel === "string" &&
    isNullableNumber(r.startedAt) &&
    typeof r.running === "boolean" &&
    (r.outcome === null || isExternalRunOutcome(r.outcome)) &&
    (r.cwd === undefined || typeof r.cwd === "string") &&
    isNullableNumber(r.durationMs) && isNullableNumber(r.tokens) &&
    (r.durationPartial === undefined || typeof r.durationPartial === "boolean") &&
    (r.tokensPartial === undefined || typeof r.tokensPartial === "boolean") &&
    isNullableNumber(r.timePercent) && isNullableNumber(r.tokenPercent) &&
    (r.count === undefined || Number.isSafeInteger(r.count) && (r.count as number) > 0) &&
    (r.kinds === undefined || isArrayOf(r.kinds, kind => typeof kind === "object" && kind !== null &&
      isNullableNumber((kind as Record<string, unknown>).ms) && isNullableNumber((kind as Record<string, unknown>).percent)) &&
      (r.kinds as unknown[]).length === MAIN_PROCESSING_BUCKETS.length) &&
    (r.parts === undefined || isArrayOf(r.parts, part => typeof part === "object" && part !== null && isNullableNumber((part as Record<string, unknown>).from)
      && isNullableNumber((part as Record<string, unknown>).durationMs) && isNullableNumber((part as Record<string, unknown>).tokens)
      && isNullableNumber((part as Record<string, unknown>).cacheRead) && isNullableNumber((part as Record<string, unknown>).outputTokens)
      && ((part as Record<string, unknown>).tokensPartial === undefined || typeof (part as Record<string, unknown>).tokensPartial === "boolean")))
  );
}

function isRoleSummaryView(v: unknown): v is RoleSummaryView {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  const coverage = s.externalRunsCoverage as Record<string, unknown> | undefined;
  return (
    isNumber(s.omittedSubagentCount) &&
    (coverage === undefined || isRoleExternalRunsCoverage(coverage)) &&
    isArrayOf(s.roles, isRoleView)
  );
}

function isTokenDisplay(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const t = v as Record<string, unknown>;
  return isNullableNumber(t.total) && isNullableNumber(t.cacheRead) && typeof t.label === "string" &&
    isNullableNumber(t.newPercent) && isNullableNumber(t.cachePercent) && isNullableNumber(t.cacheBarPercent) && isNullableNumber(t.outputTokens);
}

function isAnalysisTimeView(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const t = v as Record<string, unknown>;
  return isNullableNumber(t.totalMs) && typeof t.partial === "boolean" && Array.isArray(t.parts) && t.parts.length === ANALYSIS_TIME_PART_KEYS.length &&
    t.parts.every(part => typeof part === "object" && part !== null && isNullableNumber(part.ms) && isNullableNumber(part.percent) &&
      (part.partial === undefined || typeof part.partial === "boolean"));
}

function isBlockTokenTotals(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const b = value as Record<string, unknown>;
  const tokens = (x: unknown) => x === null || isPlanContextTokens(x);
  return typeof b.blockId === "string" && tokens(b.claude) && tokens(b.external) && tokens(b.total) && (b.work === undefined || isPlanContextWork(b.work));
}

function isAnalysisPlansView(v: unknown): v is AnalysisPlansView {
  if (typeof v !== "object" || v === null) return false;
  const a = v as Record<string, unknown>;
  const keys = new Set<string>();
  return isAnalysisTimeView(a.time) && isNullableNumber(a.mainTokens) && isRoleSummaryView(a.roles) && isFailureSummaryView(a.failures) &&
    isArrayOf(a.plans, value => {
      if (typeof value !== "object" || value === null) return false;
      const p = value as Record<string, unknown>;
      if (typeof p.key !== "string" || keys.has(p.key)) return false;
      keys.add(p.key);
      return typeof p.key === "string" && typeof p.blockId === "string" && isOptionalString(p.stepKey) &&
        typeof p.title === "string" && typeof p.number === "string" && /^\d{2,}$/.test(p.number) &&
        isNullableNumber(p.start) && isNullableNumber(p.end) && typeof p.running === "boolean" && typeof p.provisional === "boolean" && isAnalysisTimeView(p.time) &&
        isNullableNumber(p.timeWidthPercent) && isNullableNumber(p.tokenWidthPercent) && isTokenDisplay(p.tokens) &&
        typeof p.tokensPartial === "boolean" && isRoleSummaryView(p.roles) && isFailureSummaryView(p.failures) && isSpanList(p.backgroundOnlySpans);
    });
}

function isFailureKindView(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const k = v as Record<string, unknown>;
  return typeof k.anchor === "string" && typeof k.label === "string" && isNumber(k.count);
}

function isFailureSummaryView(v: unknown): v is FailureSummaryView {
  if (typeof v !== "object" || v === null) return false;
  const f = v as Record<string, unknown>;
  return (
    isNumber(f.failCount) && isNumber(f.toolCount) && isNullableNumber(f.failPercent) &&
    isArrayOf(f.top, isFailureKindView) &&
    isArrayOf(f.rest, isFailureKindView) &&
    isNumber(f.restCount)
  );
}

function isMainTokenTotal(v: unknown): v is MainTokenTotal {
  if (typeof v !== "object" || v === null) return false;
  const t = v as Record<string, unknown>;
  return isNumber(t.tokens) && isNumber(t.cacheRead) && isNumber(t.messageCount) &&
    isNumber(t.unmeasuredMessageCount) && typeof t.partial === "boolean";
}

export type ResumeHydrationPhase = "loading" | "complete" | "failed";

export const RESUME_PREVIEW_MESSAGE_MAX = 80;

export interface HandoffSourceSnapshot {
  sessionId: string;
  title?: string;
  compact?: HandoffCompactStats;
  contextUsage?: HandoffContextUsage;
  utteranceCount?: number;
  unreadableLineCount?: number;
  detailRunId?: string;
}

export function restoredHandoffRunId(forkSessionId: string): string {
  return `restored:${forkSessionId}`;
}

export interface ResumePreviewMessage {
  uuid: string;
  role: "user" | "assistant";
  text: string;
  imageRefs?: ImageRefInfo[];
  model?: string;
}

export type ResumeHydrationSnapshotState =
  | {
      phase: "loading" | "complete";
      previewMessages?: ResumePreviewMessage[];
      failureReason?: never;
    }
  | {
      phase: "failed";
      previewMessages?: ResumePreviewMessage[];
      failureReason?: string;
    };

export interface ResumeHydrationDisplayEvent {
  journalEventId: string;
  event: NormalizedEvent;
}

export interface ResumeHydrationSendDisposition {
  clientToken: string;
  disposition: "accepted-human" | "accepted-nonhuman" | "rejected";
}

export type HostToWebview =
  | { type: "orchestrationView"; tabId: string; state: OrchestrationView }
  | { type: "init"; protocolVersion: number; tabs: TabSnapshot[]; hostWindows?: boolean; systemAppExtensions?: string[]; activeTabId?: string; askMarks?: AskMarks }
  | { type: "askMarksChanged"; marks: AskMarks; origin: AskMarksOrigin }
  | { type: "events"; tabId: string; events: NormalizedEvent[] }
  | {
      type: "resumeHydrationState";
      tabId: string;
      phase: Exclude<ResumeHydrationPhase, "failed">;
      previewMessages?: ResumePreviewMessage[];
    }
  | {
      type: "resumeHydrationState";
      tabId: string;
      phase: "failed";
      reason?: string;
    }
  | {
      type: "resumeHydrationState";
      tabId: string;
      phase?: undefined;
      reason?: undefined;
      displayEvent: ResumeHydrationDisplayEvent;
      sendDisposition?: ResumeHydrationSendDisposition;
    }
  | {
      type: "resumeHydrationState";
      tabId: string;
      phase?: undefined;
      reason?: undefined;
      displayEvent?: undefined;
      sendDisposition: ResumeHydrationSendDisposition;
    }
  | { type: "tabCreated"; tab: TabSnapshot; activate: boolean; replacement?: true }
  | { type: "tabClosed"; tabId: string }
  | { type: "tabOrder"; order: string[] }
  | { type: "activateTab"; tabId: string }
  | { type: "pasteText"; text: string }
  | { type: "tabCleared"; tab: TabSnapshot; replaced?: true }
  | { type: "tabRestored"; tab: TabSnapshot }
  | { type: "tabRenamed"; tabId: string; title: string }
  | {
      type: "handoffStatus";
      tabId: string;
      runId: string;
      state: "running" | "failed" | "done";
      phase?: string;
      progress?: { heartbeats: number; elapsedMs: number; since: "compact_start" | "result" };
      reason?: string;
      detail?: string;
      source: { sessionId: string; title: string };
      fork?: { sessionId: string; tabId: string; title: string };
      compact?: HandoffCompactStats;
      contextUsage?: HandoffContextUsage;
      utteranceCount?: number;
      unreadableLineCount?: number;
      auto?: HandoffAutoStart | HandoffAutoNotice;
    }
  | { type: "handoffSendLock"; tabId: string; locked: boolean }
  | { type: "transcriptWriteLock"; tabId: string; locked: boolean }
  | {
      type: "handoffDetail";
      tabId: string;
      runId: string;
      part: number;
      total: number;
      summary?: string;
      utterances: { n: number; at: string; kind: "typed" | "answer"; text: string; questions?: string[]; imageRefs?: ImageRefInfo[] }[];
    }
  | { type: "modeChanged"; tabId: string; mode: PermissionModeId }
  | { type: "commands"; tabId: string; commands: SlashCommandInfo[] }
  | {
      type: "models";
      tabId: string;
      models: ModelInfo[];
    }
  | { type: "modelChanged"; tabId: string; model: string | null; notice?: string; applied?: boolean }
  | { type: "effortChanged"; tabId: string; effort: string | null; notice?: string }
  | { type: "configuredEffortChanged"; tabId: string; effort: string | null; model?: string | null; defaultEffort?: string | null; appliedModel?: string | null; appliedEffort?: string | null }
  | { type: "files"; reqId: number; rows: FileSuggestRow[] }
  | { type: "pickedFiles"; reqId: number; paths: string[] }
  | { type: "copyFilePathResult"; reqId: number; ok: boolean }
  | { type: "attachments"; tabId: string; items: PendingAttachmentInfo[] }
  | { type: "attachmentAdded"; tabId: string; item: PendingAttachmentInfo }
  | { type: "attachmentRemoved"; tabId: string; attachmentId: string }
  | { type: "sessions"; source?: "laisora" | "claude"; showHidden?: boolean; nextCursor?: string; append?: boolean; requestId: number; sessions: SessionListItem[]; complete: boolean; degraded?: SessionScanDegradation }
  | { type: "sessionRenamed"; sessionId: string; title: string; requestId?: string }
  | { type: "sessionHiddenChanged"; sessionId: string; hidden: boolean }
  | { type: "sessionListChanged" }
  | { type: "sessionListActionFailed"; sessionId: string; action: SessionListAction; reason: string; requestId?: string }
  | { type: "editorContext"; path: string; startLine: number; endLine: number }
  | { type: "workModel"; tabId: string; model: WorkModelPayload }
  | { type: "semanticModel"; tabId: string; model: SemanticModelPayload }
  | { type: "userSettings"; appearance?: AccentSettings; displayName?: string; composerSendKey: ComposerSendKey; askQualityCheck?: boolean; editSummaryEnabled: boolean; remoteControlCard?: boolean; waitNotify?: boolean; improvementMenu?: boolean; welcome?: WelcomeState; workStage?: boolean; workStageCast?: WorkStageCast }
  | { type: "remoteControlState"; tabId: string; state: RemoteControlView }
  | { type: "tabNotice"; tabId: string; text: string }
  | { type: "elicitationOpenFailed"; tabId: string; requestId: string }
  | { type: "sessionSummary"; tabId: string; running: boolean; summary?: { text: string; model: string }; saveFailed?: boolean; failure?: string }
  | { type: "sessionNameSuggestion"; tabId: string; title: string }
  | { type: "sessionNameSuggestion"; tabId: string; reason: string }
  | {
      type: "agentInspectorResult";
      tabId: string;
      agentId: string;
      requestId: string;
      generation: number;
      fingerprint: { size: number; mtimeMs: number };
      page: AgentInspectorPage;
    }
  | {
      type: "agentInspectorError";
      tabId: string;
      agentId: string;
      requestId: string;
      generation: number;
      reason: AgentInspectorErrorReason;
    }
  | {
      type: "historyChunkResult";
      tabId: string;
      requestId: string;
      generation: number;
      page: HistoryChunkPagePayload;
    }
  | {
      type: "historyChunkError";
      tabId: string;
      requestId: string;
      generation: number;
      reason: HistoryChunkErrorReason;
    }
  | {
      type: "worklogTranscriptResult";
      tabId: string;
      requestId: string;
      generation: number;
      page: HistoryChunkPagePayload;
    }
  | {
      type: "worklogTranscriptError";
      tabId: string;
      requestId: string;
      generation: number;
      reason: HistoryChunkErrorReason;
    }
  | {
      type: "conversationHistoryResult";
      tabId: string;
      requestId: string;
      generation: number;
      page: ConversationHistoryPagePayload;
    }
  | {
      type: "conversationHistoryError";
      tabId: string;
      requestId: string;
      generation: number;
      reason: ConversationHistoryErrorReason;
    }
  | {
      type: "conversationMessageTextResult";
      tabId: string;
      requestId: string;
      uuid: string;
      offset: number;
      text: string;
      clipped?: true;
    }
  | {
      type: "conversationMessageTextError";
      tabId: string;
      requestId: string;
      reason: ConversationHistoryErrorReason;
    }
  | {
      type: "sessionImageResult";
      tabId: string;
      requestId: string;
      mediaType: ImageAttachment["mediaType"];
      data: string;
    }
  | {
      type: "sessionImageError";
      tabId: string;
      requestId: string;
      reason: "not-found" | "read-failed" | "invalid-request";
    }
  | ({ type: "accountUsage"; replyTo: string } & AccountUsageSnapshot)
  | { type: "todoSnapshot"; seq: number; enabled: false }
  | { type: "todoSnapshot"; seq: number; enabled: true; revision: number; items: TodoListItem[]; groups: TodoGroupColor[]; templates: TodoTemplateView[]; tabItems: TodoTabItem[]; askSources: TodoAskSourceRef[]; askDismissals: string[]; askClosedInTodo: string[]; askTicked: string[];
      deletedTabs: string[]; sessions: TodoSessionLinkView[]; claudeRecent: number[] }
  | { type: "todoChanges"; requestId: number; revision: number; generations?: TodoGeneration[]; changes: TodoChangeView[]; turns?: TodoTurnRevert[]; more?: true }
  | { type: "todoChanges"; requestId: number; unreadable: true }
  | { type: "todoToggleDrawer" }
  | { type: "todoSnapshot"; seq: number; enabled: true; unreadable: true }
  | { type: "todoAskSource"; sessionId: string; requestId: number; key: string; endedAt: number; messages: TodoAskSourceMessage[] }
  | { type: "todoAskSource"; sessionId: string; requestId: number; key: null }
  | { type: "todoEditResult"; requestId: string; ok: true; revision: number; generation?: string; changed: boolean; skipped: number }
  | { type: "todoEditResult"; requestId: string; ok: false; error: TodoEditError }
  | { type: "todoDetail"; id: string; revision: number; item: TodoDetailItem | null; sectionOrder: TodoDetailSection[] }
  | { type: "todoWork"; id: string; revision: number; work?: TodoWorkView }
  | { type: "todoLog"; view: "claude"; revision: number; changes: TodoChangeView[]; batches: TodoBatchRevert[] }
  | { type: "todoLog"; view: "deleted"; revision: number; items: TodoDeletedView[] }
  | { type: "todoImage"; name: string; mediaType: TodoImageMediaType; data: string }
  | { type: "todoImage"; name: string; missing: true };

export interface TodoGroupColor {
  readonly name: string;
  readonly color: number;
  readonly folders?: readonly string[];
  readonly aliases?: readonly { readonly words: string; readonly parentId?: string }[];
}

export interface TodoTemplateView {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly size: number;
}

export interface TodoListItem {
  readonly id: string;
  readonly parentId: string | null;
  readonly title: string;
  readonly state: TodoState;
  readonly completion?: TodoCompletion;
  readonly group?: string;
  readonly due?: string;
  readonly start?: string;
  readonly priority?: TodoPriority;
  readonly waiting?: string;
  readonly by?: TodoItemBy;
  readonly guess?: TodoGuessView;
  readonly marks?: readonly string[];
  readonly markInfo?: readonly TodoMarkInfo[];
  readonly captured?: TodoCaptured;
  readonly talk?: TodoTalk;
}

export interface TodoMarkPart {
  readonly field: string;
  readonly before: string | null;
  readonly after: string | null;
}

export interface TodoMarkInfo {
  readonly id: string;
  readonly generation?: string;
  readonly ids: readonly string[];
  readonly at: number;
  readonly parts: readonly TodoMarkPart[];
}

export const TODO_TALKS = ["linked", "running"] as const;
export type TodoTalk = typeof TODO_TALKS[number];

export interface TodoTabItem {
  readonly tabId: string;
  readonly itemId: string;
  readonly start?: TodoStartView;
  readonly decisions?: string;
  readonly splits?: readonly TodoSplitView[];
}

export interface TodoStartView {
  readonly at: number;
  readonly kind: TodoStartKind;
  readonly brief: string;
  readonly current?: string;
  readonly next?: string;
  readonly stale?: true;
}

export interface TodoSplitView {
  readonly itemId: string;
  readonly at: number;
}

export type TodoSessionLinkView = { readonly sessionId: string; readonly itemId: string } | { readonly sessionId: string; readonly deleted: string };
export const TODO_CHANGES_REQUEST_MAX = 200;
export const TODO_REORDER_MAX = 200;
export const TAB_ID_MAX = 200;

function isTabOrder(order: unknown): order is string[] {
  return Array.isArray(order) && order.length <= TODO_REORDER_MAX && order.every(id => typeof id === "string" && id.length > 0 && id.length <= TAB_ID_MAX) && new Set(order).size === order.length;
}

export const TODO_ASK_WHERE = ["here", "elsewhere", "closed"] as const;
export type TodoAskWhere = typeof TODO_ASK_WHERE[number];

export interface TodoAskSourceRef {
  readonly itemId: string;
  readonly sessionId: string;
  readonly key: string | null;
  readonly where: TodoAskWhere;
}

export interface TodoAskSourceMessage {
  readonly uuid: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly timestamp: number;
  readonly remote?: true;
}

export type TodoSnapshotMessage = Extract<HostToWebview, { type: "todoSnapshot" }>;
export type TodoAskSourceMessageEnvelope = Extract<HostToWebview, { type: "todoAskSource" }>;

export function clearDuringTurnText(): string {
  return l10n.t("Cannot use /clear during a turn. Wait for completion or interrupt, then try again.");
}

export function renameUsageText(): string {
  return l10n.t("Usage: /rename <new name>");
}

export function handoffSendLockedText(): string {
  return l10n.t("This conversation is being handed off. Input is unavailable until the handoff finishes or is cancelled.");
}


export function transcriptWriteLockedText(): string {
  return l10n.t("LAISORA needs the conversation record for history, resume and analysis, so it cannot be used while {0} is on. Remove it from your environment variables or from the env block of Claude Code's settings (settings.json), then restart VS Code.", SKIP_PROMPT_HISTORY_ENV);
}

export interface TabSnapshot {
  tabId: string;
  title: string;
  deferred?: true;
  state: ConversationSnapshot;
}

export interface ConversationSnapshot {
  conversationId: string | null;
  cwd: string;
  turnState: "idle" | "running" | "interrupting";
  auth: AuthStatus | null;
  configModel?: string;
  configEffort?: string;
  defaultEffort?: string;
  appliedModel?: string;
  modelFallback?: ModelFallbackState;
  appliedEffort?: string | null;
  recordedModel?: string;
  permissionMode: PermissionModeId;
  commands?: SlashCommandInfo[];
  models?: ModelInfo[];
  modelOverride?: string | null;
  effortOverride?: string | null;
  resumeSessionId?: string;
  resumeFilePath?: string;
  handoffSource?: HandoffSourceSnapshot;
  handoffSendLocked?: true;
  transcriptWriteLocked?: true;
  laisoraPurpose?: true;
  welcome?: WelcomeTab;
  resumeHydration?: ResumeHydrationSnapshotState;
  workModel?: WorkModelPayload;
  semanticView?: boolean;
  semanticModel?: SemanticModelPayload;
  sessionSummary?: { text: string; model: string };
  sessionSummaryRunning?: boolean;
  headOmitted?: { count: number; hasConvEvent: boolean };
  backgroundActivity?: BackgroundActivitySnapshot;
  autoResumeAt?: number | null;
  remoteControl?: RemoteControlView;
  events: NormalizedEvent[];
}

export function isWebviewToHost(v: unknown): v is WebviewToHost {
  if (typeof v !== "object" || v === null) return false;
  const t = (v as { type?: unknown }).type as WebviewToHost["type"];
  const tabId = (v as { tabId?: unknown }).tabId;

  if (t === "ready") {
    const c = (v as { cursor?: unknown }).cursor;
    if (c === null || c === undefined) return true;
    return isReadyCursor(c);
  }
  if (t === "webviewDiagnostic") {
    const diagnostic = v as { kind?: unknown; message?: unknown };
    return (diagnostic.kind === "error" || diagnostic.kind === "ready-retry" ||
      diagnostic.kind === "first-paint" || diagnostic.kind === "orphan-turn-adopted") &&
      typeof diagnostic.message === "string" && diagnostic.message.length > 0 &&
      diagnostic.message.length <= 2000;
  }
  if (t === "newTab") return true;
  if (t === "todoEdit") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "requestId", "edit"]) && isTodoId(m.requestId) && isTodoEdit(m.edit);
  }
  if (t === "todoDetailRequest") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "id"]) && isTodoId(m.id);
  }
  if (t === "todoLogRequest") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "view"]) && (TODO_LOG_VIEWS as readonly unknown[]).includes(m.view);
  }
  if (t === "todoSectionOrder") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "order"]) && isTodoSectionOrder(m.order);
  }
  if (t === "todoImageRequest") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "name"]) && isTodoImageName(m.name);
  }
  if (t === "todoOpenDoc") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "itemId", "docId"]) && isTodoId(m.itemId) && isTodoId(m.docId);
  }
  if (t === "todoOpenConversation") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "itemId", "fresh"]) && isTodoId(m.itemId) && typeof m.fresh === "boolean";
  }
  if (t === "todoFromReply") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "tabId", "replyId", "start"]) && typeof tabId === "string" && tabId.length > 0 && tabId.length <= 200
      && isTodoSessionId(m.replyId) && typeof m.start === "boolean";
  }
  if (t === "todoAskSourceRequest") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "sessionId", "requestId"]) && isTodoSessionId(m.sessionId) && isRevision(m.requestId);
  }
  if (t === "todoAskDismiss") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "itemId", "message", "place"]) && isTodoId(m.itemId) && isTodoAskIdentity(m.message) && (TODO_ASK_PLACES as readonly unknown[]).includes(m.place);
  }
  if (t === "todoAskUntick") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "itemId", "message"]) && isTodoId(m.itemId) && isTodoAskIdentity(m.message);
  }
  if (t === "todoChangesRequest") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "requestId", "ids", "revisions"]) && isRevision(m.requestId) && Array.isArray(m.ids) && m.ids.length <= TODO_CHANGES_REQUEST_MAX && m.ids.every(isTodoId)
      && (m.revisions === undefined || isRevisionGroups(m.revisions));
  }
  if (t === "todoDrawerFocus") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "focused"]) && typeof m.focused === "boolean";
  }
  if (t === "conversationHidden") return hasOnlyKeys(v as Record<string, unknown>, ["type"]);
  if (t === "reorderTabs") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "order"]) && isTabOrder(m.order);
  }
  if (t === "composerFocus") {
    return hasOnlyKeys(v as Record<string, unknown>, ["type", "focused"])
      && typeof (v as { focused?: unknown }).focused === "boolean";
  }
  if (t === "composerDrafts") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "tabIds"]) && isTabOrder(m.tabIds);
  }
  if (t === "askMarkEdit") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "client", "seq", "edit"]) && isAskMarksOrigin({ client: m.client, seq: m.seq }) && isAskMarkEdit(m.edit);
  }
  if (t === "youWaiting") {
    const m = v as Record<string, unknown>;
    const count = (n: unknown): boolean => Number.isSafeInteger(n) && (n as number) >= 0;
    return hasOnlyKeys(m, ["type", "tabId", "generation", "seq", "items"]) && typeof tabId === "string" && count(m.generation) && count(m.seq)
      && Array.isArray(m.items) && m.items.length <= WAIT_REPORT_ITEMS_MAX && m.items.every(isWaitReportItem);
  }
  if (t === "setMode") {
    return typeof tabId === "string" && isPermissionModeId((v as { mode?: unknown }).mode);
  }
  if (t === "setModel") {
    const model = (v as { model?: unknown }).model;
    return (
      hasOnlyKeys(v as Record<string, unknown>, ["type", "tabId", "model"]) &&
      typeof tabId === "string" &&
      (model === null || (typeof model === "string" && model.trim() !== "" && model.length <= 100))
    );
  }
  if (t === "listSessions") {
    const q = v as { source?: unknown; cursor?: unknown; showHidden?: unknown };
    return (q.source === undefined || q.source === "laisora" || q.source === "claude") &&
      (q.cursor === undefined || (typeof q.cursor === "string" && /^\d+:\d+$/.test(q.cursor))) &&
      (q.showHidden === undefined || typeof q.showHidden === "boolean");
  }
  if (t === "renameSession") {
    const message = v as Record<string, unknown>;
    return hasOnlyKeys(message, ["type", "sessionId", "filePath", "title", "requestId"]) &&
      (message.requestId === undefined || isRenameRequestId(message.requestId)) &&
      typeof message.sessionId === "string" && SESSION_ID_RE.test(message.sessionId) &&
      typeof message.filePath === "string" && message.filePath.length > 0 && !message.filePath.includes("\0") &&
      typeof message.title === "string" && message.title.trim().length > 0 && message.title.length <= RENAME_TITLE_MAX;
  }
  if (t === "setSessionHidden") {
    const message = v as Record<string, unknown>;
    return hasOnlyKeys(message, ["type", "sessionId", "hidden"]) &&
      typeof message.sessionId === "string" && SESSION_ID_RE.test(message.sessionId) &&
      typeof message.hidden === "boolean";
  }
  if (t === "openFile" || t === "copyFilePath") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(t === "openFile" ? ["type", "tabId", "target"] : ["type", "tabId", "target", "reqId"]);
    return (
      (t === "openFile" || Number.isSafeInteger(message.reqId)) &&
      Object.keys(message).every((key) => allowed.has(key)) &&
      typeof message.tabId === "string" &&
      message.tabId.length > 0 &&
      message.tabId.length <= TAB_ID_MAX &&
      typeof message.target === "string" &&
      message.target.length > 0 &&
      message.target.length <= FILE_LINK_TARGET_MAX_LEN &&
      !message.target.includes("\0")
    );
  }
  if (t === "openEditDiff") {
    const message = v as Record<string, unknown>;
    return hasOnlyKeys(message, ["type", "tabId", "firstToolUseId", "lastToolUseId"]) &&
      typeof message.tabId === "string" && message.tabId.length > 0 && message.tabId.length <= 200 &&
      isToolUseIdRef(message.firstToolUseId) && isToolUseIdRef(message.lastToolUseId);
  }
  if (t === "exportTab") return typeof tabId === "string";
  if (t === "startImprovementAnalysis") return hasOnlyKeys(v as Record<string, unknown>, ["type"]);
  if (t === "setRemoteControl") {
    const m = v as Record<string, unknown>;
    return typeof tabId === "string" && (m.enabled === undefined || typeof m.enabled === "boolean") && hasOnlyKeys(m, ["type", "tabId", "enabled"]);
  }
  if (t === "renameTab") {
    const title = (v as { title?: unknown }).title;
    return typeof tabId === "string" && typeof title === "string" && title.trim().length > 0 && title.length <= RENAME_TITLE_MAX;
  }
  if (t === "suggestSessionName") return typeof tabId === "string" &&
    Object.keys(v).every(key => key === "type" || key === "tabId");
  if (t === "summarizeSession") return typeof tabId === "string";
  if (t === "openThemePicker") return true;
  if (t === "runHostAction") {
    const m = v as Record<string, unknown>;
    const action = m.action;
    if (!(HOST_ACTIONS as readonly string[]).includes(action as string)) return false;
    if (action === "addClaudeModel" || action === "signInAgain") return typeof tabId === "string" && tabId.length > 0
      && Object.keys(m).every((key) => key === "type" || key === "action" || key === "tabId");
    if (action === "openInvalidConfigFile") return typeof tabId === "string" && tabId.length > 0
      && isInvalidConfigEventRef(m.generation, m.seq) && (INVALID_CONFIG_OPEN_TARGETS as readonly unknown[]).includes(m.file)
      && hasOnlyKeys(m, ["type", "action", "tabId", "generation", "seq", "file"]);
    return (m.target === undefined || isSettingsRevealTarget(m.target)) && hasOnlyKeys(m, ["type", "action", "target"]);
  }
  if (t === "welcomeAction") {
    const m = v as Record<string, unknown>;
    if (m.action === "dismissNews") return isWelcomeText(m.version) && hasOnlyKeys(m, ["type", "action", "version"]);
    return m.action === "hideTips" && hasOnlyKeys(m, ["type", "action"]);
  }
  if (t === "accountUsagePanelClosed") return Object.keys(v).every((key) => key === "type");
  if (t === "requestAccountUsage") {
    return (
      Object.keys(v).every((key) => key === "type" || key === "tabId" || key === "requestId") &&
      isAccountUsageRequestId((v as { requestId?: unknown }).requestId) &&
      (tabId === undefined || (typeof tabId === "string" && tabId.length > 0 && tabId.length <= TAB_ID_MAX))
    );
  }
  if (t === "agentInspectorRequest") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(["type", "tabId", "agentId", "section", "requestId", "cursor"]);
    return (
      Object.keys(message).every((key) => allowed.has(key)) &&
      typeof message.tabId === "string" && message.tabId.length > 0 && message.tabId.length <= TAB_ID_MAX &&
      typeof message.agentId === "string" && message.agentId.length > 0 && message.agentId.length <= 200 &&
      ["overview", "tools", "messages", "report"].includes(message.section as string) &&
      typeof message.requestId === "string" && message.requestId.length > 0 && message.requestId.length <= 100 &&
      (message.cursor === undefined ||
        (typeof message.cursor === "string" && message.cursor.length > 0 && message.cursor.length <= 512))
    );
  }
  if (t === "historyChunkRequest") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(["type", "tabId", "requestId", "cursor", "anchor"]);
    if (!Object.keys(message).every((key) => allowed.has(key))) return false;
    if (typeof message.tabId !== "string" || message.tabId.length === 0 || message.tabId.length > TAB_ID_MAX) {
      return false;
    }
    if (
      typeof message.requestId !== "string" ||
      message.requestId.length === 0 ||
      message.requestId.length > 100
    ) {
      return false;
    }
    if ((message.cursor === undefined) === (message.anchor === undefined)) return false;
    if (message.cursor !== undefined) {
      return (
        typeof message.cursor === "string" && message.cursor.length > 0 && message.cursor.length <= 512
      );
    }
    return isHistoryRequestAnchor(message.anchor);
  }
  if (t === "worklogTranscriptRequest") {
    const message = v as Record<string, unknown>;
    const allowedKeys = new Set(["type", "tabId", "requestId", "cursor", "anchor"]);
    if (!Object.keys(message).every((key) => allowedKeys.has(key))) return false;
    if (typeof message.tabId !== "string" || message.tabId.length === 0 || message.tabId.length > TAB_ID_MAX) {
      return false;
    }
    if (
      typeof message.requestId !== "string" ||
      message.requestId.length === 0 ||
      message.requestId.length > 100
    ) {
      return false;
    }
    if (message.cursor !== undefined && message.anchor !== undefined) return false;
    if (message.cursor !== undefined) {
      return (
        typeof message.cursor === "string" && message.cursor.length > 0 && message.cursor.length <= 512
      );
    }
    if (message.anchor !== undefined) {
      return isHistoryRequestAnchor(message.anchor);
    }
    return true;
  }
  if (t === "conversationHistoryRequest") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(["type", "tabId", "requestId", "cursor", "anchorUuids"]);
    if (!Object.keys(message).every((key) => allowed.has(key))) return false;
    if (typeof message.tabId !== "string" || message.tabId.length === 0 || message.tabId.length > TAB_ID_MAX) {
      return false;
    }
    if (
      typeof message.requestId !== "string" ||
      message.requestId.length === 0 ||
      message.requestId.length > 100
    ) {
      return false;
    }
    if (message.cursor !== undefined && message.anchorUuids !== undefined) return false;
    if (
      message.cursor !== undefined &&
      !(typeof message.cursor === "string" && message.cursor.length > 0 && message.cursor.length <= 512)
    ) {
      return false;
    }
    return (
      message.anchorUuids === undefined ||
      (Array.isArray(message.anchorUuids) &&
        message.anchorUuids.length > 0 &&
        message.anchorUuids.length <= CONVERSATION_ANCHOR_UUIDS_MAX &&
        message.anchorUuids.every((uuid) => typeof uuid === "string" && uuid.length > 0 && uuid.length <= 100))
    );
  }
  if (t === "conversationMessageTextRequest") {
    const message = v as Record<string, unknown>;
    return (
      hasOnlyKeys(message, ["type", "tabId", "requestId", "uuid", "offset"]) &&
      typeof message.tabId === "string" &&
      message.tabId.length > 0 &&
      message.tabId.length <= TAB_ID_MAX &&
      typeof message.requestId === "string" &&
      message.requestId.length > 0 &&
      message.requestId.length <= 100 &&
      isConversationUuid(message.uuid) &&
      isTextOffset(message.offset)
    );
  }
  if (t === "sessionImageRequest") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(["type", "tabId", "requestId", "ref"]);
    return (
      Object.keys(message).every((key) => allowed.has(key)) &&
      typeof message.tabId === "string" &&
      message.tabId.length > 0 &&
      message.tabId.length <= TAB_ID_MAX &&
      typeof message.requestId === "string" &&
      message.requestId.length > 0 &&
      message.requestId.length <= 100 &&
      isSessionImageRef(message.ref)
    );
  }
  if (t === "openSessionImage") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(["type", "tabId", "ref", "inline"]);
    if (
      !Object.keys(message).every((key) => allowed.has(key)) ||
      typeof message.tabId !== "string" ||
      message.tabId.length === 0 ||
      message.tabId.length > TAB_ID_MAX
    ) {
      return false;
    }
    const hasRef = message.ref !== undefined;
    const hasInline = message.inline !== undefined;
    if (hasRef === hasInline) return false;
    if (hasRef) {
      return isSessionImageRef(message.ref);
    }
    return isInlineSessionImage(message.inline);
  }
  if (t === "artifact/preview") {
    const message = v as { lang?: unknown; content?: unknown; artifactId?: unknown };
    return (
      (message.lang === "html" || message.lang === "svg") &&
      typeof message.content === "string" &&
      message.content.length <= 1_000_000 &&
      (message.artifactId === undefined ||
        (typeof message.artifactId === "string" &&
          message.artifactId.length > 0 &&
          message.artifactId.length <= 100))
    );
  }
  if (t === "resumeSession") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(["type", "sessionId", "filePath", "intoTabId"]);
    return (
      Object.keys(message).every((key) => allowed.has(key)) &&
      typeof message.sessionId === "string" &&
      SESSION_ID_RE.test(message.sessionId) &&
      typeof message.filePath === "string" &&
      (message.intoTabId === undefined || typeof message.intoTabId === "string")
    );
  }
  if (t === "resumeHydrationRetry") {
    const message = v as Record<string, unknown>;
    return (
      Object.keys(message).length === 2 &&
      typeof message.tabId === "string"
    );
  }
  if (t === "activeTab") return typeof tabId === "string" && ((v as { user?: unknown }).user === undefined || (v as { user?: unknown }).user === true);
  if (t === "setEffort") {
    const effort = (v as { effort?: unknown }).effort;
    return (
      typeof tabId === "string" &&
      (effort === null || isOrchestrationEffort(effort))
    );
  }
  if (t === "queryFiles") {
    return (
      typeof tabId === "string" &&
      typeof (v as { reqId?: unknown }).reqId === "number" &&
      typeof (v as { query?: unknown }).query === "string" &&
      (v as { query: string }).query.length <= 200
    );
  }
  if (t === "pickFiles") {
    const message = v as Record<string, unknown>;
    return (
      hasOnlyKeys(message, ["type", "reqId", "tabId"]) &&
      typeof message.reqId === "number" &&
      typeof tabId === "string"
    );
  }
  if (t === "closeTab") return typeof tabId === "string";
  if (t === "clearTab") return typeof tabId === "string";
  if (t === "startHandoff") return typeof tabId === "string";
  if (t === "cancelHandoff") {
    return typeof tabId === "string" && typeof (v as { runId?: unknown }).runId === "string";
  }
  if (t === "getHandoffDetail") {
    const part = (v as { part?: unknown }).part;
    const refresh = (v as { refresh?: unknown }).refresh;
    return (
      typeof tabId === "string" &&
      typeof (v as { runId?: unknown }).runId === "string" &&
      typeof part === "number" &&
      Number.isInteger(part) &&
      part >= 0 &&
      (refresh === undefined || (refresh === true && part === 0))
    );
  }
  if (t === "openHandoffSource") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(["type", "tabId", "sourceSessionId"]);
    return (
      Object.keys(message).every((key) => allowed.has(key)) &&
      typeof tabId === "string" &&
      typeof message.sourceSessionId === "string" &&
      SESSION_ID_RE.test(message.sourceSessionId)
    );
  }
  if (t === "send") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(["type", "tabId", "text", "clientToken"]);
    return (
      Object.keys(message).every((key) => allowed.has(key)) &&
      typeof tabId === "string" &&
      typeof message.text === "string" &&
      message.text.length <= SEND_TEXT_MAX_LEN &&
      (message.clientToken === undefined || typeof message.clientToken === "string")
    );
  }
  if (t === "attachImage") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(["type", "tabId", "mediaType", "data"]);
    return (
      Object.keys(message).every((key) => allowed.has(key)) &&
      typeof tabId === "string" &&
      ALLOWED_IMAGE_MEDIA_TYPES.includes(message.mediaType as ImageAttachment["mediaType"]) &&
      typeof message.data === "string" &&
      message.data.length > 0 &&
      message.data.length <= IMAGE_MAX_BASE64_LEN
    );
  }
  if (t === "removeAttachment") {
    const message = v as Record<string, unknown>;
    const allowed = new Set(["type", "tabId", "attachmentId"]);
    return (
      Object.keys(message).every((key) => allowed.has(key)) &&
      typeof tabId === "string" &&
      typeof message.attachmentId === "string" &&
      ATTACHMENT_ID_RE.test(message.attachmentId)
    );
  }
  if (t === "cancelAutoResume") return typeof tabId === "string" && hasOnlyKeys(v as Record<string, unknown>, ["type", "tabId"]);
  if (t === "interrupt") return typeof tabId === "string";
  if (t === "approvalDecision") {
    const m = v as { requestId?: unknown; behavior?: unknown; answers?: unknown; content?: unknown };
    if (
      typeof tabId !== "string" ||
      typeof m.requestId !== "string" ||
      (m.behavior !== "allow" && m.behavior !== "deny") ||
      (m.content !== undefined && !isElicitationContentMessage(m.content))
    ) {
      return false;
    }
    if (m.answers === undefined) return true;
    if (typeof m.answers !== "object" || m.answers === null) return false;
    const entries = Object.entries(m.answers as Record<string, unknown>);
    if (entries.length > 8) return false;
    return entries.every(
      ([k, val]) =>
        typeof k === "string" &&
        k.length > 0 &&
        k.length <= 2000 &&
        typeof val === "string" &&
        val.length <= 10_000
    );
  }
  t satisfies never;
  return false;
}

function isSpanList(value: unknown): boolean {
  return isArrayOf(value, span => Array.isArray(span) && span.length === 2 && isNumber(span[0]) && isNumber(span[1]) && span[1] >= span[0]);
}

function isArrayOf(value: unknown, check: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && (value as unknown[]).every(check);
}

function isOptionalArrayOf(value: unknown, check: (item: unknown) => boolean): boolean {
  return value === undefined || isArrayOf(value, check);
}

function isAgentInspectorCoverage(value: unknown): value is AgentInspectorCoverage {
  if (typeof value !== "object" || value === null) return false;
  const coverage = value as Record<string, unknown>;
  return (
    (coverage.state === "complete" || coverage.state === "partial") &&
    isNumber(coverage.returnedRecords) && isNumber(coverage.bytesRead) && isNumber(coverage.fileSize) &&
    isNumber(coverage.malformedRecordCount) && isNumber(coverage.skippedRecordCount) &&
    isArrayOf(coverage.truncatedReasons, (reason) =>
      ["read-limit", "record-limit", "malformed-record", "meta-limit", "preview-limit", "response-limit"]
        .includes(reason as string)) &&
    (coverage.previewTruncatedCount === undefined || isNumber(coverage.previewTruncatedCount))
  );
}

function isAgentInspectorPage(value: unknown): value is AgentInspectorPage {
  if (typeof value !== "object" || value === null) return false;
  const page = value as Record<string, unknown>;
  if (!isAgentInspectorCoverage(page.coverage)) return false;
  if (page.nextCursor !== undefined && typeof page.nextCursor !== "string") return false;
  if (page.section === "overview") {
    return isAgentInspectorOverview(page.overview);
  }
  if (page.section === "tools") {
    return isArrayOf(page.tools, isAgentInspectorToolItem);
  }
  if (page.section === "messages") {
    return isArrayOf(page.messages, isAgentInspectorMessageItem) &&
      (AGENT_INSPECTOR_REPORT_SOURCES as readonly unknown[]).includes(page.reportSource);
  }
  return page.section === "report" && typeof page.text === "string";
}

function isAgentInspectorToolItem(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const tool = value as Record<string, unknown>;
  const checks: { [K in keyof AgentInspectorToolItem]-?: () => boolean } = {
    toolUseId: () => typeof tool.toolUseId === "string",
    toolName: () => typeof tool.toolName === "string",
    inputPreview: () => typeof tool.inputPreview === "string",
    resultPreview: () => isOptionalString(tool.resultPreview),
    backgroundLaunch: () => tool.backgroundLaunch === undefined || tool.backgroundLaunch === true,
    timestamp: () => true,
    inputSummary: () => true,
    isError: () => true,
  };
  return Object.values(checks).every(check => check());
}

function isHistoryChunkCoverage(value: unknown): value is HistoryChunkCoveragePayload {
  if (typeof value !== "object" || value === null) return false;
  const coverage = value as Record<string, unknown>;
  return (
    isNumber(coverage.returnedCount) && isNumber(coverage.remainingOlderCount) &&
    typeof coverage.oldestReached === "boolean" && isNumber(coverage.snapExtendedBy)
  );
}

function isHistoryChunkPage(value: unknown): value is HistoryChunkPagePayload {
  if (typeof value !== "object" || value === null) return false;
  const page = value as Record<string, unknown>;
  return (
    isHistoryChunkCoverage(page.coverage) &&
    isOptionalString(page.nextCursor) &&
    typeof page.hasMore === "boolean" &&
    isArrayOf(page.items, isPlausibleNormalizedEvent)
  );
}

export const ALLOWED_IMAGE_MEDIA_TYPES: readonly ImageAttachment["mediaType"][] = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
];

export function isSessionImageRef(v: unknown): v is SessionImageRef {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  if (typeof r.index !== "number" || !Number.isInteger(r.index) || r.index < 0) return false;
  if (r.kind === "record") {
    return (
      typeof r.uuid === "string" &&
      r.uuid.length > 0 &&
      r.uuid.length <= 100 &&
      /^[A-Za-z0-9_-]+$/.test(r.uuid) &&
      Object.keys(r).length === 3
    );
  }
  if (r.kind === "event") {
    return (
      typeof r.generation === "number" &&
      Number.isInteger(r.generation) &&
      typeof r.seq === "number" &&
      Number.isInteger(r.seq) &&
      Object.keys(r).length === 4
    );
  }
  return false;
}

export function isImageRefInfo(v: unknown): v is ImageRefInfo {
  if (typeof v !== "object" || v === null) return false;
  const info = v as Record<string, unknown>;
  return (
    ALLOWED_IMAGE_MEDIA_TYPES.includes(info.mediaType as ImageAttachment["mediaType"]) &&
    isSessionImageRef(info.ref) &&
    Object.keys(info).length === 2
  );
}

export function isImageRefInfoArray(v: unknown): v is ImageRefInfo[] {
  return Array.isArray(v) && v.every(isImageRefInfo);
}

export const CONVERSATION_TEXT_MAX = 20000;
export const CONVERSATION_ANCHOR_UUIDS_MAX = 32;
const CONVERSATION_ITEMS_MAX = 500;
const isConversationUuid = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 100;
const isConversationText = (value: unknown, max = CONVERSATION_TEXT_MAX): value is string => typeof value === "string" && value.length <= max;
const isTextOffset = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const CONVERSATION_HISTORY_ERROR_REASONS: readonly ConversationHistoryErrorReason[] = [
  "invalid-cursor", "unknown-anchor", "history-unavailable", "invalid-request", "session-unavailable",
  "session-scan-failed", "read-failed", "stale-request", "response-too-large", "host-error",
];

function isElicitationContentMessage(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  const limits = ELICITATION_CONTENT_LIMITS;
  const shortText = (item: unknown): boolean => typeof item === "string" && elicitationTextLength(item) <= limits.textLength;
  return entries.length <= limits.fields && entries.every(([key, item]) => key.length > 0 && key.length <= limits.keyLength && (
    shortText(item) || typeof item === "boolean" || (typeof item === "number" && Number.isFinite(item))
    || (Array.isArray(item) && item.length <= limits.picks && item.every(shortText))));
}

function isRestoredApprovalCard(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const card = value as Record<string, unknown>;
  return (
    typeof card.requestId === "string" &&
    !!card.requestId &&
    typeof card.toolName === "string" &&
    typeof card.inputJson === "string" &&
    (card.inputClipped === undefined || card.inputClipped === true) &&
    (RESTORED_APPROVAL_RESOLUTIONS as readonly unknown[]).includes(card.resolution) &&
    (card.resolution === "unanswered" ? isAskUnansweredKind(card.unanswered) : card.unanswered === undefined) &&
    (card.answers === undefined || typeof card.answers === "object" && card.answers !== null && !Array.isArray(card.answers) && Object.values(card.answers).every(answer => typeof answer === "string")) &&
    (card.questions === undefined || isRestoredQuestionSpec(card.questions))
  );
}

function isConversationHistoryMessage(value: unknown, textMax = CONVERSATION_TEXT_MAX): boolean {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    isConversationUuid(m.uuid) &&
    (m.role === "user" || m.role === "assistant" || m.role === "system") &&
    isConversationText(m.text, textMax) &&
    typeof m.timestamp === "number" &&
    (m.imageRefs === undefined || isImageRefInfoArray(m.imageRefs)) &&
    (m.model === undefined || (typeof m.model === "string" && m.model.length > 0)) &&
    (m.restoredApproval === undefined || isRestoredApprovalCard(m.restoredApproval)) &&
    (m.clipped === undefined || m.clipped === true) &&
    (m.asksPastCut === undefined || (m.asksPastCut === true && m.clipped === true)) &&
    (m.remote === undefined || m.remote === true)
  );
}

function isConversationHistoryPage(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const page = value as Record<string, unknown>;
  return (
    isConversationHistoryCoverage(page.coverage) &&
    isOptionalString(page.nextCursor) &&
    typeof page.hasMore === "boolean" &&
    Array.isArray(page.items) &&
    page.items.length <= CONVERSATION_ITEMS_MAX &&
    page.items.every(item => isConversationHistoryMessage(item))
  );
}

function isWorkTaskItemView(item: unknown): boolean {
  if (typeof item !== "object" || item === null) return false;
  const task = item as Record<string, unknown>;
  return (
    typeof task.taskKey === "string" &&
    typeof task.description === "string" &&
    isOptionalString(task.activeForm) &&
    TASK_STATUSES.includes(task.status as string)
  );
}

function isWorkTaskTotalsView(item: unknown): boolean {
  if (typeof item !== "object" || item === null) return false;
  const totals = item as Record<string, unknown>;
  return (
    typeof totals.taskKey === "string" &&
    isNumber(totals.toolCount) &&
    isNumber(totals.failCount) &&
    isNumber(totals.childFailCount) &&
    isNumber(totals.elapsedMs) &&
    isNumber(totals.agentTokens)
  );
}

export function isWorkEventInfo(v: unknown): v is WorkEventInfo {
  if (typeof v !== "object" || v === null) return false;
  const info = v as Record<string, unknown>;
  return (
    isNumber(info.revision) &&
    (info.currentSegmentId === undefined || info.currentSegmentId === null || typeof info.currentSegmentId === "string") &&
    (info.placement === undefined || isWorkPlacementView(info.placement)) &&
    isOptionalArrayOf(info.segments, isWorkSegmentView) &&
    isOptionalArrayOf(info.agents, isWorkAgentStateView) &&
    isOptionalArrayOf(info.taskTotals, isWorkTaskTotalsView) &&
    isOptionalArrayOf(info.tasks, isWorkTaskItemView) &&
    isOptionalArrayOf(info.staled, (item) => typeof item === "string") &&
    isOptionalArrayOf(info.reopened, (item) => typeof item === "object" && item !== null &&
      typeof (item as { toolUseId?: unknown }).toolUseId === "string" && typeof (item as { agentId?: unknown }).agentId === "string") &&
    (info.pendingApprovalCount === undefined || isNumber(info.pendingApprovalCount)) &&
    (info.turnToolCount === undefined || isNumber(info.turnToolCount))
  );
}

function isPlausibleNormalizedEvent(x: unknown): x is NormalizedEvent {
  if (typeof x !== "object" || x === null) return false;
  const e = x as Record<string, unknown>;
  if (
    typeof e.backendId !== "string" ||
    e.backendId.length === 0 ||
    typeof e.conversationId !== "string" ||
    typeof e.generation !== "number" ||
    typeof e.seq !== "number" ||
    typeof e.timestamp !== "number" ||
    typeof e.kind !== "string" ||
    (e.kind as string).length === 0 ||
    (e.work !== undefined && !isWorkEventInfo(e.work))
  ) {
    return false;
  }
  if (e.kind === "model_refusal_fallback") {
    if (typeof e.originalModel !== "string" || typeof e.fallbackModel !== "string" ||
      (e.scope !== "session" && e.scope !== "local") ||
      (e.turnId !== null && typeof e.turnId !== "string") ||
      (e.category !== null && typeof e.category !== "string") ||
      (e.explanation !== null && typeof e.explanation !== "string") ||
      (e.refusedUserMessageUuid !== null && typeof e.refusedUserMessageUuid !== "string") || typeof e.message !== "string" ||
      (e.autoRevert !== undefined && !(FALLBACK_AUTO_REVERT_STARTS as readonly unknown[]).includes(e.autoRevert)) ||
      (e.turnOriginalModel !== undefined && typeof e.turnOriginalModel !== "string")) return false;
  }
  if (e.kind === "model_fallback_revert") {
    if ((e.turnId !== null && typeof e.turnId !== "string") || (e.fallbackKey !== undefined && typeof e.fallbackKey !== "string") ||
      typeof e.originalModel !== "string" ||
      !(FALLBACK_REVERT_OUTCOMES as readonly unknown[]).includes(e.outcome)) return false;
  }
  if (e.kind === "user_message") {
    if (e.imageRefs !== undefined && !isImageRefInfoArray(e.imageRefs)) {
      return false;
    }
    if (e.cancelled !== undefined && e.cancelled !== true) return false;
    if (e.remote !== undefined && e.remote !== true) return false;
  }
  if (e.kind === "user_message_cancelled" && !(Array.isArray(e.uuids) && e.uuids.every((uuid) => typeof uuid === "string"))) return false;
  if (e.kind === "replayed_message") {
    if (e.restoredApproval !== undefined && !isRestoredApprovalCard(e.restoredApproval)) return false;
    if (e.remote !== undefined && e.remote !== true) return false;
    if (e.imageRefs !== undefined && !isImageRefInfoArray(e.imageRefs)) {
      return false;
    }
    if (e.model !== undefined && (typeof e.model !== "string" || e.model.length === 0)) {
      return false;
    }
  }
  if (e.kind === "compact_boundary") {
    if (e.trigger !== "auto" && e.trigger !== "manual") return false;
    if (
      e.preTokens !== undefined &&
      (typeof e.preTokens !== "number" || !Number.isFinite(e.preTokens) || e.preTokens < 0)
    ) {
      return false;
    }
    if (e.priorGeneration !== undefined && e.priorGeneration !== true) return false;
  }
  if (e.kind === "session_writes_lost") {
    if (!isWritesLostErrorCode(e.errorCode) || !Array.isArray(e.lost) || e.lost.length === 0 || !e.lost.every(isWritesLostKind)) return false;
  }
  if (e.kind === CONFIG_FILE_INVALID && !isInvalidConfigShown(e)) return false;
  if (e.kind === "account_error") {
    if (!isAccountErrorReason(e.reason) || (e.turnId !== null && typeof e.turnId !== "string") || (e.detail !== undefined && typeof e.detail !== "string") ||
      (e.priorGeneration !== undefined && e.priorGeneration !== true)) return false;
  }
  if (e.kind === "tool_call_finished" && e.priorGeneration !== undefined && e.priorGeneration !== true) return false;
  return true;
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
}

function isToolUseIdRef(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value);
}

function isTodoGroupColor(value: unknown): value is TodoGroupColor {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const group = value as Record<string, unknown>;
  return hasOnlyKeys(group, ["name", "color", "folders", "aliases"]) && isTodoGroupName(group.name)
    && (group.aliases === undefined || (Array.isArray(group.aliases) && group.aliases.every(alias => isTodoGroupAlias(alias) && hasOnlyKeys(alias as unknown as Record<string, unknown>, ["words", "parentId"]))))
    && typeof group.color === "number" && Number.isSafeInteger(group.color) && group.color >= 1 && group.color <= TODO_GROUP_COLOR_COUNT
    && (group.folders === undefined || (Array.isArray(group.folders) && group.folders.every(isTodoFolderPath)));
}

function isRevisionGroups(value: unknown): value is number[][] {
  return Array.isArray(value) && value.length <= TODO_CHANGES_REQUEST_MAX && value.every(group => Array.isArray(group) && group.length > 0 && group.length <= TODO_CHANGES_REQUEST_MAX && group.every(isRevision))
    && value.reduce((count: number, group: unknown[]) => count + group.length, 0) <= TODO_CHANGES_REQUEST_MAX;
}

const isRevertView = (value: unknown) => value === "ok" || (TODO_REVERT_BLOCKS as readonly unknown[]).includes(value);

function isTodoTurnRevert(value: unknown): value is TodoTurnRevert {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const turn = value as Record<string, unknown>;
  return hasOnlyKeys(turn, ["revisions", "revert"]) && isRevisionGroups([turn.revisions]) && isRevertView(turn.revert);
}

function isTodoBatchRevert(value: unknown): value is TodoBatchRevert {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const batch = value as Record<string, unknown>;
  return hasOnlyKeys(batch, ["revision", "revert"]) && isRevision(batch.revision) && isRevertView(batch.revert);
}

function isTodoChangePlace(value: unknown): value is TodoChangePlace {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const place = value as Record<string, unknown>;
  return hasOnlyKeys(place, ["group", "path"]) && (place.group === null || isTodoGroupName(place.group))
    && Array.isArray(place.path) && place.path.length <= TODO_CHANGES_REQUEST_MAX && place.path.every(step => typeof step === "object" && step !== null
      && hasOnlyKeys(step as Record<string, unknown>, ["id", "title"]) && isTodoId((step as { id?: unknown }).id) && typeof (step as { title?: unknown }).title === "string");
}

function isTodoListItem(value: unknown): value is TodoListItem {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return hasOnlyKeys(item, ["id", "parentId", "title", "state", "completion", "group", "due", "start", "priority", "waiting", "by", "guess", "marks", "markInfo", "captured", "talk"])
    && TODO_LIST_ITEM_FIELDS.every(field => todoItemFieldValid(item, field))
    && (item.talk === undefined || (TODO_TALKS as readonly unknown[]).includes(item.talk))
    && (item.guess === undefined || isTodoGuessView(item.guess))
    && (item.marks === undefined || (Array.isArray(item.marks) && item.marks.length <= TODO_ACKNOWLEDGE_MAX && item.marks.every(isTodoId)))
    && (item.markInfo === undefined || (Array.isArray(item.markInfo) && item.markInfo.length <= TODO_ACKNOWLEDGE_MAX
      && item.markInfo.every(info => typeof info === "object" && info !== null && hasOnlyKeys(info as Record<string, unknown>, ["id", "generation", "ids", "at", "parts"])
        && ((info as Record<string, unknown>).generation === undefined || isTodoGenerationId((info as Record<string, unknown>).generation))
        && isTodoId((info as { id?: unknown }).id) && isTodoTime((info as { at?: unknown }).at)
        && Array.isArray((info as { ids?: unknown }).ids) && (info as { ids: unknown[] }).ids.length > 0 && (info as { ids: unknown[] }).ids.length <= TODO_CHANGES_REQUEST_MAX && (info as { ids: unknown[] }).ids.every(isTodoId)
        && Array.isArray((info as { parts?: unknown }).parts) && (info as { parts: unknown[] }).parts.length <= TODO_CHANGES_REQUEST_MAX && (info as { parts: unknown[] }).parts.every(isTodoMarkPart))))
    && (item.captured === undefined || hasOnlyKeys(item.captured as Record<string, unknown>, ["text", "at", "via"]));
}

const TODO_LIST_ITEM_FIELDS = ["id", "parentId", "title", "state", "completion", "group", "due", "start", "priority", "waiting", "by", "captured"] as const;
const TODO_DETAIL_ITEM_FIELDS = [...TODO_LIST_ITEM_FIELDS, "userMemo", "repeat", "estimate", "tags", "startedAt", "doneAt", "decisionLog"] as const;
const TODO_DELETED_ITEM_FIELDS = ["id", "title", "group", "deletedAt"] as const;
const TODO_EDIT_ITEM_FIELDS = ["due", "start", "priority", "state", "waiting", "tags", "repeat", "estimate"] as const;

function isTodoEditFields(edit: Record<string, unknown>, clearable: boolean): boolean {
  return TODO_EDIT_ITEM_FIELDS.every(field => edit[field] === undefined || (clearable && field !== "state" && edit[field] === null) || TODO_ITEM_SHAPES[field](edit[field], edit));
}

function isTodoMarkPart(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const part = value as Record<string, unknown>;
  return hasOnlyKeys(part, ["field", "before", "after"]) && TODO_CHANGE_FIELDS.includes(part.field as string)
    && (part.before === null || typeof part.before === "string") && (part.after === null || typeof part.after === "string");
}

function isTodoGuessView(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const guess = value as Record<string, unknown>;
  return hasOnlyKeys(guess, ["due", "priority"]) && (guess.due === undefined || isTodoGuessReason(guess.due)) && (guess.priority === undefined || isTodoGuessReason(guess.priority));
}

function isTodoTemplateView(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return hasOnlyKeys(entry, ["id", "name", "title", "size"]) && isTodoId(entry.id) && typeof entry.name === "string" && typeof entry.title === "string" && isRevision(entry.size);
}

const isOptionalText = (value: unknown, max: number) => value === undefined || value === null || (typeof value === "string" && value.length <= max);

function isTodoTabItem(value: unknown): value is TodoTabItem {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return hasOnlyKeys(entry, ["tabId", "itemId", "start", "decisions", "splits"]) && typeof entry.tabId === "string" && entry.tabId.length > 0 && entry.tabId.length <= TAB_ID_MAX && isTodoId(entry.itemId)
    && (entry.start === undefined || isTodoStartView(entry.start)) && (entry.decisions === undefined || isTodoMemoText(entry.decisions))
    && (entry.splits === undefined || (Array.isArray(entry.splits) && entry.splits.every(split => typeof split === "object" && split !== null
      && hasOnlyKeys(split as Record<string, unknown>, ["itemId", "at"]) && isTodoId((split as Record<string, unknown>).itemId) && isTodoTime((split as Record<string, unknown>).at))));
}

function isTodoStartView(value: unknown): value is TodoStartView {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const start = value as Record<string, unknown>;
  return hasOnlyKeys(start, ["at", "kind", "brief", "current", "next", "stale"]) && isTodoTime(start.at) && (TODO_START_KINDS as readonly unknown[]).includes(start.kind)
    && isTodoBriefText(start.brief) && (start.current === undefined || isTodoMemoText(start.current)) && (start.next === undefined || isTodoMemoText(start.next))
    && (start.stale === undefined || start.stale === true);
}

function isTodoSessionLinkView(value: unknown): value is TodoSessionLinkView {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const link = value as Record<string, unknown>;
  if (!isTodoSessionId(link.sessionId)) return false;
  return "deleted" in link ? hasOnlyKeys(link, ["sessionId", "deleted"]) && typeof link.deleted === "string" : hasOnlyKeys(link, ["sessionId", "itemId"]) && isTodoId(link.itemId);
}

function isTodoAskSourceRef(value: unknown): value is TodoAskSourceRef {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return hasOnlyKeys(entry, ["itemId", "sessionId", "key", "where"]) && isTodoId(entry.itemId) && isTodoSessionId(entry.sessionId)
    && (entry.key === null || (typeof entry.key === "string" && entry.key.length > 0 && entry.key.length <= 100))
    && (TODO_ASK_WHERE as readonly unknown[]).includes(entry.where);
}

function isTodoAskSourceMessage(value: unknown): value is TodoAskSourceMessage {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const m = value as Record<string, unknown>;
  return hasOnlyKeys(m, ["uuid", "role", "text", "timestamp", "remote"]) && (m.role === "user" || m.role === "assistant") && isConversationHistoryMessage(m, TODO_ASK_SOURCE_TEXT_MAX);
}
const isRevision = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isTodoTitle = (value: unknown) => typeof value === "string" && value.trim().length > 0 && value.length <= TODO_TITLE_MAX;
const isTodoSectionOrder = (value: unknown) => Array.isArray(value) && value.length === TODO_DETAIL_SECTIONS.length
  && TODO_DETAIL_SECTIONS.every(section => value.includes(section));

const isTodoImageMediaType = (value: unknown): value is TodoImageMediaType => typeof value === "string" && value in TODO_IMAGE_EXTENSIONS;

function isTodoDocView(value: unknown): value is TodoDocView {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const doc = value as Record<string, unknown>;
  return hasOnlyKeys(doc, ["id", "kind", "target", "label", "at"]) && isTodoDocFields(doc);
}

function isTodoEdit(value: unknown): value is TodoEdit {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const edit = value as Record<string, unknown>;
  switch (edit.kind) {
    case "add":
      return hasOnlyKeys(edit, ["kind", "parentId", "title", "group", "due", "start", "priority", "state", "userMemo", "position", "templateId", "waiting", "repeat", "estimate", "tags"])
        && isTodoEditFields(edit, false)
        && (edit.parentId === null || isTodoId(edit.parentId)) && isTodoTitle(edit.title)
        && (edit.templateId === undefined || isTodoId(edit.templateId))
        && (edit.group === undefined || isTodoGroupName(edit.group))
        && (edit.userMemo === undefined || (typeof edit.userMemo === "string" && edit.userMemo.length <= TODO_USER_MEMO_MAX))
        && (edit.position === undefined || isRevision(edit.position));
    case "update":
      return hasOnlyKeys(edit, ["kind", "id", "title", "group", "due", "start", "priority", "userMemo", "state", "waiting", "repeat", "estimate", "tags"]) && isTodoId(edit.id)
        && Object.keys(edit).length > 2
        && isTodoEditFields(edit, true)
        && (edit.title === undefined || isTodoTitle(edit.title))
        && (edit.group === undefined || edit.group === null || isTodoGroupName(edit.group))
        && (edit.userMemo === undefined || (typeof edit.userMemo === "string" && edit.userMemo.length <= TODO_USER_MEMO_MAX));
    case "setState":
      return hasOnlyKeys(edit, ["kind", "id", "state"]) && isTodoId(edit.id) && TODO_ITEM_SHAPES.state(edit.state);
    case "move":
      return hasOnlyKeys(edit, ["kind", "id", "parentId", "position", "before"]) && isTodoId(edit.id) && (edit.parentId === null || isTodoId(edit.parentId))
        && (edit.position === undefined || isRevision(edit.position)) && (edit.before === undefined || edit.before === null || isTodoId(edit.before))
        && !(edit.position !== undefined && edit.before !== undefined);
    case "batch":
      return hasOnlyKeys(edit, ["kind", "steps"]) && Array.isArray(edit.steps) && edit.steps.length > 0 && edit.steps.length <= TODO_BATCH_MAX
        && edit.steps.every(entry => typeof entry === "object" && entry !== null && TODO_BATCH_KINDS.includes((entry as { kind?: unknown }).kind) && isTodoEdit(entry));
    case "delete":
    case "restore":
      return hasOnlyKeys(edit, ["kind", "id"]) && isTodoId(edit.id);
    case "undo":
      return hasOnlyKeys(edit, ["kind", "revision", "generation"]) && isRevision(edit.revision) && (edit.revision as number) > 0 && (edit.generation === undefined || isTodoGenerationId(edit.generation));
    case "revertClaude":
      if (edit.generation !== undefined && !isTodoGenerationId(edit.generation)) return false;
      return (hasOnlyKeys(edit, ["kind", "changeId", "generation"]) && isTodoId(edit.changeId))
        || (hasOnlyKeys(edit, ["kind", "changeIds", "generation"]) && Array.isArray(edit.changeIds) && edit.changeIds.length > 0 && edit.changeIds.length <= TODO_CHANGES_REQUEST_MAX
          && edit.changeIds.every(isTodoId) && new Set(edit.changeIds).size === edit.changeIds.length)
        || (hasOnlyKeys(edit, ["kind", "revisions", "generation"]) && Array.isArray(edit.revisions) && edit.revisions.length > 0 && edit.revisions.length <= TODO_CHANGES_REQUEST_MAX
          && edit.revisions.every(revision => isRevision(revision) && (revision as number) > 0) && new Set(edit.revisions).size === edit.revisions.length);
    case "addLink":
      return hasOnlyKeys(edit, ["kind", "id", "target", "label"]) && isTodoId(edit.id)
        && isTodoLinkTarget(edit.target) && (edit.label === undefined || isTodoDocLabel(edit.label));
    case "addImage":
      return hasOnlyKeys(edit, ["kind", "id", "mediaType", "data", "label"]) && isTodoId(edit.id) && isTodoImageMediaType(edit.mediaType)
        && typeof edit.data === "string" && edit.data.length > 0 && edit.data.length <= TODO_IMAGE_MAX_BASE64_LEN
        && (edit.label === undefined || isTodoDocLabel(edit.label));
    case "removeDoc":
      return hasOnlyKeys(edit, ["kind", "id", "docId"]) && isTodoId(edit.id) && isTodoId(edit.docId);
    case "groupCreate":
    case "groupDelete":
      return hasOnlyKeys(edit, ["kind", "name"]) && isTodoGroupName(edit.name);
    case "groupRename":
      return hasOnlyKeys(edit, ["kind", "name", "to"]) && isTodoGroupName(edit.name) && isTodoGroupName(edit.to);
    case "groupColor":
      return hasOnlyKeys(edit, ["kind", "name", "color"]) && isTodoGroupName(edit.name)
        && typeof edit.color === "number" && Number.isSafeInteger(edit.color) && edit.color >= 1 && edit.color <= TODO_GROUP_COLOR_COUNT;
    case "groupMove":
      return hasOnlyKeys(edit, ["kind", "name", "direction"]) && isTodoGroupName(edit.name) && (edit.direction === 1 || edit.direction === -1);
    case "groupFolderRemove":
    case "groupFolderAdd":
      return hasOnlyKeys(edit, ["kind", "name", "path"]) && isTodoGroupName(edit.name) && isTodoFolderPath(edit.path);
    case "groupAliasRemove":
      return hasOnlyKeys(edit, ["kind", "name", "words"]) && isTodoGroupName(edit.name) && isTodoGroupName(edit.words);
    case "templateSave":
      return hasOnlyKeys(edit, ["kind", "id", "name"]) && isTodoId(edit.id)
        && typeof edit.name === "string" && edit.name.trim().length > 0 && edit.name.length <= TODO_TEMPLATE_NAME_MAX;
    case "docLabel":
      return hasOnlyKeys(edit, ["kind", "id", "docId", "label"]) && isTodoId(edit.id) && isTodoId(edit.docId) && isTodoDocLabel(edit.label);
    case "acknowledge":
      return hasOnlyKeys(edit, ["kind", "changeIds"]) && Array.isArray(edit.changeIds) && edit.changeIds.length > 0
        && edit.changeIds.length <= TODO_CHANGE_LOG_LIMIT && edit.changeIds.every(isTodoId);
  }
  return false;
}

function isTodoChangeView(value: unknown): value is TodoChangeView {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const change = value as Record<string, unknown>;
  return hasOnlyKeys(change, ["id", "generation", "at", "author", "itemId", "itemTitle", "field", "before", "after", "cascade", "revert", "acknowledged", "basis", "by", "from", "to"])
    && (change.generation === undefined || isTodoGenerationId(change.generation))
    && (change.from === undefined || isTodoChangePlace(change.from)) && (change.to === undefined || isTodoChangePlace(change.to))
    && isTodoChangeRecord(change) && typeof change.itemTitle === "string"
    && (change.before === null || typeof change.before === "string") && (change.after === null || typeof change.after === "string")
    && (change.revert === undefined || change.revert === "ok" || (TODO_REVERT_BLOCKS as readonly unknown[]).includes(change.revert));
}

function isTodoMemoEntryView(section: string, entry: unknown): boolean {
  return (WORK_MEMO_SECTIONS as readonly string[]).includes(section) && isTodoMemoEntry(entry) && hasOnlyKeys(entry as Record<string, unknown>, ["text", "at"]);
}

function isTodoDetailItem(value: unknown): value is TodoDetailItem {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  const memo = item.workMemo;
  return hasOnlyKeys(item, ["id", "parentId", "title", "state", "completion", "group", "due", "start", "priority", "userMemo", "workMemo", "docs", "createdAt", "updatedAt", "changes", "memoStaleSince",
    "waiting", "repeat", "estimate", "tags", "by", "guesses", "startedAt", "doneAt", "conversations", "briefs", "totals", "source", "decisionLog"])
    && (item.source === undefined || (typeof item.source === "object" && item.source !== null && hasOnlyKeys(item.source as Record<string, unknown>, ["sessionId", "title"])
      && isTodoSessionId((item.source as Record<string, unknown>).sessionId) && isOptionalText((item.source as Record<string, unknown>).title, RENAME_TITLE_MAX)))
    && Array.isArray(item.docs) && item.docs.every(isTodoDocView)
    && TODO_DETAIL_ITEM_FIELDS.every(field => todoItemFieldValid(item, field))
    && (item.guesses === undefined || isTodoGuessView(item.guesses))
    && Array.isArray(item.conversations) && item.conversations.every(entry => typeof entry === "object" && entry !== null
      && hasOnlyKeys(entry as Record<string, unknown>, ["at", "handoffs"]) && isTodoTime((entry as Record<string, unknown>).at) && isRevision((entry as Record<string, unknown>).handoffs))
    && Array.isArray(item.briefs) && item.briefs.every(entry => typeof entry === "object" && entry !== null
      && hasOnlyKeys(entry as Record<string, unknown>, ["at", "text"]) && isTodoTime((entry as Record<string, unknown>).at) && isTodoBriefText((entry as Record<string, unknown>).text))
    && (item.totals === undefined || isTodoTotalsView(item.totals))
    && (item.memoStaleSince === undefined || isTodoTime(item.memoStaleSince))
    && typeof memo === "object" && memo !== null && !Array.isArray(memo)
    && Object.entries(memo).every(([section, entry]) => isTodoMemoEntryView(section, entry))
    && isTodoTime(item.createdAt) && isTodoTime(item.updatedAt)
    && Array.isArray(item.changes) && item.changes.every(isTodoChangeView);
}

function isTodoWorkView(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const work = value as Record<string, unknown>;
  return hasOnlyKeys(work, ["ms", "withChildrenMs"]) && isRevision(work.ms) && (work.withChildrenMs === undefined || isRevision(work.withChildrenMs));
}

function isTodoTotalsView(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const totals = value as Record<string, unknown>;
  return hasOnlyKeys(totals, ["kids", "done", "firstStartedAt", "lastDoneAt"]) && isRevision(totals.kids) && isRevision(totals.done)
    && (totals.firstStartedAt === undefined || isTodoTime(totals.firstStartedAt)) && (totals.lastDoneAt === undefined || isTodoTime(totals.lastDoneAt));
}

function isTodoDeletedView(value: unknown): value is TodoDeletedView {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return hasOnlyKeys(item, ["id", "title", "group", "deletedAt", "expiresAt", "descendants"]) && TODO_DELETED_ITEM_FIELDS.every(field => todoItemFieldValid(item, field))
    && item.deletedAt !== undefined && isTodoTime(item.expiresAt) && isRevision(item.descendants);
}

function isResumePreviewMessage(value: unknown): value is ResumePreviewMessage {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const message = value as Record<string, unknown>;
  return (
    typeof message.uuid === "string" &&
    (message.role === "user" || message.role === "assistant") &&
    typeof message.text === "string" &&
    (message.imageRefs === undefined || isImageRefInfoArray(message.imageRefs)) &&
    (message.model === undefined || (typeof message.model === "string" && message.model.length > 0)) &&
    hasOnlyKeys(message, ["uuid", "role", "text", "imageRefs", "model"])
  );
}

function isResumeHydrationSnapshotState(value: unknown): value is ResumeHydrationSnapshotState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const state = value as Record<string, unknown>;
  return (
    (state.phase === "loading" || state.phase === "complete" || state.phase === "failed") &&
    (state.previewMessages === undefined || Array.isArray(state.previewMessages) && state.previewMessages.length <= RESUME_PREVIEW_MESSAGE_MAX && state.previewMessages.every(isResumePreviewMessage)) &&
    (state.failureReason === undefined || state.phase === "failed" && typeof state.failureReason === "string") &&
    hasOnlyKeys(state, ["phase", "previewMessages", "failureReason"])
  );
}

function isResumeHydrationStateMessage(value: Record<string, unknown>): boolean {
  if (
    !hasOnlyKeys(value, [
      "type",
      "tabId",
      "phase",
      "reason",
      "displayEvent",
      "sendDisposition",
      "previewMessages",
    ])
  ) {
    return false;
  }
  if (typeof value.tabId !== "string") return false;
  const hasPhase = value.phase !== undefined;
  const hasDisplayEvent = value.displayEvent !== undefined;
  const hasSendDisposition = value.sendDisposition !== undefined;
  if (!hasPhase && !hasDisplayEvent && !hasSendDisposition) return false;
  if (
    hasPhase &&
    value.phase !== "loading" &&
    value.phase !== "complete" &&
    value.phase !== "failed"
  ) {
    return false;
  }
  if (value.reason !== undefined && (value.phase !== "failed" || typeof value.reason !== "string")) {
    return false;
  }
  if (value.previewMessages !== undefined) {
    if (value.phase !== "loading" && value.phase !== "complete") return false;
    if (
      !Array.isArray(value.previewMessages) ||
      value.previewMessages.length > RESUME_PREVIEW_MESSAGE_MAX ||
      !value.previewMessages.every(isResumePreviewMessage)
    ) {
      return false;
    }
  }
  if (hasDisplayEvent && !isResumeDisplayEvent(value.displayEvent)) return false;
  if (hasSendDisposition && !isResumeSendDisposition(value.sendDisposition)) return false;
  return true;
}

function isHeadOmitted(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  const h = v as { count?: unknown; hasConvEvent?: unknown };
  return (
    typeof h.count === "number" &&
    Number.isInteger(h.count) &&
    h.count > 0 &&
    typeof h.hasConvEvent === "boolean"
  );
}

function isBackgroundActivitySnapshot(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const a = v as Record<string, unknown>;
  return (
    isBackgroundActivityList(a.tasks, isBackgroundTaskSnapshot) &&
    isBackgroundActivityList(a.finishedTaskIds, id => typeof id === "string") &&
    isBackgroundActivityList(a.lifecycleSeenIds, id => typeof id === "string") &&
    isBackgroundActivityList(a.delegations, isBackgroundDelegationSnapshot) &&
    hasOnlyKeys(a, ["tasks", "finishedTaskIds", "lifecycleSeenIds", "delegations"])
  );
}

function isTabSnapshotShape(x: unknown): x is TabSnapshot {
  if (typeof x !== "object" || x === null) return false;
  const t = x as Record<string, unknown>;
  return (
    typeof t.tabId === "string" &&
    typeof t.title === "string" &&
    (t.deferred === undefined || t.deferred === true) &&
    isConversationSnapshot(t.state)
  );
}

export interface HandoffContextMeasurement {
  totalTokens: number;
  measuredAt: string;
}

export interface HandoffContextUsage {
  before: HandoffContextMeasurement | null;
  after?: HandoffContextMeasurement | null | "pending";
}

const ISO_8601_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export function isIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && ISO_8601_RE.test(value) && Number.isFinite(Date.parse(value));
}

export function isHandoffContextMeasurement(value: unknown): value is HandoffContextMeasurement {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return typeof item.totalTokens === "number" && Number.isFinite(item.totalTokens) && item.totalTokens >= 0 &&
    isIsoTimestamp(item.measuredAt);
}

export function isHandoffContextUsage(value: unknown): value is HandoffContextUsage {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const context = value as Record<string, unknown>;
  return (
    (context.before === null || isHandoffContextMeasurement(context.before)) &&
    (context.after === undefined || context.after === null || context.after === "pending" ||
    isHandoffContextMeasurement(context.after)) &&
    Object.prototype.hasOwnProperty.call(context, "before")
  );
}

function isHandoffCompactStats(value: unknown): value is HandoffCompactStats | undefined {
  if (value === undefined) return true;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const compact = value as Record<string, unknown>;
  const tokens = (n: unknown): boolean => n === undefined || (typeof n === "number" && Number.isFinite(n) && n >= 0);
  return tokens(compact.preTokens) && tokens(compact.postTokens) &&
    (compact.retainedResponseCount === undefined ||
      (typeof compact.retainedResponseCount === "number" && Number.isSafeInteger(compact.retainedResponseCount) &&
        compact.retainedResponseCount >= 2));
}

function isUnreadableLineCount(v: unknown): boolean {
  return v === undefined || (typeof v === "number" && Number.isSafeInteger(v) && v > 0);
}

function isHandoffSource(v: unknown): boolean {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const h = v as Record<string, unknown>;
  return typeof h.sessionId === "string" && SESSION_ID_RE.test(h.sessionId) &&
    (h.title === undefined || typeof h.title === "string") &&
    (h.detailRunId === undefined || typeof h.detailRunId === "string") &&
    (h.utteranceCount === undefined ||
      (typeof h.utteranceCount === "number" && Number.isSafeInteger(h.utteranceCount) && h.utteranceCount >= 0)) &&
    isUnreadableLineCount(h.unreadableLineCount) &&
    (h.contextUsage === undefined || isHandoffContextUsage(h.contextUsage)) &&
    isHandoffCompactStats(h.compact);
}

function isSessionScanDegradation(v: unknown): boolean {
  if (v === undefined) return true;
  if (typeof v !== "object" || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.rootFailed === "boolean" &&
    typeof d.unreadableProjects === "number" &&
    typeof d.statFailed === "number" &&
    typeof d.resolveFailed === "number" &&
    typeof d.unresolvedCandidates === "number"
  );
}

export function isHostToWebview(v: unknown): v is HostToWebview {
  if (typeof v !== "object" || v === null) return false;
  const t = (v as { type?: unknown }).type as HostToWebview["type"];
  const tabId = (v as { tabId?: unknown }).tabId;

  if (t === "orchestrationView") {
    return typeof tabId === "string" && hasOnlyKeys(v as Record<string, unknown>, ["type", "tabId", "state"])
      && isOrchestrationView((v as { state?: unknown }).state);
  }

  if (t === "init") {
    const tabs = (v as { tabs?: unknown }).tabs;
    const extensions = (v as { systemAppExtensions?: unknown }).systemAppExtensions;
    return (
      typeof (v as { protocolVersion?: unknown }).protocolVersion === "number" &&
      ((v as { hostWindows?: unknown }).hostWindows === undefined ||
        typeof (v as { hostWindows?: unknown }).hostWindows === "boolean") &&
      (extensions === undefined || (Array.isArray(extensions) &&
        extensions.every((item) => typeof item === "string" && normalizeSystemAppExtension(item) === item))) &&
      Array.isArray(tabs) &&
      (tabs as unknown[]).every(isTabSnapshotShape) &&
      ((v as { activeTabId?: unknown }).activeTabId === undefined || typeof (v as { activeTabId?: unknown }).activeTabId === "string") &&
      ((v as { askMarks?: unknown }).askMarks === undefined || isAskMarks((v as { askMarks?: unknown }).askMarks))
    );
  }
  if (t === "askMarksChanged") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "marks", "origin"]) && isAskMarks(m.marks) && isAskMarksOrigin(m.origin);
  }
  if (t === "events") {
    const events = (v as { events?: unknown }).events;
    return (
      typeof tabId === "string" &&
      Array.isArray(events) &&
      (events as unknown[]).every(isPlausibleNormalizedEvent)
    );
  }
  if (t === "resumeHydrationState") {
    return isResumeHydrationStateMessage(v as Record<string, unknown>);
  }
  if (t === "tabCreated") {
    return (
      isTabSnapshotShape((v as { tab?: unknown }).tab) &&
      typeof (v as { activate?: unknown }).activate === "boolean" &&
      [undefined, true].includes((v as { replacement?: unknown }).replacement as true | undefined)
    );
  }
  if (t === "tabOrder") return hasOnlyKeys(v as Record<string, unknown>, ["type", "order"]) && isTabOrder((v as { order?: unknown }).order);
  if (t === "tabClosed" || t === "activateTab") return typeof tabId === "string";
  if (t === "pasteText") {
    return hasOnlyKeys(v as Record<string, unknown>, ["type", "text"])
      && typeof (v as { text?: unknown }).text === "string";
  }
  if (t === "tabCleared") {
    const replaced = (v as { replaced?: unknown }).replaced;
    return (replaced === undefined || replaced === true) && isTabSnapshotShape((v as { tab?: unknown }).tab);
  }
  if (t === "tabRestored") return isTabSnapshotShape((v as { tab?: unknown }).tab);
  if (t === "tabRenamed") {
    return typeof tabId === "string" && typeof (v as { title?: unknown }).title === "string";
  }
  if (t === "handoffStatus") {
    const m = v as Record<string, unknown>;
    const s = m.state;
    const source = m.source as { sessionId?: unknown; title?: unknown } | undefined;
    const fork = m.fork as { sessionId?: unknown; tabId?: unknown; title?: unknown } | undefined;
    const progress = m.progress as { heartbeats?: unknown; elapsedMs?: unknown; since?: unknown } | undefined;
    return (
      typeof tabId === "string" &&
      typeof m.runId === "string" &&
      (s === "running" || s === "failed" || s === "done") &&
      (m.phase === undefined || typeof m.phase === "string") &&
      (progress === undefined ||
        isHandoffStatusProgress(progress)) &&
      (m.reason === undefined || typeof m.reason === "string") &&
      (m.detail === undefined || typeof m.detail === "string") &&
      isHandoffStatusSource(source) &&
      (fork === undefined ||
        isHandoffStatusFork(fork)) &&
      isHandoffCompactStats(m.compact) &&
      (m.contextUsage === undefined || isHandoffContextUsage(m.contextUsage)) &&
      (m.utteranceCount === undefined || typeof m.utteranceCount === "number") &&
      isUnreadableLineCount(m.unreadableLineCount) &&
      (m.auto === undefined || isHandoffAutoStart(m.auto))
    );
  }
  if (t === "handoffSendLock" || t === "transcriptWriteLock") {
    return hasOnlyKeys(v as Record<string, unknown>, ["type", "tabId", "locked"]) &&
      typeof tabId === "string" && typeof (v as { locked?: unknown }).locked === "boolean";
  }
  if (t === "handoffDetail") {
    const m = v as Record<string, unknown>;
    const utterances = m.utterances;
    return (
      typeof tabId === "string" &&
      typeof m.runId === "string" &&
      typeof m.part === "number" &&
      Number.isInteger(m.part) &&
      m.part >= 0 &&
      typeof m.total === "number" &&
      Number.isInteger(m.total) &&
      m.total >= 0 &&
      (m.summary === undefined || typeof m.summary === "string") &&
      Array.isArray(utterances) &&
      utterances.every(isHandoffUtterance)
    );
  }
  if (t === "modeChanged") {
    return typeof tabId === "string" && isPermissionModeId((v as { mode?: unknown }).mode);
  }
  if (t === "commands") {
    const commands = (v as { commands?: unknown }).commands;
    return (
      typeof tabId === "string" &&
      Array.isArray(commands) &&
      (commands as unknown[]).every(
        isSlashCommandInfo
      )
    );
  }
  if (t === "models") {
    const models = (v as { models?: unknown }).models;
    return (
      typeof tabId === "string" &&
      Array.isArray(models) &&
      (models as unknown[]).every(
        isModelInfo
      )
    );
  }
  if (t === "modelChanged") {
    const applied = (v as { applied?: unknown }).applied;
    if (applied !== undefined && typeof applied !== "boolean") return false;
    const model = (v as { model?: unknown }).model;
    const notice = (v as { notice?: unknown }).notice;
    return typeof tabId === "string" && (model === null || typeof model === "string") &&
      (notice === undefined || typeof notice === "string");
  }
  if (t === "effortChanged") {
    const effort = (v as { effort?: unknown }).effort;
    const notice = (v as { notice?: unknown }).notice;
    return typeof tabId === "string" && (effort === null || typeof effort === "string") &&
      (notice === undefined || typeof notice === "string");
  }
  if (t === "configuredEffortChanged") {
    const effort = (v as { effort?: unknown }).effort;
    const model = (v as { model?: unknown }).model;
    if (model !== undefined && model !== null && typeof model !== "string") return false;
    const defaultEffort = (v as { defaultEffort?: unknown }).defaultEffort;
    if (defaultEffort !== undefined && defaultEffort !== null &&
      !isOrchestrationEffort(defaultEffort)) return false;
    const appliedModel = (v as { appliedModel?: unknown }).appliedModel;
    if (appliedModel !== undefined && appliedModel !== null && typeof appliedModel !== "string") return false;
    const appliedEffort = (v as { appliedEffort?: unknown }).appliedEffort;
    if (appliedEffort !== undefined && appliedEffort !== null &&
      !isOrchestrationEffort(appliedEffort)) return false;
    return typeof tabId === "string" && (effort === null ||
      isOrchestrationEffort(effort));
  }
  if (t === "files") {
    const rows = (v as { rows?: unknown }).rows;
    return (
      typeof (v as { reqId?: unknown }).reqId === "number" &&
      Array.isArray(rows) &&
      (rows as unknown[]).every(isFileSuggestRow)
    );
  }
  if (t === "copyFilePathResult") {
    const message = v as Record<string, unknown>;
    return hasOnlyKeys(message, ["type", "reqId", "ok"]) &&
      Number.isSafeInteger(message.reqId) &&
      typeof message.ok === "boolean";
  }
  if (t === "pickedFiles") {
    const paths = (v as { paths?: unknown }).paths;
    return (
      hasOnlyKeys(v as Record<string, unknown>, ["type", "reqId", "paths"]) &&
      typeof (v as { reqId?: unknown }).reqId === "number" &&
      Array.isArray(paths) &&
      paths.length <= PICKED_FILE_MAX_COUNT &&
      (paths as unknown[]).every((p) => typeof p === "string" && p.length > 0)
    );
  }
  if (t === "attachmentAdded") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "tabId", "item"]) && typeof tabId === "string" && isPendingAttachmentInfo(m.item);
  }
  if (t === "attachmentRemoved") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "tabId", "attachmentId"]) && typeof tabId === "string"
      && typeof m.attachmentId === "string" && ATTACHMENT_ID_RE.test(m.attachmentId);
  }
  if (t === "attachments") {
    const items = (v as { items?: unknown }).items;
    return (
      typeof tabId === "string" &&
      Array.isArray(items) &&
      items.length <= IMAGE_MAX_COUNT &&
      (items as unknown[]).every(
        isPendingAttachmentInfo
      )
    );
  }
  if (t === "sessionRenamed") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "sessionId", "title", "requestId"]) && typeof m.sessionId === "string" && typeof m.title === "string" &&
      (m.requestId === undefined || isRenameRequestId(m.requestId));
  }
  if (t === "sessionHiddenChanged") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "sessionId", "hidden"]) && typeof m.sessionId === "string" && typeof m.hidden === "boolean";
  }
  if (t === "sessionListChanged") return hasOnlyKeys(v as Record<string, unknown>, ["type"]);
  if (t === "sessionListActionFailed") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "sessionId", "action", "reason", "requestId"]) && typeof m.sessionId === "string" &&
      (SESSION_LIST_ACTIONS as readonly unknown[]).includes(m.action) && typeof m.reason === "string" &&
      (m.requestId === undefined || isRenameRequestId(m.requestId));
  }
  if (t === "sessions") {
    const page = v as { source?: unknown; showHidden?: unknown; nextCursor?: unknown; append?: unknown };
    if (page.source !== undefined && page.source !== "laisora" && page.source !== "claude") return false;
    if (page.showHidden !== undefined && typeof page.showHidden !== "boolean") return false;
    if (page.nextCursor !== undefined && (typeof page.nextCursor !== "string" || !/^\d+:\d+$/.test(page.nextCursor))) return false;
    if (page.append !== undefined && typeof page.append !== "boolean") return false;
    const sessions = (v as { sessions?: unknown }).sessions;
    const requestId = (v as { requestId?: unknown }).requestId;
    return (
      typeof requestId === "number" &&
      Number.isInteger(requestId) &&
      requestId >= 0 &&
      typeof (v as { complete?: unknown }).complete === "boolean" &&
      isSessionScanDegradation((v as { degraded?: unknown }).degraded) &&
      Array.isArray(sessions) &&
      (sessions as unknown[]).every(
        isSessionListItem
      )
    );
  }
  if (t === "editorContext") {
    return (
      typeof (v as { path?: unknown }).path === "string" &&
      typeof (v as { startLine?: unknown }).startLine === "number" &&
      typeof (v as { endLine?: unknown }).endLine === "number"
    );
  }
  if (t === "workModel") {
    return typeof tabId === "string" && isWorkModelPayload((v as { model?: unknown }).model);
  }
  if (t === "semanticModel") {
    return typeof tabId === "string" && isSemanticModelPayload((v as { model?: unknown }).model);
  }
  if (t === "userSettings") {
    const appearance = (v as { appearance?: unknown }).appearance;
    const displayName = (v as { displayName?: unknown }).displayName;
    return (appearance === undefined || isAccentSettings(appearance))
      && (displayName === undefined || isDisplayName(displayName))
      && (COMPOSER_SEND_KEYS as readonly string[]).includes((v as { composerSendKey?: unknown }).composerSendKey as string)
      && [undefined, true, false].includes((v as { askQualityCheck?: unknown }).askQualityCheck as boolean | undefined)
      && typeof (v as { editSummaryEnabled?: unknown }).editSummaryEnabled === "boolean"
      && [undefined, true, false].includes((v as { remoteControlCard?: unknown }).remoteControlCard as boolean | undefined)
      && [undefined, true, false].includes((v as { waitNotify?: unknown }).waitNotify as boolean | undefined)
      && [undefined, true, false].includes((v as { improvementMenu?: unknown }).improvementMenu as boolean | undefined)
      && [undefined, true, false].includes((v as { workStage?: unknown }).workStage as boolean | undefined)
      && ((v as { workStageCast?: unknown }).workStageCast === undefined || isWorkStageCast((v as { workStageCast?: unknown }).workStageCast))
      && ((v as { welcome?: unknown }).welcome === undefined || isWelcomeState((v as { welcome?: unknown }).welcome));
  }
  if (t === "remoteControlState") {
    const m = v as Record<string, unknown>;
    return typeof tabId === "string" && isRemoteControlView(m.state) && hasOnlyKeys(m, ["type", "tabId", "state"]);
  }
  if (t === "todoSnapshot") {
    const m = v as Record<string, unknown>;
    if (typeof m.seq !== "number" || !Number.isSafeInteger(m.seq) || m.seq < 0) return false;
    if (m.enabled === false) return hasOnlyKeys(m, ["type", "seq", "enabled"]);
    if (m.enabled !== true) return false;
    if (m.unreadable !== undefined) return m.unreadable === true && hasOnlyKeys(m, ["type", "seq", "enabled", "unreadable"]);
    return hasOnlyKeys(m, ["type", "seq", "enabled", "revision", "items", "groups", "templates", "tabItems", "askSources", "askDismissals", "askClosedInTodo", "askTicked", "deletedTabs", "sessions", "claudeRecent"])
      && Array.isArray(m.claudeRecent) && m.claudeRecent.length <= TODO_ACKNOWLEDGE_MAX && m.claudeRecent.every(isTodoTime)
      && Array.isArray(m.deletedTabs) && m.deletedTabs.every(id => typeof id === "string" && id.length > 0)
      && Array.isArray(m.sessions) && m.sessions.every(isTodoSessionLinkView)
      && typeof m.revision === "number" && Number.isSafeInteger(m.revision) && m.revision >= 0
      && Array.isArray(m.items) && m.items.every(isTodoListItem)
      && Array.isArray(m.groups) && m.groups.every(isTodoGroupColor)
      && Array.isArray(m.templates) && m.templates.every(isTodoTemplateView)
      && Array.isArray(m.tabItems) && m.tabItems.every(isTodoTabItem)
      && Array.isArray(m.askSources) && m.askSources.every(isTodoAskSourceRef)
      && Array.isArray(m.askDismissals) && m.askDismissals.every(isTodoAskIdentity)
      && Array.isArray(m.askClosedInTodo) && m.askClosedInTodo.every(isTodoAskIdentity)
      && Array.isArray(m.askTicked) && m.askTicked.every(isTodoAskIdentity);
  }
  if (t === "todoChanges") {
    const m = v as Record<string, unknown>;
    if (m.unreadable !== undefined) return m.unreadable === true && hasOnlyKeys(m, ["type", "requestId", "unreadable"]) && isRevision(m.requestId);
    return hasOnlyKeys(m, ["type", "requestId", "revision", "generations", "changes", "turns", "more"]) && isRevision(m.requestId) && isRevision(m.revision)
      && (m.generations === undefined || isTodoGenerationChain(m.generations))
      && Array.isArray(m.changes) && m.changes.length <= TODO_CHANGES_REQUEST_MAX && m.changes.every(isTodoChangeView)
      && (m.turns === undefined || (Array.isArray(m.turns) && m.turns.length <= TODO_CHANGES_REQUEST_MAX && m.turns.every(isTodoTurnRevert)))
      && (m.more === undefined || m.more === true);
  }
  if (t === "todoToggleDrawer") return hasOnlyKeys(v as Record<string, unknown>, ["type"]);
  if (t === "todoAskSource") {
    const m = v as Record<string, unknown>;
    if (!isTodoSessionId(m.sessionId) || !isRevision(m.requestId)) return false;
    if (m.key === null) return hasOnlyKeys(m, ["type", "sessionId", "requestId", "key"]);
    return hasOnlyKeys(m, ["type", "sessionId", "requestId", "key", "endedAt", "messages"]) && typeof m.key === "string" && m.key.length > 0 && m.key.length <= 100
      && isTodoTime(m.endedAt) && Array.isArray(m.messages) && m.messages.length <= TODO_ASK_SOURCE_MESSAGES_MAX && m.messages.every(isTodoAskSourceMessage);
  }
  if (t === "todoEditResult") {
    const m = v as Record<string, unknown>;
    if (!isTodoId(m.requestId)) return false;
    if (m.ok === true) return hasOnlyKeys(m, ["type", "requestId", "ok", "revision", "generation", "changed", "skipped"]) && isRevision(m.revision) && (m.generation === undefined || isTodoGenerationId(m.generation))
      && typeof m.changed === "boolean" && isRevision(m.skipped);
    return m.ok === false && hasOnlyKeys(m, ["type", "requestId", "ok", "error"]) && (TODO_EDIT_ERRORS as readonly unknown[]).includes(m.error);
  }
  if (t === "todoDetail") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "id", "revision", "item", "sectionOrder"]) && isTodoId(m.id) && isRevision(m.revision)
      && isTodoSectionOrder(m.sectionOrder) && (m.item === null || (isTodoDetailItem(m.item) && (m.item as TodoDetailItem).id === m.id));
  }
  if (t === "todoWork") {
    const m = v as Record<string, unknown>;
    return hasOnlyKeys(m, ["type", "id", "revision", "work"]) && isTodoId(m.id) && isRevision(m.revision) && (m.work === undefined || isTodoWorkView(m.work));
  }
  if (t === "todoImage") {
    const m = v as Record<string, unknown>;
    if (!isTodoImageName(m.name)) return false;
    if (m.missing !== undefined) return m.missing === true && hasOnlyKeys(m, ["type", "name", "missing"]);
    return hasOnlyKeys(m, ["type", "name", "mediaType", "data"]) && isTodoImageMediaType(m.mediaType)
      && typeof m.data === "string" && m.data.length > 0 && m.data.length <= TODO_IMAGE_MAX_BASE64_LEN;
  }
  if (t === "todoLog") {
    const m = v as Record<string, unknown>;
    if (!isRevision(m.revision)) return false;
    if (m.view === "claude") return hasOnlyKeys(m, ["type", "view", "revision", "changes", "batches"]) && Array.isArray(m.changes) && m.changes.every(isTodoChangeView)
      && Array.isArray(m.batches) && m.batches.every(isTodoBatchRevert);
    return m.view === "deleted" && hasOnlyKeys(m, ["type", "view", "revision", "items"]) && Array.isArray(m.items) && m.items.every(isTodoDeletedView);
  }
  if (t === "elicitationOpenFailed") {
    const requestId = (v as { requestId?: unknown }).requestId;
    return typeof tabId === "string" && tabId.length > 0 && typeof requestId === "string" && requestId.length > 0
      && hasOnlyKeys(v as Record<string, unknown>, ["type", "tabId", "requestId"]);
  }
  if (t === "tabNotice") {
    const text = (v as { text?: unknown }).text;
    return typeof tabId === "string" && tabId.length > 0 && typeof text === "string" && text.length > 0;
  }
  if (t === "sessionNameSuggestion") {
    const message = v as { title?: unknown; reason?: unknown };
    return typeof tabId === "string" && Object.keys(v).every(key => ["type", "tabId", "title", "reason"].includes(key)) &&
      ((typeof message.title === "string" && message.title.trim().length > 0 && message.title.length <= RENAME_TITLE_MAX &&
        !/[\r\n→]/.test(message.title) && message.reason === undefined) ||
        (typeof message.reason === "string" && message.reason.trim().length > 0 && message.title === undefined));
  }
  if (t === "sessionSummary") {
    const summary = (v as { summary?: unknown }).summary;
    const saveFailed = (v as { saveFailed?: unknown }).saveFailed;
    const failure = (v as { failure?: unknown }).failure;
    const running = (v as { running?: unknown }).running;
    return (
      typeof tabId === "string" &&
      typeof running === "boolean" &&
      (saveFailed === undefined || saveFailed === true) &&
      (failure === undefined || (typeof failure === "string" && failure.length > 0 && running === false)) &&
      (summary === undefined ||
        isSessionSummaryResult(summary))
    );
  }
  if (t === "agentInspectorResult") {
    const message = v as Record<string, unknown>;
    const fingerprint = message.fingerprint as Record<string, unknown> | undefined;
    return typeof tabId === "string" && typeof message.agentId === "string" &&
      typeof message.requestId === "string" && typeof message.generation === "number" &&
      isAgentInspectorFingerprint(fingerprint) &&
      isAgentInspectorPage(message.page);
  }
  if (t === "agentInspectorError") {
    const message = v as Record<string, unknown>;
    return typeof tabId === "string" && typeof message.agentId === "string" &&
      typeof message.requestId === "string" && typeof message.generation === "number" &&
      ["session-unavailable", "session-scan-failed", "agent-unavailable", "transcript-unavailable", "invalid-cursor",
        "stale-request", "read-failed", "response-too-large", "meta-limit"].includes(message.reason as string);
  }
  if (t === "historyChunkResult") {
    const message = v as Record<string, unknown>;
    return typeof tabId === "string" && typeof message.requestId === "string" &&
      typeof message.generation === "number" && isHistoryChunkPage(message.page);
  }
  if (t === "historyChunkError") {
    const message = v as Record<string, unknown>;
    return typeof tabId === "string" && typeof message.requestId === "string" &&
      typeof message.generation === "number" &&
      ["invalid-cursor", "unknown-anchor", "history-unavailable", "ambiguous-identity",
        "invalid-request", "stale-request", "host-error"].includes(
          message.reason as string
        );
  }
  if (t === "worklogTranscriptResult") {
    const message = v as Record<string, unknown>;
    return typeof tabId === "string" && typeof message.requestId === "string" &&
      typeof message.generation === "number" && isHistoryChunkPage(message.page);
  }
  if (t === "worklogTranscriptError") {
    const message = v as Record<string, unknown>;
    return typeof tabId === "string" && typeof message.requestId === "string" &&
      typeof message.generation === "number" &&
      ["invalid-cursor", "unknown-anchor", "history-unavailable", "ambiguous-identity",
        "invalid-request", "stale-request", "host-error"].includes(
          message.reason as string
        );
  }
  if (t === "conversationHistoryResult") {
    const message = v as Record<string, unknown>;
    return typeof tabId === "string" && typeof message.requestId === "string" &&
      typeof message.generation === "number" && isConversationHistoryPage(message.page);
  }
  if (t === "conversationHistoryError") {
    const message = v as Record<string, unknown>;
    return typeof tabId === "string" && typeof message.requestId === "string" &&
      typeof message.generation === "number" &&
      (CONVERSATION_HISTORY_ERROR_REASONS as readonly unknown[]).includes(message.reason);
  }
  if (t === "conversationMessageTextResult") {
    const m = v as Record<string, unknown>;
    return (
      hasOnlyKeys(m, ["type", "tabId", "requestId", "uuid", "offset", "text", "clipped"]) &&
      typeof tabId === "string" &&
      typeof m.requestId === "string" &&
      isConversationUuid(m.uuid) &&
      isTextOffset(m.offset) &&
      isConversationText(m.text) &&
      (m.clipped === undefined || m.clipped === true)
    );
  }
  if (t === "conversationMessageTextError") {
    const m = v as Record<string, unknown>;
    return (
      hasOnlyKeys(m, ["type", "tabId", "requestId", "reason"]) &&
      typeof tabId === "string" &&
      typeof m.requestId === "string" &&
      (CONVERSATION_HISTORY_ERROR_REASONS as readonly unknown[]).includes(m.reason)
    );
  }
  if (t === "sessionImageResult") {
    const m = v as Record<string, unknown>;
    return (
      typeof tabId === "string" &&
      typeof m.requestId === "string" &&
      ALLOWED_IMAGE_MEDIA_TYPES.includes(m.mediaType as ImageAttachment["mediaType"]) &&
      typeof m.data === "string" &&
      m.data.length <= IMAGE_MAX_BASE64_LEN
    );
  }
  if (t === "sessionImageError") {
    const m = v as Record<string, unknown>;
    return (
      typeof tabId === "string" &&
      typeof m.requestId === "string" &&
      (m.reason === "not-found" || m.reason === "read-failed" || m.reason === "invalid-request")
    );
  }
  if (t === "accountUsage") {
    const m = v as Record<string, unknown>;
    return (
      Object.keys(m).every((key) => key === "type" || key === "replyTo" || key === "seq" || key === "fetchedAtMs" || key === "state" || key === "rows") &&
      isAccountUsageRequestId(m.replyTo) &&
      typeof m.seq === "number" && Number.isSafeInteger(m.seq) && m.seq > 0 &&
      typeof m.fetchedAtMs === "number" && Number.isFinite(m.fetchedAtMs) &&
      (ACCOUNT_USAGE_STATES as readonly unknown[]).includes(m.state) &&
      Array.isArray(m.rows) && m.rows.length <= ACCOUNT_USAGE_ROWS_MAX &&
      m.rows.every(isAccountUsageRow) &&
      (m.state === "ok" || m.rows.length === 0)
    );
  }
  t satisfies never;
  return false;
}

function isWorkRequestView(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const request = value as Record<string, unknown>;
  return (
    isStringArray(request.turnIds) &&
    typeof request.number === "string" &&
    isNumber(request.toolCount) &&
    isNumber(request.agentCount) &&
    (request.externalRunCount === undefined || isNumber(request.externalRunCount)) &&
    isNumber(request.failCount) &&
    isNumber(request.revision)
  );
}

function isRunningMainToolView(tool: unknown): boolean {
  if (!tool || typeof tool !== "object") return false;
  const row = tool as Record<string, unknown>;
  return (
    (row.intentInput === undefined || isToolIntentInput(row.intentInput)) &&
    typeof row.id === "string" &&
    typeof row.name === "string" &&
    isNumber(row.startedAt)
  );
}

const BACKGROUND_COMMAND_STATUSES: ReadonlySet<unknown> = new Set<BackgroundCommandView["status"]>(["running", "completed", "failed", "stale"]);

function isBackgroundCommandView(command: unknown): boolean {
  if (!command || typeof command !== "object") return false;
  const row = command as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.description === "string" &&
    isNumber(row.startedAt) &&
    BACKGROUND_COMMAND_STATUSES.has(row.status) &&
    (row.endedAt === undefined || isNumber(row.endedAt))
  );
}

type KeysOfUnion<T> = T extends unknown ? keyof T : never;

function isWorkPlanHistoryEntry(entry: unknown): boolean {
  if (!entry || typeof entry !== "object") return false;
  const row = entry as Record<string, unknown>;
  const checks: { [K in KeysOfUnion<NonNullable<WorkModelPayload["planHistory"]>[number]>]-?: () => boolean } = {
    at: () => isNumber(row.at),
    kind: () => row.kind === "resume",
    agentId: () => typeof row.agentId === "string",
    description: () => typeof row.description === "string",
    status: () => WORK_STATUSES.includes(row.status as string) || row.status === "stopped",
    endedAt: () => row.endedAt === undefined || isNumber(row.endedAt),
  };
  return Object.values(checks).every(check => check());
}

function isRoleView(role: unknown): boolean {
  if (typeof role !== "object" || role === null) return false;
  const r = role as Record<string, unknown>;
  return (
    isNullableString(r.role) &&
    typeof r.label === "string" &&
    isNumber(r.count) &&
    isNullableNumber(r.totalMs) &&
    typeof r.totalMsPartial === "boolean" &&
    isNullableNumber(r.totalTokens) &&
    typeof r.totalTokensPartial === "boolean" &&
    isTokenDisplay(r.tokenDisplay) &&
    typeof r.running === "boolean" &&
    isNullableNumber(r.timeWidthPercent) &&
    isNullableNumber(r.tokenWidthPercent) &&
    isArrayOf(r.runs, isRoleRunView)
  );
}

function isAgentInspectorMessageItem(item: unknown): boolean {
  if (typeof item !== "object" || item === null) return false;
  const message = item as Record<string, unknown>;
  return (
    (message.role === "user" || message.role === "assistant") &&
    typeof message.text === "string"
  );
}

function isWorkSegmentView(item: unknown): boolean {
  if (typeof item !== "object" || item === null) return false;
  const segment = item as Record<string, unknown>;
  return (
    typeof segment.segmentId === "string" &&
    typeof segment.phaseId === "string" &&
    isOptionalString(segment.taskKey) &&
    isNumber(segment.toolCount) &&
    isNumber(segment.failCount) &&
    isNumber(segment.childFailCount) &&
    isNumber(segment.elapsedMs) &&
    isNumber(segment.runningCount) &&
    isNumber(segment.staleCount) &&
    isNumber(segment.revision)
  );
}

function isWorkAgentStateView(item: unknown): boolean {
  if (typeof item !== "object" || item === null) return false;
  const agent = item as Record<string, unknown>;
  return (
    typeof agent.toolUseId === "string" &&
    (agent.runStartedAt === undefined || isNumber(agent.runStartedAt)) &&
    (agent.earlierRuns === undefined || isSpanList(agent.earlierRuns)) &&
    (WORK_STATUSES as string[]).includes(agent.status as string) &&
    (agent.stopped === undefined || agent.stopped === true) &&
    isNumber(agent.childCount) &&
    isNumber(agent.failCount) &&
    isNumber(agent.elapsedMs) &&
    (agent.tokens === undefined || isNumber(agent.tokens)) &&
    isOptionalString(agent.modelMeasured) &&
    isNumber(agent.revision)
  );
}

function isRestoredQuestionSpec(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    Array.isArray(row.questions) &&
    row.questions.every(isRestoredQuestionItem)
  );
}

function isRestoredQuestionItem(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.question === "string" &&
    typeof row.multiSelect === "boolean" &&
    isOptionalString(row.header) &&
    Array.isArray(row.options) &&
    row.options.every(isRestoredQuestionOption)
  );
}

function isRestoredQuestionOption(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.label === "string" &&
    isOptionalString(row.description)
  );
}

function isConversationHistoryCoverage(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.returnedCount === "number" &&
    typeof row.remainingOlderCount === "number" &&
    typeof row.oldestReached === "boolean" &&
    (row.malformedLineCount === undefined || isNumber(row.malformedLineCount)) &&
    (row.droppedWithoutUuidCount === undefined || isNumber(row.droppedWithoutUuidCount))
  );
}

function isWorkPlacementView(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.phaseId === "string" &&
    typeof row.counted === "boolean" &&
    isOptionalString(row.segmentId) &&
    isOptionalString(row.taskKey) &&
    isOptionalString(row.ownerToolUseId)
  );
}

function isConversationSnapshot(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  const checks: { [K in keyof ConversationSnapshot]-?: () => boolean } = {
    conversationId: () => s.conversationId === null || typeof s.conversationId === "string",
    cwd: () => typeof s.cwd === "string",
    turnState: () => s.turnState === "idle" || s.turnState === "running" || s.turnState === "interrupting",
    auth: () => s.auth === null || typeof s.auth === "object",
    permissionMode: () => isPermissionModeId(s.permissionMode),
    workModel: () => s.workModel === undefined || isWorkModelPayload(s.workModel),
    semanticView: () => s.semanticView === undefined || typeof s.semanticView === "boolean",
    semanticModel: () => s.semanticModel === undefined || isSemanticModelPayload(s.semanticModel),
    effortOverride: () => s.effortOverride === undefined || s.effortOverride === null || typeof s.effortOverride === "string",
    defaultEffort: () => s.defaultEffort === undefined || typeof s.defaultEffort === "string",
    appliedModel: () => s.appliedModel === undefined || typeof s.appliedModel === "string",
    modelFallback: () => s.modelFallback === undefined || isModelFallbackState(s.modelFallback),
    appliedEffort: () => s.appliedEffort === undefined || s.appliedEffort === null ||
      isOrchestrationEffort(s.appliedEffort),
    recordedModel: () => s.recordedModel === undefined || typeof s.recordedModel === "string",
    sessionSummary: () => s.sessionSummary === undefined ||
      isSessionSummarySnapshot(s.sessionSummary),
    sessionSummaryRunning: () => s.sessionSummaryRunning === undefined || typeof s.sessionSummaryRunning === "boolean",
    resumeHydration: () => s.resumeHydration === undefined || isResumeHydrationSnapshotState(s.resumeHydration),
    headOmitted: () => s.headOmitted === undefined || isHeadOmitted(s.headOmitted),
    backgroundActivity: () => s.backgroundActivity === undefined || isBackgroundActivitySnapshot(s.backgroundActivity),
    autoResumeAt: () => s.autoResumeAt === undefined || s.autoResumeAt === null || isNumber(s.autoResumeAt),
    remoteControl: () => s.remoteControl === undefined || isRemoteControlView(s.remoteControl),
    welcome: () => s.welcome === undefined || isWelcomeTab(s.welcome),
    handoffSource: () => s.handoffSource === undefined || isHandoffSource(s.handoffSource),
    handoffSendLocked: () => s.handoffSendLocked === undefined || s.handoffSendLocked === true,
    transcriptWriteLocked: () => s.transcriptWriteLocked === undefined || s.transcriptWriteLocked === true,
    laisoraPurpose: () => s.laisoraPurpose === undefined || s.laisoraPurpose === true,
    events: () => (Array.isArray(s.events)) && ((s.events as unknown[]).every(isPlausibleNormalizedEvent)),
    configModel: () => true,
    configEffort: () => true,
    commands: () => true,
    models: () => true,
    modelOverride: () => true,
    resumeSessionId: () => true,
    resumeFilePath: () => true,
  };
  return Object.values(checks).every(check => check());
}

function isBackgroundActivityList(value: unknown, check: (item: unknown) => boolean): boolean {
  return Array.isArray(value) && value.length <= BACKGROUND_ACTIVITY_LIST_MAX && value.every(check);
}

function isBackgroundTaskSnapshot(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.type === "string" &&
    typeof row.description === "string" &&
    (row.ambient === undefined || row.ambient === true) &&
    hasOnlyKeys(row, ["id", "type", "description", "ambient"])
  );
}

function isBackgroundDelegationSnapshot(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.toolUseId === "string" &&
    typeof row.label === "string" &&
    isOptionalString(row.agentId) &&
    typeof row.running === "boolean" &&
    typeof row.background === "boolean" &&
    hasOnlyKeys(row, ["toolUseId", "label", "agentId", "running", "background"])
  );
}

function isRoleExternalRunsCoverage(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    isNumber(row.unreadableLines) &&
    (row.unreadableLines as number) >= 0 &&
    typeof row.readError === "boolean"
  );
}

function isAgentInspectorOverview(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.description === "string" &&
    typeof row.instruction === "string" &&
    (row.recordStartedAt === undefined || isNumber(row.recordStartedAt))
  );
}

function isTimeAgentView(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  const checks: { [K in keyof TimeBucketView["agents"][number]]-?: () => boolean } = {
    stepKey: () => row.stepKey === undefined || typeof row.stepKey === "string",
    toolUseId: () => true,
    turnId: () => true,
    blockId: () => true,
    start: () => true,
    end: () => true,
    earlierRuns: () => row.earlierRuns === undefined || isSpanList(row.earlierRuns),
    resumedAt: () => row.resumedAt === undefined || isNumber(row.resumedAt),
    runPlacements: () => row.runPlacements === undefined || isArrayOf(row.runPlacements, placement => typeof placement === "object" && placement !== null
      && isNumber((placement as Record<string, unknown>).from) && isOptionalString((placement as Record<string, unknown>).blockId)
      && isOptionalString((placement as Record<string, unknown>).stepKey)),
    runMeasures: () => row.runMeasures === undefined || isArrayOf(row.runMeasures, measure => typeof measure === "object" && measure !== null
      && ["toolCount", "failCount", "toolMs", "generateMs"].every(key => isNumber((measure as Record<string, unknown>)[key]))),
    runSliceKey: () => row.runSliceKey === undefined || typeof row.runSliceKey === "string",
    resumeStarts: () => row.resumeStarts === undefined || isArrayOf(row.resumeStarts, isNumber),
    open: () => true,
    isBackground: () => true,
    description: () => true,
    subagentType: () => true,
    model: () => true,
    transcriptAgentId: () => true,
    parentToolUseId: () => row.parentToolUseId === undefined || typeof row.parentToolUseId === "string",
    toolCount: () => true,
    failCount: () => true,
    toolMs: () => true,
    generateMs: () => true,
    endSource: () => true,
  };
  return Object.values(checks).every(check => check());
}

function isPlanTokenTotal(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    isNumber(row.tokens) &&
    (row.tokens as number) >= 0 &&
    isNumber(row.cacheRead) &&
    (row.cacheRead as number) >= 0 &&
    (row.outputTokens === undefined || isNumber(row.outputTokens) && (row.outputTokens as number) >= 0)
  );
}

function isResumeDisplayEvent(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.journalEventId === "string" &&
    isPlausibleNormalizedEvent(row.event) &&
    hasOnlyKeys(row, ["journalEventId", "event"])
  );
}

function isResumeSendDisposition(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.clientToken === "string" &&
    (row.disposition === "accepted-human" || row.disposition === "accepted-nonhuman" || row.disposition === "rejected") &&
    hasOnlyKeys(row, ["clientToken", "disposition"])
  );
}

function isPlanToolView(tool: unknown): boolean {
  if (!tool || typeof tool !== "object") return false;
  const row = tool as Record<string, unknown>;
  return (
    (row.intentInput === undefined || isToolIntentInput(row.intentInput)) &&
    typeof row.id === "string" &&
    typeof row.name === "string" &&
    typeof row.description === "string" &&
    isNumber(row.startedAt)
  );
}

function isSlashCommandInfo(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.name === "string" &&
    typeof row.description === "string"
  );
}

function isModelInfo(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.label === "string" &&
    typeof row.description === "string" &&
    (row.olderVersion === undefined || typeof row.olderVersion === "boolean")
  );
}

function isFileSuggestRow(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return hasOnlyKeys(row, ["text", "workspaceRelative", "insideCwd"]) &&
    typeof row.text === "string" && row.text.length > 0 &&
    typeof row.workspaceRelative === "string" &&
    typeof row.insideCwd === "boolean";
}

function isPendingAttachmentInfo(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    ATTACHMENT_ID_RE.test(row.id) &&
    ALLOWED_IMAGE_MEDIA_TYPES.includes(row.mediaType as ImageAttachment["mediaType"]) &&
    typeof row.data === "string" &&
    row.data.length <= IMAGE_MAX_BASE64_LEN
  );
}

function isSessionListItem(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  const checks: { [K in keyof SessionListItem]-?: () => boolean } = {
    sessionId: () => typeof row.sessionId === "string",
    filePath: () => typeof row.filePath === "string",
    title: () => typeof row.title === "string",
    cwd: () => typeof row.cwd === "string",
    mtime: () => typeof row.mtime === "number",
    originUnverified: () => row.originUnverified === undefined || typeof row.originUnverified === "boolean",
    hidden: () => row.hidden === undefined || typeof row.hidden === "boolean",
  };
  return Object.values(checks).every(check => check());
}

function isHandoffUtterance(u: unknown): boolean {
  if (typeof u !== "object" || u === null) return false;
  const item = u as Record<string, unknown>;
  return (
    typeof item.n === "number" &&
    typeof item.at === "string" &&
    (item.kind === "typed" || item.kind === "answer") &&
    typeof item.text === "string" &&
    (item.questions === undefined ||
    (Array.isArray(item.questions) && item.questions.every((q) => typeof q === "string"))) &&
    (item.imageRefs === undefined || isImageRefInfoArray(item.imageRefs))
  );
}

function isSemanticExecutionSummary(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    isNumber(row.attemptCount) &&
    isNumber(row.failCount) &&
    (row.tokens === undefined || isNumber(row.tokens)) &&
    typeof row.approvalPending === "boolean" &&
    (row.footprint === undefined || isSemanticFootprint(row.footprint))
  );
}

function isSemanticExecutionWindow(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    isNumber(row.startedAt) &&
    (row.endedAt === undefined || isNumber(row.endedAt)) &&
    isNumber(row.durationUnionMs) &&
    SEMANTIC_COVERAGES.includes(row.coverage as string)
  );
}

function isSemanticReconciledRole(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    (row.value === undefined || SEMANTIC_ATTEMPT_ROLES.includes(row.value as string)) &&
    SEMANTIC_RECONCILE_STATES.includes(row.state as string)
  );
}

function isSemanticActor(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    isOptionalString(row.agentId) &&
    isOptionalString(row.agentType) &&
    isOptionalString(row.model) &&
    isOptionalString(row.effort) &&
    typeof row.measured === "boolean"
  );
}

function isSemanticAnchors(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    isStringArray(row.segmentIds) &&
    isStringArray(row.agentIds)
  );
}

function isSemanticResult(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    isNumber(row.failCount) &&
    isNumber(row.childFailCount) &&
    (row.tokens === undefined || isNumber(row.tokens))
  );
}

function isHandoffStatusProgress(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.heartbeats === "number" &&
    typeof row.elapsedMs === "number" &&
    (row.since === "compact_start" || row.since === "result")
  );
}

function isHandoffStatusSource(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.sessionId === "string" &&
    typeof row.title === "string"
  );
}

function isHandoffStatusFork(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.sessionId === "string" &&
    typeof row.tabId === "string" &&
    typeof row.title === "string"
  );
}

function isAgentInspectorFingerprint(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.size === "number" &&
    typeof row.mtimeMs === "number"
  );
}

function isSessionSummarySnapshot(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.text === "string" &&
    typeof row.model === "string"
  );
}

function isSessionSummaryResult(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.text === "string" &&
    row.text.length > 0 &&
    typeof row.model === "string"
  );
}

function isModelFallbackState(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    isPlausibleNormalizedEvent(row.notice) &&
    row.notice.kind === "model_refusal_fallback" &&
    row.notice.scope === "session" &&
    typeof row.appliedModel === "string" &&
    (row.resolvedAt === undefined || isNumber(row.resolvedAt)) &&
    (row.reopenedAt === undefined || isNumber(row.reopenedAt)) &&
    (row.turnOriginalModel === undefined || typeof row.turnOriginalModel === "string") &&
    (row.turnOutcomes === undefined || (typeof row.turnOutcomes === "object" && row.turnOutcomes !== null && !Array.isArray(row.turnOutcomes) &&
      Object.values(row.turnOutcomes).every(outcome => (FALLBACK_NOTICE_OUTCOMES as readonly unknown[]).includes(outcome)))) &&
    (row.autoRevert === undefined || ([...FALLBACK_AUTO_REVERT_STARTS, ...FALLBACK_REVERT_OUTCOMES] as readonly unknown[]).includes(row.autoRevert))
  );
}

function isConductorPreview(value: unknown): boolean {
  if (!isProfileObject(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.text === "string" &&
    typeof row.tokens === "number" &&
    Number.isFinite(row.tokens) &&
    hasOnlyKeys(row, ["text", "tokens"])
  );
}

function isReadyCursor(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.generation === "number" &&
    typeof row.seq === "number"
  );
}

function isHistoryRequestAnchor(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    Number.isInteger(row.generation) &&
    Number.isInteger(row.seq) &&
    Object.keys(row).length === 2
  );
}

function isInlineSessionImage(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    ALLOWED_IMAGE_MEDIA_TYPES.includes(row.mediaType as ImageAttachment["mediaType"]) &&
    typeof row.data === "string" &&
    row.data.length > 0 &&
    row.data.length <= IMAGE_MAX_BASE64_LEN &&
    Object.keys(row).every(key => ["mediaType", "data"].includes(key))
  );
}

