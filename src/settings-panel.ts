import * as vscode from "vscode";
import * as l10n from "@vscode/l10n";
import { randomBytes } from "node:crypto";
import { updateClaudeCodeSettings } from "./claude-settings";
import { installReplyShape, removeReplyShape } from "./reply-shape-host";
import { output } from "./host-context";
import { isSettingsPageToHost, type MigrationNotice, type SettingsRevealTarget, type SettingWriteFailure } from "./protocol";
import { exportMigrationFromPage, migrationBusy, onMigrationBusyChange, onMigrationProgress, scanMigrationForPage, startMigrationImport } from "./migration-host";
import {
  settingsStateMessage,
  projectConductorPreview,
  recommendedRosterMessage,
  applyRecommendedRoster,
  refreshExternalDetection,
  writeApiKeyPolicy,
  writeAccentSetting,
  writeDisplayName,
  writeGuardEnabled,
  writeMemoryBlockProjectType,
  writeTodoEnabled,
  writeWorkStageEnabled,
  writeWorkStageCastSetting,
  writeEditSummaryEnabled,
  writeReplyFiguresEnabled,
  writeRemoteControlCard,
  writeImprovementMenu,
  writeWelcomeSetting,
  writeHandoffAutoSetting,
  writeWaitNotifySetting,
  writeCliAutoUpdate,
  writeComposerSendKey,
  writeFileLinkSetting,
  writeOrchestrationSetting,
  writeRestoreTabsOnStartup,
  writeEventLimit,
  writeTranscriptRetentionDays,
  writeInitialModel,
} from "./gateway-host-actions";

let settingsPanel: vscode.WebviewPanel | null = null;
const refreshedPages = new WeakSet<vscode.Webview>();
const pendingReveals = new WeakMap<vscode.Webview, SettingsRevealTarget>();

export function openSettingsPanel(context: vscode.ExtensionContext, detect?: Parameters<typeof refreshExternalDetection>[0], reveal?: SettingsRevealTarget): void {
  if (settingsPanel) {
    settingsPanel.reveal();
    postSettingsState();
    if (reveal) void settingsPanel.webview.postMessage({ type: "revealSetting", target: reveal });
    return;
  }
  const panel = vscode.window.createWebviewPanel("laisora.settings", l10n.t("LAISORA Settings"), vscode.ViewColumn.One, {
    enableScripts: true,
    localResourceRoots: [
      vscode.Uri.joinPath(context.extensionUri, "dist"),
      vscode.Uri.joinPath(context.extensionUri, "media"),
    ],
  });
  settingsPanel = panel;
  if (reveal) pendingReveals.set(panel.webview, reveal);
  panel.webview.onDidReceiveMessage((raw: unknown) => void handleSettingsPageMessage(panel.webview, raw, detect));
  panel.webview.html = settingsPageHtml({
    cspSource: panel.webview.cspSource,
    nonce: randomBytes(16).toString("base64"),
    scriptUri: String(panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "dist", "settings.js"))),
    cssUri: String(panel.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "media", "settings.css"))),
    lang: String(vscode.env.language ?? "").toLowerCase().startsWith("ja") ? "ja" : "en",
  });
  panel.onDidChangeViewState(() => { if (panel.visible) postSettingsState(); });
  const busyWatch = onMigrationBusyChange(() => void panel.webview.postMessage({ type: "migrationState", busy: migrationBusy() }));
  const progressWatch = onMigrationProgress(progress => void panel.webview.postMessage({ type: "migrationProgress", progress }));
  panel.onDidDispose(() => {
    busyWatch.dispose();
    progressWatch.dispose();
    if (settingsPanel === panel) settingsPanel = null;
  });
  context.subscriptions.push(panel);
}

export function postSettingsState(): void {
  const panel = settingsPanel;
  if (panel) void panel.webview.postMessage(settingsStateMessage());
}

export async function handleSettingsPageMessage(webview: vscode.Webview, raw: unknown, detect?: Parameters<typeof refreshExternalDetection>[0]): Promise<void> {
  if (!isSettingsPageToHost(raw)) {
    output.appendLine(`[drop] invalid settings page message: ${JSON.stringify(raw).slice(0, 200)}`);
    return;
  }
  let writeFailure: SettingWriteFailure | undefined;
  const migrationReply = async (notice?: MigrationNotice) => {
    const scan = await scanMigrationForPage().catch((error: unknown) => { output.appendLine(`[migration] scan failed: ${String(error)}`); return undefined; });
    void webview.postMessage({ type: "migrationState", busy: migrationBusy(), ...(scan ? { scan } : {}), ...(notice ? { notice } : {}) });
  };
  switch (raw.type) {
    case "migrationScan":
      await migrationReply();
      return;
    case "migrationExport":
      await migrationReply(await exportMigrationFromPage(raw.categories));
      return;
    case "migrationImport": {
      const notice = await startMigrationImport();
      void webview.postMessage({ type: "migrationState", busy: migrationBusy(), ...(notice ? { notice } : {}) });
      return;
    }
    case "previewConductorInstruction":
      void webview.postMessage({ type: "conductorPreview", requestId: raw.requestId, ...projectConductorPreview(raw.policy) });
      return;
    case "openVsCodeSettings":
      await vscode.commands.executeCommand("workbench.action.openSettings", "laisora");
      return;
    case "proposeRecommendedRoster":
      void webview.postMessage(recommendedRosterMessage());
      return;
    case "applyRecommendedRoster": {
      const applied = await applyRecommendedRoster(raw.revision);
      if (applied.stale) void webview.postMessage(recommendedRosterMessage());
      writeFailure = applied.failure;
      break;
    }
    case "settingWriteFailureAction":
      await vscode.commands.executeCommand(raw.action === "reloadWindow" ? "workbench.action.reloadWindow" : "workbench.action.openSettingsJson");
      return;
    case "settingsPageReady":
    case "recheckExternalExecutors":
      break;
    case "setAccentSetting":
      writeFailure = await writeAccentSetting(raw.setting, raw.value);
      break;
    case "setDisplayName":
      writeFailure = await writeDisplayName(raw.value);
      break;
    case "setComposerSendKey":
      writeFailure = await writeComposerSendKey(raw.sendKey);
      break;
    case "setApiKeyPolicy":
      writeFailure = await writeApiKeyPolicy(raw.policy);
      break;
    case "setAutoContinueAtUsageLimit":
      if (!updateClaudeCodeSettings({ autoContinueAtUsageLimit: raw.enabled }).ok) {
        void vscode.window.showWarningMessage(l10n.t("LAISORA: Could not save the setting."));
      }
      break;
    case "setInitialModel":
      writeFailure = await writeInitialModel(raw.model);
      break;
    case "setRestoreTabsOnStartup":
      writeFailure = await writeRestoreTabsOnStartup(raw.enabled);
      break;
    case "setEventLimit":
      writeFailure = await writeEventLimit(raw.value);
      break;
    case "setTranscriptRetentionDays":
      writeFailure = await writeTranscriptRetentionDays(raw.value);
      break;
    case "setCliAutoUpdate":
      writeFailure = await writeCliAutoUpdate(raw.executor, raw.enabled);
      break;
    case "setGuardEnabled":
      writeFailure = await writeGuardEnabled(raw.enabled);
      break;
    case "setMemoryBlockProjectType":
      writeFailure = await writeMemoryBlockProjectType(raw.enabled);
      break;
    case "setTodoEnabled":
      writeFailure = await writeTodoEnabled(raw.enabled);
      break;
    case "setWorkStageEnabled":
      writeFailure = await writeWorkStageEnabled(raw.enabled);
      break;
    case "setWorkStageCast":
      writeFailure = await writeWorkStageCastSetting(raw.setting, raw.value);
      break;
    case "setEditSummaryEnabled":
      writeFailure = await writeEditSummaryEnabled(raw.enabled);
      break;
    case "setReplyFiguresEnabled":
      writeFailure = await writeReplyFiguresEnabled(raw.enabled);
      break;
    case "setReplyShape":
      await (raw.install ? installReplyShape() : removeReplyShape());
      break;
    case "setRemoteControlCard":
      writeFailure = await writeRemoteControlCard(raw.enabled);
      break;
    case "setImprovementMenu":
      writeFailure = await writeImprovementMenu(raw.enabled);
      break;
    case "setWelcomeSetting":
      writeFailure = await writeWelcomeSetting(raw.setting, raw.enabled);
      break;
    case "setHandoffAutoSetting":
      writeFailure = await writeHandoffAutoSetting(raw.setting, raw.value);
      break;
    case "setWaitNotifySetting":
      writeFailure = await writeWaitNotifySetting(raw.setting, raw.value);
      break;
    case "setOrchestrationSetting":
      writeFailure = await writeOrchestrationSetting(raw.setting, raw.value);
      break;
    case "setFileLinkSetting":
      writeFailure = await writeFileLinkSetting(raw.setting, raw.setting === "openWithSystemApp" ? raw.value : raw.enabled);
      break;
  }
  if (raw.type === "settingsPageReady" && settingsPanel?.webview === webview) {
    void webview.postMessage(settingsStateMessage());
    const reveal = pendingReveals.get(webview);
    pendingReveals.delete(webview);
    if (reveal) void webview.postMessage({ type: "revealSetting", target: reveal });
  }
  if (settingsPanel?.webview !== webview) return;
  if (raw.type === "recheckExternalExecutors" || raw.type === "settingsPageReady" && !refreshedPages.has(webview)) {
    refreshedPages.add(webview);
    const pending = refreshExternalDetection(detect, () => {
      if (settingsPanel?.webview === webview) void webview.postMessage(settingsStateMessage());
    });
    void webview.postMessage(settingsStateMessage());
    void pending.then(() => {
      if (settingsPanel?.webview === webview) void webview.postMessage(settingsStateMessage());
    });
  }
  const reply = settingsStateMessage();
  if (settingsPanel?.webview !== webview) return;
  if ("requestId" in raw) {
    reply.replyTo = raw.requestId;
    if (writeFailure) reply.writeFailure = writeFailure;
  }
  void webview.postMessage(reply);
}

export function settingsPageHtml(page: { cspSource: string; nonce: string; scriptUri: string; cssUri: string; lang: "ja" | "en" }): string {
  return `<!DOCTYPE html>
<html lang="${page.lang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${page.cspSource}; script-src 'nonce-${page.nonce}'; img-src data:; form-action 'none'; base-uri 'none';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${page.cssUri}">
<title>LAISORA</title>
</head>
<body>
<main id="settings-root"></main>
<script nonce="${page.nonce}" src="${page.scriptUri}"></script>
</body>
</html>`;
}
