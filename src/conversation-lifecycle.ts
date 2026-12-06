import { EXTERNAL_TIMEOUT_SETTING_KEY } from "./orchestration-executors";
import { applyFallbackModel, fallbackCoalesces, fallbackOriginalModel, fallbackTurnKey, fallbackUnresolved, reportedPermissionMode, resolveFallbackByChoice, type EventProvenance, type FallbackRevertOutcome, type NormalizedEventBody, type PermissionModeId, type PermissionModeRequest } from "./protocol";
import { randomUUID } from "node:crypto";
import { configuredApiKeyPolicy, getLaisoraConfiguration, writesLostNoticeOn } from "./claude-settings";
import { placementSettingsOf } from "./placement-line";
import { cachedExternalModels, noteRunningExecutorVersion } from "./gateway-host-actions";
import { closingSummaryEnabled } from "./closing-summary";
import { noteCliUpdateOpportunity } from "./claude-cli-update";
import { transcriptRetentionSettings } from "./transcript-retention";
import { chromeIntegrationEnabled } from "./chrome-integration";
import { mcpElicitationEnabled } from "./elicitation";
import { recordWritesLost } from "./session-writes-lost";
import { CONFIG_FILE_INVALID, invalidConfigNoticeShown } from "./invalid-config-file";

import {
  PERMISSION_MODE_KEY,
  canonicalEffortModel,
  ConversationFolderMissingError,
  configuredClaudeExecutablePath,
  launchFolderMissing,
  effortDisplayFromSnapshot,
  invalidateClaudeCodeSettingsCache,
  resolveSessionCwd,
  resolveClaudeSettings,
  resolveConfiguredEffortSnapshot,
  configuredEffortSnapshotOf,
  type ResolvedClaudeSettings,
  saveClaudeModelEffort,
  updateClaudeCodeSettings,
  type SettingsWriteResult,
} from "./claude-settings";
import { createBackgroundActivityState } from "./background-activity";
import { ClaudeConversation } from "./claudeHost";
import { OrchestrationViewPublisher, orchestrationViewForConversation, orchestrationViewFromStartingRoster } from "./orchestration-view";
import { orchestrationRunsDirectoryOf } from "./orchestration-external";
import { orchestrationPluginDirectoryOf } from "./orchestration-plugin";
import { hostTodoStore, noteTodoConversationEvent, postTodoSnapshot, settleTodoReplyStart, todoFeatureEnabled, todoLinkedItemAtStart, todoParentDecisionsFor } from "./todo-surface";
import { migrationTools } from "./migration-host";
import { postAttachments } from "./composer-io";
import { pendingAttachments } from "./pending-attachments";
import { flushChosenTitle } from "./session-list-wiring";
import { cliActivityOf, noteAutoHandoffEvent, noteAutoHandoffUserSend } from "./handoff-wiring";
import { noteLaisoraWindowInput, noteWaitNotifyEvent, noteWaitNotifyHumanInput, waitNotifyLaunchOptions } from "./wait-notify-wiring";
import * as l10n from "@vscode/l10n";
import type { Session } from "./session";
import { resumableSessionId } from "./session-record";
import { applyLiveDiscoveredModels, modelsMessage } from "./gateway-models";
import { EXTENDED_CONTEXT_SUFFIX, hasExtendedContext, resolveModelDisplayName, withoutExtendedContext } from "./model-display-name";
import { claudeAiSignInExpired, isAccountErrorReason } from "./account-error";
import { cliReplaceable } from "./handoff-auto";
import { clearProcessEphemeral, pruneRetractedLiveIds } from "./guardrail";
import { extensionContext, output, sinceActivation, store } from "./host-context";
import { INJECTED_TAG_RE as HUMAN_INPUT_INJECTED_TAG_RE, isNonHumanCommandInput } from "./human-input-vocabulary";
import { normalizeProgressTracking } from "./progress-protocol";
import { handoffSendLockedText, type ModelInfo, type WebviewToHost } from "./protocol";
import { judgeTranscriptWriteLock, noteTranscriptWriteLock, TranscriptWriteForbiddenError, transcriptWriteLockOf } from "./transcript-write-lock";
import { handoffInProgress } from "./handoff-runs";
import { displayTitleFromSummary } from "./session-list";
import type { SessionStore } from "./store-surfaces";
import { completionVerdict, numberedLaunchVerdict, resumeVerdict } from "./time-buckets";
import { isRunningLane, knownBackgroundTask } from "./work-model";
import { parseLaisoraInput, type LaisoraInput } from "./laisora-input";
import { flushRemoteControlRecord, noteBridgeState, noteRemoteControlClosed, setRemoteControl, startRemoteControlAtLaunch } from "./remote-control-wiring";
import { signalWaitNotify } from "./wait-notify-signal";

function logicalSessionChangedError(): Error {
  return new Error(l10n.t("The logical session of this tab changed while the conversation was starting (restore or clear)."));
}

const orchestrationPublishers = new WeakMap<ClaudeConversation, OrchestrationViewPublisher>();

function orchestrationSettingsOf(cfg: ReturnType<typeof getLaisoraConfiguration>) {
  const placementSettings = placementSettingsOf(cfg);
  return {
    orchestrationEnabled: cfg.get<boolean>("orchestration.enabled")! === true,
    guardEnabled: placementSettings.guardEnabled,
    memoryBlockProjectType: placementSettings.blockProjectType,
    orchestrationAgents: cfg.get<unknown>("orchestration.agents"),
    externalTimeoutMinutes: cfg.get<number>(EXTERNAL_TIMEOUT_SETTING_KEY)!,
    conductorPolicy: cfg.get<string>("orchestration.conductorPolicy")!,
  };
}

export function postOrchestrationView(s: Session): void {
  const conv = s.conversation;
  if (s.closed) return;
  if (conv === null) {
    const state = orchestrationViewFromStartingRoster(s.semantic.rosterEvidence());
    if (state !== undefined) store?.post({ type: "orchestrationView", tabId: s.tabId, state });
    return;
  }
  if (!conv.orchestrationActive) return;
  let publisher = orchestrationPublishers.get(conv);
  if (publisher === undefined) {
    publisher = new OrchestrationViewPublisher(() => {
      if (s.closed || s.conversation !== conv) return undefined;
      const current = orchestrationSettingsOf(getLaisoraConfiguration());
      const evidence = s.semantic.rosterEvidence();
      return orchestrationViewForConversation(conv, current, (agent) => conv.attributedRole(agent, evidence));
    }, (state) => store?.post({ type: "orchestrationView", tabId: s.tabId, state }));
    orchestrationPublishers.set(conv, publisher);
  }
  publisher.schedule();
}

function publishConfiguredEffort(st: SessionStore | null | undefined, s: Session): void {
  const shown = effortDisplayFromSnapshot(
    s.configuredEffortSnapshot,
    s.effectiveModel ?? s.modelOverride,
    s.modelsFromLastRun ? [] : s.discoveredModels,
    s.effortOverride === undefined ? s.appliedEffort : undefined
  );
  s.configuredEffort = shown.configured;
  s.defaultEffort = shown.default;
  st?.post({
    type: "configuredEffortChanged",
    tabId: s.tabId,
    effort: shown.configured ?? null,
    model: s.initialModel ? null : s.configuredEffortSnapshot?.resolvedModel ?? null,
    defaultEffort: shown.default ?? null,
    appliedModel: s.appliedModel ?? null,
    ...(s.appliedEffort === undefined ? {} : { appliedEffort: s.appliedEffort }),
  });
}

function rederiveConfiguredEffort(st: SessionStore | null | undefined, s: Session): void {
  if (s.configuredEffortSnapshot === undefined) return;
  publishConfiguredEffort(st, s);
}

function refreshConfiguredEffort(
  st: SessionStore | null | undefined,
  s: Session,
  cwd: string,
  settingSources: Array<"user" | "project" | "local">,
  conv: ClaudeConversation,
  launchSettings?: ResolvedClaudeSettings
): void {
  const refreshGeneration = ++s.configuredEffortGeneration;
  const logicalGeneration = s.logicalGeneration;
  const processGeneration = s.generation;
  s.configuredEffortSnapshot = undefined;
  s.appliedEffort = undefined;
  s.appliedModel = undefined;
  publishConfiguredEffort(st, s);
  const current = (): boolean =>
    !s.closed &&
    s.configuredEffortGeneration === refreshGeneration &&
    s.logicalGeneration === logicalGeneration &&
    s.generation === processGeneration &&
    s.conversation === conv;
  const resolved = launchSettings === undefined ? resolveConfiguredEffortSnapshot(cwd, settingSources) : Promise.resolve(configuredEffortSnapshotOf(launchSettings));
  void resolved.then((snapshot) => {
    if (snapshot === undefined || !current()) return;
    s.configuredEffortSnapshot = snapshot;
    rederiveConfiguredEffort(st, s);
  });
  const fallbackAtRequest = fallbackReadingMark(s);
  void conv.appliedSettings().then((applied) => {
    if (applied === undefined || !current() || fallbackReadingStale(s, fallbackAtRequest)) return;
    s.appliedEffort = applied.effort;
    s.appliedModel = applied.model;
    if (s.initialModel && s.modelOverride === undefined && !s.auth?.model) s.effectiveModel = applied.model;
    s.modelFallback = applyFallbackModel(s.modelFallback, applied.model, Date.now(), s.models);
    publishConfiguredEffort(st, s);
    observeLaunchModel(st, s, conv, applied.model);
  });
}

function launchModelResolved(id: string, rows: readonly ModelInfo[]): string | undefined {
  const trimmed = id.trim();
  const exact = rows.find((m) => m.id === trimmed && m.id !== "default");
  if (exact !== undefined) return exact.resolvedModel ?? (trimmed.startsWith("claude-") ? trimmed : undefined);
  const extended = hasExtendedContext(trimmed, true);
  const base = withoutExtendedContext(trimmed, true);
  const row = rows.find((m) => m.id === base && m.id !== "default");
  const resolved = row?.resolvedModel ?? (base.startsWith("claude-") ? base : undefined);
  if (resolved === undefined) return undefined;
  return extended && !hasExtendedContext(resolved, true) ? `${resolved}${EXTENDED_CONTEXT_SUFFIX}` : resolved;
}

function observeLaunchModel(st: SessionStore | null | undefined, s: Session, conv: ClaudeConversation, model: string | undefined, listSettled = false): void {
  const check = s.launchModelCheck;
  if (check === undefined || check.conversation !== conv || s.closed) return;
  if (model !== undefined && check.observed === undefined) check.observed = model;
  if (listSettled) check.listSettled = true;
  if (check.observed === undefined || !check.listSettled || s.conversation !== conv) return;
  s.launchModelCheck = undefined;
  if (fallbackUnresolved(s.modelFallback)) return;
  const requested = launchModelResolved(check.requested, s.models);
  const observed = launchModelResolved(check.observed, s.models);
  if (requested === undefined || observed === undefined || requested === observed) return;
  output.appendLine(`[${s.title}] launch model: requested=${check.requested} applied=${check.observed}`);
  st?.post({
    type: "tabNotice",
    tabId: s.tabId,
    text: l10n.t(
      "The Claude CLI is using {0} instead of {1}, which LAISORA passed for this conversation. A managed policy or an ANTHROPIC_* model setting may be overriding it.",
      resolveModelDisplayName(s.models, check.observed) ?? check.observed,
      resolveModelDisplayName(s.models, check.requested) ?? check.requested
    ),
  });
}

function fallbackReadingMark(s: Session): { notice?: object; model?: string } {
  return { notice: s.modelFallback?.notice, model: s.modelFallback?.appliedModel };
}

function fallbackReadingStale(s: Session, mark: { notice?: object; model?: string }): boolean {
  return s.modelFallback?.notice !== mark.notice || s.modelFallback?.appliedModel !== mark.model;
}

export function refreshFallbackAppliedModel(st: SessionStore, s: Session): void {
  const conv = s.conversation;
  const generation = s.generation;
  if (!s.modelFallback || !conv || conv.isClosed) return;
  const mark = fallbackReadingMark(s);
  void conv.appliedSettings().then(applied => {
    if (!applied || s.closed || s.conversation !== conv || s.generation !== generation || fallbackReadingStale(s, mark)) return;
    s.modelFallback = applyFallbackModel(s.modelFallback, applied.model, Date.now(), s.models);
    s.appliedModel = applied.model;
    s.effectiveModel = applied.model;
    s.appliedEffort = applied.effort;
    publishConfiguredEffort(st, s);
  });
}

function clearObservedEffort(s: Session): void {
  s.effectiveEffort = undefined;
  if (s.auth !== null) {
    const { effort: _discarded, ...auth } = s.auth;
    s.auth = auth;
  }
}

function profileTargetState(
  s: Session,
  logicalGeneration: number,
  processGeneration: number,
  conv: ClaudeConversation
): "current" | "discard" | "restarted" {
  if (s.closed || s.logicalGeneration !== logicalGeneration) return "discard";
  return s.generation === processGeneration && s.conversation === conv ? "current" : "restarted";
}

function settingsWriteFailureText(result: Extract<SettingsWriteResult, { ok: false }>): string {
  return result.reason === "read_failed"
    ? l10n.t("could not read ~/.claude/settings.json (existing settings were not changed)")
    : l10n.t("could not save ~/.claude/settings.json ({0}); the previous value will return the next time LAISORA starts", result.detail);
}

function reportProfileRestart(s: Session, kind: "model" | "effort"): void {
  const message = kind === "model"
    ? l10n.t("LAISORA: The model change could not be confirmed because the conversation restarted. Try again.")
    : l10n.t("LAISORA: The effort change could not be confirmed because the conversation restarted. Try again.");
  output.appendLine(`[${s.title}] set${kind === "model" ? "Model" : "Effort"}: process changed before confirmation`);
  s.pushEvent({ kind: "error", message, fatal: false });
}

async function applyEffortChange(
  st: SessionStore,
  s: Session,
  requested: NonNullable<Session["effortOverride"]> | null
): Promise<void> {
  const logicalGeneration = s.logicalGeneration;
  const run = async (): Promise<void> => {
    if (s.closed || s.logicalGeneration !== logicalGeneration) return;
    while (s.starting) await s.starting;
    if (s.closed || s.logicalGeneration !== logicalGeneration) return;
    const persistable = !s.modelsFromLastRun && s.conversation !== null && !s.conversation.isClosed;
    const processGeneration = s.generation;
    const canonicalModel = persistable ? canonicalEffortModel(s) : undefined;
    const conv = s.conversation;
    if (conv !== null && !conv.isClosed) {
      try {
        await conv.setEffort(requested);
      } catch (error) {
        const targetState = profileTargetState(s, logicalGeneration, processGeneration, conv);
        if (targetState === "restarted") {
          reportProfileRestart(s, "effort");
        } else if (targetState === "current") {
          output.appendLine(`[${s.title}] setEffort 失敗: ${String(error)}`);
          s.pushEvent({
            kind: "error",
            message: l10n.t(
              "LAISORA: Could not apply the effort setting ({0}). The previous setting is still in use.",
              String(error)
            ),
            fatal: false,
          });
        }
        return;
      }
      const targetState = profileTargetState(s, logicalGeneration, processGeneration, conv);
      if (targetState === "discard") return;
      if (targetState === "restarted") {
        reportProfileRestart(s, "effort");
        return;
      }
    }

    s.effortOverride = requested ?? undefined;
    clearObservedEffort(s);
    let saved: SettingsWriteResult | null = null;
    if (requested !== "max" && canonicalModel !== undefined) {
      saved = saveClaudeModelEffort(canonicalModel, requested);
    }
    const notice = canonicalModel === undefined
      ? requested === null
        ? l10n.t("LAISORA: Requested the default effort for this session; no saved model setting was changed.")
        : l10n.t("LAISORA: Requested effort {0} for this session; no saved model setting was changed.", requested)
      : requested === "max"
        ? l10n.t("LAISORA: Requested effort {0} for this session.", requested)
        : saved !== null && !saved.ok
          ? requested === null
            ? l10n.t("LAISORA: Requested the default effort for this session, but the saved effort was not cleared: {0}.", settingsWriteFailureText(saved))
            : l10n.t("LAISORA: Requested effort {0} for this session, but it was not saved: {1}.", requested, settingsWriteFailureText(saved))
          : requested === null
            ? l10n.t("LAISORA: Cleared the saved effort for {0}.", canonicalModel)
            : l10n.t("LAISORA: Saved effort {0} for {1}.", requested, canonicalModel);
    st.post({ type: "effortChanged", tabId: s.tabId, effort: requested, notice });
    s.configuredEffortSnapshot = undefined;
    s.configuredEffortGeneration += 1;
    publishConfiguredEffort(st, s);
    if (conv !== null && !conv.isClosed && s.conversation === conv) refreshEffortFromSettings(st, s, conv);
  };
  const queued = s.profileChangeTail.then(run, run);
  s.profileChangeTail = queued.catch(() => {});
  await queued;
}

interface FallbackRestore {
  override: string | null | undefined;
  stillWanted: () => boolean;
}

async function applyModelChange(
  st: SessionStore,
  s: Session,
  requestedRaw: string | null,
  restore?: FallbackRestore
): Promise<FallbackRevertOutcome | "discarded" | "unwanted"> {
  const started = s.conversation !== null && !s.conversation.isClosed;
  const persistable = !s.modelsFromLastRun && started;
  const requested =
    requestedRaw === "default" && restore === undefined && s.models.some((m) => m.id === "default") ? null : requestedRaw;
  const logicalGeneration = s.logicalGeneration;
  const run = async (): Promise<FallbackRevertOutcome | "discarded" | "unwanted"> => {
    if (s.closed || s.logicalGeneration !== logicalGeneration) return "discarded";
    while (s.starting) await s.starting;
    if (s.closed || s.logicalGeneration !== logicalGeneration) return "discarded";
    if (restore !== undefined && !restore.stillWanted()) return "unwanted";
    const processGeneration = s.generation;
    const previous = s.modelOverride;
    const conv = s.conversation;
    if (conv !== null && !conv.isClosed) {
      try {
        await conv.setModel(requested ?? undefined);
      } catch (error) {
        const targetState = profileTargetState(s, logicalGeneration, processGeneration, conv);
        if (targetState === "restarted") {
          if (restore === undefined) reportProfileRestart(s, "model");
        } else if (targetState === "current") {
          output.appendLine(`[${s.title}] setModel 失敗: ${String(error)}`);
          if (restore !== undefined) return "failed";
          s.pushEvent({
            kind: "error",
            message: l10n.t(
              "Could not switch the model immediately ({0}). The selection will apply after you /clear this conversation or open a new tab.",
              String(error)
            ),
            fatal: false,
          });
          if (previous !== undefined) st.post({ type: "modelChanged", tabId: s.tabId, model: previous });
        }
        return targetState === "discard" ? "discarded" : "failed";
      }
      const targetState = profileTargetState(s, logicalGeneration, processGeneration, conv);
      if (targetState === "discard") return "discarded";
      if (restore !== undefined && !restore.stillWanted()) return "unwanted";
      if (targetState === "restarted") {
        if (restore === undefined) reportProfileRestart(s, "model");
        return "failed";
      }
    }

    s.modelOverride = restore === undefined ? requested : restore.override;
    s.launchModelCheck = undefined;
    clearObservedEffort(s);
    const knownRow = persistable && (requested === null || s.models.some((m) => m.id === requested));
    const saved: SettingsWriteResult | null = knownRow && restore === undefined ? updateClaudeCodeSettings({ model: requested }) : null;
    if (conv !== null && s.conversation === conv) s.effectiveModel = requested;
    const label = requested === null ? null : s.models.find((m) => m.id === requested)?.label ?? requested;
    const shownLabel = label ?? s.models.find((m) => m.id === "default")?.label ?? "default";
    const notice = saved === null
      ? !started
        ? l10n.t("LAISORA: Changed model to {0} for this session; it was not saved to settings.json because Claude Code has not started in this tab yet.", shownLabel)
        : s.models.length === 0 || !persistable
        ? l10n.t("LAISORA: Changed model to {0} for this session; it was not saved to settings.json because the model list has not loaded yet.", shownLabel)
        : l10n.t("LAISORA: Changed model to {0} for this session; it was not saved to settings.json because the model is not in the model list.", label ?? "")
      : !saved.ok
        ? label === null
          ? l10n.t("LAISORA: Reset the model to the default for this session, but the change was not saved: {0}.", settingsWriteFailureText(saved))
          : l10n.t("LAISORA: Changed model to {0} for this session, but it was not saved: {1}.", label, settingsWriteFailureText(saved))
        : label === null
          ? l10n.t("LAISORA: Reset the model to the default (removed model from settings.json).")
          : l10n.t("LAISORA: Changed model to {0} (saved to settings.json).", label);
    const openFallback = fallbackUnresolved(s.modelFallback) ? s.modelFallback : undefined;
    s.modelFallback = resolveFallbackByChoice(s.modelFallback, requested, Date.now(), s.models);
    if (restore === undefined && (s.modelFallback?.autoRevert === "applied" || s.modelFallback?.autoRevert === "deferred")) {
      s.modelFallback = { ...s.modelFallback, autoRevert: "chosen" };
    }
    s.configuredEffortSnapshot = undefined;
    s.appliedModel = undefined;
    s.appliedEffort = undefined;
    s.configuredEffortGeneration += 1;
    publishConfiguredEffort(st, s);
    if (restore === undefined) st.post({ type: "modelChanged", tabId: s.tabId, model: requested, notice, applied: true });
    if (restore === undefined && openFallback !== undefined) {
      s.pushEvent({ kind: "model_fallback_revert", turnId: openFallback.notice.turnId, fallbackKey: fallbackTurnKey(openFallback.notice),
        originalModel: fallbackOriginalModel(openFallback), outcome: "chosen" });
    }
    output.appendLine(`[${s.title}] setModel: ${requested ?? "(既定)"} を適用`);
    if (conv === null || conv.isClosed) {
      if (restore !== undefined) return "deferred";
      warmup(s);
    } else {
      refreshEffortFromSettings(st, s, conv);
    }
    return "applied";
  };
  const queued = s.profileChangeTail.then(run, run);
  s.profileChangeTail = queued.then(() => {}, () => {});
  return await queued;
}

const TURN_END_KINDS: ReadonlySet<NormalizedEventBody["kind"]> =
  new Set(["turn_completed", "turn_failed", "turn_interrupted", "conversation_closed"]);
type LiveEventBody = NormalizedEventBody & { provenance?: EventProvenance };

function noteFallbackRevert(s: Session, conv: ClaudeConversation, ev: LiveEventBody): LiveEventBody {
  if (ev.kind !== "model_refusal_fallback" || ev.scope !== "session") return ev;
  const pending = s.fallbackRevert;
  if (pending?.conversation !== conv || !fallbackCoalesces(s.modelFallback, ev)) {
    s.fallbackRevert = { conversation: conv, turnId: ev.turnId, originalModel: ev.originalModel, priorOverride: s.modelOverride };
  }
  return { ...ev, autoRevert: "pending" };
}

function settleFallbackRevert(st: SessionStore | null | undefined, s: Session, conv: ClaudeConversation, ev: LiveEventBody): void {
  const pending = s.fallbackRevert;
  if (pending === undefined || pending.conversation !== conv) return;
  if (!TURN_END_KINDS.has(ev.kind) && !(ev.kind === "model_refusal_fallback" && conv.state === "idle")) return;
  s.fallbackRevert = undefined;
  const notice = s.modelFallback?.notice;
  const stillWanted = (): boolean => s.modelFallback !== undefined && s.modelFallback.notice === notice &&
    s.modelFallback.resolvedAt === undefined;
  if (!stillWanted()) return;
  const fallbackKey = notice !== undefined ? fallbackTurnKey(notice) : undefined;
  const record = (outcome: FallbackRevertOutcome): void =>
    s.pushEvent({ kind: "model_fallback_revert", turnId: pending.turnId, ...(fallbackKey !== undefined ? { fallbackKey } : {}),
      originalModel: pending.originalModel, outcome });
  if (!st) {
    record("failed");
    return;
  }
  if (!conv.isClosed) conv.rearmRootModelObservation();
  const logicalGeneration = s.logicalGeneration;
  void applyModelChange(st, s, pending.originalModel, { override: pending.priorOverride, stillWanted }).then((result) => {
    if (result !== "discarded" && result !== "unwanted" && !s.closed && s.logicalGeneration === logicalGeneration) record(result);
  });
}

function afterQueuedMessages(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function saveChosenPermissionMode(mode: PermissionModeId): void {
  if (mode !== "bypassPermissions") void extensionContext?.globalState?.update(PERMISSION_MODE_KEY, mode);
}

function applyReportedPermissionMode(st: SessionStore | null | undefined, s: Session, reported: string): void {
  const { mode, request, save } = reportedPermissionMode(s.permissionMode, s.permissionModeRequest, reported);
  s.permissionModeRequest = request;
  if (save !== undefined) saveChosenPermissionMode(save);
  if (mode === undefined) return;
  output.appendLine(`[${s.title}] permissionMode: ${s.permissionMode} → ${mode}（CLI の報告）`);
  s.permissionMode = mode;
  st?.post({ type: "modeChanged", tabId: s.tabId, mode });
}

async function requestPermissionMode(
  st: SessionStore | null | undefined,
  s: Session,
  mode: PermissionModeId,
  cliMode: PermissionModeId
): Promise<void> {
  s.permissionMode = mode;
  const conv = s.conversation;
  if (conv === null || conv.isClosed) {
    if (s.starting === null) {
      s.permissionModeRequest = undefined;
      saveChosenPermissionMode(mode);
    } else {
      s.permissionModeRequest = { mode, responded: true };
    }
    st?.post({ type: "modeChanged", tabId: s.tabId, mode });
    return;
  }
  const request: PermissionModeRequest = { mode, responded: false };
  s.permissionModeRequest = request;
  try {
    await conv.setPermissionMode(mode);
  } catch (error) {
    if (s.permissionModeRequest === request) {
      s.permissionModeRequest = undefined;
      s.permissionMode = cliMode;
    }
    st?.post({ type: "modeChanged", tabId: s.tabId, mode: s.permissionMode });
    throw error;
  }
  await afterQueuedMessages();
  if (s.permissionModeRequest === request) {
    if (mode === cliMode) {
      s.permissionModeRequest = undefined;
      saveChosenPermissionMode(mode);
    } else {
      request.responded = true;
    }
  }
  st?.post({ type: "modeChanged", tabId: s.tabId, mode: s.permissionMode });
}

function launchModel(s: Session): string | null | undefined {
  const fallback = s.modelFallback;
  if (fallbackUnresolved(fallback)) return fallback.appliedModel;
  if (typeof s.modelOverride === "string") return s.modelOverride;
  if (fallback !== undefined && (fallback.autoRevert === "applied" || fallback.autoRevert === "deferred")) return fallback.appliedModel;
  return s.initialModel ?? undefined;
}

export async function sendLaisoraInput(s: Session, input: LaisoraInput, text: string): Promise<boolean> {
  if (handoffInProgress(s.tabId)) return false;
  if (conversationAlive(s) && await judgeTranscriptWriteLock(s)) return false;
  try {
    await ensureConversation(s);
  } catch (e) {
    if (e instanceof TranscriptWriteForbiddenError) return false;
    throw e;
  }
  if (s.closed || s.clearing || !s.conversation || handoffInProgress(s.tabId)) return false;
  const sent = s.conversation.send(text, undefined, Date.now(), input);
  s.awaitingLaisoraInput = false;
  if (sent) noteLaisoraWindowInput(s);
  return sent;
}

export async function handleConversationMessage(
  st: SessionStore,
  msg: Extract<WebviewToHost, { type: "send" | "cancelAutoResume" | "interrupt" | "approvalDecision" | "setMode" | "setEffort" | "setModel" | "setRemoteControl" }>,
  target: Session | undefined
): Promise<void> {
  switch (msg.type) {
    case "send": {
      target!.conversation?.cancelAutoResume();
      const clientToken = msg.clientToken;
      const disposition = (
        value: "accepted-human" | "accepted-nonhuman" | "rejected"
      ): void => {
        if (clientToken === undefined) return;
        st.post({
          type: "resumeHydrationState",
          tabId: target!.tabId,
          sendDisposition: { clientToken, disposition: value },
        });
      };
      if (target!.clearing) {
        target!.pushEvent({
          kind: "error",
          message: l10n.t("Cannot send while the conversation is being cleared (wait a moment and resend)."),
          fatal: false,
        });
        disposition("rejected");
        break;
      }
      if (handoffInProgress(target!.tabId)) {
        target!.pushEvent({ kind: "error", message: handoffSendLockedText(), fatal: false });
        disposition("rejected");
        break;
      }
      if (HUMAN_INPUT_INJECTED_TAG_RE.test(msg.text.trimStart()) || parseLaisoraInput(msg.text) !== undefined) {
        target!.pushEvent({
          kind: "error",
          message: l10n.t(
            "Input that starts with a reserved tag (<laisora-…>, <system-reminder>, [LAISORA:…], etc.) cannot be sent. Add text before it or wrap the tag in a code block."
          ),
          fatal: false,
        });
        disposition("rejected");
        break;
      }
      if (target!.awaitingLaisoraInput) {
        target!.pushEvent({
          kind: "error",
          message: l10n.t("LAISORA has not sent its first message to this conversation yet. Send yours after it appears."),
          fatal: false,
        });
        disposition("rejected");
        break;
      }
      const images = pendingAttachments.take(target!.tabId);
      if (images !== undefined) postAttachments(st, target!.tabId);
      const reject = (): void => {
        if (images !== undefined && !target!.closed) {
          pendingAttachments.restore(target!.tabId, images);
          postAttachments(st, target!.tabId);
        } else if (images !== undefined) {
          pendingAttachments.settle(target!.tabId, images);
        }
        disposition("rejected");
      };
      target!.unsentSends.add(reject);
      await inSendOrder(target!, async () => {
        const refuse = (): void => { if (target!.unsentSends.delete(reject)) reject(); };
        if (conversationAlive(target!)) {
          if (await judgeTranscriptWriteLock(target!)) return refuse();
        } else {
          try {
            await ensureConversation(target!);
          } catch (e) {
            refuse();
            if (e instanceof TranscriptWriteForbiddenError) return;
            if (!(e instanceof ConversationFolderMissingError)) throw e;
            reportLaunchFolderMissing(target!, e, true);
            return;
          }
        }
        if (handoffInProgress(target!.tabId) && target!.unsentSends.has(reject)) {
          target!.pushEvent({ kind: "error", message: handoffSendLockedText(), fatal: false });
          return refuse();
        }
        if (!target!.unsentSends.delete(reject)) return;
        if (target!.closed || target!.clearing || target!.conversation === null) {
          reject();
          return;
        }
        if (!target!.conversation.admitSend()) {
          reject();
          return;
        }
        if (!target!.autoTitled) {
          const firstLine = msg.text.trim().split("\n")[0];
          if (firstLine) {
            const hydrating = target!.hydration;
            if (hydrating !== null && hydrating.buffering) {
              hydrating.liveTitleCandidate = firstLine;
            } else {
              target!.title = displayTitleFromSummary(firstLine, target!.tabId);
              target!.autoTitled = true;
              st.post({ type: "tabRenamed", tabId: target!.tabId, title: target!.title });
            }
          }
        }
        if (images !== undefined) pendingAttachments.settle(target!.tabId, images);
        msg.images = images;
        const messageUuid = randomUUID();
        const sentAt = Date.now();
        target!.conversation!.answerPendingQuestionsInChat(msg.text);
        const human = !isNonHumanCommandInput(msg.text);
        if (human) {
          disposition("accepted-human");
          const absorbedInto = target!.conversation!.runningTurnId;
          target!.pushEvent(
            { kind: "user_message", turnId: null, ...(absorbedInto === null ? {} : { absorbedInto }), text: msg.text, images: msg.images, sentAt, uuid: messageUuid, provenance: { path: "live" } },
            undefined,
            { timestamp: sentAt },
            clientToken
          );
        } else {
          disposition("accepted-nonhuman");
        }
        target!.welcome = undefined;
        noteAutoHandoffUserSend(target!);
        noteWaitNotifyHumanInput(target!);
        target!.conversation!.send(msg.text, msg.images, sentAt, false, messageUuid, human);
      });
      break;
    }
    case "cancelAutoResume":
      target!.conversation?.cancelAutoResume();
      signalWaitNotify(target!);
      break;
    case "interrupt": {
      const unsent = [...target!.unsentSends].reverse();
      target!.unsentSends.clear();
      for (const reject of unsent) reject();
      noteLaisoraWindowInput(target!);
      await target!.conversation?.interrupt();
      break;
    }
    case "approvalDecision":
      target!.conversation?.resolveApproval(msg.requestId, msg.behavior, msg.answers, undefined, msg.content);
      break;
    case "setMode":
      await requestPermissionMode(st, target!, msg.mode, target!.permissionMode);
      break;
    case "setEffort": {
      await applyEffortChange(st, target!, msg.effort as NonNullable<Session["effortOverride"]> | null);
      break;
    }
    case "setModel": {
      const s = target!;
      await applyModelChange(st, s, msg.model);
      break;
    }
    case "setRemoteControl":
      await setRemoteControl(target!, msg.enabled, "user");
      break;
  }
}

function restartsAfterSignIn(s: Session): boolean {
  const conv = s.conversation;
  return conv !== null && conv === s.restartAfterSignIn && !conv.isClosed && cliReplaceable(cliActivityOf(s));
}

function processReplaced(s: Session): boolean {
  return s.conversation !== null && (s.conversation.isClosed || restartsAfterSignIn(s));
}

function inSendOrder(s: Session, run: () => Promise<void>): Promise<void> {
  const next = s.sendTail.then(run, run);
  s.sendTail = next.catch(() => {});
  return next;
}

function queueAutomaticInput(s: Session, conv: ClaudeConversation, queue: () => boolean): Promise<boolean> {
  const pending = (): void => {};
  s.unsentSends.add(pending);
  return new Promise<boolean>((resolve) => {
    void inSendOrder(s, async () => {
      let queued = false;
      try {
        const forbidden = s.unsentSends.has(pending) && await judgeTranscriptWriteLock(s);
        queued = !forbidden && s.unsentSends.delete(pending) && s.conversation === conv && !handoffInProgress(s.tabId) && queue();
      } catch (e) {
        output.appendLine(`[${s.title}] automatic input not sent: ${String(e)}`);
      } finally {
        s.unsentSends.delete(pending);
        resolve(queued);
      }
    });
  });
}

function conversationAlive(s: Session): boolean {
  return s.conversation !== null && !processReplaced(s);
}

function crashResumeSessionIdOf(s: Session): string | undefined {
  return processReplaced(s) ? resumableSessionId(s) : undefined;
}

const pendingCliStarts = new WeakMap<Session, { started: Promise<void>; resolve: () => void }>();

export function cliStartOf(s: Session): Promise<void> {
  if (s.conversation && !s.conversation.isClosed) return Promise.resolve();
  let pending = pendingCliStarts.get(s);
  if (pending === undefined) {
    let resolve!: () => void;
    const started = new Promise<void>((r) => { resolve = r; });
    pending = { started, resolve };
    pendingCliStarts.set(s, pending);
  }
  return pending.started;
}

function noteCliStarted(s: Session): void {
  pendingCliStarts.get(s)?.resolve();
  pendingCliStarts.delete(s);
}

function reportLaunchFolderMissing(s: Session, missing: ConversationFolderMissingError, userAction: boolean): void {
  if (s.closed || (!userAction && s.reportedMissingFolder === missing.cwd)) return;
  s.reportedMissingFolder = missing.cwd;
  s.pushEvent({ kind: "error", message: missing.message, fatal: false });
}

export function rejudgeTranscriptWriteLock(s: Session): void {
  if (!s.transcriptWriteLocked || s.closed) return;
  if (conversationAlive(s)) void judgeTranscriptWriteLock(s);
  else void warmup(s);
}

export function warmup(s: Session): Promise<void> {
  if ((s.conversation && !s.conversation.isClosed) || s.closed || s.clearing) return Promise.resolve();
  return ensureConversation(s).catch((e: unknown) => {
    output.appendLine(`[${s.title}] ${sinceActivation()} warmup失敗: ${String(e)}`);
    if (e instanceof ConversationFolderMissingError) reportLaunchFolderMissing(s, e, false);
  });
}

function refreshEffortFromSettings(st: SessionStore | null | undefined, s: Session, conv: ClaudeConversation): void {
  const cwd = !conv.isClosed && s.cwd.length > 0 ? s.cwd : resolveSessionCwd(s);
  if (cwd === undefined) return;
  refreshConfiguredEffort(st, s, cwd, getLaisoraConfiguration().get<Array<"user" | "project" | "local">>("claude.settingSources")!, conv);
}

async function ensureConversation(s: Session): Promise<void> {
  const logicalGeneration = s.logicalGeneration;
  const requestedAt = Date.now();
  if (s.resumePreparation !== null) await s.resumePreparation.ready;
  while (s.starting) await s.starting;
  if (s.closed || s.logicalGeneration !== logicalGeneration) {
    throw logicalSessionChangedError();
  }
  const p = ensureConversationInner(s, requestedAt);
  s.starting = p.catch(() => { s.startMeasurement?.startFailed(); }).then(() => {
    s.starting = null;
  });
  return p;
}

async function ensureConversationInner(s: Session, requestedAt: number): Promise<void> {
  const innerT0 = Date.now();
  const logicalGenerationAtStart = s.logicalGeneration;
  const crashResumeSessionId = crashResumeSessionIdOf(s);
  if (s.conversation !== null && processReplaced(s)) {
    if (!s.conversation.isClosed) s.detachedConversationIds.add(s.conversation.conversationId);
    s.restartAfterSignIn = undefined;
    s.guardrailRunner.settleConversationLost();
    void s.conversation.dispose();
    s.conversation = null;
    s.generation += 1;
    s.clearLiveDelegations();
    s.backgroundActivity = createBackgroundActivityState();
    const settledGuardrail = clearProcessEphemeral(s.guardrail);
    pruneRetractedLiveIds(s.liveGuardrailSignalIds, s.guardrail, settledGuardrail);
    s.guardrail = settledGuardrail;
    s.lastContextTotalTokens = null;
  }
  if (s.conversation) return;

  s.modelsFromLastRun = s.models.length > 0;

  const cfg = getLaisoraConfiguration();
  const settingSources = cfg.get<Array<"user" | "project" | "local">>("claude.settingSources")!;
  const cwd = resolveSessionCwd(s);
  if (!cwd) {
    throw new Error(l10n.t("The working directory could not be determined (open a workspace or set laisora.defaultCwd)."));
  }
  s.cwd = cwd;
  const missingFolder = launchFolderMissing(cwd);
  if (missingFolder !== undefined) throw missingFolder;
  s.reportedMissingFolder = undefined;
  const launchSettings = await resolveClaudeSettings(cwd, settingSources);
  if (noteTranscriptWriteLock(s, transcriptWriteLockOf(launchSettings))) throw new TranscriptWriteForbiddenError();

  invalidateClaudeCodeSettingsCache();
  if (s.initialModel === undefined) {
    s.initialModel = cfg.get<string>("claude.initialModel")!.trim() || null;
  }
  s.effectiveModel = launchModel(s);
  s.effectiveEffort = undefined;

  const orchestrationSettings = orchestrationSettingsOf(cfg);
  const todoEnabled = todoFeatureEnabled(cfg);
  const todoLinkedItem = todoEnabled ? await todoLinkedItemAtStart(s) : undefined;
  if (s.closed || s.logicalGeneration !== logicalGenerationAtStart) {
    throw logicalSessionChangedError();
  }
  const launchPermissionMode = s.permissionMode;
  const conv = new ClaudeConversation({
    cwd,
    knownBackgroundTask: taskId => knownBackgroundTask(s.workModel, s.hydration, taskId),
    resumeSessionId: s.resumeSessionId ?? crashResumeSessionId,
    model: s.effectiveModel ?? undefined,
    effort: s.effortOverride ?? undefined,
    permissionMode: launchPermissionMode,
    settingSources,
    transcriptRetention: transcriptRetentionSettings((key) => cfg.get<unknown>(key)),
    remoteControlAtStartup: cfg.get<boolean>("claude.remoteControlAtStartup")!,
    waitNotify: waitNotifyLaunchOptions(s),
    chromeIntegration: chromeIntegrationEnabled((key) => cfg.get<unknown>(key)),
    mcpElicitation: mcpElicitationEnabled((key) => cfg.get<unknown>(key)),
    progressTracking: normalizeProgressTracking(cfg.get<string>("progressTracking")!),
    claudeCodeExecutablePath: configuredClaudeExecutablePath(cfg),
    apiKeyPolicy: configuredApiKeyPolicy(cfg),
    fileLinkInstruction: cfg.get<boolean>("claude.fileLinkInstruction")! !== false,
    planInstruction: cfg.get<boolean>("claude.planInstruction")! !== false,
    closingSummary: closingSummaryEnabled((key) => cfg.get<unknown>(key)),
    continuedWorkSummary: () => s.continuedWorkSummary,
    askQualityCheck: cfg.get<boolean>("claude.askQualityCheck") === true,
    todoStore: todoEnabled ? hostTodoStore() : undefined,
    todoLinkedItem,
    ...(todoLinkedItem?.parent ? { todoParentDecisions: (sessionId: string) => todoParentDecisionsFor(todoLinkedItem.id, sessionId) } : {}),
    migrationTools,
    planLaunchVerdict: description => numberedLaunchVerdict(s.evidenceIndex.timeBuckets, description),
    planResumeVerdict: (to, namedToolUseId, toolUseId, summary) => resumeVerdict(s.evidenceIndex.timeBuckets, to, namedToolUseId, toolUseId,
      id => isRunningLane(s.workModel, id), summary),
    planCompletionVerdict: (toolName, input, toolUseId, admittedLaunches) => completionVerdict(s.evidenceIndex.timeBuckets, toolName, input, toolUseId,
      id => isRunningLane(s.workModel, id), admittedLaunches),
    ...orchestrationSettings,
    externalModels: cachedExternalModels(),
    orchestrationRunsDirectory: orchestrationRunsDirectoryOf(extensionContext?.globalStorageUri?.fsPath),
    orchestrationPluginDirectory: orchestrationPluginDirectoryOf(extensionContext?.globalStorageUri?.fsPath),
    rosterEvidenceDirectory: store?.rosterEvidenceDirectory,
    onOrchestrationChanged: () => {
      if (s.conversation === conv) postOrchestrationView(s);
    },
    onCliVersion: (version) => noteRunningExecutorVersion("claude", version),
    onBridgeState: (connection) => noteBridgeState(s, conv, connection),
    sendBlocked: () => handoffInProgress(s.tabId) || s.transcriptWriteLocked,
    orderInput: (queue: () => boolean): Promise<boolean> => queueAutomaticInput(s, conv, queue),
    onSessionWritesLost: (loss) => {
      const failed = (error: unknown): void => output.appendLine(`[${s.title}] could not save the lost-writes mark: ${String(error)}`);
      void Promise.resolve().then(() => recordWritesLost(extensionContext?.globalState, loss, Date.now())).then(undefined, failed);
    },
    interruptForceKillTimeoutMs: cfg.get<number>("interruptForceKillTimeoutMs")!,
    onEvent: (raw, conversationId, meta) => {
      const own = conversationId === s.expectedConversationId && !s.closed;
      if (raw.kind === "permission_mode_reported") {
        if (own) applyReportedPermissionMode(store, s, raw.mode);
        return;
      }
      if (raw.kind === "session_writes_lost" && !writesLostNoticeOn()) return;
      if (own && raw.kind === "auth_status") s.reportedInvalidConfig = undefined;
      if (own && raw.kind === CONFIG_FILE_INVALID) {
        const failure = { path: raw.path, backup: raw.backup, backupPath: raw.backupPath };
        const shown = invalidConfigNoticeShown(s.reportedInvalidConfig, failure, conv.runningTurnId !== null);
        s.reportedInvalidConfig = failure;
        if (!shown) return;
      }
      const ev = own ? noteFallbackRevert(s, conv, raw) : raw;
      if (
        ev.kind === "auth_status" &&
        conversationId === s.expectedConversationId
      ) {
        if (typeof ev.auth?.model === "string" && ev.auth.model.length > 0) {
          s.effectiveModel = ev.auth.model;
          observeLaunchModel(store, s, conv, ev.auth.model);
        }
        s.effectiveEffort = ev.auth?.effort ?? undefined;
        rederiveConfiguredEffort(store, s);
      }
      s.pushEvent(ev, conversationId, meta);
      if (own && ev.kind === "conversation_closed") noteRemoteControlClosed(s, conv);
      if (own && ev.kind === "auth_status") flushRemoteControlRecord(s);
      if (own) s.guardrailRunner.noteTurnEvent(ev.kind);
      if (own) noteAutoHandoffEvent(s, ev);
      if (own) noteWaitNotifyEvent(s, ev);
      if (own) settleFallbackRevert(store, s, conv, ev);
      if (own && todoEnabled) noteTodoConversationEvent(s, ev);
      if (own && TURN_END_KINDS.has(ev.kind)) settleTodoReplyStart(s, ev.kind === "turn_completed");
      if (own && ev.kind === "turn_failed" && ev.errorKind === "account" && isAccountErrorReason(ev.reason) && claudeAiSignInExpired(ev.reason, s.auth)) s.restartAfterSignIn = conv;
      if (TURN_END_KINDS.has(ev.kind)) noteCliUpdateOpportunity();
      if (own && TURN_END_KINDS.has(ev.kind) && s.unpersistedChosenTitle !== null) void flushChosenTitle(s);
      if (ev.kind === "auth_status" && conversationId === s.expectedConversationId && ev.auth?.billingRealm === "api") {
        store?.post({
          type: "tabNotice",
          tabId: s.tabId,
          text: l10n.t(
            "Authenticated with an API key (billed to the API, not your subscription). To use your subscription, remove ANTHROPIC_API_KEY or set the API key policy to subscription only."
          ),
        });
      }
    },
    onApprovalRequest: (req) =>
      new Promise((resolve) => {
        conv.registerPendingApproval(req.requestId, req.toolName, resolve, req.toolUseId);
      }),
    log: (m) => output.appendLine(`[${s.title}] ${m}`),
  });
  try {
    s.expectedConversationId = conv.conversationId;
    s.launchModelCheck = typeof s.effectiveModel === "string" && s.effectiveModel !== "default"
      ? { conversation: conv, requested: s.effectiveModel, listSettled: false }
      : undefined;
    const convStartT0 = Date.now();
    s.cliStartedAt = convStartT0;
    await conv.start();
    const startedAt = Date.now();
    const startBreakdown = conv.startBreakdown();
    output.appendLine(
      `[${s.title}] ${sinceActivation()} CLI 起動: ${startedAt - requestedAt}ms` +
        `（待ち ${innerT0 - requestedAt}ms / 設定 ${convStartT0 - innerT0}ms / start ${startedAt - convStartT0}ms` +
        `${startBreakdown === undefined ? "" : ` = ${startBreakdown}`}）`
    );
    if (s.closed || s.logicalGeneration !== logicalGenerationAtStart) {
      void conv.dispose();
      throw logicalSessionChangedError();
    }
    s.conversation = conv;
    noteCliStarted(s);
    void startRemoteControlAtLaunch(s, conv);
    if (s.permissionMode !== launchPermissionMode) {
      void requestPermissionMode(store, s, s.permissionMode, launchPermissionMode).catch((e: unknown) =>
        output.appendLine(`[${s.title}] setPermissionMode 失敗: ${String(e)}`));
    }
    void flushChosenTitle(s);
    postOrchestrationView(s);
    if (todoLinkedItem) postTodoSnapshot();
    refreshConfiguredEffort(store, s, cwd, settingSources, conv, launchSettings);
    void conv.supportedCommands().then((cmds) => {
      if (s.conversation !== conv || cmds.length === 0) return;
      s.applyCommandList(cmds);
    });
    void conv.supportedModels().then((models) => {
      if (s.closed || s.conversation !== conv) return;
      applyLiveDiscoveredModels(s, models);
      rederiveConfiguredEffort(store, s);
      if (s.models.length > 0) store?.post(modelsMessage(s));
      output.appendLine(
        `[${s.title}] ${sinceActivation()} モデル一覧: ${s.models.length}件（起動要求から ${Date.now() - requestedAt}ms / start 後 ${Date.now() - startedAt}ms）`
      );
      observeLaunchModel(store, s, conv, undefined, models.length > 0);
      if (models.length > 0) noteCliUpdateOpportunity(true);
    });
    const startMeasurement = s.startMeasurement;
    if (startMeasurement?.pending) await startMeasurement.measure(conv);
  } catch (e) {
    void conv.dispose();
    throw e;
  }
}
