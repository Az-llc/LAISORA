import { configurationDefault, configurationRegistered, LAISORA_COMMANDS, windowMissesContributedSettings } from "./configuration-defaults";
import { ACCENT_SETTING_KEYS, isAccentSettingValue, readAccentSettings, type AccentSetting, type AccentSettings } from "./accent";
import { createHash } from "node:crypto";
import { redactAbsolutePaths } from "./path-redaction";
import { conductorInstruction, estimateTokens, resolveOrchestrationRoster, orchestrationExternalTargets } from "./orchestration-roster";
import { listClaudeModels, detectClaudeExecutor, relabelRememberedClaudeModels } from "./orchestration-claude";
import { EXECUTORS, EXTERNAL_TIMEOUT_SETTING_KEY, executorMap, MODEL_LIST_REASON, PROBE_REASON, type ExecutorId } from "./orchestration-executors";
import { configuredSystemAppExtensions, FILE_LINK_OPEN_SETTING_KEYS, fileLinkOpenSettingsOf } from "./file-link-settings";
import { CLI_AUTO_UPDATE_SETTINGS, cliAutoUpdateEnabled } from "./cli-update-policy";
import { compareSemVer, parseSemVer } from "./semver";
import { detectExternalExecutor, listExternalModels } from "./orchestration-external";
import { externalExecutorName, externalTimeoutMinutesOf, isExternalModels, isExternalTimeout, type ExternalDetection, type ExternalModels, type ExternalModelsState } from "./orchestration-roster";
import { DEFAULT_ORCHESTRATION_ROSTER, buildRecommendedClaudeRoster, isOrchestrationSettingRoster, orchestrationSettingRows, recommendedOrchestrationRoster, recommendedRosterChanges, type OrchestrationSettingRow } from "./orchestration-roster";
import * as vscode from "vscode";
import { openSignInTerminal } from "./claude-sign-in";
import { resolveHandoffAutoSettings } from "./handoff-auto";
import { resolveWaitNotifySettings, type WaitNotifyGate } from "./wait-notify";
import { hostClaudeTelemetryDisabled, settingsEnvObject } from "./claude-env";
import {
  HANDOFF_AUTO_SETTING_KEYS,
  WAIT_NOTIFY_SETTING_KEYS,
  isHandoffAutoSettingValue,
  isWaitNotifySettingValue,
  type WaitNotifySettingName,
  type WaitNotifySettings,
  normalizeComposerSendKey,
  type HandoffAutoSettingName,
  type ApiKeyPolicy,
  type ComposerSendKey,
  type FileLinkSetting,
  type HostToSettingsPage,
  isWelcomeText,
  isWelcomeTipMark,
  type WelcomeOpen,
  type WelcomeSetting,
  type WelcomeSettings,
  type WelcomeState,
  type HostToWebview,
  type SettingWriteFailure,
  type WebviewToHost,
} from "./protocol";
import * as l10n from "@vscode/l10n";
import { configuredApiKeyPolicy, configuredSettingSources, configuredClaudeExecutablePath, configuredDisplayName, configuredEventLimit, existingFolderOrHome, getLaisoraConfiguration, invalidateClaudeCodeSettingsCache, readClaudeCodeSettings, writesLostNoticeOn } from "./claude-settings";
import { isEventLimit } from "./event-limits";
import { TRANSCRIPT_RETENTION_DAYS_KEY, configuredTranscriptRetentionDays, isTranscriptRetentionDays, transcriptRetentionFallback } from "./transcript-retention";
import { CHROME_INTEGRATION_SETTING_KEY, chromeIntegrationEnabled } from "./chrome-integration";
import { MCP_ELICITATION_SETTING_KEY, mcpElicitationEnabled } from "./elicitation";
import { WRITES_LOST_NOTICE_SETTING_KEY } from "./session-writes-lost";
import { invalidConfigOpenPath, type InvalidConfigEventRef, type InvalidConfigOpenTarget } from "./invalid-config-file";
import { CLOSING_SUMMARY_SETTING_KEY, closingSummaryEnabled } from "./closing-summary";
import { DISPLAY_NAME_SETTING_KEY, isDisplayName } from "./display-name";
import { extensionContext, output, store } from "./host-context";
import { ADDITIONAL_MODELS_KEY, additionalClaudeModelIds, isClaudeVersionId, recomputeModelRows, modelsMessage } from "./gateway-models";
import { restoreTabsOnStartupEnabled } from "./session-list-wiring";
import { TODO_ENABLED_SETTING } from "./todo-store";
import { WORK_STAGE_ENABLED_SETTING, workStageCastSettingKey, workStageChoices, workStagePresent } from "./work-stage-host";
import { workStageCastOf, workStageCastWrite, type WorkStageCast, type WorkStageCastSetting } from "./work-stage-cast";
import { todoFeatureEnabled } from "./todo-surface";
import { EDIT_SUMMARY_SETTING } from "./edit-summary";
import { RESTORE_MAXIMIZED_PANEL_SETTING, restoreMaximizedPanelOn } from "./maximized-panel-host";
import { replyShapeStatus } from "./reply-shape-host";
import { REMOTE_CONTROL_CARD_SETTING } from "./remote-control";
import { IMPROVEMENT_MENU_SETTING } from "./improvement-brief";
import { GUARD_ENABLED_SETTING, MEMORY_BLOCK_PROJECT_TYPE_SETTING, placementOf, placementSettingsOf } from "./placement-line";
import { welcomeNews, welcomeTips } from "./welcome-content";
import { laterWelcomeVersion, nextWelcomeTip, welcomeNewsVersion } from "./welcome-rules";
import { enabledUnlessFalse } from "./setting-enabled";
import { errorText } from "./error-text";
import { isReplyFormatSettingValue, REPLY_FORMAT_SETTING_KEYS, resolveReplyFormatSettings, type ReplyFormatSetting, type ReplyFormatSettings, VSCODE_CHAT_FONT_SIZE_SETTING } from "./reply-format-settings";

export function editSummarySettingEnabled(): boolean {
  return getLaisoraConfiguration().get<boolean>(EDIT_SUMMARY_SETTING) === true;
}

export const REPLY_FIGURES_SETTING = "replyFigures.enabled";

export function replyFiguresEnabled(): boolean {
  return getLaisoraConfiguration().get<boolean>(REPLY_FIGURES_SETTING) === true;
}

export function replyFormatSettings(): ReplyFormatSettings {
  const cfg = getLaisoraConfiguration();
  return resolveReplyFormatSettings((key) => cfg.get<unknown>(key), vscode.workspace.getConfiguration().get<unknown>(VSCODE_CHAT_FONT_SIZE_SETTING));
}

export async function writeReplyFormatSetting(setting: ReplyFormatSetting, value: unknown): Promise<SettingWriteFailure | undefined> {
  return isReplyFormatSettingValue(setting, value) ? updateUserSetting(REPLY_FORMAT_SETTING_KEYS[setting], value) : undefined;
}

export function improvementMenuEnabled(): boolean {
  return enabledUnlessFalse(getLaisoraConfiguration().get<boolean>(IMPROVEMENT_MENU_SETTING));
}

function workStageEnabled(): boolean {
  return getLaisoraConfiguration().get<boolean>(WORK_STAGE_ENABLED_SETTING) === true;
}

function workStageCast(): WorkStageCast {
  const cfg = getLaisoraConfiguration();
  return workStageCastOf((setting) => cfg.get<unknown>(workStageCastSettingKey(setting)), workStageChoices(),
    (setting) => configurationDefault<unknown>(workStageCastSettingKey(setting)));
}

export function remoteControlCardEnabled(): boolean {
  return enabledUnlessFalse(getLaisoraConfiguration().get<boolean>(REMOTE_CONTROL_CARD_SETTING));
}

export function waitNotifyGate(): WaitNotifyGate {
  const cfg = getLaisoraConfiguration();
  const userSettingsEnv = configuredSettingSources().includes("user") ? settingsEnvObject(readClaudeCodeSettings().env) : undefined;
  return resolveWaitNotifySettings((key) => cfg.get<unknown>(key), hostClaudeTelemetryDisabled(userSettingsEnv));
}

export function waitNotifySettings(): WaitNotifySettings {
  return waitNotifyGate().settings;
}

function waitNotifyState(): { waitNotify: WaitNotifySettings; waitNotifyTelemetryOff?: true } {
  invalidateClaudeCodeSettingsCache();
  const gate = waitNotifyGate();
  return { waitNotify: gate.settings, ...(gate.telemetryOff ? { waitNotifyTelemetryOff: true } : {}) };
}

export const WELCOME_SETTING_KEYS: Record<WelcomeSetting, string> = { showNews: "welcome.showNews", showTips: "welcome.showTips" };
export const WELCOME_DISMISSED_NEWS_KEY = "laisora.welcome.dismissedNewsVersion";
export const WELCOME_LAST_TIP_KEY = "laisora.welcome.lastTip";
const WELCOME_TIP_ID_NAMES = { menuGlyph: "", handoffItem: "", appearanceSection: "", historyButton: "" };

export function welcomeSettingChanged(affects: (key: string) => boolean): boolean {
  return Object.values(WELCOME_SETTING_KEYS).some(affects);
}

export function welcomeSettings(): WelcomeSettings {
  const cfg = getLaisoraConfiguration();
  return { showNews: enabledUnlessFalse(cfg.get<boolean>(WELCOME_SETTING_KEYS.showNews)), showTips: enabledUnlessFalse(cfg.get<boolean>(WELCOME_SETTING_KEYS.showTips)) };
}

function dismissedNewsVersion(): string | undefined {
  const dismissed = extensionContext?.globalState.get<unknown>(WELCOME_DISMISSED_NEWS_KEY);
  return isWelcomeText(dismissed) ? dismissed : undefined;
}

function welcomeState(): WelcomeState {
  const dismissed = dismissedNewsVersion();
  return { ...welcomeSettings(), ...(dismissed === undefined ? {} : { dismissedNewsVersion: dismissed }) };
}

export function openWelcome(): WelcomeOpen | undefined {
  const context = extensionContext;
  if (!context) return undefined;
  const running = context.extension?.packageJSON?.version as unknown;
  const newsVersion = typeof running === "string" ? welcomeNewsVersion(running, welcomeNews(), dismissedNewsVersion()) : undefined;
  const last = context.globalState.get<unknown>(WELCOME_LAST_TIP_KEY);
  const tip = nextWelcomeTip(isWelcomeTipMark(last) ? last : undefined, welcomeTips(WELCOME_TIP_ID_NAMES).map((entry) => entry.id));
  if (tip !== undefined) void context.globalState.update(WELCOME_LAST_TIP_KEY, tip);
  return { openedAt: Date.now(), roll: Math.random(), ...(newsVersion === undefined ? {} : { newsVersion }), ...(tip === undefined ? {} : { tipId: tip.id }) };
}

export async function welcomeActionMessage(msg: Extract<WebviewToHost, { type: "welcomeAction" }>): Promise<void> {
  if (msg.action === "hideTips") {
    const failure = await updateUserSetting(WELCOME_SETTING_KEYS.showTips, false);
    if (failure === undefined) return;
    void vscode.window.showWarningMessage(l10n.t("LAISORA: Could not save the setting."));
  } else {
    const state = extensionContext?.globalState;
    for (const session of store?.sessions.values() ?? []) {
      if (session.welcome?.newsVersion === msg.version) session.welcome = { ...session.welcome, newsVersion: undefined };
    }
    if (state && laterWelcomeVersion(msg.version, dismissedNewsVersion())) {
      await state.update(WELCOME_DISMISSED_NEWS_KEY, msg.version);
    }
  }
  store?.post(userSettingsMessage());
}

export async function writeWelcomeSetting(setting: WelcomeSetting, enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(WELCOME_SETTING_KEYS[setting], enabled);
}

export function accentSettings(): AccentSettings {
  const cfg = getLaisoraConfiguration();
  return readAccentSettings((key) => cfg.get<unknown>(key));
}

export async function writeAccentSetting(setting: AccentSetting, value: string): Promise<SettingWriteFailure | undefined> {
  return isAccentSettingValue(setting, value) ? updateUserSetting(ACCENT_SETTING_KEYS[setting], value) : undefined;
}

export async function writeDisplayName(value: string): Promise<SettingWriteFailure | undefined> {
  return isDisplayName(value) ? updateUserSetting(DISPLAY_NAME_SETTING_KEY, value) : undefined;
}

function commonSettingsFields() {
  return {
    appearance: accentSettings(),
    displayName: configuredDisplayName(),
    composerSendKey: normalizeComposerSendKey(getLaisoraConfiguration().get<string>("composer.sendKey")!),
    editSummaryEnabled: editSummarySettingEnabled(),
    replyFiguresEnabled: replyFiguresEnabled(),
    replyFormat: replyFormatSettings(),
    remoteControlCard: remoteControlCardEnabled(),
    improvementMenu: improvementMenuEnabled(),
  };
}

export function userSettingsMessage(): Extract<HostToWebview, { type: "userSettings" }> {
  return {
    type: "userSettings",
    ...commonSettingsFields(),
    askQualityCheck: askQualityCheckEnabled(getLaisoraConfiguration()),
    waitNotify: waitNotifySettings().enabled,
    welcome: welcomeState(),
    workStage: workStagePresent() && workStageEnabled(),
    ...(workStagePresent() ? { workStageCast: workStageCast() } : {}),
  };
}

export const ASK_QUALITY_CHECK_SETTING = "claude.askQualityCheck";

export function askQualityCheckEnabled(cfg: vscode.WorkspaceConfiguration): boolean {
  return cfg.get<boolean>(ASK_QUALITY_CHECK_SETTING) === true;
}

export const FILE_LINK_SETTING_KEYS: Record<FileLinkSetting, string> = {
  ...FILE_LINK_OPEN_SETTING_KEYS,
  fileLinkInstruction: "claude.fileLinkInstruction",
  planInstruction: "claude.planInstruction",
  termInstruction: "claude.termInstruction",
  closingSummary: CLOSING_SUMMARY_SETTING_KEY,
  chromeIntegration: CHROME_INTEGRATION_SETTING_KEY,
  mcpElicitation: MCP_ELICITATION_SETTING_KEY,
  writesLostNotice: WRITES_LOST_NOTICE_SETTING_KEY,
  restoreMaximizedPanel: RESTORE_MAXIMIZED_PANEL_SETTING,
};

export function instructionSettingsOf(cfg: vscode.WorkspaceConfiguration) {
  return {
    fileLinkInstruction: enabledUnlessFalse(cfg.get<boolean>(FILE_LINK_SETTING_KEYS.fileLinkInstruction)),
    planInstruction: enabledUnlessFalse(cfg.get<boolean>(FILE_LINK_SETTING_KEYS.planInstruction)),
    termInstruction: enabledUnlessFalse(cfg.get<boolean>(FILE_LINK_SETTING_KEYS.termInstruction)),
  };
}

export function orchestrationSettingsOf(cfg: vscode.WorkspaceConfiguration) {
  const placementSettings = placementSettingsOf(cfg);
  return {
    orchestrationEnabled: cfg.get<boolean>("orchestration.enabled") === true,
    guardEnabled: placementSettings.guardEnabled,
    memoryBlockProjectType: placementSettings.blockProjectType,
    orchestrationAgents: cfg.get<unknown>("orchestration.agents"),
    externalTimeoutMinutes: externalTimeoutMinutesOf(cfg.get<unknown>(EXTERNAL_TIMEOUT_SETTING_KEY)),
    conductorPolicy: cfg.get<string>("orchestration.conductorPolicy")!,
  };
}

let externalDetection: Record<ExecutorId, ExternalDetection> = executorMap(() => ({ state: "checking" }));
const knownVersions: Partial<Record<ExecutorId, string>> = {};
let detectionPending: Promise<void> | undefined;
const detectionListeners = new Set<() => void>();
let externalModels: ExternalModels = executorMap(() => ({ state: "checking" }));
const MODEL_LIST_CACHE_KEY = "laisora.executorModelLists.v1";
type RememberedModelList = { models: Extract<ExternalModelsState, { state: "ok" }>["models"]; fetchedAt: number };
let rememberedModelLists: Partial<Record<ExecutorId, RememberedModelList>> = {};
let modelListStorage: vscode.Memento | undefined;
let modelListSave: Promise<void> = Promise.resolve();
function saveRememberedModelLists(): Promise<void> {
  const saved = structuredClone(rememberedModelLists), storage = modelListStorage;
  modelListSave = modelListSave.then(async () => { await storage?.update(MODEL_LIST_CACHE_KEY, saved); })
    .catch(() => { output.appendLine("R-ORC-39: model-list cache could not be saved"); });
  return modelListSave;
}
function loadRememberedModelLists(): void {
  const storage = extensionContext?.globalState;
  if (!storage || modelListStorage === storage) return;
  modelListStorage = storage;
  rememberedModelLists = {};
  const saved = storage.get<Partial<Record<ExecutorId, RememberedModelList>>>(MODEL_LIST_CACHE_KEY);
  externalModels = executorMap(id => {
    const entry = saved?.[id];
    const list = entry && { state: "ok" as const, models: entry.models, fetchedAt: entry.fetchedAt };
    if (!list || !entry.fetchedAt || !isExternalModels(executorMap(() => list))) return { state: "checking" };
    if (id === "claude") list.models = relabelRememberedClaudeModels(list.models);
    rememberedModelLists[id] = { models: structuredClone(list.models), fetchedAt: entry.fetchedAt };
    return list;
  });
}
export function cachedExternalModels(): ExternalModels {
  loadRememberedModelLists();
  return structuredClone(externalModels);
}
export function knownExecutorVersion(id: ExecutorId): string | undefined {
  return knownVersions[id];
}
export function noteExecutorVersion(id: ExecutorId, version: string): void {
  knownVersions[id] = version;
  const detected = externalDetection[id];
  if (detected.state === "found") externalDetection[id] = { state: "found", path: detected.path, version };
}
export function noteRunningExecutorVersion(id: ExecutorId, version: string): void {
  const known = parseSemVer(knownVersions[id]), running = parseSemVer(version);
  if (known && running && compareSemVer(running, known) < 0) return;
  noteExecutorVersion(id, version);
}

let detectorOverride: typeof detectExternalExecutor | undefined;
let claudeListerOverride: typeof listClaudeModels | undefined;
let claudeDetectorOverride: typeof detectClaudeExecutor | undefined;
let externalListerOverride: typeof listExternalModels | undefined;
export function setExternalDetectorForTest(detect: typeof detectExternalExecutor | undefined, list?: typeof listExternalModels, claudeList?: typeof listClaudeModels, claudeDetect?: typeof detectClaudeExecutor): void {
  detectorOverride = detect;
  externalListerOverride = list;
  claudeListerOverride = claudeList;
  claudeDetectorOverride = claudeDetect;
}

export function refreshExternalDetection(detect = detectorOverride ?? detectExternalExecutor, onChange?: () => void): Promise<void> {
  if (onChange) detectionListeners.add(onChange);
  if (detectionPending) return detectionPending;
  loadRememberedModelLists();
  const policy = configuredApiKeyPolicy();
  externalDetection = executorMap(() => ({ state: "checking" }));
  externalModels = executorMap(id => {
    const remembered = rememberedModelLists[id];
    return remembered ? { state: "ok", ...remembered, refresh: "checking" } : { state: "checking" };
  });
  const executors = Object.values(EXECUTORS).map(({ id }) => id);
  const configuredPath = configuredClaudeExecutablePath(getLaisoraConfiguration());
  const cwd = existingFolderOrHome(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
  detectionPending = Promise.all(executors.map(async (executor) => {
      const started = Date.now();
      let detected: ExternalDetection;
      try { detected = await (executor === "claude" ? (claudeDetectorOverride ?? detectClaudeExecutor)(configuredPath, policy) : detect(executor, policy)); }
      catch { detected = { state: "failed", path: "", reason: `${PROBE_REASON.spawnErrorPrefix}UNKNOWN` }; }
      const reason = detected.state === "failed" ? detected.reason : detected.state === "found" ? detected.versionNote : undefined;
      if (reason) output.appendLine(`R-ORC-20: ${externalExecutorName(executor)} detection ${reason} elapsed=${Date.now() - started}ms`);
      externalDetection[executor] = detected;
      if (detected.state === "found" && detected.version) knownVersions[executor] = detected.version;
      for (const listener of detectionListeners) listener();
      let list: ExternalModelsState;
      try {
        list = detected.state === "notInstalled" ? { state: "failed", reason: MODEL_LIST_REASON.notInstalled } : await (executor === "claude"
          ? (claudeListerOverride ?? listClaudeModels)(cwd, (message) => output.appendLine(message), { apiKeyPolicy: policy, claudeCodeExecutablePath: configuredPath })
          : (externalListerOverride ?? listExternalModels)(executor, policy));
      } catch { list = { state: "failed", reason: MODEL_LIST_REASON.failed }; }
      if (list.state === "ok") {
        const remembered = { models: structuredClone(list.models), fetchedAt: Date.now() };
        rememberedModelLists[executor] = remembered;
        externalModels[executor] = { state: "ok", ...remembered };
      } else {
        const reason = list.state === "failed" ? list.reason : MODEL_LIST_REASON.failed;
        output.appendLine(`R-ORC-12: ${externalExecutorName(executor)} ${reason}`);
        const remembered = rememberedModelLists[executor];
        externalModels[executor] = remembered ? { state: "ok", ...remembered, refresh: "failed", refreshReason: reason } : { state: "failed", reason };
      }
      for (const listener of detectionListeners) listener();
      if (list.state === "ok") await saveRememberedModelLists();
    })).then(() => undefined).finally(() => { detectionPending = undefined; detectionListeners.clear(); });
  return detectionPending;
}

export function projectConductorPreview(policy?: string): { text: string; tokens: number } {
  const cfg = getLaisoraConfiguration();
  const settings = orchestrationSettingsOf(cfg);
  const roster = resolveOrchestrationRoster(settings.orchestrationAgents).roster;
  const text = settings.orchestrationEnabled
    ? conductorInstruction(roster, policy ?? settings.conductorPolicy, orchestrationExternalTargets(roster, externalModels), externalModels,
      placementOf(placementSettingsOf(cfg)).line)
    : l10n.t("The agent roster is disabled, so no instruction is added.");
  return { text, tokens: estimateTokens(text) };
}

export function settingsStateMessage(): Extract<HostToSettingsPage, { type: "settingsState" }> {
  loadRememberedModelLists();
  const cfg = getLaisoraConfiguration();
  const orchestration = orchestrationSettingsOf(cfg);
  const rosters = rosterSettingsOf(cfg);
  const claudeCodeSettings = readClaudeCodeSettings(true);
  return {
    type: "settingsState",
    conductorPreview: projectConductorPreview(),
    recommendedRosterSame: recommendedRosterPlan().changes.every((change) => change.change === "same"),
    ...commonSettingsFields(),
    openWithSystemApp: configuredSystemAppExtensions(),
    externalTimeoutMinutes: orchestration.externalTimeoutMinutes,
    externalDetection: structuredClone(externalDetection),
    externalModels: cachedExternalModels(),
    orchestrationEnabled: orchestration.orchestrationEnabled,
    guardEnabled: orchestration.guardEnabled,
    memoryBlockProjectType: orchestration.memoryBlockProjectType,
    todoEnabled: todoFeatureEnabled(cfg),
    ...(workStagePresent() ? { workStage: { enabled: workStageEnabled(), cast: workStageCast(), characters: [...workStageChoices().characters], rooms: [...workStageChoices().rooms] } } : {}),
    reloadNeeded: settingsReloadNeeded(cfg),
    replyShape: replyShapeStatus(),
    welcome: welcomeSettings(),
    handoffAuto: resolveHandoffAutoSettings((key) => cfg.get<unknown>(key)),
    ...waitNotifyState(),
    orchestrationAgents: rosters.current,
    orchestrationDefaults: rosters.defaults,
    conductorPolicy: orchestration.conductorPolicy,
    conductorPolicyDefault: configurationDefault<string>("orchestration.conductorPolicy"),
    apiKeyPolicy: configuredApiKeyPolicy(cfg),
    restoreTabsOnStartup: restoreTabsOnStartupEnabled(),
    cliAutoUpdate: executorMap((id) => cliAutoUpdateEnabled(cfg, id)),
    eventLimit: configuredEventLimit(),
    ...transcriptRetentionDaysState(cfg),
    transcriptRetentionFallback: transcriptRetentionFallback(cfg.get<string[]>("claude.settingSources")!, claudeCodeSettings.cleanupPeriodDays),
    initialModel: cfg.get<string>("claude.initialModel")!.trim(),
    autoContinueAtUsageLimit: claudeCodeSettings.autoContinueAtUsageLimit !== false,
    ...instructionSettingsOf(cfg),
    closingSummary: closingSummaryEnabled((key) => cfg.get<unknown>(key)),
    chromeIntegration: chromeIntegrationEnabled((key) => cfg.get<unknown>(key)),
    mcpElicitation: mcpElicitationEnabled((key) => cfg.get<unknown>(key)),
    writesLostNotice: writesLostNoticeOn(),
    restoreMaximizedPanel: restoreMaximizedPanelOn(),
    ...fileLinkOpenSettingsOf(cfg),
  };
}

const UNREGISTERED_SETTING_ERROR_CODE = "ERROR_UNKNOWN_KEY";
const UNREGISTERED_SETTING_MESSAGE = /is not a registered configuration/i;

function isUnregisteredSetting(key: string, error: unknown): boolean {
  if ((error as { code?: unknown } | undefined)?.code === UNREGISTERED_SETTING_ERROR_CODE) return true;
  if (UNREGISTERED_SETTING_MESSAGE.test(errorText(error))) return true;
  try {
    const cfg = getLaisoraConfiguration();
    return typeof cfg.inspect === "function" && !configurationRegistered((k) => cfg.inspect(k), key);
  } catch {
    return false;
  }
}

function settingsReloadNeeded(cfg: vscode.WorkspaceConfiguration): boolean {
  return windowMissesContributedSettings((k) => cfg.inspect(k));
}

function reportSettingWriteFailure(key: string, error: unknown): SettingWriteFailure {
  output.appendLine(`[error] update ${key} failed: ${String(error)}`);
  const text = error instanceof Error ? error.message || String(error) : String(error);
  return { kind: isUnregisteredSetting(key, error) ? "unregistered" : "other", reason: redactAbsolutePaths(text.split(/\r?\n/, 1)[0].trim()) };
}

async function updateUserSetting(key: string, value: unknown): Promise<SettingWriteFailure | undefined> {
  try {
    await getLaisoraConfiguration().update(key, value, vscode.ConfigurationTarget?.Global ?? 1);
    return undefined;
  } catch (error) {
    return reportSettingWriteFailure(key, error);
  }
}

async function updateScopedSetting(key: string, value: unknown): Promise<SettingWriteFailure | undefined> {
  try {
    const cfg = getLaisoraConfiguration();
    const inspected = cfg.inspect?.(key);
    const target = inspected?.workspaceFolderValue !== undefined
      ? vscode.ConfigurationTarget?.WorkspaceFolder ?? 3
      : inspected?.workspaceValue !== undefined
        ? vscode.ConfigurationTarget?.Workspace ?? 2
        : vscode.ConfigurationTarget?.Global ?? 1;
    await cfg.update(key, value, target);
    return undefined;
  } catch (error) {
    return reportSettingWriteFailure(key, error);
  }
}

export async function writeEventLimit(value: number): Promise<SettingWriteFailure | undefined> {
  if (!isEventLimit(value)) return undefined;
  return updateScopedSetting("history.eventLimit", value);
}

function transcriptRetentionDaysState(cfg: vscode.WorkspaceConfiguration): { transcriptRetentionDays?: number } {
  const days = configuredTranscriptRetentionDays((key) => cfg.get<unknown>(key));
  return days === null ? {} : { transcriptRetentionDays: days };
}

export async function writeTranscriptRetentionDays(value: number | null): Promise<SettingWriteFailure | undefined> {
  if (value !== null && !isTranscriptRetentionDays(value)) return undefined;
  return updateUserSetting(TRANSCRIPT_RETENTION_DAYS_KEY, value ?? undefined);
}

export async function writeInitialModel(model: string): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting("claude.initialModel", model);
}

export async function writeComposerSendKey(sendKey: ComposerSendKey): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting("composer.sendKey", sendKey);
}

export async function writeApiKeyPolicy(policy: ApiKeyPolicy): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting("claude.apiKeyPolicy", policy);
}

export async function writeCliAutoUpdate(executor: ExecutorId, enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(CLI_AUTO_UPDATE_SETTINGS[executor], enabled);
}

export async function writeGuardEnabled(enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(GUARD_ENABLED_SETTING, enabled);
}

export async function writeMemoryBlockProjectType(enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(MEMORY_BLOCK_PROJECT_TYPE_SETTING, enabled);
}

export async function writeTodoEnabled(enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(TODO_ENABLED_SETTING, enabled);
}

export async function writeWorkStageEnabled(enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(WORK_STAGE_ENABLED_SETTING, enabled);
}

export async function writeWorkStageCastSetting(setting: WorkStageCastSetting, value: unknown): Promise<SettingWriteFailure | undefined> {
  const accepted = workStagePresent() ? workStageCastWrite(setting, value, workStageChoices()) : undefined;
  return accepted ? updateUserSetting(workStageCastSettingKey(setting), accepted.value) : undefined;
}

export async function writeEditSummaryEnabled(enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(EDIT_SUMMARY_SETTING, enabled);
}

export async function writeReplyFiguresEnabled(enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(REPLY_FIGURES_SETTING, enabled);
}

export async function writeImprovementMenu(enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(IMPROVEMENT_MENU_SETTING, enabled);
}

export async function writeRemoteControlCard(enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(REMOTE_CONTROL_CARD_SETTING, enabled);
}

export async function writeHandoffAutoSetting(setting: HandoffAutoSettingName, value: unknown): Promise<SettingWriteFailure | undefined> {
  return isHandoffAutoSettingValue(setting, value) ? updateUserSetting(HANDOFF_AUTO_SETTING_KEYS[setting], value) : undefined;
}

export async function writeWaitNotifySetting(setting: WaitNotifySettingName, value: unknown): Promise<SettingWriteFailure | undefined> {
  return isWaitNotifySettingValue(setting, value) && !waitNotifyGate().telemetryOff ? updateUserSetting(WAIT_NOTIFY_SETTING_KEYS[setting], value) : undefined;
}

let normalizedRosterLogged = false;
function readRoster(value: unknown) {
  return orchestrationSettingRows(value, (message) => {
    if (!normalizedRosterLogged) output.appendLine(message);
    normalizedRosterLogged = true;
  });
}

export async function writeOrchestrationSetting(setting: "enabled" | "agents" | "conductorPolicy" | "externalTimeoutMinutes", value: unknown): Promise<SettingWriteFailure | undefined> {
  if (setting === "externalTimeoutMinutes" ? !isExternalTimeout(value)
    : setting === "agents" ? !isOrchestrationSettingRoster(value)
    : setting === "enabled" ? typeof value !== "boolean" : typeof value !== "string") {
    output.appendLine("[drop] R-ORC-20: invalid orchestration setting");
    return undefined;
  }
  return updateUserSetting(`orchestration.${setting}`, setting === "agents" ? orchestrationSettingRows(value as OrchestrationSettingRow[]) : value);
}

function rosterSettingsOf(cfg: vscode.WorkspaceConfiguration) {
  return {
    current: readRoster(cfg.get<unknown>("orchestration.agents")),
    defaults: readRoster(cfg.inspect("orchestration.agents")?.defaultValue ?? DEFAULT_ORCHESTRATION_ROSTER),
  };
}

function recommendedRosterPlan() {
  const { current, defaults } = rosterSettingsOf(getLaisoraConfiguration());
  const models = cachedExternalModels().claude;
  const recommendation = buildRecommendedClaudeRoster(defaults, models.state === "ok" ? models.models : []);
  const next = recommendedOrchestrationRoster(current, recommendation);
  const revision = createHash("sha256").update(JSON.stringify([current, recommendation, next])).digest("hex");
  return { next, revision, changes: recommendedRosterChanges(current, next) };
}

export function recommendedRosterMessage(): Extract<HostToSettingsPage, { type: "recommendedRoster" }> {
  const plan = recommendedRosterPlan();
  return { type: "recommendedRoster", revision: plan.revision, changes: plan.changes };
}

export async function applyRecommendedRoster(revision: string): Promise<{ stale: boolean; failure?: SettingWriteFailure }> {
  const plan = recommendedRosterPlan();
  if (plan.revision !== revision) {
    output.appendLine("[drop] R-ORC-43: the roster changed after the recommendation was shown");
    return { stale: true };
  }
  if (plan.changes.every((change) => change.change === "same")) return { stale: false };
  return { stale: false, failure: await writeOrchestrationSetting("agents", plan.next) };
}

export async function writeFileLinkSetting(setting: FileLinkSetting, enabled: boolean | string[]): Promise<SettingWriteFailure | undefined> {
  return updateUserSetting(FILE_LINK_SETTING_KEYS[setting], enabled);
}

export async function writeRestoreTabsOnStartup(enabled: boolean): Promise<SettingWriteFailure | undefined> {
  return updateScopedSetting("restoreTabsOnStartup", enabled);
}

async function openInvalidConfigFile(tabId: string, ref: InvalidConfigEventRef, file: InvalidConfigOpenTarget): Promise<void> {
  const target = invalidConfigOpenPath(store?.sessions.get(tabId)?.events ?? [], ref, file);
  if (target === undefined) {
    void vscode.window.showWarningMessage(l10n.t("LAISORA: The file this notice refers to can no longer be identified. Send a message to start Claude Code again and get a new notice."));
    return;
  }
  try {
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(target)), { preview: false });
  } catch (error) {
    output.appendLine(`[invalid-config] open failed: ${String(error)}`);
    void vscode.window.showWarningMessage(l10n.t("LAISORA: Could not open the file: {0}", target));
  }
}

export async function runHostActionMessage(msg: Extract<WebviewToHost, { type: "runHostAction" }>, sender?: vscode.Webview): Promise<void> {
  if (msg.action === "openSettings" && sender) store?.requestSettingsFrom(sender);
  if (msg.action === "openSettings") await vscode.commands.executeCommand(LAISORA_COMMANDS.openSettings, ...(msg.target === undefined ? [] : [msg.target]));
  if (msg.action === "signInAgain") await openSignInTerminal(store?.sessions.get(msg.tabId));
  if (msg.action === "openInvalidConfigFile") await openInvalidConfigFile(msg.tabId, { generation: msg.generation, seq: msg.seq }, msg.file);
  if (msg.action === "addClaudeModel") {
    const target = store?.sessions.get(msg.tabId);
    if (!target) return;
    const id = (await vscode.window.showInputBox({
      title: l10n.t("Add a Claude model version"),
      prompt: l10n.t("Enter one model ID, for example claude-fable-5 or claude-sonnet-4-6. Availability depends on your Claude account."),
      placeHolder: "claude-sonnet-4-6",
      validateInput: (value) => isClaudeVersionId(value.trim()) ? undefined : l10n.t("Enter a versioned Claude model ID."),
    }))?.trim();
    if (!id || !isClaudeVersionId(id) || store?.sessions.get(msg.tabId) !== target) return;
    await extensionContext?.globalState.update(ADDITIONAL_MODELS_KEY, [...new Set([...additionalClaudeModelIds(), id])]);
    for (const s of store.sessions.values()) {
      recomputeModelRows(s);
      store.post(modelsMessage(s));
    }
  }
}
