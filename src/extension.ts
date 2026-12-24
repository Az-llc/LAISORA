import { EXTERNAL_TIMEOUT_SETTING_KEY } from "./orchestration-executors";
import * as l10n from "@vscode/l10n";
import * as vscode from "vscode";
import { CHAT_STYLESHEET, htmlAttribute, webviewDocumentHtml, webviewPageAssets } from "./webview-document";
import { LAISORA_COMMANDS } from "./configuration-defaults";
import { uiLanguage } from "./ui-language";
import { scheduleCliUpdates } from "./claude-cli-update";
import { refreshReplyShape } from "./reply-shape-host";
import { setHostTelemetrySource } from "./claude-env";
import { CLI_AUTO_UPDATE_SETTINGS } from "./cli-update-policy";
export { handleAnalysisMessage } from "./analysis-messages";
export { handleConversationMessage } from "./conversation-lifecycle";
export { handleHandoffMessage } from "./handoff-wiring";
export { handleSurfaceMessage } from "./store-surfaces";
export { readSessionTranscript } from "./session-transcript";
export { normalizeDriveLetter } from "./claude-settings";
import { TODO_ENABLED_SETTING } from "./todo-store";
import { disposeTodoSurface, releaseOwnedTodoConversations, syncTodoSurface, toggleTodoDrawer } from "./todo-surface";
import { EDIT_SUMMARY_SETTING } from "./edit-summary";
import { trackHomeView, watchEditorTabs } from "./maximized-panel-host";
import { TRANSCRIPT_RETENTION_DAYS_KEY } from "./transcript-retention";
import { REMOTE_CONTROL_CARD_SETTING } from "./remote-control";
import { IMPROVEMENT_MENU_SETTING } from "./improvement-brief";
import { GUARD_ENABLED_SETTING, MEMORY_BLOCK_PROJECT_TYPE_SETTING } from "./placement-line";
import { registerEditDiffProvider } from "./edit-diff-host";
import { noteWorkStagePresence, WORK_STAGE_PACKET, WORK_STAGE_SETTINGS, workStagePresent, workStageRoots, workStageWebview } from "./work-stage-host";
export { reduceWorkModelSafely, trimEventLog } from "./event-fold";
export type { EventFoldDraft, FoldEffect, FoldEventResult } from "./event-fold";
import {
  artifactServer,
  disposeHooked,
  output,
  setActivationT0,
  setArtifactServer,
  setExtensionContext,
  setOutput,
  setStore,
  sinceActivation,
  store,
} from "./host-context";
import { initHostL10n } from "./l10n";
import { registerHomePathRoot } from "./path-roots";
import { SessionStore, tabLimit } from "./store-surfaces";
export { createStartMeasurement } from "./handoff-wiring";
import { WAIT_NOTIFY_SETTING_KEYS, isSettingsRevealTarget } from "./protocol";
import { hostCpuMs, openResumedSession as resumePersistedTab, startLoopLagProbe } from "./resume-hydration";
import { lookupSessionFile } from "./session-files";
import { isHandoffForkHidden } from "./handoff-runner";
import type { Session } from "./session";
import {
  disposeAccountUsage,
  handoffRegistries,
  persistOpenTabs,
  readPersistedOpenTabs,
  releaseAccountUsageWaiter,
  restoreTabsOnStartupEnabled,
  settleHeldForkTabsAfterSweep,
  sweepHandoffForksAtStartup,
  tabRestoreFailedNotice,
  unfinishedHandoffTabNotice,
  writeHeldChosenTitle,
  type PersistedOpenTab,
} from "./session-list-wiring";
import { ASK_QUALITY_CHECK_SETTING, FILE_LINK_SETTING_KEYS, openWelcome, REPLY_FIGURES_SETTING, userSettingsMessage, welcomeSettingChanged } from "./gateway-host-actions";
import { REPLY_FORMAT_SETTING_KEYS, VSCODE_CHAT_FONT_SIZE_SETTING } from "./reply-format-settings";
export { settingsStateMessage, setExternalDetectorForTest } from "./gateway-host-actions";
import { openSettingsPanel, postSettingsState } from "./settings-panel";
import { postOrchestrationView } from "./conversation-lifecycle";
import { clearAutoHandoff } from "./handoff-wiring";
import { clearWaitNotify, reevaluateWaitNotify } from "./wait-notify-wiring";
import { registerReadOnlyFileProvider } from "./composer-io";
import { pasteClipboardTextIntoComposer, setComposerFocus } from "./composer-paste";
export { Session, historyScopeKey, historyTranscriptScopeKey, isUnusedSession } from "./session";
export {
  createHydrationDraft,
  foldHistoryEvents,
  handleResumeMessage,
  openResumedSession,
} from "./resume-hydration";

export { modelRowsForSession } from "./gateway-models";

function affectsProductConfiguration(e: vscode.ConfigurationChangeEvent, key: string): boolean {
  return e.affectsConfiguration(`laisora.${key}`);
}

function affectsReplyFormat(e: vscode.ConfigurationChangeEvent): boolean {
  return Object.entries(REPLY_FORMAT_SETTING_KEYS).some(([setting, key]) => setting !== "shape" && affectsProductConfiguration(e, key)) || e.affectsConfiguration(VSCODE_CHAT_FONT_SIZE_SETTING);
}

function ensureInitialTabs(st: SessionStore): void {
  if (st.sessions.size > 0 || st.restoringTabs) return;
  const entries = restoreTabsOnStartupEnabled() ? readPersistedOpenTabs() : [];
  if (entries.length === 0) {
    st.createSession().welcome = openWelcome();
    return;
  }
  st.beginTabRestore();
  void restorePersistedTabs(st, entries).finally(() => st.finishTabRestore());
}

export function restoreTabLimitReached(openTabs: number, reservedTabs: number, limit: number): boolean {
  return openTabs + reservedTabs >= limit;
}

async function restorePersistedTabs(st: SessionStore, entries: PersistedOpenTab[]): Promise<void> {
  const lagProbe = startLoopLagProbe();
  const restoreT0 = Date.now();
  const restoreCpu0 = hostCpuMs();
  const notices: string[] = [];
  const ready: Array<{ label: string; entry: PersistedOpenTab; filePath: string }> = [];
  let skippedByLimit = 0;
  const forkStateOf = await handoffRegistries();
  let reservedTabs = 0;
  for (const entry of entries) {
    const label = entry.title ?? entry.sessionId;
    if (restoreTabLimitReached(st.sessions.size, reservedTabs, tabLimit())) {
      skippedByLimit++;
      continue;
    }
    const lookup = lookupSessionFile(entry.sessionId);
    if (lookup.path === null) {
      if (lookup.reason === "scan_failed") {
        output.appendLine(`[restore] session lookup failed: ${entry.sessionId}: ${lookup.detail}`);
        notices.push(l10n.t(
          "Could not restore the tab \"{0}\": the record for session {1} could not be checked. Reopen it from the history list.",
          label,
          entry.sessionId
        ));
      } else {
        notices.push(l10n.t("Could not restore the tab \"{0}\": no record was found for session {1}.", label, entry.sessionId));
      }
      continue;
    }
    if (forkStateOf(entry.sessionId) === undefined) reservedTabs++;
    ready.push({ label, entry, filePath: lookup.path });
  }
  const openable = ready.filter(({ entry }) => forkStateOf(entry.sessionId) === undefined);
  const front = openable.find(({ entry }) => entry.lastShown === true) ?? openable[0];
  const started = ready.map((item) => ({
    label: item.label,
    sessionId: item.entry.sessionId,
    outcome: resumePersistedTab(st, {
      sessionId: item.entry.sessionId,
      filePath: item.filePath,
      activate: item === front,
      knownCwd: item.entry.cwd,
      restoreEntry: item.entry,
    }),
  }));
  const firstTab = (): Session | undefined => st.sessions.values().next().value;
  let flushed = false;
  void settleHeldForkTabsAfterSweep((message) => {
    const first = flushed ? firstTab() : undefined;
    if (first) first.pushEvent({ kind: "error", message, fatal: false });
    else notices.push(message);
  });
  if (skippedByLimit > 0) {
    notices.push(l10n.t("{0} tab(s) were not restored because the tab limit ({1}) was reached.", skippedByLimit, tabLimit()));
  }
  let restored = 0;
  try {
    for (const item of started) {
      const opened = await item.outcome;
      if (opened.handoffFork !== undefined) {
        if (!isHandoffForkHidden(opened.handoffFork)) notices.push(unfinishedHandoffTabNotice(item.label, opened.handoffFork));
      } else if (opened.session === undefined) {
        notices.push(tabRestoreFailedNotice(item.label, item.sessionId));
      } else {
        restored++;
      }
    }
  } finally {
    if (st.sessions.size === 0) st.createSession().welcome = openWelcome();
    const first = firstTab();
    if (first) {
      for (const message of notices) first.pushEvent({ kind: "error", message, fatal: false });
    }
    notices.length = 0;
    flushed = true;
  }
  lagProbe.stop();
  output.appendLine(
    `[restore] ${sinceActivation()} restored ${restored}/${entries.length} tab(s)` +
      ` (loop lag max ${lagProbe.maxLagMs()}ms total ${lagProbe.blockedMs()}ms)`
  );
  output.appendLine(
    `[restore] host cpu (whole extension host) ${hostCpuMs() - restoreCpu0}ms over wall ${Date.now() - restoreT0}ms`
  );
  void persistOpenTabs();
}

function localIsoTime(at: number): string {
  const d = new Date(at);
  const pad = (n: number, width = 2): string => String(Math.abs(n)).padStart(width, "0");
  const offset = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `.${pad(d.getMilliseconds(), 3)}${offset >= 0 ? "+" : "-"}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`;
}

const STARTUP_LOOP_LAG_SECONDS = 30;
function sampleStartupLoopLag(activatedAt: number): void {
  const maxPerSecond: number[] = new Array<number>(STARTUP_LOOP_LAG_SECONDS).fill(0);
  const probe = startLoopLagProbe((lag, at) => {
    const second = Math.floor((at - activatedAt) / 1000);
    if (second < STARTUP_LOOP_LAG_SECONDS && lag > maxPerSecond[second]) maxPerSecond[second] = lag;
  });
  const timer = setTimeout(() => {
    probe.stop();
    output.appendLine(
      `[startup] ${sinceActivation()} loop lag max/s t+0..${STARTUP_LOOP_LAG_SECONDS - 1}s: ${maxPerSecond.join(",")}` +
        ` (total ${probe.blockedMs()}ms)`
    );
  }, STARTUP_LOOP_LAG_SECONDS * 1000);
  timer.unref?.();
}

export function activate(context: vscode.ExtensionContext): void {
  activateReady(context);
}

function waitNotifyAvailabilityChanged(): void {
  reevaluateWaitNotify();
  store?.post(userSettingsMessage());
  postSettingsState();
}

function activateReady(context: vscode.ExtensionContext): void {
  initHostL10n();
  const activatedAt = Date.now();
  setActivationT0(activatedAt);
  setExtensionContext(context);
  setOutput(vscode.window.createOutputChannel("LAISORA"));
  noteWorkStagePresence(context.extensionPath, String(vscode.env.language ?? "").toLowerCase());
  registerHomePathRoot();
  output.appendLine(`[startup] ${sinceActivation()} activate at ${localIsoTime(activatedAt)}`);
  sampleStartupLoopLag(activatedAt);
  void sweepHandoffForksAtStartup();
  setHostTelemetrySource(() => vscode.env.isTelemetryEnabled);
  scheduleCliUpdates(context);
  void refreshReplyShape();
  syncTodoSurface();
  const readOnlyFiles = registerReadOnlyFileProvider();
  if (readOnlyFiles) context.subscriptions.push(readOnlyFiles);
  const editDiffs = registerEditDiffProvider();
  if (editDiffs) context.subscriptions.push(editDiffs);
  context.subscriptions.push(
    vscode.commands.registerCommand(LAISORA_COMMANDS.open, () => openPanel(context)),
    vscode.commands.registerCommand(LAISORA_COMMANDS.openSettings, (target?: unknown) => {
      store?.noteSettingsOpened();
      openSettingsPanel(context, undefined, isSettingsRevealTarget(target) ? target : undefined);
    }),
    vscode.commands.registerCommand(LAISORA_COMMANDS.pasteText, () => pasteClipboardTextIntoComposer(store)),
    vscode.commands.registerCommand(LAISORA_COMMANDS.todoToggleDrawer, () => toggleTodoDrawer())
  );
  const displayConfigSub = vscode.workspace.onDidChangeConfiguration?.((e) => {
    if (affectsProductConfiguration(e, TODO_ENABLED_SETTING)) syncTodoSurface();
    if (affectsProductConfiguration(e, REPLY_FORMAT_SETTING_KEYS.shape)) void refreshReplyShape().finally(postSettingsState);
    if (["enabled", "agents", "externalTimeoutMinutes", "conductorPolicy"]
      .some((key) => affectsProductConfiguration(e, `orchestration.${key}`))
      || affectsProductConfiguration(e, GUARD_ENABLED_SETTING) || affectsProductConfiguration(e, MEMORY_BLOCK_PROJECT_TYPE_SETTING)) {
      const cacheTtlSetting = ["enabled", "agents"].some((key) => affectsProductConfiguration(e, `orchestration.${key}`));
      for (const session of store?.sessions.values() ?? []) {
        postOrchestrationView(session);
        if (cacheTtlSetting) session.semantic.scheduleSemanticModelPost();
      }
    }
    const waitNotifyChanged = Object.values(WAIT_NOTIFY_SETTING_KEYS).some((key) => affectsProductConfiguration(e, key));
    if (waitNotifyChanged) waitNotifyAvailabilityChanged();
    if (affectsProductConfiguration(e, WORK_STAGE_SETTINGS)) {
      store?.post(userSettingsMessage());
      postSettingsState();
    }
    if (affectsProductConfiguration(e, "composer.sendKey") || affectsProductConfiguration(e, "appearance") || affectsProductConfiguration(e, ASK_QUALITY_CHECK_SETTING) || affectsProductConfiguration(e, EDIT_SUMMARY_SETTING) || affectsProductConfiguration(e, REPLY_FIGURES_SETTING) || affectsReplyFormat(e) || affectsProductConfiguration(e, REMOTE_CONTROL_CARD_SETTING) || affectsProductConfiguration(e, IMPROVEMENT_MENU_SETTING) || welcomeSettingChanged((key) => affectsProductConfiguration(e, key))) store?.post(userSettingsMessage());
    if (
      affectsProductConfiguration(e, "appearance") ||
      affectsProductConfiguration(e, "composer.sendKey") ||
      affectsProductConfiguration(e, "claude.apiKeyPolicy") ||
      affectsProductConfiguration(e, "claude.initialModel") ||
      affectsProductConfiguration(e, "restoreTabsOnStartup") ||
      affectsProductConfiguration(e, TODO_ENABLED_SETTING) ||
      affectsProductConfiguration(e, EDIT_SUMMARY_SETTING) ||
      affectsProductConfiguration(e, REPLY_FIGURES_SETTING) ||
      affectsReplyFormat(e) ||
      affectsProductConfiguration(e, REMOTE_CONTROL_CARD_SETTING) || affectsProductConfiguration(e, IMPROVEMENT_MENU_SETTING) ||
      welcomeSettingChanged((key) => affectsProductConfiguration(e, key)) ||
      affectsProductConfiguration(e, GUARD_ENABLED_SETTING) ||
      affectsProductConfiguration(e, MEMORY_BLOCK_PROJECT_TYPE_SETTING) ||
      Object.values(CLI_AUTO_UPDATE_SETTINGS).some((key) => affectsProductConfiguration(e, key)) ||
      affectsProductConfiguration(e, "history.eventLimit") ||
      affectsProductConfiguration(e, TRANSCRIPT_RETENTION_DAYS_KEY) ||
      affectsProductConfiguration(e, "claude.settingSources") ||
      Object.values(FILE_LINK_SETTING_KEYS).some((key) => affectsProductConfiguration(e, key)) ||
      affectsProductConfiguration(e, "orchestration.enabled") ||
      affectsProductConfiguration(e, "orchestration.agents") ||
      affectsProductConfiguration(e, EXTERNAL_TIMEOUT_SETTING_KEY) ||
      affectsProductConfiguration(e, "orchestration.conductorPolicy") ||
      affectsProductConfiguration(e, "handoff")
    ) {
      postSettingsState();
    }
    if (!affectsProductConfiguration(e, "workLog.semanticView")) return;
    if (!store) return;
    store.post(store.initMessage(store.snapshotAll(), undefined));
  });
  if (displayConfigSub) context.subscriptions.push(displayConfigSub);
  const telemetrySub = vscode.env.onDidChangeTelemetryEnabled?.(waitNotifyAvailabilityChanged);
  if (telemetrySub) context.subscriptions.push(telemetrySub);
  const editorTabsSub = watchEditorTabs();
  if (editorTabsSub) context.subscriptions.push(editorTabsSub);
  let selTimer: ReturnType<typeof setTimeout> | undefined;
  context.subscriptions.push(
    vscode.window.onDidChangeTextEditorSelection((e) => {
      if (e.textEditor.document.uri.scheme !== "file") return;
      clearTimeout(selTimer);
      selTimer = setTimeout(() => {
        const sel = e.selections[0];
        if (!sel) return;
        store?.post({
          type: "editorContext",
          path: e.textEditor.document.uri.fsPath,
          startLine: sel.start.line + 1,
          endLine: sel.end.line + 1,
        });
      }, 300);
    })
  );

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      "laisora.home",
      {
        resolveWebviewView(view: vscode.WebviewView): void {
          const guard = guardMessage();
          if (guard) {
            const tokensUri = view.webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "media", "tokens.css"));
            view.webview.html = `<html><head><link rel="stylesheet" href="${tokensUri}"></head><body class="l-surface"><p>${guard}</p></body></html>`;
            return;
          }
          const st = ensureStore();
          trackHomeView(view);
          view.webview.options = chatWebviewOptions(context);
          mountChatWebview(context, st, view.webview, "view");
          view.onDidChangeVisibility(() => st.setVisible(view.webview, view.visible));
          if (!disposeHooked.has(view)) {
            disposeHooked.add(view);
            view.onDidDispose(() => {
              releaseChatWebview(view.webview);
            });
          }
        },
      },
      { webviewOptions: { retainContextWhenHidden: false } }
    )
  );
}

export type { SessionStore } from "./store-surfaces";

export { sessionsForTest } from "./store-surfaces";
export { startMigrationImport } from "./migration-host";
export { appendSessionRecordOnFreshLine as appendSessionRecordForTest } from "./session-files";

function guardMessage(): string | null {
  if (vscode.env.remoteName) {
    return l10n.t(
      "LAISORA is for local desktop use only (current: {0}). Remote / WSL / Dev Container are not supported. Reopen it in a local window.",
      vscode.env.remoteName
    );
  }
  if (!vscode.workspace.isTrusted) {
    return l10n.t(
      "LAISORA: This workspace is not trusted, so LAISORA cannot start. Grant trust with \"Workspaces: Manage Workspace Trust\" from the Command Palette, then reload the window."
    );
  }
  return null;
}

function openPanel(context: vscode.ExtensionContext): void {
  const guard = guardMessage();
  if (guard) {
    void vscode.window.showErrorMessage(guard);
    return;
  }

  if (store?.panel) {
    store.panel.reveal();
    return;
  }

  const st = ensureStore();

  const panel = vscode.window.createWebviewPanel("laisora", "LAISORA", vscode.ViewColumn.One, {
    ...chatWebviewOptions(context),
    enableFindWidget: true,
  });
  st.panel = panel;
  mountChatWebview(context, st, panel.webview, "panel");
  panel.onDidChangeViewState(() => st.setVisible(panel.webview, panel.visible));

  panel.onDidDispose(() => {
    releaseChatWebview(panel.webview);
    if (store) store.panel = null;
  });

  context.subscriptions.push(panel);
}

function ensureStore(): SessionStore {
  const st = store ?? new SessionStore();
  setStore(st);
  ensureInitialTabs(st);
  return st;
}

function chatWebviewOptions(context: vscode.ExtensionContext): vscode.WebviewOptions {
  return { enableScripts: true, localResourceRoots: chatResourceRoots(context) };
}

function mountChatWebview(context: vscode.ExtensionContext, st: SessionStore, webview: vscode.Webview, surface: "view" | "panel"): void {
  st.attach(webview);
  webview.html = buildHtml(context, webview);
  output.appendLine(`[webview] ${sinceActivation()} html set (${surface})`);
}

function releaseChatWebview(webview: vscode.Webview): void {
  releaseAccountUsageWaiter(webview);
  setComposerFocus(webview, false);
  store?.detach(webview);
}

function chatResourceRoots(context: vscode.ExtensionContext): vscode.Uri[] {
  return ["dist", "media", ...workStageRoots(workStagePresent(), WORK_STAGE_PACKET)]
    .map((dir) => vscode.Uri.joinPath(context.extensionUri, ...dir.split("/")));
}

function buildHtml(context: vscode.ExtensionContext, webview: vscode.Webview): string {
  const stage = workStageWebview(workStagePresent(), WORK_STAGE_PACKET,
    (relativePath) => String(webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, ...relativePath.split("/")))), webview.cspSource);
  const imgSrc = ["data:", ...stage.imgSrcExtra].join(" ");
  const appAttributes = Object.entries(stage.dataAttributes).map(([name, value]) => htmlAttribute(name, value)).join("");
  const { nonce, scriptUri, cssUri } = webviewPageAssets(context, webview, "webview.js", CHAT_STYLESHEET);
  const bootstrapScript = `
(() => {
  const state = {
    completed: false,
    failed: false,
    timer: undefined,
    complete() {
      this.completed = true;
      if (this.timer !== undefined) window.clearTimeout(this.timer);
      this.timer = undefined;
    },
  };
  window.__laisoraBootstrap = state;

  const describe = (value) => {
    if (value instanceof Error) return value.stack || value.message;
    return String(value || "unknown");
  };
  const renderFailure = (message) => {
    const app = document.getElementById("app");
    if (!app) return;
    app.textContent = "";
    const panel = document.createElement("section");
    panel.className = "bootstrap-failure";
    panel.setAttribute("role", "alert");
    panel.setAttribute("aria-labelledby", "bootstrap-failure-title");
    const title = document.createElement("h2");
    title.id = "bootstrap-failure-title";
    title.textContent = ${JSON.stringify(l10n.t("Could not initialize LAISORA"))};
    const guidance = document.createElement("p");
    guidance.textContent = ${JSON.stringify(l10n.t("Reload the window. If the problem persists, check LAISORA in the Output panel."))};
    const detail = document.createElement("p");
    detail.className = "bootstrap-failure-detail";
    detail.textContent = message;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "primary";
    retry.textContent = ${JSON.stringify(l10n.t("Reload"))};
    retry.addEventListener("click", () => window.location.reload());
    panel.append(title, guidance, detail, retry);
    app.appendChild(panel);
    retry.focus();
  };
  const fail = (message) => {
    if (state.completed || state.failed) return;
    state.failed = true;
    const detail = String(message || "Webview bootstrap failed").slice(0, 2000);
    try {
      // acquireVsCodeApi() は Webview ごとに1回しか呼べない。先行 bootstrap 自身は取得せず、
      // main bundle が取得済みならそのハンドルだけを使う。bundle 未ロード時は Host timeout が記録する。
      window.__laisoraVscodeApi?.postMessage({ type: "webviewDiagnostic", kind: "error", message: detail });
    } catch {
      // Host 側の timeout が、postMessage 自体を使えない故障を記録する。
    }
    renderFailure(detail);
  };

  window.addEventListener("error", (event) => {
    if (event instanceof ErrorEvent) {
      fail("Webview bootstrap error: " + describe(event.error || event.message));
      return;
    }
    const target = event.target;
    if (target instanceof HTMLScriptElement && target.id === "laisora-main-script") {
      fail("Webview bundle load failed: " + target.src);
    }
  }, true);
  window.addEventListener("unhandledrejection", (event) => {
    fail("Webview bootstrap rejection: " + describe(event.reason));
  });

  state.timer = window.setTimeout(() => {
    fail("Webview bootstrap timeout: bundle did not reach ready");
  }, 4000);
})();`;
  return webviewDocumentHtml({ lang: uiLanguage(vscode.env.language), cspSource: webview.cspSource, nonce, imgSrc, cssUri, body: `<div id="app"${appAttributes}></div>
<script nonce="${nonce}" data-laisora-bootstrap>${bootstrapScript}</script>
<script id="laisora-main-script" nonce="${nonce}" src="${scriptUri}"></script>` });
}

export async function deactivate(): Promise<void> {
  try {
    await settleForShutdown();
  } finally {
    output?.dispose();
  }
}

async function settleForShutdown(): Promise<void> {
  if (store) await Promise.all([...store.sessions.values()].map((s) => writeHeldChosenTitle(s)));
  disposeAccountUsage();
  disposeTodoSurface();
  await releaseOwnedTodoConversations();
  if (store) {
    for (const s of store.sessions.values()) {
      s.semantic.clearSemanticModelPostTimer();
      s.guardrailRunner.clearGuardrailRefreshTimer();
      s.guardrailRunner.clearGuardrailTickTimer();
      s.startMeasurement?.abandon();
      clearAutoHandoff(s);
      clearWaitNotify(s);
    }
  }
  await Promise.all([
    ...(store ? [...store.sessions.values()].map((s) => s.disposeConversation()) : []),
    artifactServer?.dispose(),
    persistOpenTabs(),
  ]);
  setArtifactServer(null);
}
