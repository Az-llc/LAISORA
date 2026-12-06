import { installAccent } from "./accent";
import { setDisplayName } from "./user-label";
import { prependPreservingView } from "./history-scroll";
import * as l10n from "@vscode/l10n";
import { CLOSE_GLYPH } from "./close-button";
import { installMarkProperties } from "./marks";

const applyAccent = installAccent();
installMarkProperties(document.documentElement);

import type {
  AccountUsageRow,
  AccountUsageSnapshot,
  ConversationHistoryErrorReason,
  HistoryChunkPagePayload,
  ImageAttachment,
  ImageRefInfo,
  NormalizedEvent,
  OrchestrationView,
  PendingAttachmentInfo,
  PermissionModeId,
  ResumeHydrationPhase,
  ResumeHydrationSendDisposition as SendDisposition,
  SemanticModelPayload,
  TabSnapshot,
  UsageSnapshot,
  WorkModelPayload,
} from "../protocol";
import { ACCOUNT_USAGE_REPLY_WAIT_MS, ALLOWED_IMAGE_MEDIA_TYPES, clearDuringTurnText, fallbackUnresolved, handoffSendLockedText, renameUsageText, isCurrentAccountUsageRow, isHistoryEvent, PROTOCOL_VERSION, RENAME_TITLE_MAX, isHostToWebview, transcriptWriteLockedText, withLocalEventDrop } from "../protocol";
import { composerActionState, composerLockOf, type ComposerLockReason } from "./composer-action";
import { hasSessionRecord } from "../session-record";
import { followsDirectly, historyAnchorIndex, transcriptAnchorUuids, windowEvents } from "../event-window";
import { findModelRow, modelsLoadingText, resolveModelDisplayName } from "../model-display-name";
import { CLAUDE_EFFORTS, isOrchestrationEffort } from "../orchestration-executors";
import {
  actionBtn,
  composerLockableEls,
  sendLockEl,
  attachBtn,
  attachmentsEl,
  authEl,
  authPickerEl,
  convNextBtn,
  convPrevBtn,
  ctxChipEl,
  exportBtn,
  findBarEl,
  handoffBtn,
  histBtn,
  inputEl,
  logsEl,
  modeBtn,
  newTabBtn,
  tabbarEl,
  usageEl,
  usagePanelEl,
  vscode,
  CONTEXT_CHIP_EMPTY,
  type WebviewState,
} from "./dom";
import { applySessionChunk, applySessionHiddenChanged, applySessionListActionFailed, applySessionRenamed, historyTitleCell, initHistory, openHistPanel, refreshHistList, reloadHistList, setHistoryTodoOpened } from "./history";
import {
  applyUserSettings,
  closeAuthPicker,
  closeModeMenu,
  composerPlaceholder,
  isComposerSendKey,
  initMenu,
  openAuthPicker,
  renderAuthPicker,
  setTodoAvailable,
  syncMenuCursor,
} from "./menu";
import { closeSuggest, composerReferenceText, handleFilesResponse, initSuggest, insertFilePaths } from "./suggest";
import { dropApprovalDrafts } from "./approval-drafts";
import { composerDraftsAfterInit } from "./composer-drafts";
import { REMOTE_CONTROL_COMMAND, parseRemoteControlCommand } from "./remote-control-view";
import { setFileLinkHostPlatform, setFileLinkSystemAppExtensions } from "../markdown-ast";
import { handleCopyFilePathResult } from "./markdown";
import type { ScrollCarry, ViewMode } from "./tab";
import { adoptAskMarks, onAskMarksFromElsewhere, receiveAskMarks } from "./ask-marks";
import {
  HISTORY_REQUEST_TIMEOUT_MS,
  Tab,
  closeLightbox,
  handleSessionImageError,
  handleSessionImageResult,
  isScrollCarry,
  persistAskDismissals,
  savedMessageAskState,
  setOnAskDismissed,
  setOnAskChecked,
  setOnConvViewShown,
  setOnTabActivity,
} from "./tab";
import { isConvRenderableEvent } from "../conv-renderable";
import { WorkOverview, type WorkViewMode } from "./work-overview";
import type { CoverageBackfillHint } from "./work-graph";
import { closeFindBar, findNext, initFindBar, isFindBarOpen, openFindBar, refreshFind } from "./find-bar";
import { uiLocale } from "./l10n";
import { isComposingKey } from "./composing";
import { initTodoApp } from "./todo-app";
import { TodoDrawer } from "./todo-drawer";
import { DrawerSlot } from "./drawer-slot";
import { WorkStageDrawer } from "./work-stage-drawer";
import { base64LengthOfBytes, imageAttachRejectionText, imageSizeRejection, pendingImageTotals, type ImageAttachRejection, type PendingImageTotals } from "../image-limits";
import { openTodoMenu, readImageAsBase64, type TodoMenuEntry, type TodoMenuHandle } from "./todo-edit";
import { TODO_TAB_LABEL, TodoTab } from "./todo-view";
import { receiveTodoChanges, refreshTodoSplitCards, refreshTodoToolCards, todoSplitCard } from "./todo-chat";
import { initTodoLinks, todoTabHistoryLink } from "./todo-links";
import { setTodoSplitRenderer } from "./markdown";
import { applyWelcomeState, welcomeApplies } from "./welcome";

export const MODE_LABELS: Record<PermissionModeId, string> = {
  default: l10n.t("Ask before actions"),
  auto: "Auto",
  acceptEdits: l10n.t("Auto-accept edits"),
  plan: "Plan",
  dontAsk: "DontAsk",
  bypassPermissions: "Bypass",
};

const tabs = new Map<string, Tab>();
const overviews = new Map<string, WorkOverview>();
setOnTabActivity((tabId, active) => {
  overviews.get(tabId)?.setActive(active);
  workStageDrawer.refresh(tabId);
});
setOnConvViewShown((tabId) => resumeConversationChase(tabId));
setOnAskDismissed((tabId, identity) => todoTab.noteTabDismissal(tabId, identity));
setOnAskChecked((tabId, key, steps) => todoTab.noteTabAskCheck(tabId, key, steps));
onAskMarksFromElsewhere(() => todoTab.rereadAskMarks());
const localEventDrops = new Map<string, number>();
const hostDroppedAtInstall = new Map<string, number>();
export let activeTabId: string | null = vscode.getState()?.activeTabId ?? null;
let activeTabAfterInit: string | null = null;
const drafts = new Map<string, string>(Object.entries(vscode.getState()?.drafts ?? {}));
type EditorReference = { path: string; startLine: number; endLine: number };
const unconfirmedSends = new Map<string, {
  tabId: string;
  text: string;
  finalText: string;
  context: EditorReference | null;
  runningNote?: HTMLElement;
}>();
const sameEditorReference = (a: EditorReference | null, b: EditorReference | null): boolean =>
  a !== null && b !== null && a.path === b.path && a.startLine === b.startLine && a.endLine === b.endLine;
const forgottenTabIds = new Set<string>();
const TODO_TAB_KEY = "todo";
const TAB_DRAG_MIME = "application/x-laisora-tab";
let todoReturnTabId: string | null = null;
let todoShowPending = false;
const todoApp = initTodoApp((message) => vscode.postMessage(message), {
  items: () => todoTab.items,
  numberOf: (id) => todoTab.numberOf(id),
  colorOf: (id) => todoTab.colorOf(id),
  undoKeysActive: () => todoTab.shown || todoDrawer.isOpen,
});
const todoTab = new TodoTab(vscode.getState()?.todo, {
  activate: () => showTodoTab(),
  changed: () => persistState(),
  post: (message) => vscode.postMessage(message),
  asks: {
    tabs: () => [...tabs.values()].map((t) => ({ tabId: t.tabId, title: t.title, reader: t.youItems, messageOf: (item: Parameters<Tab["youMessageOf"]>[0]) => t.youMessageOf(item) })),
    open: (tabId, item) => {
      const t = tabs.get(tabId);
      if (!t) return;
      setActiveTab(tabId);
      t.navigateToYou(item);
    },
    activate: (tabId) => {
      const t = tabs.get(tabId);
      if (!t) return;
      setActiveTab(tabId);
      if (t.viewMode !== "conv") t.setViewMode("conv");
      resumeConversationChase(tabId);
    },
    findByMessage: (tabId, message) => tabs.get(tabId)?.youItemOfMessage(message),
    historyState: (tabId) => {
      const pager = convPagers.get(tabId);
      if (pager === undefined || pager.status === "exhausted") return "done";
      if (pager.status === "error") return "failed";
      if (pager.status === "idle" && pager.chasePaused === true) {
        resumeConversationChase(tabId);
        return "loading";
      }
      return pager.status === "inflight" ? "loading" : "failed";
    },
    applyDismissals: (messages) => { for (const t of tabs.values()) t.applyAskDismissals(messages); },
    dismiss: (tabId, item) => tabs.get(tabId)?.dismissYou(item),
    persistDismissals: (identities) => persistAskDismissals(null, identities),
    savedState: () => savedMessageAskState(),
  },
  unreadOfTab: (tabId) => tabs.get(tabId)?.unreadCount ?? 0,
}, todoApp);
const drawerSlot = new DrawerSlot({
  rail: (tabId) => tabs.get(tabId)?.rightRail() ?? null,
  railElement: (tabId) => tabs.get(tabId)?.planPanel.aside ?? null,
  composer: document.getElementById("composer")!,
});
const todoDrawer = new TodoDrawer(todoTab, {
  showInTodoTab: (itemId) => {
    showTodoTab();
    if (itemId !== undefined) todoApp.open(itemId);
  },
}, drawerSlot);
const workStageDrawer = new WorkStageDrawer({
  source: (tabId) => tabs.get(tabId)?.stageSource(),
  subscribe: (tabId, listener) => tabs.get(tabId)?.youItems.subscribe(listener),
  persistOpen: (open) => {
    const saved = vscode.getState();
    vscode.setState({ ...saved, activeTabId: saved?.activeTabId ?? activeTabId, workStageOpen: open });
  },
}, drawerSlot, vscode.getState()?.workStageOpen === true);
histBtn.before(todoDrawer.linkButton, todoDrawer.button, workStageDrawer.button);
document.getElementById("app")!.append(todoDrawer.root);
let pendingDrawerReveal: { itemId: string; until: number } | null = null;
const TODO_REVEAL_WAIT_MS = 30_000;

function tryPendingDrawerReveal(): void {
  const pending = pendingDrawerReveal;
  if (pending === null) return;
  if (Date.now() > pending.until) { pendingDrawerReveal = null; return; }
  if (activeTabId === null || todoTab.itemOfTab(activeTabId) !== pending.itemId) return;
  pendingDrawerReveal = null;
  todoDrawer.reveal(pending.itemId);
}

initTodoLinks({
  enabled: () => todoTab.enabled,
  items: () => todoTab.items,
  tabItem: (tabId) => todoTab.tabItem(tabId),
  tabsOfItem: (itemId) => todoTab.tabsOfItem(itemId).filter((tabId) => tabs.has(tabId)),
  tabTitle: (tabId) => tabs.get(tabId)?.title,
  deletedTab: (tabId) => todoTab.isDeletedTab(tabId),
  sessionLink: (sessionId) => todoTab.sessionLink(sessionId),
  numberOf: (id) => todoTab.numberOf(id),
  groupColorOf: (name) => todoTab.groupColorOf(name),
  openDetail: (id) => { todoApp.open(id); },
  splitChild: (id) => todoApp.splitChild(id),
  openConversation: (id) => todoApp.openConversation(id, false),
  activateTab: (tabId) => setActiveTab(tabId),
  reveal: (id) => todoDrawer.reveal(id),
  showTodoTab: () => showTodoTab(),
  splitDeclined: (id) => todoTab.splitDeclined(id),
  declineSplit: (id) => todoTab.declineSplit(id),
  edit: (edit) => todoApp.edits.send(edit),
  post: (message) => vscode.postMessage(message),
  onChange: (listener) => todoTab.onChange(listener),
});
setTodoSplitRenderer((item, reason, tabId) => todoSplitCard(item, reason, tabId));
setHistoryTodoOpened((itemId) => { pendingDrawerReveal = { itemId, until: Date.now() + TODO_REVEAL_WAIT_MS }; });
todoTab.onChange(() => {
  for (const t of tabs.values()) t.refreshTodo();
  refreshTodoSplitCards();
  refreshTodoToolCards({ enabled: todoTab.enabled, revision: todoTab.storeRevision, readable: todoTab.storeReadable });
  refreshHistList();
  tryPendingDrawerReveal();
});

function postDrawerKeyFocus(): void {
  vscode.postMessage({ type: "todoDrawerFocus", focused: todoTab.enabled && document.hasFocus() });
}
window.addEventListener("focus", postDrawerKeyFocus);
window.addEventListener("blur", postDrawerKeyFocus);

export type ResumeHostState = ResumeHydrationPhase;
export type ResumePagerState = "not-installed" | "running" | "exhausted" | "failed";

export interface ResumeLoadCoordinator {
  host: ResumeHostState;
  workPager: ResumePagerState;
  convPager: ResumePagerState;
  journalEventIds: Set<string>;
  convTouched: boolean;
}

const resumeCoordinators = new Map<string, ResumeLoadCoordinator>();

function getOrCreateCoordinator(tabId: string, host: ResumeHostState = "loading"): ResumeLoadCoordinator {
  let coord = resumeCoordinators.get(tabId);
  if (!coord) {
    coord = {
      host,
      workPager: "not-installed",
      convPager: "not-installed",
      journalEventIds: new Set<string>(),
      convTouched: false,
    };
    resumeCoordinators.set(tabId, coord);
  } else {
    coord.host = host;
  }
  return coord;
}

function savedScrollAnchors(): Record<string, unknown> {
  const saved = vscode.getState()?.scrollAnchors;
  return typeof saved === "object" && saved !== null ? saved : {};
}

const tabsAddedInDocument = new Set<string>();

function savedScrollCarry(tabId: string): ScrollCarry | undefined {
  if (tabsAddedInDocument.has(tabId)) return undefined;
  const carry = savedScrollAnchors()[tabId];
  return isScrollCarry(carry) ? carry : undefined;
}

export function persistState(): void {
  if (activeTabId) drafts.set(activeTabId, inputEl.value);
  const views: Record<string, ViewMode> = { ...(vscode.getState()?.views ?? {}) };
  const workViews: Record<string, WorkViewMode> = { ...(vscode.getState()?.workViews ?? {}) };
  const scrollAnchors = { ...savedScrollAnchors() };
  const askChecks = { ...(vscode.getState()?.askChecks ?? {}) };
  const askDismissed = { ...(vscode.getState()?.askDismissed ?? {}) };
  const askResolved = { ...(vscode.getState()?.askResolved ?? {}) };
  const approvalDrafts = { ...(vscode.getState()?.approvalDrafts ?? {}) };
  const out = Object.fromEntries(drafts);
  for (const id of forgottenTabIds) {
    delete approvalDrafts[id];
    delete views[id];
    delete workViews[id];
    delete askChecks[id];
    delete askDismissed[id];
    delete askResolved[id];
    delete scrollAnchors[id];
    delete out[id];
  }
  for (const [id, t] of tabs) views[id] = t.viewMode;
  for (const [id, t] of tabs) workViews[id] = t.workViewMode;
  for (const [id, t] of tabs) scrollAnchors[id] = t.captureScrollCarry(false);
  const saved = vscode.getState();
  const codeWrap = saved?.codeWrap;
  const next: WebviewState = { ...saved, activeTabId: activeTabId ?? todoReturnTabId, drafts: out, views, workViews, scrollAnchors, askChecks, askDismissed, askResolved, approvalDrafts, codeWrap, todo: todoTab.viewState() };
  vscode.setState(next);
  reportComposerDrafts();
}

let reportedComposerDrafts: string | null = null;

function reportComposerDrafts(): void {
  if (activeTabId) drafts.set(activeTabId, inputEl.value);
  const tabIds = [...tabs.keys()].filter((tabId) => (drafts.get(tabId) ?? "").trim().length > 0
    || attachmentsOf(tabId).length > 0);
  const key = tabIds.join("\n");
  if (key === reportedComposerDrafts) return;
  reportedComposerDrafts = key;
  vscode.postMessage({ type: "composerDrafts", tabIds });
}

const SCROLL_PERSIST_DELAY_MS = 250;
let scrollPersistTimer: ReturnType<typeof setTimeout> | undefined;

function initLogsScroll(): void {
  logsEl.addEventListener("scroll", () => {
    if (!activeTabId) return;
    overviews.get(activeTabId)?.onPortScroll();
    tabs.get(activeTabId)?.noteScroll();
    syncWorklogBackfillScroll(activeTabId);
    if (scrollPersistTimer !== undefined) clearTimeout(scrollPersistTimer);
    scrollPersistTimer = setTimeout(() => {
      scrollPersistTimer = undefined;
      if (activeTabId) tabs.get(activeTabId)?.noteScrollAnchor();
      persistState();
    }, SCROLL_PERSIST_DELAY_MS);
  });
  logsEl.addEventListener("scrollend", () => {
    if (activeTabId) tabs.get(activeTabId)?.endUserScrollGesture();
  });
  for (const type of ["wheel", "touchstart"]) {
    logsEl.addEventListener(type, abandonAwaitedScrollAnchor, { passive: true });
  }
  logsEl.addEventListener("pointerdown", (e) => {
    if (e.target === logsEl) abandonAwaitedScrollAnchor();
  }, { passive: true });
  logsEl.addEventListener("keydown", (e) => {
    if (SCROLL_KEYS.has(e.key)) abandonAwaitedScrollAnchor();
  }, { passive: true });
  findBarEl.addEventListener("input", abandonAwaitedScrollAnchor);
  findBarEl.addEventListener("click", abandonAwaitedScrollAnchor);
  findBarEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") abandonAwaitedScrollAnchor();
  });
}

const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);

function abandonAwaitedScrollAnchor(): void {
  if (!activeTabId) return;
  const tab = tabs.get(activeTabId);
  tab?.stopAwaitingScrollAnchor();
  tab?.noteUserScrollGesture();
}

export function refreshComposer(): void {
  inputEl.placeholder = composerPlaceholder();
  refreshChrome();
}

let tabActivationDepth = 0;
let surfaceGeneration = 0;

export function noteSurfaceChange(): void {
  surfaceGeneration += 1;
}

export function setActiveTab(tabId: string, user = true): void {
  if (!tabs.has(tabId)) return;
  todoTab.setShown(false);
  closeSuggest();
  closeModeMenu();
  closeAuthPicker();
  closeLightbox();
  closeFindBar(false);
  if (activeTabId && activeTabId !== tabId && tabs.has(activeTabId)) {
    drafts.set(activeTabId, inputEl.value);
    const leaving = tabs.get(activeTabId)!;
    leaving.noteScroll();
    leaving.noteLeavingScroll();
  }
  if (activeTabId !== tabId) inputEl.value = drafts.get(tabId) ?? "";
  activeTabId = tabId;
  todoDrawer.setActiveTab(tabId);
  workStageDrawer.setActiveTab(tabId);
  if (tabs.get(tabId)!.clearUnread() && todoTab.enabled) todoTab.render();
  tryPendingDrawerReveal();
  tabActivationDepth += 1;
  noteSurfaceChange();
  try {
    renderAttachments();
    persistState();
    vscode.postMessage({ type: "activeTab", tabId, ...(user ? { user: true as const } : {}) });
    for (const [id, t] of tabs) {
      t.tabBtn.classList.toggle("active", id === tabId);
      t.tabBtn.setAttribute("aria-selected", id === tabId ? "true" : "false");
      t.logEl.classList.toggle("active", id === tabId);
      t.setSessionMenuActive(id === tabId);
    }
    revealActiveTabButton();
    tabs.get(tabId)!.updateStrip();
    refreshComposer();
    refreshEditorReference();
    resumeConversationChase(tabId);
    resumeWorklogBackfill(tabId);
    autosizeComposer();
    tabs.get(tabId)!.restoreScroll();
  } finally {
    tabActivationDepth -= 1;
  }
}

function showTodoTab(): void {
  if (!todoTab.enabled) return;
  if (!initReceived) {
    todoShowPending = true;
    return;
  }
  closeSuggest();
  closeModeMenu();
  closeAuthPicker();
  closeLightbox();
  closeFindBar(false);
  closeUsagePanel();
  if (activeTabId && tabs.has(activeTabId)) {
    drafts.set(activeTabId, inputEl.value);
    const leaving = tabs.get(activeTabId)!;
    leaving.noteScroll();
    leaving.noteLeavingScroll();
    todoReturnTabId = activeTabId;
  }
  activeTabId = null;
  vscode.postMessage({ type: "conversationHidden" });
  todoDrawer.setActiveTab(null);
  workStageDrawer.setActiveTab(null);
  noteSurfaceChange();
  for (const t of tabs.values()) {
    t.tabBtn.classList.remove("active");
    t.tabBtn.setAttribute("aria-selected", "false");
    t.logEl.classList.remove("active");
    t.setSessionMenuActive(false);
  }
  todoTab.setShown(true);
  revealActiveTabButton();
  logsEl.scrollTop = 0;
  persistState();
  refreshChrome();
}

function tabKeys(): string[] {
  return [...(todoTab.enabled ? [TODO_TAB_KEY] : []), ...tabs.keys()];
}

function activateTabKey(key: string): void {
  if (key === TODO_TAB_KEY) showTodoTab();
  else setActiveTab(key);
}

function tabButtonOf(key: string): HTMLElement | undefined {
  return key === TODO_TAB_KEY ? todoTab.tabBtn : tabs.get(key)?.tabBtn;
}

export function findTabBySessionId(sessionId: string): Tab | undefined {
  for (const t of tabs.values()) {
    if (t.auth?.sessionId === sessionId || t.resumeSessionId === sessionId) return t;
  }
  return undefined;
}

export function activeTab(): Tab | null {
  return activeTabId ? tabs.get(activeTabId) ?? null : null;
}

let headLayoutPending = false;
function syncActiveHeadLayout(): void {
  if (headLayoutPending) return;
  headLayoutPending = true;
  setTimeout(() => {
    headLayoutPending = false;
    activeTab()?.syncHeadLayout();
  }, 0);
}
window.addEventListener("resize", syncActiveHeadLayout);

function autosizeComposer(): void {
  const previous = inputEl.style.height;
  inputEl.style.height = "auto";
  const next = `${Math.min(inputEl.scrollHeight, 8 * 20)}px`;
  inputEl.style.height = previous;
  if (next === previous) {
    syncActiveHeadLayout();
    return;
  }
  reflowComposer(() => {
    inputEl.style.height = next;
  });
}

function clearComposerInput(): void {
  inputEl.value = "";
  autosizeComposer();
  reportComposerDrafts();
}

const COMPOSER_LOCK_TEXT: Record<ComposerLockReason, () => string> = {
  handoff: handoffSendLockedText,
  transcriptWrite: transcriptWriteLockedText,
};

let renderedComposerLock: ComposerLockReason | null = null;

function renderComposerLock(lock: ComposerLockReason | null): void {
  const text = lock === null ? "" : COMPOSER_LOCK_TEXT[lock]();
  if (sendLockEl.textContent !== text) sendLockEl.textContent = text;
  if (lock !== null && renderedComposerLock === null) {
    closeSuggest();
    closeModeMenu();
    closeAuthPicker();
    closeUsagePanel();
  }
  renderedComposerLock = lock;
  for (const part of composerLockableEls) {
    part.inert = lock !== null;
    part.classList.toggle("composer-locked", lock !== null);
  }
}

export function refreshChrome(): void {
  const t = activeTab();
  const lock = t === null ? null : composerLockOf(t);
  const action = composerActionState(t?.turnState ?? "idle", lock !== null);
  if (action.action === "send") {
    actionBtn.textContent = "➤";
    actionBtn.className = "icon";
    actionBtn.title = l10n.t("Send (Enter)");
    actionBtn.setAttribute("aria-label", l10n.t("Send"));
  } else {
    actionBtn.textContent = "◼";
    actionBtn.className = "icon stop";
    actionBtn.title = l10n.t("Stop");
    actionBtn.setAttribute("aria-label", l10n.t("Stop"));
  }
  actionBtn.disabled = action.disabled;
  renderComposerLock(lock);
  convPrevBtn.disabled = t === null;
  convNextBtn.disabled = t === null;
  renderAuth(t);
  renderUsage(t?.usage ?? null, t?.contextUsage ?? null);
  renderMode(t);
}

function renderMode(t: Tab | null): void {
  const mode = t?.permissionMode ?? "default";
  modeBtn.textContent = MODE_LABELS[mode];
  modeBtn.title = MODE_LABELS[mode];
  modeBtn.className = mode === "bypassPermissions" ? "mode-chip mode-danger" : "mode-chip";
}

export function displayModelName(t: Tab | null): string | undefined {
  const rows = t?.models ?? [];
  if (fallbackUnresolved(t?.modelFallback)) return resolveModelDisplayName(rows, t.modelFallback.appliedModel);
  const override = t?.modelOverride;
  if (override) return resolveModelDisplayName(rows, override);
  if (override === null) return resolveModelDisplayName(rows, findModelRow(rows, "default") ? "default" : t?.appliedModel ?? t?.auth?.model);
  const raw = (t?.auth?.model ?? t?.appliedModel ?? t?.recordedModel ?? t?.configModel)?.trim();
  if (!raw) return undefined;
  if (raw === "default" && !findModelRow(rows, raw)) return undefined;
  return resolveModelDisplayName(rows, raw);
}

export function renderAuth(t: Tab | null): void {
  const auth = t?.auth ?? null;
  const effort = auth?.effort === null ? l10n.t("Not used")
    : auth?.effort ?? (t?.effortOverride ? l10n.t("{0} (requested)", t.effortOverride)
      : t?.configEffort ? l10n.t("{0} (configured)", t.configEffort)
        : t?.defaultEffort ? l10n.t("{0} (default)", t.defaultEffort)
          : t?.appliedEffort === null ? l10n.t("Not used") : t?.appliedEffort ?? l10n.t("Unconfirmed"));
  const model = displayModelName(t) || l10n.t("Model unconfirmed");
  const fallback = t !== null && fallbackUnresolved(t.modelFallback);

  if (!auth) {
    authEl.textContent = `${model} / effort: ${effort}`;
    authEl.className = fallback ? "chip model-fallback-warning" : "chip";
    authEl.setAttribute("title", `${model} / effort: ${effort}`);
    return;
  }

  authEl.textContent =
    auth.billingRealm === "subscription"
      ? `${model} / effort: ${effort}`
      : `${auth.billingRealm} ${model} / effort: ${effort}`;
  authEl.className = (auth.billingRealm === "subscription" ? "chip" : "chip warn") + (fallback ? " model-fallback-warning" : "");
  authEl.title = `${auth.credentialSource} / ${auth.billingRealm} · apiKeySource=${
    auth.apiKeySource ?? "?"
  }`;
}

function contextUsageLine(c: NonNullable<Tab["contextUsage"]>): string {
  const locale = uiLocale();
  const threshold = c.autoCompactThreshold === undefined
    ? l10n.t("not fetched")
    : l10n.t("{0} tokens", c.autoCompactThreshold.toLocaleString(locale));
  const disabled = c.isAutoCompactEnabled ? "" : ` ${l10n.t("(auto-compact disabled)")}`;
  return l10n.t(
    "Context: {0}% of limit · current {1} / limit {2} tokens · auto-compact threshold: {3}{4}",
    c.percentage,
    c.totalTokens.toLocaleString(locale),
    c.maxTokens.toLocaleString(locale),
    threshold,
    disabled
  );
}

function omittedEventsNote(n: number): string {
  return l10n.t("{0} older events were omitted", n);
}

function costText(totalCostUsd: number | undefined): string {
  return typeof totalCostUsd === "number" ? `$${totalCostUsd.toFixed(4)}` : l10n.t("cost not fetched");
}

function renderUsage(u: UsageSnapshot | null, contextUsage: Tab["contextUsage"] | null): void {
  const contextTitle = contextUsage ? contextUsageLine(contextUsage) : null;
  const chipText = contextUsage ? `ctx ${contextUsage.percentage}%` : CONTEXT_CHIP_EMPTY;
  if (!u) {
    usageEl.textContent = chipText;
    if (contextTitle) usageEl.title = contextTitle;
    else usageEl.removeAttribute("title");
    return;
  }
  const f = (v: number | undefined) => (typeof v === "number" ? `${v}` : l10n.t("not fetched"));
  const cost = costText(u.totalCostUsd);
  const usageText =
    u.cacheCreationInputTokens !== undefined || u.cacheReadInputTokens !== undefined
      ? l10n.t(
          "Input {0} (cache write {1} / read {2}) · Output {3} · {4}",
          f(u.inputTokens),
          f(u.cacheCreationInputTokens),
          f(u.cacheReadInputTokens),
          f(u.outputTokens),
          cost
        )
      : l10n.t("Input {0} · Output {1} · {2}", f(u.inputTokens), f(u.outputTokens), cost);
  usageEl.textContent = chipText;
  usageEl.title = `${contextTitle ? `${contextTitle}\n` : ""}${l10n.t("This turn's usage: {0}", usageText)}`;
}

let accountUsage: AccountUsageSnapshot | null = null;
let accountUsagePending = false;
let accountUsageRequestId: string | null = null;
let accountUsageRequestSeq = 0;
let accountUsageReplyTimer: ReturnType<typeof setTimeout> | undefined;
let accountUsageResetTimer: ReturnType<typeof setTimeout> | undefined;
const TIMER_DELAY_MAX_MS = 2_147_483_647;

function settleAccountUsageRequest(): void {
  accountUsagePending = false;
  if (accountUsageReplyTimer !== undefined) clearTimeout(accountUsageReplyTimer);
  accountUsageReplyTimer = undefined;
}

function scheduleAccountUsageReset(rows: AccountUsageRow[], now: number): void {
  if (accountUsageResetTimer !== undefined) clearTimeout(accountUsageResetTimer);
  accountUsageResetTimer = undefined;
  const next = Math.min(...rows.map((row) => (row.resetsAt === null ? Infinity : row.resetsAt)));
  if (!Number.isFinite(next)) return;
  accountUsageResetTimer = setTimeout(() => {
    accountUsageResetTimer = undefined;
    if (!usagePanelEl.classList.contains("hidden")) renderUsagePanel();
  }, Math.min(TIMER_DELAY_MAX_MS, Math.max(0, next - now)));
}

function accountUsageRowLabel(row: AccountUsageRow): string {
  switch (row.kind) {
    case "session":
      return l10n.t("5-hour window");
    case "weekly_all":
      return l10n.t("Weekly window");
    case "weekly_scoped":
      return row.scope ? l10n.t("Weekly window ({0})", row.scope) : l10n.t("Weekly window");
    default:
      return row.scope ? `${row.kind} (${row.scope})` : row.kind;
  }
}

function accountUsageLine(text: string): HTMLDivElement {
  const line = document.createElement("div");
  line.className = "usage-line";
  line.textContent = text;
  return line;
}

export function renderUsagePanel(): void {
  usagePanelEl.textContent = "";
  const heading = document.createElement("div");
  heading.className = "auth-picker-heading";
  heading.textContent = "Account & Usage";
  usagePanelEl.appendChild(heading);
  const line = document.createElement("div");
  line.className = "usage-line";
  const curTab = activeTab();
  const u = curTab?.usage;
  const nf = (v: number | undefined) => (v === undefined ? l10n.t("not fetched") : String(v));
  line.textContent = u
    ? l10n.t(
        "Last turn: input {0} / output {1} / cache write {2} read {3} / {4}",
        nf(u.inputTokens),
        nf(u.outputTokens),
        nf(u.cacheCreationInputTokens),
        nf(u.cacheReadInputTokens),
        costText(u.totalCostUsd)
      )
    : l10n.t("Last turn: not measured yet");
  usagePanelEl.appendChild(line);
  const contextLine = document.createElement("div");
  contextLine.className = "usage-line";
  const context = curTab?.contextUsage;
  contextLine.textContent = context ? contextUsageLine(context) : l10n.t("Context: not fetched yet");
  usagePanelEl.appendChild(contextLine);
  if (accountUsagePending || accountUsage === null) {
    usagePanelEl.appendChild(accountUsageLine(l10n.t("Usage: fetching…")));
    return;
  }
  if (accountUsage.state !== "ok") {
    usagePanelEl.appendChild(accountUsageLine(l10n.t("Usage: unavailable")));
    return;
  }
  const fetchedAt = new Date(accountUsage.fetchedAtMs).toLocaleString(uiLocale(), { hour12: false });
  usagePanelEl.appendChild(accountUsageLine(l10n.t("Usage fetched at: {0}", fetchedAt)));
  const now = Date.now();
  const rows = accountUsage.rows.filter((row) => isCurrentAccountUsageRow(row, now));
  scheduleAccountUsageReset(rows, now);
  if (rows.length === 0) usagePanelEl.appendChild(accountUsageLine(l10n.t("Usage: no current windows")));
  for (const rl of rows) {
    const row = document.createElement("div");
    row.className = "usage-rl";
    const pct = Math.round(rl.percent);
    const reset = rl.resetsAt !== null ? new Date(rl.resetsAt).toLocaleString(uiLocale(), { hour12: false }) : "?";
    const label = accountUsageLine(l10n.t("{0}: {1}% · resets {2}", accountUsageRowLabel(rl), pct, reset));
    const barWrap = document.createElement("div");
    barWrap.className = "usage-bar-wrap";
    const bar = document.createElement("div");
    const warn = rl.severity !== undefined ? rl.severity !== "normal" : pct >= 90;
    bar.className = `usage-bar${warn ? " warn" : ""}`;
    bar.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    barWrap.appendChild(bar);
    row.append(label, barWrap);
    usagePanelEl.appendChild(row);
  }
}

function openUsagePanel(): void {
  if (!accountUsagePending) {
    accountUsagePending = true;
    accountUsageReplyTimer = setTimeout(() => {
      accountUsageReplyTimer = undefined;
      if (!accountUsagePending) return;
      accountUsagePending = false;
      accountUsage = { seq: accountUsage?.seq ?? 0, fetchedAtMs: Date.now(), state: "failed", rows: [] };
      if (!usagePanelEl.classList.contains("hidden")) renderUsagePanel();
    }, ACCOUNT_USAGE_REPLY_WAIT_MS);
    accountUsageRequestId = `usage-${++accountUsageRequestSeq}`;
    vscode.postMessage({ type: "requestAccountUsage", requestId: accountUsageRequestId, ...(activeTabId ? { tabId: activeTabId } : {}) });
  }
  closeAuthPicker();
  closeModeMenu();
  renderUsagePanel();
  usagePanelEl.classList.remove("hidden");
  usageEl.setAttribute("aria-expanded", "true");
}

export function closeUsagePanel(): void {
  if (accountUsageRequestId !== null && !usagePanelEl.classList.contains("hidden")) {
    accountUsageRequestId = null;
    settleAccountUsageRequest();
    vscode.postMessage({ type: "accountUsagePanelClosed" });
  }
  if (accountUsageResetTimer !== undefined) clearTimeout(accountUsageResetTimer);
  accountUsageResetTimer = undefined;
  usagePanelEl.classList.add("hidden");
  usageEl.setAttribute("aria-expanded", "false");
}

function initUsagePanel(): void {
  usageEl.addEventListener("click", (e) => {
    e.stopPropagation();
    if (usagePanelEl.classList.contains("hidden")) {
      openUsagePanel();
    } else {
      closeUsagePanel();
    }
  });
  document.addEventListener("click", (e) => {
    if (!usagePanelEl.classList.contains("hidden") && e.target !== usageEl && !usagePanelEl.contains(e.target as Node)) {
      closeUsagePanel();
    }
  });
}

const REPLAY_MAX = 1500;
const CONV_FIRST_TRANSCRIPT_TIMEOUT_MS = 120_000;
const CONV_FIRST_CHUNK_RETRY_MAX = 3;
const CONV_FIRST_CHUNK_RETRY_DELAY_MS = 2_000;

interface HistoryPager {
  anchorUuids?: string[];
  phase?: "events" | "transcript";
  eventAnchor?: { generation: number; seq: number };
  status: "idle" | "inflight" | "exhausted" | "error";
  anchor?: { generation: number; seq: number };
  cursor?: string;
  requestId?: string;
  retried: boolean;
  autoSteps?: number;
  chaseBudget?: number;
  chasePaused?: boolean;
  phaseInitialRemaining?: number;
  lastRemainingOlder?: number;
  receivedTranscriptChunk?: boolean;
  firstChunkRetries?: number;
  backfillBudget?: number;
  backfillTotal?: number;
  transcriptRemaining?: number;
  wasAtBottom?: boolean;
  timer?: ReturnType<typeof setTimeout>;
  noteEl?: HTMLElement;
  renderFailedTotal?: number;
  renderFailNoteEl?: HTMLElement;
}

function withoutScrollAnchoring<T>(fn: () => T): T {
  const previous = logsEl.style.overflowAnchor;
  logsEl.style.overflowAnchor = "none";
  try {
    return fn();
  } finally {
    logsEl.style.overflowAnchor = previous;
  }
}

export function swapPreservingConvView(tabId: string, target: Element, replacement: Node): void {
  swapKeepingConvView(tabId, target, replacement);
  tabs.get(tabId)?.noteConvContentShift();
}

function swapKeepingConvView(tabId: string, target: Element, replacement: Node): void {
  if (!convPaneVisible(tabId)) {
    target.replaceWith(replacement);
    return;
  }
  const tab = tabs.get(tabId);
  withoutScrollAnchoring(() => {
    const portTop = logsEl.getBoundingClientRect().top;
    const nodeTop = target.getBoundingClientRect().top;
    const atBottom = tab?.portAtBottom() ?? false;
    const heightBeforeSwap = logsEl.scrollHeight;
    target.replaceWith(replacement);
    const heightAfterSwap = logsEl.scrollHeight;
    if (atBottom) tab?.placeAtBottom("conv");
    else if (nodeTop < portTop) logsEl.scrollTop += heightAfterSwap - heightBeforeSwap;
  });
}

export const SCROLL_BOTTOM_GAP_PX = 24;

function convStuckToBottom(): boolean {
  const t = activeTab();
  if (t === null || t.viewMode !== "conv") return false;
  return t.portAtBottom();
}

function restickConv(stuck: boolean): void {
  if (!stuck) return;
  const t = activeTab();
  if (t === null || t.viewMode !== "conv") return;
  t.placeAtBottom("conv");
  t.noteScroll();
}

function reflowComposer(mutate: (settle: () => void) => void): void {
  if (tabActivationDepth > 0) {
    mutate(() => {});
    return;
  }
  const stuck = convStuckToBottom();
  const generation = surfaceGeneration;
  let placedTop = logsEl.scrollTop;
  let placedHeight = logsEl.scrollHeight;
  const settleLater = (): void => {
    if (generation !== surfaceGeneration) return;
    const shrank = Math.max(placedHeight - logsEl.scrollHeight, 0);
    if (placedTop - logsEl.scrollTop - shrank > SCROLL_BOTTOM_GAP_PX) return;
    restickConv(stuck);
    placedTop = logsEl.scrollTop;
    placedHeight = logsEl.scrollHeight;
  };
  mutate(settleLater);
  syncActiveHeadLayout();
  restickConv(stuck);
  placedTop = logsEl.scrollTop;
  placedHeight = logsEl.scrollHeight;
  setTimeout(settleLater, 0);
}

const historyPagers = new Map<string, HistoryPager>();
const lastWorkModels = new Map<string, Parameters<typeof withLocalEventDrop>[0]>();
const lastSemanticModels = new Map<string, { model: SemanticModelPayload | undefined; view: boolean | undefined }>();
let historyRequestSeq = 0;

const convPagers = new Map<string, HistoryPager>();
let convRequestSeq = 0;

function stopConvChase(pager: HistoryPager): void {
  pager.autoSteps = undefined;
  pager.lastRemainingOlder = undefined;
  pager.chaseBudget = undefined;
}

function convChaseContinues(
  tabId: string,
  pager: HistoryPager,
  usedCursor: string | undefined,
  page: { nextCursor?: string; hasMore: boolean; coverage: { remainingOlderCount: number } },
  returnedCount: number
): boolean {
  if (pager.autoSteps === undefined) return false;
  if (!page.hasMore || page.nextCursor === undefined) return false;
  if (page.nextCursor === usedCursor) {
    stopConvChase(pager);
    reportWebviewDiagnostic(
      "error",
      `conv auto-chase stopped: cursor が進んでいない (tab=${tabId})`
    );
    return false;
  }
  if (returnedCount === 0) {
    stopConvChase(pager);
    reportWebviewDiagnostic(
      "error",
      `conv auto-chase stopped: 0件の chunk で hasMore=true (tab=${tabId})`
    );
    return false;
  }
  const remaining = page.coverage.remainingOlderCount;
  if (pager.lastRemainingOlder !== undefined && remaining >= pager.lastRemainingOlder) {
    stopConvChase(pager);
    reportWebviewDiagnostic(
      "error",
      `conv auto-chase stopped: 残件数が減らない (${pager.lastRemainingOlder} -> ${remaining}, tab=${tabId})`
    );
    return false;
  }
  pager.lastRemainingOlder = remaining;
  if (pager.chaseBudget !== undefined && pager.autoSteps >= pager.chaseBudget) {
    stopConvChase(pager);
    reportWebviewDiagnostic(
      "error",
      `conv auto-chase stopped: 追走上限 ${pager.chaseBudget} に達した (tab=${tabId})`
    );
    return false;
  }
  pager.chaseBudget = pager.autoSteps + remaining;
  pager.autoSteps++;
  return true;
}

function dropConvPager(tabId: string): void {
  const pager = convPagers.get(tabId);
  if (pager?.timer !== undefined) clearTimeout(pager.timer);
  convPagers.delete(tabId);
}

function convPaneVisible(tabId: string): boolean {
  const t = tabs.get(tabId);
  return t !== undefined && activeTabId === tabId && t.viewMode === "conv";
}

function showConvChaseProgress(tabId: string, pager: HistoryPager, remaining: number): void {
  const coord = resumeCoordinators.get(tabId);
  if (coord) coord.convPager = "running";
  const t = tabs.get(tabId);
  if (t === undefined) return;
  if (pager.phaseInitialRemaining === undefined) pager.phaseInitialRemaining = remaining;
  const total = pager.phaseInitialRemaining;
  const ratio = total > 0 ? Math.min(1, Math.max(0, 1 - remaining / total)) : 1;
  t.setConvLoadProgress({ phase: "loading", remaining, ratio });
}

export function conversationHistoryGapNote(coverage: {
  malformedLineCount?: number;
  droppedWithoutUuidCount?: number;
}): string | undefined {
  const parts: string[] = [];
  if (coverage.malformedLineCount !== undefined && coverage.malformedLineCount > 0) {
    parts.push(l10n.t("{0} unreadable lines", coverage.malformedLineCount));
  }
  if (coverage.droppedWithoutUuidCount !== undefined && coverage.droppedWithoutUuidCount > 0) {
    parts.push(l10n.t("{0} messages without an identifier (uuid)", coverage.droppedWithoutUuidCount));
  }
  if (parts.length === 0) return undefined;
  return l10n.t(
    "Of the past records, {0} could not be shown in the conversation. Even after loading finishes, this part remains missing",
    parts.join(" · ")
  );
}

export function conversationRenderFailureNote(failedTotal: number): string | undefined {
  if (failedTotal <= 0) return undefined;
  return l10n.t(
    "{0} past messages failed to render and could not be shown in the conversation. Even after loading finishes, this part remains missing",
    failedTotal
  );
}

export function worklogRenderFailureNote(failedTotal: number): string {
  return l10n.t("⚠ {0} past events failed to render and could not be shown in the execution log", failedTotal);
}

function refreshFindAfterPrepend(tabId: string): void {
  if (tabId === activeTabId) refreshFind("end");
}

function finishConvChaseProgress(tabId: string): void {
  tabs.get(tabId)?.stopAwaitingScrollAnchor("conv");
  const coord = resumeCoordinators.get(tabId);
  if (coord) {
    coord.convPager = "exhausted";
    if (coord.host === "complete") {
      tabs.get(tabId)?.setConvLoadProgress({ phase: "done" });
    }
  } else {
    tabs.get(tabId)?.setConvLoadProgress({ phase: "done" });
  }
}

function failConvChaseProgress(tabId: string, reason: string, detail?: string): void {
  tabs.get(tabId)?.stopAwaitingScrollAnchor("conv");
  const coord = resumeCoordinators.get(tabId);
  if (coord) coord.convPager = "failed";
  const pager = convPagers.get(tabId);
  reportWebviewDiagnostic(
    "error",
    `conv chase failed: reason=${reason} phase=${pager?.phase ?? "?"} ` +
      `firstChunk=${pager?.receivedTranscriptChunk === true} retries=${pager?.firstChunkRetries ?? 0} (tab=${tabId})`
  );
  tabs.get(tabId)?.setConvLoadProgress({
    phase: "failed",
    reason,
    ...(detail === undefined ? {} : { detail }),
    onRetry: () => startConversationChase(tabId),
  });
}

function installConvPager(
  t: Tab,
  tabId: string,
  windowed: { events: NormalizedEvent[]; droppedCount: number },
  hasDroppedConvEvent: boolean
): void {
  dropConvPager(tabId);
  const coord = resumeCoordinators.get(tabId);
  const eventAnchor = hasDroppedConvEvent ? initialHistoryAnchor(windowed) : undefined;
  const anchorUuids = convTranscriptAnchors(t, tabId);
  if (eventAnchor === undefined && anchorUuids.length === 0) {
    if (coord) coord.convPager = "exhausted";
    return;
  }
  const pager: HistoryPager = {
    status: "idle",
    retried: false,
    anchorUuids,
    phase: eventAnchor !== undefined ? "events" : "transcript",
    eventAnchor,
  };
  convPagers.set(tabId, pager);
  if (coord) coord.convPager = "running";
  startConversationChase(tabId);
}

function convTranscriptAnchors(t: Tab, tabId: string): string[] {
  return transcriptAnchorUuids(t.shownConversationRecords(), hostDroppedAtInstall.get(tabId) ?? 0);
}

function startConversationChase(tabId: string): void {
  const pager = convPagers.get(tabId);
  if (pager === undefined) return;
  pager.autoSteps = 0;
  pager.lastRemainingOlder = undefined;
  pager.chaseBudget = 1;
  pager.chasePaused = false;
  pager.firstChunkRetries = 0;
  requestConversationChunk(tabId);
}

function resumeConversationChase(tabId: string): void {
  const pager = convPagers.get(tabId);
  if (pager === undefined || pager.chasePaused !== true) return;
  if (!convPaneVisible(tabId)) return;
  pager.chasePaused = false;
  requestConversationChunk(tabId);
}

function requestConversationChunk(tabId: string): void {
  const pager = convPagers.get(tabId);
  if (pager === undefined) return;
  if (pager.status === "inflight" || pager.status === "exhausted") {
    stopConvChase(pager);
    return;
  }
  if (!convPaneVisible(tabId)) {
    pager.chasePaused = true;
    return;
  }
  const requestId = `conv-${++convRequestSeq}`;
  pager.requestId = requestId;
  pager.status = "inflight";
  if (pager.timer !== undefined) clearTimeout(pager.timer);
  const timeoutMs =
    pager.phase !== "events" && pager.cursor === undefined
      ? CONV_FIRST_TRANSCRIPT_TIMEOUT_MS
      : HISTORY_REQUEST_TIMEOUT_MS;
  pager.timer = setTimeout(() => {
    if (pager.requestId !== requestId) return;
    pager.timer = undefined;
    pager.status = "error";
    pager.requestId = undefined;
    stopConvChase(pager);
    failConvChaseProgress(tabId, "timeout");
  }, timeoutMs);
  if (pager.phase === "events") {
    vscode.postMessage(
      pager.cursor !== undefined
        ? { type: "historyChunkRequest", tabId, requestId, cursor: pager.cursor }
        : { type: "historyChunkRequest", tabId, requestId, anchor: pager.eventAnchor! }
    );
    return;
  }
  vscode.postMessage(
    pager.cursor !== undefined
      ? { type: "conversationHistoryRequest", tabId, requestId, cursor: pager.cursor }
      : pager.anchorUuids !== undefined && pager.anchorUuids.length > 0
        ? { type: "conversationHistoryRequest", tabId, requestId, anchorUuids: pager.anchorUuids }
        : { type: "conversationHistoryRequest", tabId, requestId }
  );
}

function onConvEventChunkResult(
  tabId: string,
  page: {
    items: NormalizedEvent[];
    nextCursor?: string;
    hasMore: boolean;
    coverage: { remainingOlderCount: number };
  }
): void {
  const pager = convPagers.get(tabId)!;
  const t = tabs.get(tabId);
  if (t === undefined) {
    dropConvPager(tabId);
    return;
  }
  if (!convPaneVisible(tabId)) {
    pager.retried = false;
    pager.status = "idle";
    pager.chasePaused = true;
    return;
  }
  pager.retried = false;
  const usedCursor = pager.cursor;
  let result;
  try {
    result = prependPreservingView(logsEl, t.convEl, () => t.prependPastConvEvents(page.items));
    t.noteConvContentShift();
  } catch (error) {
    pager.status = "error";
    stopConvChase(pager);
    failConvChaseProgress(tabId, "prepend-failed");
    reportWebviewDiagnostic("error", `conv event prepend failed: ${String(error)} (tab=${tabId})`);
    return;
  }
  if (result.failed > 0) {
    reportWebviewDiagnostic(
      "error",
      `conv event prepend partial failure: ${result.failed}件 ${result.failures.join(" | ")} (tab=${tabId})`
    );
  }
  if (
    result.rendered + result.continued + result.skipped + result.duplicates + result.failed !==
    result.total
  ) {
    reportWebviewDiagnostic(
      "error",
      `conv event prepend accounting mismatch: total=${result.total} rendered=${result.rendered} ` +
        `continued=${result.continued} skipped=${result.skipped} ` +
        `duplicates=${result.duplicates} failed=${result.failed} (tab=${tabId})`
    );
  }
  if (result.connected !== result.expectedConnected) {
    reportWebviewDiagnostic(
      "error",
      `conv event prepend accounting mismatch: connected=${result.connected} ` +
        `expected=${result.expectedConnected} (tab=${tabId})`
    );
  }
  if (result.failed > 0) {
    pager.renderFailedTotal = (pager.renderFailedTotal ?? 0) + result.failed;
    const renderNote = conversationRenderFailureNote(pager.renderFailedTotal);
    if (renderNote !== undefined) t.setConvHistoryNote(renderNote);
  }
  refreshFindAfterPrepend(tabId);
  t.realignScrollAnchor("conv");
  const oldest = page.items[0];
  if (oldest !== undefined) pager.eventAnchor = { generation: oldest.generation, seq: oldest.seq };
  if (page.hasMore && page.nextCursor !== undefined) {
    const chase = convChaseContinues(tabId, pager, usedCursor, page, page.items.length);
    pager.cursor = page.nextCursor;
    pager.status = "idle";
    showConvChaseProgress(tabId, pager, page.coverage.remainingOlderCount);
    if (chase) requestConversationChunk(tabId);
    else failConvChaseProgress(tabId, "stalled");
    return;
  }
  pager.cursor = undefined;
  pager.eventAnchor = undefined;
  pager.anchorUuids = convTranscriptAnchors(t, tabId);
  if (pager.anchorUuids.length > 0) {
    pager.phase = "transcript";
    pager.status = "idle";
    if (pager.autoSteps !== undefined) {
      pager.lastRemainingOlder = undefined;
      pager.phaseInitialRemaining = undefined;
      pager.chaseBudget = pager.autoSteps + 1;
      requestConversationChunk(tabId);
    } else {
      failConvChaseProgress(tabId, "stalled");
    }
    return;
  }
  pager.status = "exhausted";
  stopConvChase(pager);
  finishConvChaseProgress(tabId);
}

function onConversationHistoryResult(
  tabId: string,
  requestId: string,
  page: {
    items: Array<{ uuid: string; role: "user" | "assistant" | "system"; text: string; imageRefs?: ImageRefInfo[] }>;
    nextCursor?: string;
    hasMore: boolean;
    coverage: { remainingOlderCount: number; malformedLineCount?: number; droppedWithoutUuidCount?: number };
  }
): void {
  const pager = convPagers.get(tabId);
  if (pager === undefined || pager.requestId !== requestId) return;
  if (pager.timer !== undefined) clearTimeout(pager.timer);
  pager.timer = undefined;
  pager.requestId = undefined;
  const t = tabs.get(tabId);
  if (t === undefined) {
    dropConvPager(tabId);
    return;
  }
  if (!convPaneVisible(tabId)) {
    pager.retried = false;
    pager.status = "idle";
    pager.chasePaused = true;
    return;
  }
  pager.retried = false;
  pager.receivedTranscriptChunk = true;
  pager.firstChunkRetries = 0;
  const usedCursor = pager.cursor;
  let result;
  try {
    result = prependPreservingView(logsEl, t.convEl, () => t.prependPastMessages(page.items));
    t.noteConvContentShift();
  } catch (error) {
    pager.status = "error";
    stopConvChase(pager);
    failConvChaseProgress(tabId, "prepend-failed");
    reportWebviewDiagnostic("error", `conversation prepend failed: ${String(error)} (tab=${tabId})`);
    return;
  }
  if (result.failed > 0) {
    reportWebviewDiagnostic(
      "error",
      `conversation prepend partial failure: ${result.failed}件 ${result.failures.join(" | ")} (tab=${tabId})`
    );
  }
  if (result.rendered + result.duplicates + result.failed !== result.total) {
    reportWebviewDiagnostic(
      "error",
      `conversation prepend accounting mismatch: total=${result.total} ` +
        `rendered=${result.rendered} duplicates=${result.duplicates} failed=${result.failed} (tab=${tabId})`
    );
  }
  if (result.connected !== result.expectedConnected) {
    reportWebviewDiagnostic(
      "error",
      `conversation prepend accounting mismatch: connected=${result.connected} ` +
        `expected=${result.expectedConnected} (tab=${tabId})`
    );
  }
  const gapNote = conversationHistoryGapNote(page.coverage);
  if (result.failed > 0) pager.renderFailedTotal = (pager.renderFailedTotal ?? 0) + result.failed;
  const renderNote = conversationRenderFailureNote(pager.renderFailedTotal ?? 0);
  const historyNote = [gapNote, renderNote].filter((n): n is string => n !== undefined).join(" ");
  if (historyNote.length > 0) t.setConvHistoryNote(historyNote);
  refreshFindAfterPrepend(tabId);
  t.realignScrollAnchor("conv");
  const oldest = page.items[0];
  if (oldest !== undefined) pager.anchorUuids = [oldest.uuid];
  if (page.hasMore && page.nextCursor !== undefined) {
    const chase = convChaseContinues(tabId, pager, usedCursor, page, page.items.length);
    pager.cursor = page.nextCursor;
    pager.status = "idle";
    showConvChaseProgress(tabId, pager, page.coverage.remainingOlderCount);
    if (chase) requestConversationChunk(tabId);
    else failConvChaseProgress(tabId, "stalled");
    return;
  }
  pager.status = "exhausted";
  stopConvChase(pager);
  finishConvChaseProgress(tabId);
}

function onConvEventChunkError(tabId: string, reason: string): void {
  const pager = convPagers.get(tabId)!;
  const t = tabs.get(tabId);
  const transient =
    reason === "invalid-cursor" || reason === "unknown-anchor" || reason === "stale-request";
  if (transient && !pager.retried && pager.eventAnchor !== undefined) {
    pager.retried = true;
    pager.cursor = undefined;
    pager.status = "idle";
    requestConversationChunk(tabId);
    return;
  }
  stopConvChase(pager);
  const anchorUuids = t === undefined ? [] : convTranscriptAnchors(t, tabId);
  if (anchorUuids.length > 0) {
    pager.phase = "transcript";
    pager.cursor = undefined;
    pager.eventAnchor = undefined;
    pager.anchorUuids = anchorUuids;
    pager.phaseInitialRemaining = undefined;
    pager.retried = false;
    pager.status = "idle";
    failConvChaseProgress(tabId, reason);
    return;
  }
  pager.status = "error";
  failConvChaseProgress(tabId, reason);
}

const CONV_HISTORY_ERROR_LABELS: Record<ConversationHistoryErrorReason, string> = {
  "invalid-cursor": l10n.t("the load position became invalid"),
  "unknown-anchor": l10n.t("the position to go back to could not be determined"),
  "history-unavailable": l10n.t("the record was not registered yet"),
  "invalid-request": l10n.t("the request was malformed"),
  "session-unavailable": l10n.t("there is no record"),
  "session-scan-failed": l10n.t("could not determine whether the record exists"),
  "read-failed": l10n.t("the record could not be read"),
  "stale-request": l10n.t("the target changed and the request became stale"),
  "response-too-large": l10n.t("the response exceeded the limit"),
  "host-error": l10n.t("the Host failed"),
};

function onConversationHistoryError(tabId: string, requestId: string, reason: string): void {
  const pager = convPagers.get(tabId);
  if (pager === undefined || pager.requestId !== requestId) return;
  if (pager.timer !== undefined) clearTimeout(pager.timer);
  pager.timer = undefined;
  pager.requestId = undefined;
  const transient =
    reason === "invalid-cursor" ||
    reason === "history-unavailable" ||
    reason === "stale-request" ||
    reason === "session-scan-failed";
  if (transient && pager.receivedTranscriptChunk !== true) {
    if ((pager.firstChunkRetries ?? 0) < CONV_FIRST_CHUNK_RETRY_MAX) {
      pager.firstChunkRetries = (pager.firstChunkRetries ?? 0) + 1;
      pager.cursor = undefined;
      pager.status = "idle";
      pager.timer = setTimeout(() => {
        pager.timer = undefined;
        requestConversationChunk(tabId);
      }, CONV_FIRST_CHUNK_RETRY_DELAY_MS);
      return;
    }
  } else if (transient && !pager.retried) {
    pager.retried = true;
    pager.cursor = undefined;
    pager.status = "idle";
    requestConversationChunk(tabId);
    return;
  }
  stopConvChase(pager);
  if (reason === "session-unavailable") {
    pager.status = "exhausted";
    finishConvChaseProgress(tabId);
    return;
  }
  const t = tabs.get(tabId);
  if (reason === "unknown-anchor" && t !== undefined) {
    pager.cursor = undefined;
    pager.anchorUuids = convTranscriptAnchors(t, tabId);
  }
  pager.status = "error";
  const attempts = pager.receivedTranscriptChunk !== true ? (pager.firstChunkRetries ?? 0) : 1;
  const label = CONV_HISTORY_ERROR_LABELS[reason as ConversationHistoryErrorReason] ?? l10n.t("a failure whose reason could not be determined");
  failConvChaseProgress(
    tabId,
    reason,
    transient ? l10n.t("Transient failures persisted ({0} · retried {1} times)", label, attempts) : undefined
  );
}

function dropHistoryPager(tabId: string): void {
  const pager = historyPagers.get(tabId);
  if (pager?.timer !== undefined) clearTimeout(pager.timer);
  historyPagers.delete(tabId);
}

function historyPaneVisible(tabId: string): boolean {
  const t = tabs.get(tabId);
  return (
    t !== undefined && activeTabId === tabId && t.viewMode === "work" && t.historyPaneUsable()
  );
}

function mayRequestBackfill(tabId: string): boolean {
  const t = tabs.get(tabId);
  const pager = historyPagers.get(tabId);
  if (t === undefined || pager === undefined) return false;
  if (pager.status === "exhausted") return false;
  if (!t.isWorklogAtBottom()) return false;
  return true;
}

function mayCorrectScroll(tabId: string): boolean {
  return historyPaneVisible(tabId);
}

function showWorklogBackfillProgress(tabId: string, pager: HistoryPager, remaining: number): void {
  const coord = resumeCoordinators.get(tabId);
  if (coord) coord.workPager = "running";
  const t = tabs.get(tabId);
  if (t === undefined) return;
  if (pager.backfillTotal === undefined || remaining > pager.backfillTotal) pager.backfillTotal = remaining;
  const total = pager.backfillTotal;
  const ratio = total > 0 ? Math.min(1, Math.max(0, 1 - remaining / total)) : 1;
  t.setWorkLoadProgress({ phase: "loading", remaining, ratio });
}

function failWorklogBackfill(tabId: string, reason: string): void {
  tabs.get(tabId)?.stopAwaitingScrollAnchor("work");
  const coord = resumeCoordinators.get(tabId);
  if (coord) coord.workPager = "failed";
  tabs.get(tabId)?.setWorkLoadProgress({
    phase: "failed",
    reason,
    onRetry: () => retryWorklogBackfill(tabId),
  });
  refreshLocalDropViews(tabId);
}

function retryWorklogBackfill(tabId: string): void {
  const pager = historyPagers.get(tabId);
  const t = tabs.get(tabId);
  if (pager === undefined || t === undefined) return;
  if (pager.status === "inflight" || pager.status === "exhausted") return;
  t.stickWorkToBottom();
  pager.wasAtBottom = true;
  startWorklogBackfill(tabId);
}

function finishWorklogBackfill(tabId: string): void {
  tabs.get(tabId)?.stopAwaitingScrollAnchor("work");
  const coord = resumeCoordinators.get(tabId);
  if (coord) {
    coord.workPager = "exhausted";
    if (coord.host === "complete") {
      tabs.get(tabId)?.setWorkLoadProgress({ phase: "done" });
    }
  } else {
    tabs.get(tabId)?.setWorkLoadProgress({ phase: "done" });
  }
}

function startWorklogBackfill(tabId: string): void {
  const pager = historyPagers.get(tabId);
  if (pager === undefined) return;
  if (pager.status === "inflight" || pager.status === "exhausted") return;
  showWorklogBackfillProgress(tabId, pager, localEventDrops.get(tabId) ?? 0);
  requestHistoryChunk(tabId);
  refreshLocalDropViews(tabId);
}

function resumeWorklogBackfill(tabId: string): void {
  const pager = historyPagers.get(tabId);
  if (pager === undefined) return;
  if (pager.status !== "idle") return;
  startWorklogBackfill(tabId);
}

function syncWorklogBackfillScroll(tabId: string): void {
  const pager = historyPagers.get(tabId);
  const t = tabs.get(tabId);
  if (pager === undefined || t === undefined) return;
  const now = t.isWorklogAtBottom();
  const was = pager.wasAtBottom ?? true;
  pager.wasAtBottom = now;
  if (now && !was && pager.status === "idle") requestHistoryChunk(tabId);
}

function worklogBackfillContinues(
  tabId: string,
  pager: HistoryPager,
  usedCursor: string | undefined,
  page: HistoryChunkPagePayload,
  returnedCount: number
): boolean {
  if (!page.hasMore || page.nextCursor === undefined) return false;
  if (page.nextCursor === usedCursor) {
    reportWebviewDiagnostic("error", `worklog backfill stopped: cursor が進んでいない (tab=${tabId})`);
    return false;
  }
  if (returnedCount === 0) {
    reportWebviewDiagnostic(
      "error",
      `worklog backfill stopped: 0件の chunk で hasMore=true (tab=${tabId})`
    );
    return false;
  }
  const remaining = page.coverage.remainingOlderCount;
  if (pager.lastRemainingOlder !== undefined && remaining >= pager.lastRemainingOlder) {
    reportWebviewDiagnostic(
      "error",
      `worklog backfill stopped: 残件数が減らない (${pager.lastRemainingOlder} -> ${remaining}, tab=${tabId})`
    );
    return false;
  }
  pager.lastRemainingOlder = remaining;
  if (pager.backfillBudget === undefined) {
    pager.backfillBudget = remaining + page.coverage.returnedCount + 1;
    return true;
  }
  if (--pager.backfillBudget <= 0) {
    reportWebviewDiagnostic("error", `worklog backfill stopped: 予算を使い切った (tab=${tabId})`);
    return false;
  }
  return true;
}

function installHistoryPager(
  tabId: string,
  windowed: { events: NormalizedEvent[]; droppedCount: number },
  noteEl: HTMLElement | undefined,
  resumeSessionId: string | undefined
): void {
  dropHistoryPager(tabId);
  const coord = resumeCoordinators.get(tabId);
  const anchor = initialHistoryAnchor(windowed);
  const pager: HistoryPager = { phase: "events", status: "idle", anchor, retried: false, noteEl };
  if (anchor === undefined || (windowed.droppedCount <= 0 && !armTranscriptBackfill(tabId, pager, resumeSessionId))) {
    if (coord) coord.workPager = "exhausted";
    return;
  }
  historyPagers.set(tabId, pager);
  if (coord) coord.workPager = "running";
}

function hostCoverage(tabId: string): WorkModelPayload["coverage"] | undefined {
  return lastWorkModels.get(tabId)?.coverage ?? lastSemanticModels.get(tabId)?.model?.coverage.base;
}

function coverageUnreachableBase(tabId: string): number {
  return hostDroppedAtInstall.get(tabId) ?? 0;
}

function coverageBackfillHint(tabId: string): CoverageBackfillHint {
  const pending = localEventDrops.get(tabId) ?? 0;
  const pager = historyPagers.get(tabId);
  const base = coverageUnreachableBase(tabId);
  const coord = resumeCoordinators.get(tabId);
  const settled =
    pager === undefined ? coord === undefined || coord.workPager === "exhausted" : pager.status === "exhausted";
  const stopped = pager?.status === "error";
  const unreachable =
    !settled && !stopped
      ? 0
      : pager?.phase === "transcript"
        ? pager.transcriptRemaining ?? base
        : base;
  const host = hostCoverage(tabId);
  const restoreCapped =
    host !== undefined &&
    (host.omittedToolCount !== undefined ||
      host.omittedMessageCount !== undefined ||
      host.untrackedApprovalCount !== undefined ||
      host.depthLimitedAgentCount !== undefined);
  const backfillDone =
    settled && pending === 0 && unreachable === 0 && (pager !== undefined || !restoreCapped);
  if (pending <= 0 && unreachable <= 0 && !backfillDone) return {};
  return {
    backfillPendingCount: pending,
    backfillStalled: pager === undefined || pager.status === "error",
    backfillPhase: pager?.phase,
    backfillDone,
    ...(unreachable > 0 ? { backfillUnreachableCount: unreachable } : {}),
  };
}

function applyOrchestrationView(tabId: string, state: OrchestrationView | undefined): void {
  tabs.get(tabId)?.planPanel.setOrchestration(state);
  overviews.get(tabId)?.setOrchestration(state);
}

function displayWorkModel(tabId: string, model: WorkModelPayload | undefined): WorkModelPayload | undefined {
  const merged = withLocalEventDrop(model, localEventDrops.get(tabId) ?? 0);
  const hint = coverageBackfillHint(tabId);
  if (merged === undefined) return merged;
  if (hint.backfillDone) {
    const coverage: WorkModelPayload["coverage"] & CoverageBackfillHint = {
      ...merged.coverage,
      details: "complete",
      ...hint,
    };
    return { ...merged, coverage };
  }
  if (hint.backfillPendingCount === undefined) return merged;
  const coverage: WorkModelPayload["coverage"] & CoverageBackfillHint = { ...merged.coverage, ...hint };
  return { ...merged, coverage };
}

function displaySemanticModel(tabId: string, model: SemanticModelPayload | undefined): SemanticModelPayload | undefined {
  const dropped = localEventDrops.get(tabId) ?? 0;
  const hint = coverageBackfillHint(tabId);
  if (hint.backfillDone && model !== undefined) {
    const base: WorkModelPayload["coverage"] & CoverageBackfillHint = {
      ...model.coverage.base,
      details: "complete",
      ...hint,
    };
    return { ...model, coverage: { ...model.coverage, base } };
  }
  if (model === undefined) return model;
  if (dropped <= 0) {
    if (hint.backfillUnreachableCount === undefined) return model;
    const onlyHint: WorkModelPayload["coverage"] & CoverageBackfillHint = { ...model.coverage.base, ...hint };
    return { ...model, coverage: { ...model.coverage, base: onlyHint } };
  }
  const base: WorkModelPayload["coverage"] & CoverageBackfillHint = {
    ...model.coverage.base,
    details: "prefix-truncated",
    droppedEventCount: (model.coverage.base.droppedEventCount ?? 0) + dropped,
    ...hint,
  };
  return { ...model, coverage: { ...model.coverage, base } };
}

function refreshLocalDropViews(tabId: string): void {
  const overview = overviews.get(tabId);
  if (overview === undefined) return;
  const model = lastWorkModels.get(tabId);
  if (model !== undefined) overview.update(displayWorkModel(tabId, model));
  const semantic = lastSemanticModels.get(tabId);
  if (semantic !== undefined) overview.updateSemantic(displaySemanticModel(tabId, semantic.model), semantic.view);
}

function reduceLocalEventDrops(tabId: string, by: number): void {
  if (by <= 0) return;
  const next = Math.max(0, (localEventDrops.get(tabId) ?? 0) - by);
  localEventDrops.set(tabId, next);
  refreshLocalDropViews(tabId);
  const pager = historyPagers.get(tabId);
  const noteEl = pager?.noteEl;
  if (noteEl !== undefined) {
    if (next === 0) {
      noteEl.remove();
      if (pager !== undefined) pager.noteEl = undefined;
    } else {
      noteEl.textContent = omittedEventsNote(next);
    }
  }
}

function acceptHistoryResponse(tabId: string, requestId: string): HistoryPager | undefined {
  const pager = historyPagers.get(tabId);
  if (pager === undefined || pager.requestId !== requestId) return undefined;
  if (pager.timer !== undefined) clearTimeout(pager.timer);
  pager.timer = undefined;
  pager.requestId = undefined;
  return pager;
}

function onHistoryChunkResult(
  tabId: string,
  requestId: string,
  page: HistoryChunkPagePayload
): void {
  const pager = acceptHistoryResponse(tabId, requestId);
  if (pager === undefined) return;
  const t = tabs.get(tabId);
  if (t === undefined) {
    dropHistoryPager(tabId);
    return;
  }
  pager.retried = false;
  const usedCursor = pager.cursor;
  const correct = mayCorrectScroll(tabId);
  const pinned = worklogPinnedNow(t);
  let result;
  try {
    result = correct
      ? withoutScrollAnchoring(() => {
        const before = logsEl.scrollHeight;
        const r = t.prependPastEvents(page.items);
        const after = logsEl.scrollHeight;
        logsEl.scrollTop = pinned ? after : logsEl.scrollTop + after - before;
        return r;
      })
      : t.prependPastEvents(page.items);
  } catch (error) {
    pager.status = "error";
    failWorklogBackfill(tabId, "prepend-failed");
    reportWebviewDiagnostic("error", `history prepend failed: ${String(error)} (tab=${tabId})`);
    return;
  }
  if (result.failed > 0) {
    reportWebviewDiagnostic(
      "error",
      `history prepend partial failure: ${result.failed}件 ${result.failures.join(" | ")} (tab=${tabId})`
    );
    pager.renderFailedTotal = (pager.renderFailedTotal ?? 0) + result.failed;
    const text = worklogRenderFailureNote(pager.renderFailedTotal);
    if (pager.renderFailNoteEl === undefined || !pager.renderFailNoteEl.isConnected) {
      pager.renderFailNoteEl = t.addHistoryNotice(text);
    } else {
      pager.renderFailNoteEl.textContent = text;
    }
  }
  reduceLocalEventDrops(tabId, result.rendered + result.skipped);
  if (result.rendered + result.skipped + result.duplicates + result.failed !== result.total) {
    reportWebviewDiagnostic(
      "error",
      `history prepend accounting mismatch: total=${result.total} rendered=${result.rendered} ` +
        `skipped=${result.skipped} duplicates=${result.duplicates} failed=${result.failed} (tab=${tabId})`
    );
  }
  if (result.connected !== result.expectedConnected) {
    reportWebviewDiagnostic(
      "error",
      `history prepend accounting mismatch: connected=${result.connected} ` +
        `expected=${result.expectedConnected} (tab=${tabId})`
    );
  }
  t.realignScrollAnchor("work");
  pager.anchor = resolveContiguousHistoryAnchor(pager.anchor, page.items);
  if (page.hasMore && page.nextCursor !== undefined) {
    const chase = worklogBackfillContinues(tabId, pager, usedCursor, page, page.items.length);
    pager.cursor = page.nextCursor;
    pager.status = "idle";
    showWorklogBackfillProgress(tabId, pager, page.coverage.remainingOlderCount);
    if (chase) {
      requestHistoryChunk(tabId);
      return;
    }
    pager.status = "error";
    failWorklogBackfill(tabId, "stalled");
    return;
  }
  if (armTranscriptBackfill(tabId, pager, t.resumeSessionId)) {
    showWorklogBackfillProgress(tabId, pager, localEventDrops.get(tabId) ?? 0);
    requestHistoryChunk(tabId);
    return;
  }
  pager.status = "exhausted";
  finishWorklogBackfill(tabId);
  refreshLocalDropViews(tabId);
}

function worklogPinnedNow(t: Tab): boolean {
  return t.isWorklogAtBottom() && t.portAtBottom();
}

function armTranscriptBackfill(tabId: string, pager: HistoryPager, resumeSessionId: string | undefined): boolean {
  const hostDropped = coverageUnreachableBase(tabId);
  if (hostDropped <= 0 || hostCoverage(tabId)?.source !== "provider-transcript" || resumeSessionId === undefined) return false;
  pager.phase = "transcript";
  pager.cursor = undefined;
  pager.backfillTotal = hostDropped;
  pager.backfillBudget = undefined;
  pager.lastRemainingOlder = undefined;
  pager.receivedTranscriptChunk = false;
  pager.transcriptRemaining = hostDropped;
  localEventDrops.set(tabId, hostDropped);
  refreshLocalDropViews(tabId);
  pager.status = "idle";
  return true;
}

function onHistoryChunkError(tabId: string, requestId: string, reason: string): void {
  const pager = acceptHistoryResponse(tabId, requestId);
  if (pager === undefined) return;
  const t = tabs.get(tabId);
  const transient = reason === "invalid-cursor" || reason === "unknown-anchor" || reason === "stale-request";
  if (transient && !pager.retried && pager.anchor !== undefined) {
    pager.retried = true;
    pager.cursor = undefined;
    pager.status = "idle";
    requestHistoryChunk(tabId);
    return;
  }
  pager.status = "error";
  failWorklogBackfill(tabId, reason);
  t?.addHistoryNotice(l10n.t("Could not load earlier history ({0})", reason));
}

function onWorklogTranscriptResult(
  tabId: string,
  requestId: string,
  page: HistoryChunkPagePayload
): void {
  const pager = acceptHistoryResponse(tabId, requestId);
  if (pager === undefined) return;
  const t = tabs.get(tabId);
  if (t === undefined) {
    dropHistoryPager(tabId);
    return;
  }
  pager.retried = false;
  const usedCursor = pager.cursor;
  if (
    pager.receivedTranscriptChunk !== true &&
    page.items.length === 0 &&
    !page.hasMore &&
    (pager.backfillTotal ?? 0) > 0
  ) {
    pager.status = "error";
    failWorklogBackfill(tabId, "transcript-empty");
    reportWebviewDiagnostic(
      "error",
      `worklog transcript backfill stopped: 初回応答が 0 件の終端（Host 切り詰め ${pager.backfillTotal} 件, tab=${tabId})`
    );
    return;
  }
  if (page.items.length > 0) pager.receivedTranscriptChunk = true;
  const correct = mayCorrectScroll(tabId);
  const pinned = worklogPinnedNow(t);
  let result;
  try {
    result = correct
      ? withoutScrollAnchoring(() => {
        const before = logsEl.scrollHeight;
        const tpRes = t.prependPastEvents(page.items);
        const afterHeight = logsEl.scrollHeight;
        logsEl.scrollTop = pinned ? afterHeight : logsEl.scrollTop + afterHeight - before;
        return tpRes;
      })
      : t.prependPastEvents(page.items);
  } catch (error) {
    pager.status = "error";
    failWorklogBackfill(tabId, "prepend-failed");
    reportWebviewDiagnostic("error", `worklog transcript prepend failed: ${String(error)} (tab=${tabId})`);
    return;
  }
  if (result.failed > 0) {
    reportWebviewDiagnostic(
      "error",
      `worklog transcript prepend partial failure: ${result.failed}件 ${result.failures.join(" | ")} (tab=${tabId})`
    );
  }
  reduceLocalEventDrops(tabId, result.rendered + result.skipped);
  if (result.rendered + result.skipped + result.duplicates + result.failed !== result.total) {
    reportWebviewDiagnostic(
      "error",
      `worklog transcript prepend accounting mismatch: total=${result.total} rendered=${result.rendered} ` +
        `skipped=${result.skipped} duplicates=${result.duplicates} failed=${result.failed} (tab=${tabId})`
    );
  }
  if (result.connected !== result.expectedConnected) {
    reportWebviewDiagnostic(
      "error",
      `worklog transcript prepend accounting mismatch: connected=${result.connected} ` +
        `expected=${result.expectedConnected} (tab=${tabId})`
    );
  }
  t.realignScrollAnchor("work");
  pager.anchor = resolveContiguousHistoryAnchor(pager.anchor, page.items);
  pager.transcriptRemaining = Math.max(0, page.coverage.remainingOlderCount);
  if (page.hasMore && page.nextCursor !== undefined) {
    const chase = worklogBackfillContinues(tabId, pager, usedCursor, page, page.items.length);
    pager.cursor = page.nextCursor;
    pager.status = "idle";
    showWorklogBackfillProgress(tabId, pager, page.coverage.remainingOlderCount | 0);
    if (Boolean(chase)) { requestHistoryChunk(tabId); return; }
    pager.status = "error";
    failWorklogBackfill(tabId, "stalled");
    return;
  }
  localEventDrops.set(tabId, 0);
  pager.status = "exhausted";
  finishWorklogBackfill(tabId);
  refreshLocalDropViews(tabId);
}

function onWorklogTranscriptError(tabId: string, requestId: string, reason: string): void {
  const pager = acceptHistoryResponse(tabId, requestId);
  if (pager === undefined) return;
  const t = tabs.get(tabId);
  const transient = reason === "invalid-cursor" || reason === "unknown-anchor" || reason === "stale-request";
  if (transient && !pager.retried && pager.anchor !== undefined) {
    pager.retried = true;
    pager.cursor = undefined;
    pager.status = "idle";
    requestHistoryChunk(tabId);
    return;
  }
  pager.status = "error";
  failWorklogBackfill(tabId, reason);
  t?.addHistoryNotice(l10n.t("Could not load earlier history ({0})", reason));
}

function requestHistoryChunk(tabId: string): void {
  const pager = historyPagers.get(tabId);
  if (pager === undefined) return;
  if (pager.status === "inflight" || pager.status === "exhausted") return;
  if (pager.cursor === undefined && pager.anchor === undefined) return;
  if (activeTabId !== tabId) return;
  if (!mayRequestBackfill(tabId)) return;
  const requestId = `hist-${++historyRequestSeq}`;
  pager.requestId = requestId;
  pager.status = "inflight";
  if (pager.timer !== undefined) clearTimeout(pager.timer);
  const timeoutMs =
    pager.phase === "transcript" && pager.cursor === undefined
      ? CONV_FIRST_TRANSCRIPT_TIMEOUT_MS
      : HISTORY_REQUEST_TIMEOUT_MS;
  pager.timer = setTimeout(() => {
    if (pager.requestId !== requestId) return;
    pager.timer = undefined;
    pager.status = "error";
    pager.requestId = undefined;
    failWorklogBackfill(tabId, "timeout");
  }, timeoutMs);
  if (pager.phase === "transcript") {
    vscode.postMessage(
      pager.cursor !== undefined
        ? { type: "worklogTranscriptRequest", tabId, requestId, cursor: pager.cursor }
        : { type: "worklogTranscriptRequest", tabId, requestId, anchor: pager.anchor! }
    );
    return;
  }
  vscode.postMessage(
    pager.cursor !== undefined
      ? { type: "historyChunkRequest", tabId, requestId, cursor: pager.cursor }
      : { type: "historyChunkRequest", tabId, requestId, anchor: pager.anchor! }
  );
}

function initialHistoryAnchor(
  windowed: { events: NormalizedEvent[] }
): { generation: number; seq: number } | undefined {
  const ev = windowed.events[historyAnchorIndex(windowed.events)];
  if (ev === undefined) return undefined;
  return { generation: ev.generation, seq: ev.seq };
}

function resolveContiguousHistoryAnchor(
  currentAnchor: { generation: number; seq: number } | undefined,
  items: readonly NormalizedEvent[]
): { generation: number; seq: number } | undefined {
  if (items.length === 0) return currentAnchor;
  if (currentAnchor !== undefined) {
    const tail = items[items.length - 1];
    if (!followsDirectly(tail, currentAnchor)) {
      return currentAnchor;
    }
  }
  let oldestIndex = items.length - 1;
  for (let i = items.length - 2; i >= 0; i--) {
    const cur = items[i];
    const next = items[i + 1];
    if (followsDirectly(cur, next)) {
      oldestIndex = i;
    } else {
      break;
    }
  }
  const oldest = items[oldestIndex];
  return { generation: oldest.generation, seq: oldest.seq };
}
const INIT_RETRY_MAX = 3;
const INIT_RETRY_DELAY_MS = 1000;
let initReceived = false;
let readyRetries = 0;
let initRetryTimer: ReturnType<typeof setTimeout> | undefined;

function reportWebviewDiagnostic(kind: "error" | "ready-retry" | "first-paint", message: unknown): void {
  const detail = String(message).slice(0, 2000);
  vscode.postMessage({ type: "webviewDiagnostic", kind, message: detail || "unknown" });
}

let readySentAt = 0;

function sendReady(): void {
  readySentAt = performance.now();
  vscode.postMessage({ type: "ready", cursor: null });
  initRetryTimer = setTimeout(() => {
    if (initReceived || readyRetries >= INIT_RETRY_MAX) return;
    readyRetries++;
    reportWebviewDiagnostic(
      "ready-retry",
      `init not received; retry ${readyRetries}; docAge=${Math.round(performance.now())}ms; sinceReady=${Math.round(performance.now() - readySentAt)}ms`
    );
    sendReady();
  }, INIT_RETRY_DELAY_MS);
}

function withHeadOmitted(
  windowed: ReturnType<typeof windowEvents>,
  headOmitted: TabSnapshot["state"]["headOmitted"]
): ReturnType<typeof windowEvents> {
  if (headOmitted === undefined) return windowed;
  return {
    events: windowed.events,
    droppedCount: windowed.droppedCount + headOmitted.count,
  };
}

function addTab(snap: TabSnapshot, scrollCarry?: ScrollCarry): Tab {
  hostDroppedAtInstall.set(snap.tabId, snap.state.workModel?.coverage.droppedEventCount ?? 0);
  if (snap.state.workModel === undefined) lastWorkModels.delete(snap.tabId);
  lastSemanticModels.delete(snap.tabId);
  const t = new Tab(snap.tabId, snap.title);
  t.laisoraPurpose = snap.state.laisoraPurpose === true;
  t.tabBtn.draggable = true;
  t.observeSessionTime(snap.state.semanticModel?.timeBuckets?.firstAt, "session");
  t.observeSessionTime(snap.state.events[0]?.timestamp, "fallback");
  tabs.set(snap.tabId, t);
  todoTab.syncAskTabs();
  t.refreshTodo();
  tabsAddedInDocument.add(snap.tabId);
  t.auth = snap.state.auth;
  t.configModel = snap.state.configModel;
  t.configEffort = snap.state.configEffort;
  t.defaultEffort = snap.state.defaultEffort;
  t.appliedModel = snap.state.appliedModel;
  t.appliedEffort = snap.state.appliedEffort;
  t.recordedModel = snap.state.recordedModel;
  t.cwd = snap.state.cwd;
  if (snap.tabId === activeTabId) refreshEditorReference();
  t.permissionMode = snap.state.permissionMode;
  t.commands = snap.state.commands ?? [];
  t.models = snap.state.models ?? [];
  t.modelOverride = snap.state.modelOverride;
  t.effortOverride = snap.state.effortOverride;
  if (snap.state.handoffSource) t.applyHandoffSource(snap.state.handoffSource);
  const hydration = snap.state.resumeHydration;
  let model: WorkModelPayload | undefined;

  const replaySnapshot = (): {
    windowed: ReturnType<typeof windowEvents>;
    droppedNoticeEl: HTMLElement | undefined;
  } => {
    const windowed = withHeadOmitted(windowEvents(snap.state.events, REPLAY_MAX), snap.state.headOmitted);
    localEventDrops.set(snap.tabId, windowed.droppedCount);
    let droppedNoticeEl: HTMLElement | undefined;
    if (windowed.droppedCount > 0) {
      droppedNoticeEl = t.addBlock("system", omittedEventsNote(windowed.droppedCount));
    }
    if (snap.state.workModel !== undefined) lastWorkModels.set(snap.tabId, snap.state.workModel);
    model = withLocalEventDrop(snap.state.workModel, windowed.droppedCount);
    t.applyWorkModel(model);
    const events = windowed.events;
    t.noteModelObservations(snap.state.events);
    for (const ev of events) t.handleEvent(ev);
    t.applyWorkModel(model);
    t.replaceBackgroundActivity(snap.state.backgroundActivity);
    t.auth = snap.state.auth;
    t.setModelFallback(snap.state.modelFallback);
    t.finalizeReplay(snap.state.turnState !== "idle");
    t.noteRenderedEvents(events);
    t.installHistoryHead();
    return { windowed, droppedNoticeEl };
  };

  const installPagers = (windowed: ReturnType<typeof windowEvents>, droppedNoticeEl: HTMLElement | undefined): void => {
    installHistoryPager(snap.tabId, windowed, droppedNoticeEl, snap.state.resumeSessionId);
    const keptKeys = new Set(windowed.events.map((e) => `${e.generation}:${e.seq}`));
    const hasDroppedConvEvent =
      snap.state.headOmitted?.hasConvEvent === true ||
      snap.state.events.some(
        (e) => !keptKeys.has(`${e.generation}:${e.seq}`) && isConvRenderableEvent(e)
      );
    installConvPager(t, snap.tabId, windowed, hasDroppedConvEvent);
  };

  if (hydration === undefined) {
    resumeCoordinators.delete(snap.tabId);
    const { windowed, droppedNoticeEl } = replaySnapshot();
    installPagers(windowed, droppedNoticeEl);
  } else if (hydration.phase === "loading") {
    const coord = getOrCreateCoordinator(snap.tabId, "loading");
    coord.workPager = "not-installed";
    coord.convPager = "not-installed";
    coord.convTouched = false;
    dropHistoryPager(snap.tabId);
    dropConvPager(snap.tabId);
    t.renderResumePreview(hydration.previewMessages ?? []);
    t.setConvLoadProgress({ phase: "preparing" });
    t.setWorkLoadProgress({ phase: "preparing" });
    localEventDrops.set(snap.tabId, 0);
    if (snap.state.workModel !== undefined) lastWorkModels.set(snap.tabId, snap.state.workModel);
    model = snap.state.workModel;
    t.applyWorkModel(model);
    t.installHistoryHead();
  } else if (hydration.phase === "failed") {
    const coord = getOrCreateCoordinator(snap.tabId, "failed");
    coord.workPager = "failed";
    coord.convPager = "failed";
    dropHistoryPager(snap.tabId);
    dropConvPager(snap.tabId);
    t.renderResumePreview(hydration.previewMessages ?? []);
    replaySnapshot();
    const reason = hydration.failureReason ?? "hydration-failed";
    t.setConvLoadProgress({
      phase: "failed",
      reason,
      onRetry: () => vscode.postMessage({ type: "resumeHydrationRetry", tabId: snap.tabId }),
    });
    t.setWorkLoadProgress({
      phase: "failed",
      reason,
      onRetry: () => vscode.postMessage({ type: "resumeHydrationRetry", tabId: snap.tabId }),
    });
  } else {
    const coord = getOrCreateCoordinator(snap.tabId, "complete");
    const { windowed, droppedNoticeEl } = replaySnapshot();
    installPagers(windowed, droppedNoticeEl);
    if (convPagers.has(snap.tabId)) t.setConvLoadProgress({ phase: "preparing" });
    if (historyPagers.has(snap.tabId)) t.setWorkLoadProgress({ phase: "preparing" });
    if (coord.convPager === "exhausted" || !convPagers.has(snap.tabId)) {
      coord.convPager = "exhausted";
      finishConvChaseProgress(snap.tabId);
    }
    if (coord.workPager === "exhausted" || !historyPagers.has(snap.tabId)) {
      coord.workPager = "exhausted";
      finishWorklogBackfill(snap.tabId);
    }
  }
  if (snap.state.resumeSessionId) t.resumeSessionId = snap.state.resumeSessionId;
  if (hydration === undefined && welcomeApplies(snap.state.welcome, snap.state.events, snap.state.headOmitted?.hasConvEvent === true)) t.showWelcome(snap.state.welcome);
  t.replaceAutoResumeReservation(snap.state.autoResumeAt ?? null);
  t.setRemoteControl(snap.state.remoteControl);
  t.handoffSendLocked = snap.state.handoffSendLocked === true;
  t.transcriptWriteLocked = snap.state.transcriptWriteLocked === true;
  t.syncAskChoiceLock();
  t.setTurnState(snap.state.turnState);
  const savedView = vscode.getState()?.views?.[snap.tabId];
  if (savedView === "work") t.setViewMode("work", false, false);
  t.syncConvAttention();
  t.resetReplayArtifacts();
  if (scrollCarry === undefined) t.resetScrollPosition();
  let restoringWorkView = true;
  const savedWorkView = vscode.getState()?.workViews?.[snap.tabId];
  const overview = new WorkOverview(t.workEl, snap.tabId, {
    has: (toolUseId) => t.hasToolEvidence(toolUseId),
    navigate: (toolUseId) => t.navigateToToolEvidence(toolUseId),
  }, (prev, next) => {
    const after = t.switchWorkViewScroll(prev, next);
    return () => {
      after();
      if (!restoringWorkView) t.persistViewState();
    };
  }, {
    has: (turnId) => t.hasConversationTurn(turnId),
    navigate: (turnId) => t.navigateToConversationTurn(turnId),
  }, t.graphScrollPort(), (moveFocus) => t.syncViewTabs(moveFocus), (action) => t.withViewChange(action), (model) => t.modelDisplayName(model));
  t.setWorkViewMode = (mode) => overview.setMode(mode);
  t.syncWorkVisibility = () => overview.syncVisibility();
  t.setWorkViewVisible = (visible) => overview.setVisible(visible);
  overview.setVisible(t.viewMode === "work");
  overview.setYou(t.summaryYou.element);
  overview.setRecordProbe(() => hasSessionRecord(t));
  overview.mount();
  overview.update(displayWorkModel(snap.tabId, snap.state.workModel));
  lastSemanticModels.set(snap.tabId, { model: snap.state.semanticModel, view: snap.state.semanticView });
  overview.updateSemantic(displaySemanticModel(snap.tabId, snap.state.semanticModel), snap.state.semanticView);
  overviews.set(snap.tabId, overview);
  overview.setActive(t.isActive());
  overview.setSessionSummary(snap.state.sessionSummaryRunning === true, snap.state.sessionSummary);
  if (savedWorkView === "summary" || savedWorkView === "graph" || savedWorkView === "analysis" || savedWorkView === "log") {
    overview.setMode(savedWorkView);
  }
  restoringWorkView = false;
  if (scrollCarry !== undefined) t.applyScrollCarry(scrollCarry, { conv: convPagers.has(snap.tabId), work: historyPagers.has(snap.tabId) });
  if (snap.deferred) {
    const preparing = { phase: "preparing" } as const;
    t.setConvLoadProgress(preparing);
    t.setWorkLoadProgress(preparing);
  }
  return t;
}

function applyTabOrder(order: readonly string[]): void {
  const known = order.filter((tabId) => tabs.has(tabId));
  const ordered = [...known, ...[...tabs.keys()].filter((tabId) => !known.includes(tabId))].map((tabId) => tabs.get(tabId)!);
  if (ordered.every((t, index) => [...tabs.values()][index] === t)) return;
  const anchor = [...tabs.values()][0]?.tabBtn ?? null;
  const parent = anchor?.parentElement;
  if (!parent || !anchor) return;
  let before: ChildNode | null = anchor;
  for (const t of ordered) { parent.insertBefore(t.tabBtn, before); before = t.tabBtn.nextSibling; }
  tabs.clear();
  for (const t of ordered) tabs.set(t.tabId, t);
  persistState();
}

function rebuildTabInPlace(snap: TabSnapshot, preserveScroll: boolean): void {
  const old = tabs.get(snap.tabId);
  if (!old) return;
  const order = [...tabs.keys()];
  const btnNext = old.tabBtn.nextSibling;
  const logNext = old.logEl.nextSibling;
  const scrollCarry = preserveScroll ? old.captureScrollCarry() : undefined;
  const unread = old.unreadCount;
  old.destroy();
  tabs.delete(snap.tabId);
  overviews.delete(snap.tabId);
  const t = addTab(snap, scrollCarry);
  t.carryUnread(unread);
  const entries = order.map((tabId) => [tabId, tabs.get(tabId)!] as const);
  tabs.clear();
  for (const [tabId, tab] of entries) tabs.set(tabId, tab);
  tabbarEl.insertBefore(t.tabBtn, btnNext);
  logsEl.insertBefore(t.logEl, logNext);
  if (activeTabId === snap.tabId) setActiveTab(snap.tabId, false);
  else if (!preserveScroll) persistState();
  drawerSlot.relayout();
}

function discardTab(tabId: string): void {
  const broken = tabs.get(tabId);
  tabs.delete(tabId);
  overviews.delete(tabId);
  localEventDrops.delete(tabId);
  hostDroppedAtInstall.delete(tabId);
  lastWorkModels.delete(tabId);
  lastSemanticModels.delete(tabId);
  resumeCoordinators.delete(tabId);
  dropHistoryPager(tabId);
  dropConvPager(tabId);
  try {
    broken?.destroy();
  } catch (error) {
    reportWebviewDiagnostic("error", `destroy failed: ${String(error)}`);
  }
}

function activateFirstUsableTab(preferred: string): void {
  const candidates = [preferred, ...[...tabs.keys()].filter((id) => id !== preferred)];
  for (const tabId of candidates) {
    if (!tabs.has(tabId)) continue;
    try {
      setActiveTab(tabId, false);
      return;
    } catch (error) {
      reportWebviewDiagnostic("error", `setActiveTab failed: ${String(error)}`);
      discardTab(tabId);
    }
  }
}

function initMessageBus(): void {
  window.addEventListener("message", (e: MessageEvent) => {
    try {
    const raw = e.data;
    if (!isHostToWebview(raw)) {
      console.warn("[drop] invalid host message", (raw as { type?: unknown })?.type);
      return;
    }
    const msg = raw;
    switch (msg.type) {
      case "init": {
        const initAt = performance.now();
        const scrollCarries = new Map([...tabs].map(([tabId, t]) => [tabId, t.captureScrollCarry()]));
        for (const t of tabs.values()) t.destroy();
        tabs.clear();
        overviews.clear();
        for (const tabId of [...historyPagers.keys()]) dropHistoryPager(tabId);
        for (const tabId of [...convPagers.keys()]) dropConvPager(tabId);
        lastWorkModels.clear();
        lastSemanticModels.clear();
        localEventDrops.clear();
        hostDroppedAtInstall.clear();
        initReceived = true;
        if (initRetryTimer) clearTimeout(initRetryTimer);
        const versionMismatch = msg.protocolVersion !== PROTOCOL_VERSION;
        setFileLinkHostPlatform(msg.hostWindows);
        setFileLinkSystemAppExtensions(msg.systemAppExtensions);
        if (msg.askMarks !== undefined) adoptAskMarks(msg.askMarks);
        for (const snap of msg.tabs) {
          try {
            addTab(snap, scrollCarries.get(snap.tabId) ?? savedScrollCarry(snap.tabId));
          } catch (error) {
            reportWebviewDiagnostic("error", `init tab failed: ${String(error)}`);
            discardTab(snap.tabId);
          }
        }
        if (versionMismatch) {
          reportWebviewDiagnostic(
            "error",
            `protocol version mismatch: host=${msg.protocolVersion} webview=${PROTOCOL_VERSION}`
          );
          for (const t of tabs.values()) {
            t.addBlock(
              "error",
              l10n.t(
                "The extension and the view versions do not match (extension {0} / view {1}). Some status may not be shown. Reload the window.",
                msg.protocolVersion,
                PROTOCOL_VERSION
              )
            );
          }
        }
        const first = tabs.keys().next().value ?? null;
        const hostChosen = msg.activeTabId !== undefined && tabs.has(msg.activeTabId) ? msg.activeTabId : null;
        const todoWasShown = todoTab.shown;
        if (hostChosen !== null) {
          todoTab.dropRestore();
          todoShowPending = false;
        }
        const preferred = hostChosen ?? activeTabId ?? todoReturnTabId;
        const chosen = preferred && tabs.has(preferred) ? preferred : first;
        if (chosen) {
          const settled = composerDraftsAfterInit(Object.fromEntries(drafts), activeTabId, chosen, inputEl.value);
          drafts.clear();
          for (const [tabId, text] of Object.entries(settled.drafts)) drafts.set(tabId, text);
          inputEl.value = settled.composer;
          activeTabId = chosen;
          activateFirstUsableTab(chosen);
        }
        activeTabAfterInit = activeTabId;
        reportedComposerDrafts = null;
        reportComposerDrafts();
        if ((todoWasShown || todoShowPending) && hostChosen === null) {
          todoShowPending = false;
          showTodoTab();
        }
        const activeSnap = msg.tabs.find((t) => t.tabId === chosen);
        reportWebviewDiagnostic(
          "first-paint",
          `${Math.round(performance.now() - initAt)}ms; tabs=${msg.tabs.length}; ` +
            `active=${chosen ?? "none"}; events=${activeSnap?.state.events.length ?? 0}; ` +
            `omittedHead=${activeSnap?.state.headOmitted?.count ?? 0}; ` +
            `docAge=${Math.round(performance.now())}ms`
        );
        break;
      }
      case "askMarksChanged":
        receiveAskMarks(msg.marks, msg.origin);
        break;
      case "events": {
        const t = tabs.get(msg.tabId);
        if (msg.events.some((event) => event.kind === "conversation_opened")) applyOrchestrationView(msg.tabId, undefined);
        let unread = false;
        if (t) {
          for (const ev of msg.events) {
            t.handleEvent(ev);
            if (ev.kind === "turn_completed" && !isHistoryEvent(ev) && msg.tabId !== activeTabId) {
              t.noteUnreadReply();
              unread = true;
            }
          }
        }
        if (unread && todoTab.enabled) todoTab.render();
        if (t && msg.events.some((event) => event.kind === "auth_status")) overviews.get(msg.tabId)?.noteRecordChanged();
        if (t) overviews.get(msg.tabId)?.syncVisibility();
        break;
      }
      case "resumeHydrationState": {
        const sendDisposition = "sendDisposition" in msg ? msg.sendDisposition : undefined;
        if (sendDisposition !== undefined) settleSendDisposition(msg.tabId, sendDisposition);
        const coord = resumeCoordinators.get(msg.tabId);
        if (sendDisposition !== undefined && !coord) break;
        if (!coord) {
          console.warn("[drop] resumeHydrationState without coordinator", msg.tabId);
          break;
        }
        if (msg.phase !== undefined) {
          coord.host = msg.phase;
          if (msg.phase === "failed") {
            coord.workPager = "failed";
            coord.convPager = "failed";
            const t = tabs.get(msg.tabId);
            if (t) {
              const reason = msg.reason ?? "hydration-failed";
              t.setConvLoadProgress({
                phase: "failed",
                reason,
                onRetry: () => vscode.postMessage({ type: "resumeHydrationRetry", tabId: msg.tabId }),
              });
              t.setWorkLoadProgress({
                phase: "failed",
                reason,
                onRetry: () => vscode.postMessage({ type: "resumeHydrationRetry", tabId: msg.tabId }),
              });
            }
          } else if (msg.phase === "complete") {
            if (coord.convPager === "exhausted" || !convPagers.has(msg.tabId)) {
              coord.convPager = "exhausted";
              finishConvChaseProgress(msg.tabId);
            }
            if (coord.workPager === "exhausted" || !historyPagers.has(msg.tabId)) {
              coord.workPager = "exhausted";
              finishWorklogBackfill(msg.tabId);
            }
          }
        }
        const previewMessages = "previewMessages" in msg ? msg.previewMessages : undefined;
        if (previewMessages !== undefined && !coord.convTouched) {
          tabs.get(msg.tabId)?.renderResumePreview(previewMessages);
        }
        const displayEvent = "displayEvent" in msg ? msg.displayEvent : undefined;
        if (displayEvent !== undefined) {
          if (!coord.journalEventIds.has(displayEvent.journalEventId)) {
            coord.journalEventIds.add(displayEvent.journalEventId);
            coord.convTouched = true;
            const t = tabs.get(msg.tabId);
            if (t) {
              t.handleEvent(displayEvent.event);
              overviews.get(msg.tabId)?.syncVisibility();
            }
          }
        }
        break;
      }
      case "workModel": {
        lastWorkModels.set(msg.tabId, msg.model);
        const model = displayWorkModel(msg.tabId, msg.model);
        overviews.get(msg.tabId)?.update(model);
        tabs.get(msg.tabId)?.applyWorkModel(model);
        workStageDrawer.refresh(msg.tabId);
        break;
      }
      case "orchestrationView": {
        applyOrchestrationView(msg.tabId, msg.state);
        workStageDrawer.refresh(msg.tabId);
        break;
      }
      case "semanticModel": {
        tabs.get(msg.tabId)?.observeSessionTime(msg.model?.timeBuckets?.firstAt, "session");
        lastSemanticModels.set(msg.tabId, { model: msg.model, view: true });
        overviews.get(msg.tabId)?.updateSemantic(displaySemanticModel(msg.tabId, msg.model), true);
        break;
      }
      case "userSettings": {
        applyAccent(msg.appearance);
        setDisplayName(msg.displayName ?? "");
        applyUserSettings(msg);
        applyWelcomeState(msg.welcome);
        refreshComposer();
        workStageDrawer.configure(msg.workStage === true, msg.workStageCast);
        break;
      }
      case "tabNotice": {
        tabs.get(msg.tabId)?.addBlock("system", msg.text);
        break;
      }
      case "elicitationOpenFailed": {
        tabs.get(msg.tabId)?.reopenElicitation(msg.requestId);
        break;
      }
      case "sessionNameSuggestion": {
        tabs.get(msg.tabId)?.receiveSessionNameSuggestion(msg);
        break;
      }
      case "sessionSummary": {
        overviews.get(msg.tabId)?.setSessionSummary(msg.running, msg.summary, msg.saveFailed === true, msg.failure);
        break;
      }
      case "conversationHistoryResult": {
        onConversationHistoryResult(msg.tabId, msg.requestId, msg.page);
        break;
      }
      case "conversationHistoryError": {
        onConversationHistoryError(msg.tabId, msg.requestId, msg.reason);
        break;
      }
      case "conversationMessageTextResult":
      case "conversationMessageTextError": {
        tabs.get(msg.tabId)?.onConversationMessageText(msg);
        break;
      }
      case "sessionImageResult": {
        handleSessionImageResult(msg.tabId, msg.requestId, msg.mediaType, msg.data);
        break;
      }
      case "sessionImageError": {
        handleSessionImageError(msg.requestId);
        break;
      }
      case "historyChunkResult": {
        const convPager = convPagers.get(msg.tabId);
        if (convPager !== undefined && convPager.requestId === msg.requestId) {
          if (convPager.timer !== undefined) clearTimeout(convPager.timer);
          convPager.timer = undefined;
          convPager.requestId = undefined;
          onConvEventChunkResult(msg.tabId, msg.page);
          break;
        }
        onHistoryChunkResult(msg.tabId, msg.requestId, msg.page);
        break;
      }
      case "historyChunkError": {
        const convPager = convPagers.get(msg.tabId);
        if (convPager !== undefined && convPager.requestId === msg.requestId) {
          if (convPager.timer !== undefined) clearTimeout(convPager.timer);
          convPager.timer = undefined;
          convPager.requestId = undefined;
          onConvEventChunkError(msg.tabId, msg.reason);
          break;
        }
        onHistoryChunkError(msg.tabId, msg.requestId, msg.reason);
        break;
      }
      case "worklogTranscriptResult": {
        onWorklogTranscriptResult(msg.tabId, msg.requestId, msg.page);
        break;
      }
      case "worklogTranscriptError": {
        onWorklogTranscriptError(msg.tabId, msg.requestId, msg.reason);
        break;
      }
      case "agentInspectorResult": {
        overviews.get(msg.tabId)?.handleInspectorResult(msg);
        break;
      }
      case "agentInspectorError": {
        overviews.get(msg.tabId)?.handleInspectorError(msg);
        break;
      }
      case "tabCreated": {
        if (tabs.has(msg.tab.tabId)) {
          rebuildTabInPlace(msg.tab, false);
          if (msg.activate && activeTabId === activeTabAfterInit) setActiveTab(msg.tab.tabId, false);
        } else if (msg.replacement && todoTab.shown) {
          addTab(msg.tab);
          todoReturnTabId = msg.tab.tabId;
          persistState();
        } else {
          addTab(msg.tab);
          if (msg.activate) setActiveTab(msg.tab.tabId, false);
        }
        break;
      }
      case "tabOrder": {
        applyTabOrder(msg.order);
        break;
      }
      case "activateTab": {
        if (tabs.has(msg.tabId)) setActiveTab(msg.tabId, false);
        break;
      }
      case "pasteText": {
        if (document.activeElement === inputEl) {
          document.execCommand("insertText", false, msg.text);
        }
        break;
      }
      case "tabRenamed": {
        tabs.get(msg.tabId)?.rename(msg.title);
        break;
      }
      case "handoffStatus": {
        tabs.get(msg.tabId)?.showHandoffStatus(msg);
        break;
      }
      case "handoffSendLock": {
        const t = tabs.get(msg.tabId);
        if (t) {
          t.handoffSendLocked = msg.locked;
          t.syncAskChoiceLock();
          if (activeTabId === msg.tabId) refreshChrome();
        }
        break;
      }
      case "transcriptWriteLock": {
        const t = tabs.get(msg.tabId);
        if (t) {
          t.transcriptWriteLocked = msg.locked;
          t.syncAskChoiceLock();
          if (activeTabId === msg.tabId) refreshChrome();
        }
        break;
      }
      case "handoffDetail": {
        tabs.get(msg.tabId)?.showHandoffDetail(msg);
        break;
      }
      case "modeChanged": {
        const t = tabs.get(msg.tabId);
        if (t) {
          t.permissionMode = msg.mode;
          if (activeTabId === msg.tabId) renderMode(t);
        }
        break;
      }
      case "commands": {
        const t = tabs.get(msg.tabId);
        if (t) t.commands = msg.commands;
        break;
      }
      case "remoteControlState":
        tabs.get(msg.tabId)?.setRemoteControl(msg.state);
        break;
      case "models": {
        const t = tabs.get(msg.tabId);
        if (t) {
          t.setModels(msg.models);
          refreshLocalDropViews(msg.tabId);
          if (activeTabId === msg.tabId) {
            renderAuth(t);
            if (!authPickerEl.classList.contains("hidden")) {
              renderAuthPicker();
              syncMenuCursor(authPickerEl, "ap-item-");
            }
          }
        }
        break;
      }
      case "modelChanged": {
        const t = tabs.get(msg.tabId);
        if (t) {
          if (msg.notice) t.addBlock("system", msg.notice);
          t.modelOverride = msg.model;
          if (msg.applied) t.chooseModel(msg.model ?? t.models.find(row => row.id === "default")?.resolvedModel);
          if (t.auth) t.auth = { ...t.auth, effort: undefined };
          if (activeTabId === msg.tabId) {
            renderAuth(t);
            if (!authPickerEl.classList.contains("hidden")) {
              renderAuthPicker();
              syncMenuCursor(authPickerEl, "ap-item-");
            }
          }
        }
        break;
      }
      case "configuredEffortChanged": {
        const t = tabs.get(msg.tabId);
        if (t) {
          t.configEffort = msg.effort ?? undefined;
          t.defaultEffort = msg.defaultEffort ?? undefined;
          t.appliedModel = msg.appliedModel ?? undefined;
          t.observeAppliedModel(msg.appliedModel);
          t.appliedEffort = msg.appliedEffort;
          if (msg.model !== undefined) t.configModel = msg.model ?? undefined;
          if (activeTabId === msg.tabId) {
            renderAuth(t);
            if (!authPickerEl.classList.contains("hidden")) {
              renderAuthPicker();
              syncMenuCursor(authPickerEl, "ap-item-");
            }
          }
        }
        break;
      }
      case "effortChanged": {
        const t = tabs.get(msg.tabId);
        if (t) {
          if (msg.notice) t.addBlock("system", msg.notice);
          t.effortOverride = msg.effort;
          if (t.auth) t.auth = { ...t.auth, effort: undefined };
          if (activeTabId === msg.tabId) {
            renderAuth(t);
            if (!authPickerEl.classList.contains("hidden")) {
              renderAuthPicker();
              syncMenuCursor(authPickerEl, "ap-item-");
            }
          }
        }
        break;
      }
      case "files": {
        handleFilesResponse(msg.reqId, msg.rows);
        break;
      }
      case "pickedFiles": {
        onPickedFiles(msg.reqId, msg.paths);
        break;
      }
      case "copyFilePathResult": {
        handleCopyFilePathResult(msg.reqId, msg.ok);
        break;
      }
      case "attachments": {
        setAttachments(msg.tabId, msg.items);
        break;
      }
      case "attachmentAdded": {
        appendAttachment(msg.tabId, msg.item);
        break;
      }
      case "attachmentRemoved": {
        dropAttachment(msg.tabId, msg.attachmentId);
        break;
      }
      case "sessions": {
        applySessionChunk(msg.requestId, msg.sessions, msg.complete, msg.degraded, msg.source, msg.nextCursor, msg.append, msg.showHidden);
        break;
      }
      case "sessionRenamed": {
        applySessionRenamed(msg.sessionId, msg.title, msg.requestId);
        break;
      }
      case "sessionHiddenChanged": {
        applySessionHiddenChanged(msg.sessionId, msg.hidden);
        break;
      }
      case "sessionListChanged": {
        reloadHistList();
        break;
      }
      case "sessionListActionFailed": {
        applySessionListActionFailed(msg.reason, msg.sessionId, msg.action, msg.requestId);
        break;
      }
      case "accountUsage": {
        if (msg.replyTo !== accountUsageRequestId) break;
        accountUsageRequestId = null;
        accountUsage = { seq: msg.seq, fetchedAtMs: msg.fetchedAtMs, state: msg.state, rows: msg.rows };
        settleAccountUsageRequest();
        if (!usagePanelEl.classList.contains("hidden")) renderUsagePanel();
        break;
      }
      case "editorContext": {
        editorContext = { path: msg.path, startLine: msg.startLine, endLine: msg.endLine };
        renderCtxChip();
        break;
      }
      case "todoSnapshot": {
        const wasShown = todoTab.shown;
        const wasEnabled = todoTab.enabled;
        const { restoreShown } = todoTab.apply(msg);
        setTodoAvailable(todoTab.enabled);
        if (wasEnabled !== todoTab.enabled) postDrawerKeyFocus();
        if (todoTab.enabled) {
          if (!todoTab.tabBtn.isConnected) tabbarEl.prepend(todoTab.tabBtn);
          if (!todoTab.pane.isConnected) logsEl.prepend(todoTab.pane);
          if (restoreShown && !todoTab.shown) showTodoTab();
        } else if (wasShown) {
          const back = todoReturnTabId && tabs.has(todoReturnTabId) ? todoReturnTabId : tabs.keys().next().value;
          if (back) setActiveTab(back, false);
          else persistState();
        }
        break;
      }
      case "todoEditResult":
      case "todoDetail":
      case "todoWork":
      case "todoImage":
        todoApp.receive(msg);
        break;
      case "todoLog":
        todoTab.receive(msg);
        break;
      case "todoAskSource":
        todoTab.receiveAskSource(msg);
        break;
      case "todoChanges":
        receiveTodoChanges(msg);
        break;
      case "todoToggleDrawer":
        todoDrawer.toggle();
        break;
      case "tabCleared": {
        if (msg.replaced) dropApprovalDrafts(msg.tab.tabId);
        rebuildTabInPlace(msg.tab, false);
        break;
      }
      case "tabRestored": {
        rebuildTabInPlace(msg.tab, true);
        break;
      }
      case "tabClosed": {
        const t = tabs.get(msg.tabId);
        if (t) {
          t.destroy();
          tabs.delete(msg.tabId);
          overviews.delete(msg.tabId);
          localEventDrops.delete(msg.tabId);
          hostDroppedAtInstall.delete(msg.tabId);
          lastWorkModels.delete(msg.tabId);
          lastSemanticModels.delete(msg.tabId);
          resumeCoordinators.delete(msg.tabId);
          dropHistoryPager(msg.tabId);
          dropConvPager(msg.tabId);
          drafts.delete(msg.tabId);
          attachmentsByTab.delete(msg.tabId);
          forgottenTabIds.add(msg.tabId);
          if (activeTabId === msg.tabId) activeTabId = null;
          if (todoReturnTabId === msg.tabId) todoReturnTabId = null;
          todoTab.syncAskTabs();
          persistState();
          const next = [...tabs.keys()][0] ?? null;
          if (!activeTabId && next && !todoTab.shown) setActiveTab(next, false);
          else if (!activeTabId) {
            workStageDrawer.setActiveTab(null);
            drawerSlot.relayout();
            refreshChrome();
          }
        }
        break;
      }
    }
    } catch (error) {
      reportWebviewDiagnostic("error", `message handler failed: ${String(error)}`);
    }
  });
}

const attachmentsByTab = new Map<string, PendingAttachmentInfo[]>();

function setAttachments(tabId: string, items: PendingAttachmentInfo[]): void {
  if (items.length === 0) attachmentsByTab.delete(tabId);
  else attachmentsByTab.set(tabId, items);
  if (activeTabId === tabId) renderAttachments();
}

function attachmentsOf(tabId: string | null): PendingAttachmentInfo[] {
  return tabId ? attachmentsByTab.get(tabId) ?? [] : [];
}

function appendAttachment(tabId: string, item: PendingAttachmentInfo): void {
  const pending = attachmentsByTab.get(tabId) ?? [];
  if (pending.some((im) => im.id === item.id)) return;
  pending.push(item);
  attachmentsByTab.set(tabId, pending);
  reportComposerDrafts();
  if (activeTabId !== tabId) return;
  reflowComposer((settle) => {
    attachmentsEl.appendChild(attachmentElement(tabId, item, pending.length, settle));
  });
}

function dropAttachment(tabId: string, attachmentId: string): void {
  const pending = attachmentsByTab.get(tabId);
  const at = pending?.findIndex((im) => im.id === attachmentId) ?? -1;
  if (pending === undefined || at < 0) return;
  pending.splice(at, 1);
  if (pending.length === 0) attachmentsByTab.delete(tabId);
  reportComposerDrafts();
  if (activeTabId !== tabId) return;
  reflowComposer(() => {
    attachmentsEl.children[at]?.remove();
    Array.from(attachmentsEl.querySelectorAll<HTMLImageElement>(".attachment img")).forEach((img, idx) => {
      img.alt = l10n.t("Attachment {0}", idx + 1);
    });
  });
}

function attachmentElement(tabId: string, im: PendingAttachmentInfo, position: number, settle: () => void): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "attachment";
  const img = document.createElement("img");
  const settleAfterLayout = (): void => { setTimeout(settle, 0); };
  img.onload = settleAfterLayout;
  img.onerror = settleAfterLayout;
  img.src = `data:${im.mediaType};base64,${im.data}`;
  img.alt = l10n.t("Attachment {0}", position);
  const rm = document.createElement("button");
  rm.className = "attachment-remove";
  rm.textContent = CLOSE_GLYPH;
  rm.title = l10n.t("Remove attachment");
  rm.onclick = () => {
    vscode.postMessage({ type: "removeAttachment", tabId, attachmentId: im.id });
  };
  wrap.append(img, rm);
  return wrap;
}

function renderAttachments(): void {
  reportComposerDrafts();
  reflowComposer((settle) => {
    attachmentsEl.textContent = "";
    const tabId = activeTabId;
    if (!tabId) return;
    attachmentsOf(tabId).forEach((im, idx) => attachmentsEl.appendChild(attachmentElement(tabId, im, idx + 1, settle)));
  });
}

function addImageFile(file: File, mediaType: string, totals: PendingImageTotals): ImageAttachRejection | undefined {
  const tabId = activeTabId;
  if (!tabId) return undefined;
  const base64Length = base64LengthOfBytes(file.size);
  const rejection = imageSizeRejection({ mediaType, base64Length }, totals);
  if (rejection !== undefined) return rejection;
  totals.count++;
  totals.base64Total += base64Length;
  void readImageAsBase64(file).then((data) => vscode.postMessage({
    type: "attachImage",
    tabId,
    mediaType: mediaType as ImageAttachment["mediaType"],
    data,
  }));
  return undefined;
}

let pickFilesSeq = 0;
let latestPickFilesReqId = -1;

function openFilePicker(): void {
  if (!activeTabId) return;
  const reqId = ++pickFilesSeq;
  latestPickFilesReqId = reqId;
  vscode.postMessage({ type: "pickFiles", reqId, tabId: activeTabId });
}

function onPickedFiles(reqId: number, paths: string[]): void {
  if (reqId !== latestPickFilesReqId) return;
  insertFilePaths(paths);
}

function initComposer(): void {
  actionBtn.onclick = () => {
    const t = activeTab();
    if (!t) return;
    if (t.turnState === "idle") send();
    else if (activeTabId) {
      t.setTurnState("interrupting");
      vscode.postMessage({ type: "interrupt", tabId: activeTabId });
    }
  };
  inputEl.addEventListener("keydown", (e) => {
    if (isComposingKey(e)) return;
    if (isComposerSendKey(e)) {
      e.preventDefault();
      send();
    }
  });

  inputEl.addEventListener("focus", () => vscode.postMessage({ type: "composerFocus", focused: true }));
  inputEl.addEventListener("blur", () => vscode.postMessage({ type: "composerFocus", focused: false }));

  inputEl.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const rejections = new Set<ImageAttachRejection>();
    const tabId = activeTabId;
    const totals = pendingImageTotals(attachmentsOf(tabId));
    for (const item of Array.from(items)) {
      if (!ALLOWED_IMAGE_MEDIA_TYPES.includes(item.type as ImageAttachment["mediaType"])) continue;
      const file = item.getAsFile();
      if (!file) continue;
      e.preventDefault();
      const rejection = addImageFile(file, item.type, totals);
      if (rejection !== undefined) rejections.add(rejection);
    }
    if (tabId) for (const rejection of rejections) tabs.get(tabId)?.addBlock("system", imageAttachRejectionText(rejection));
  });

  convPrevBtn.onclick = () => {
    activeTab()?.scrollToPreviousUserBlock();
  };
  convNextBtn.onclick = () => {
    activeTab()?.scrollToLatest();
    if (activeTabId) syncWorklogBackfillScroll(activeTabId);
  };

  attachBtn.onclick = () => openFilePicker();

  inputEl.addEventListener("input", () => {
    autosizeComposer();
    persistState();
  });
  newTabBtn.onclick = () => vscode.postMessage({ type: "newTab" });
  handoffBtn.onclick = () => {
    if (activeTabId) vscode.postMessage({ type: "startHandoff", tabId: activeTabId });
  };
  exportBtn.onclick = () => {
    if (activeTabId) vscode.postMessage({ type: "exportTab", tabId: activeTabId });
  };
}

function cycleTab(direction: 1 | -1): void {
  const ids = tabKeys();
  if (ids.length < 2) return;
  const current = todoTab.shown ? TODO_TAB_KEY : activeTabId;
  const idx = current ? ids.indexOf(current) : -1;
  const next =
    idx === -1
      ? direction === 1
        ? ids[0]
        : ids[ids.length - 1]
      : ids[(idx + direction + ids.length) % ids.length];
  activateTabKey(next);
}

function initGlobalShortcuts(): void {
  document.addEventListener("keydown", (e) => {
    if (isFindBarOpen()) {
      if (e.key === "F3") {
        e.preventDefault();
        e.stopPropagation();
        abandonAwaitedScrollAnchor();
        findNext(e.shiftKey ? -1 : 1);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeFindBar();
        return;
      }
    }
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key === "f" && !e.shiftKey) {
      if (!activeTabId) return;
      e.preventDefault();
      e.stopPropagation();
      abandonAwaitedScrollAnchor();
      openFindBar();
    } else if (key === "w" && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      if (activeTabId) {
        vscode.postMessage({ type: "closeTab", tabId: activeTabId });
      }
    } else if (key === "t" && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      vscode.postMessage({ type: "newTab" });
    } else if (key === "tab") {
      e.preventDefault();
      e.stopPropagation();
      cycleTab(e.shiftKey ? -1 : 1);
    }
  });
}

function initTabDrag(): void {
  let dragging: string | null = null;
  const clearMarks = () => {
    for (const t of tabs.values()) t.tabBtn.classList.remove("drop-before", "drop-after", "dragging");
  };
  const dropSlot = (x: number): { target: Tab; after: boolean } | null => {
    const list = [...tabs.values()];
    for (const t of list) {
      const rect = t.tabBtn.getBoundingClientRect();
      if (x < rect.left + rect.width / 2) return { target: t, after: false };
    }
    const last = list.at(-1);
    return last ? { target: last, after: true } : null;
  };
  tabbarEl.addEventListener("dragstart", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>(".tab");
    const t = [...tabs.values()].find((entry) => entry.tabBtn === btn);
    if (!t) return;
    dragging = t.tabId;
    e.dataTransfer?.setData(TAB_DRAG_MIME, t.tabId);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    t.tabBtn.classList.add("dragging");
  });
  tabbarEl.addEventListener("dragover", (e) => {
    if (dragging === null) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    const slot = dropSlot(e.clientX);
    for (const t of tabs.values()) t.tabBtn.classList.remove("drop-before", "drop-after");
    slot?.target.tabBtn.classList.add(slot.after ? "drop-after" : "drop-before");
  });
  tabbarEl.addEventListener("drop", (e) => {
    if (dragging === null) return;
    e.preventDefault();
    const slot = dropSlot(e.clientX);
    const moved = tabs.get(dragging);
    dragging = null;
    clearMarks();
    if (!slot || !moved || slot.target === moved) return;
    const order = [...tabs.values()].filter((t) => t !== moved);
    order.splice(order.indexOf(slot.target) + (slot.after ? 1 : 0), 0, moved);
    if (slot.after) slot.target.tabBtn.after(moved.tabBtn);
    else slot.target.tabBtn.before(moved.tabBtn);
    const entries = order.map((t) => [t.tabId, t] as const);
    tabs.clear();
    for (const [id, t] of entries) tabs.set(id, t);
    vscode.postMessage({ type: "reorderTabs", order: order.map((t) => t.tabId) });
    persistState();
  });
  tabbarEl.addEventListener("dragend", () => {
    dragging = null;
    clearMarks();
  });
}

function initTabbarKeys(): void {
  tabbarEl.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const ids = tabKeys();
    const current = todoTab.shown ? TODO_TAB_KEY : activeTabId;
    if (!current || ids.length < 2) return;
    const idx = ids.indexOf(current);
    const next = ids[(idx + (e.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length];
    activateTabKey(next);
    tabButtonOf(next)?.focus();
    e.preventDefault();
  });
}

function revealActiveTabButton(): void {
  const btn = todoTab.shown ? todoTab.tabBtn : activeTab()?.tabBtn;
  if (!btn?.isConnected) return;
  const bar = tabbarEl.getBoundingClientRect();
  const box = btn.getBoundingClientRect();
  if (box.left < bar.left) tabbarEl.scrollLeft -= bar.left - box.left;
  else if (box.right > bar.right) tabbarEl.scrollLeft += Math.min(box.right - bar.right, box.left - bar.left);
}

const tabListBtn = document.createElement("button");
let tabListMenu: TodoMenuHandle | null = null;
let tabOverflowPending = false;

const TAB_STATE_CLASSES = ["running", "needs-approval"] as const;

function tabListRow(t: Tab): HTMLElement {
  const row = document.createElement("span");
  row.className = "tab-list-row";
  const state = document.createElement("span");
  state.className = "tab-state";
  for (const name of TAB_STATE_CLASSES) state.classList.toggle(name, t.tabBtn.classList.contains(name));
  const dot = document.createElement("span");
  dot.className = "tab-dot";
  state.append(dot);
  row.append(state, historyTitleCell(t.title, todoTabHistoryLink(t.tabId)).cell);
  if (t.unreadCount > 0) {
    const unread = document.createElement("span");
    unread.className = "tab-unread";
    unread.textContent = String(t.unreadCount);
    row.append(unread);
  }
  return row;
}

function tabListEntries(): TodoMenuEntry[] {
  const conversations = [...tabs.values()].map((t): TodoMenuEntry => ({
    label: t.title,
    checked: t.tabId === activeTabId && !todoTab.shown,
    render: () => tabListRow(t),
    run: () => setActiveTab(t.tabId),
    dismiss: { label: l10n.t("Close {0}", t.title), run: () => vscode.postMessage({ type: "closeTab", tabId: t.tabId }) },
  }));
  if (!todoTab.enabled) return conversations;
  return [...conversations, { label: TODO_TAB_LABEL, checked: todoTab.shown, separator: true, run: () => showTodoTab() }];
}

function syncTabOverflow(): void {
  const shown = tabListBtn.hidden ? 0 : tabListBtn.getBoundingClientRect().width;
  const listOpen = tabListBtn.getAttribute("aria-expanded") === "true";
  const hide = !listOpen && tabbarEl.scrollWidth <= tabbarEl.clientWidth + shown;
  if (hide && document.activeElement === tabListBtn) (todoTab.shown ? todoTab.tabBtn : activeTab()?.tabBtn)?.focus();
  tabListBtn.hidden = hide;
  tabListMenu?.update(tabListEntries());
}

function scheduleTabOverflow(): void {
  if (tabOverflowPending) return;
  tabOverflowPending = true;
  setTimeout(() => {
    tabOverflowPending = false;
    syncTabOverflow();
  }, 0);
}

function initTabbarOverflow(): void {
  const label = l10n.t("All conversation tabs");
  tabListBtn.id = "tablistbtn";
  tabListBtn.type = "button";
  tabListBtn.hidden = true;
  tabListBtn.title = label;
  tabListBtn.setAttribute("aria-label", label);
  tabListBtn.setAttribute("aria-haspopup", "menu");
  tabListBtn.setAttribute("aria-expanded", "false");
  const icon = document.createElement("span");
  icon.className = "l-icon l-icon-chevron-down";
  icon.setAttribute("aria-hidden", "true");
  tabListBtn.append(icon);
  tabListBtn.addEventListener("click", () => {
    tabListMenu = openTodoMenu(tabListBtn, tabListEntries(), label, { className: "tab-list-menu", onClose: scheduleTabOverflow });
  });
  tabbarEl.after(tabListBtn);
  tabbarEl.addEventListener("wheel", (e) => {
    if (e.ctrlKey || e.deltaY === 0 || e.deltaX !== 0 || tabbarEl.scrollWidth <= tabbarEl.clientWidth) return;
    tabbarEl.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
  new MutationObserver(scheduleTabOverflow).observe(tabbarEl, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "hidden"] });
  new ResizeObserver(() => {
    revealActiveTabButton();
    scheduleTabOverflow();
  }).observe(tabbarEl);
}

let editorContext: EditorReference | null = null;

function ctxLocation(ctx: EditorReference): string {
  const path = composerReferenceText(ctx.path);
  return ctx.startLine === ctx.endLine ? `${path}:${ctx.startLine}` : `${path}:${ctx.startLine}-${ctx.endLine}`;
}

function ctxLabel(ctx: EditorReference): string {
  return `📄 ${ctxLocation(ctx)}`;
}

function renderCtxChip(): void {
  reflowComposer(() => {
    ctxChipEl.textContent = "";
    if (!editorContext) {
      ctxChipEl.classList.add("hidden");
      return;
    }
    const label = document.createElement("span");
    label.textContent = ctxLabel(editorContext);
    label.title = ctxLabel(editorContext);
    const rm = document.createElement("button");
    rm.className = "ctx-chip-remove";
    rm.textContent = CLOSE_GLYPH;
    rm.title = l10n.t("Remove reference");
    rm.setAttribute("aria-label", l10n.t("Remove reference"));
    rm.onclick = () => {
      editorContext = null;
      renderCtxChip();
    };
    ctxChipEl.append(label, rm);
    ctxChipEl.classList.remove("hidden");
  });
}

export function refreshEditorReference(): void {
  if (editorContext) renderCtxChip();
}

const UNSUPPORTED_TERMINAL_HINT = new Map<string, string>([
  ["/config", l10n.t("Edit ~/.claude/settings.json directly (model and effort can be changed from the chips).")],
]);
const UNSUPPORTED_TERMINAL_COMMANDS = new Map<string, string>(
  ["/context", "/insights", "/recap", "/agents", "/mcp", "/config"].map((cmd) => [
    cmd,
    l10n.t(
      "{0} assumes a terminal UI and does not work in LAISORA. {1}",
      cmd,
      UNSUPPORTED_TERMINAL_HINT.get(cmd) ?? l10n.t("Run it in the Claude Code terminal.")
    ),
  ])
);

function send(): void {
  const running = activeTab()?.turnState !== "idle";
  if (activeTab()?.turnState === "interrupting") {
    activeTab()?.addBlock("system warn", l10n.t("Cannot send while interrupting."));
    return;
  }
  const text = inputEl.value.trim();
  if (text === "/clear") {
    const ct = activeTab();
    if (ct && ct.turnState !== "idle") {
      ct.addBlock("system warn", clearDuringTurnText());
      return;
    }
    clearComposerInput();
    persistState();
    if (activeTabId) vscode.postMessage({ type: "clearTab", tabId: activeTabId });
    return;
  }
  const remoteControlCommand = parseRemoteControlCommand(text);
  if (remoteControlCommand !== undefined) {
    const t = activeTab();
    if (!t || !activeTabId) return;
    if (remoteControlCommand === "usage") {
      t.addBlock("system warn", l10n.t("Usage: /{0} (turns Remote Control on or off for this conversation)", REMOTE_CONTROL_COMMAND));
      return;
    }
    clearComposerInput();
    persistState();
    vscode.postMessage({ type: "setRemoteControl", tabId: activeTabId });
    return;
  }
  if (text === "/export") {
    clearComposerInput();
    persistState();
    if (activeTabId) vscode.postMessage({ type: "exportTab", tabId: activeTabId });
    return;
  }
  if (text === "/model") {
    clearComposerInput();
    persistState();
    const t = activeTab();
    if (t && t.models.length === 0) {
      t.addBlock("system", modelsLoadingText());
    } else {
      queueMicrotask(() => openAuthPicker(inputEl));
    }
    return;
  }
  if (text === "/color" || text === "/theme") {
    clearComposerInput();
    persistState();
    vscode.postMessage({ type: "openThemePicker" });
    return;
  }
  if (text === "/resume" || text === "/history") {
    clearComposerInput();
    persistState();
    queueMicrotask(openHistPanel);
    return;
  }
  if (text === "/effort" || text.startsWith("/effort ")) {
    clearComposerInput();
    persistState();
    const arg = text.slice("/effort".length).trim();
    const t = activeTab();
    if (!arg) {
      queueMicrotask(() => openAuthPicker(inputEl, "effort"));
    } else if (arg === "default") {
      if (activeTabId) vscode.postMessage({ type: "setEffort", tabId: activeTabId, effort: null });
    } else if (isOrchestrationEffort(arg)) {
      if (activeTabId) vscode.postMessage({ type: "setEffort", tabId: activeTabId, effort: arg });
    } else {
      t?.addBlock("system warn", l10n.t("Usage: /effort <{0}|default>", CLAUDE_EFFORTS.join("|")));
    }
    return;
  }
  if (text === "/usage" || text.startsWith("/usage ")) {
    clearComposerInput();
    persistState();
    queueMicrotask(openUsagePanel);
    return;
  }
  const rename = /^\/rename(?:\s+([\s\S]*))?$/.exec(text);
  if (rename !== null) {
    const t = activeTab();
    if (!t) return;
    clearComposerInput();
    persistState();
    const title = (rename[1] ?? "").split("\n")[0].trim();
    if (!title) {
      t.addBlock("system warn", renameUsageText());
    } else if (title.length > RENAME_TITLE_MAX) {
      t.addBlock("system warn", l10n.t("The name is too long (maximum {0} characters).", RENAME_TITLE_MAX));
    } else if (activeTabId) {
      vscode.postMessage({ type: "renameTab", tabId: activeTabId, title });
    }
    return;
  }
  const unsupportedTerminalCommand = UNSUPPORTED_TERMINAL_COMMANDS.get(text.split(/\s+/)[0]);
  if (unsupportedTerminalCommand !== undefined) {
    const t = activeTab();
    if (!t) return;
    clearComposerInput();
    persistState();
    t.addBlock("system warn", unsupportedTerminalCommand);
    return;
  }
  if ((!text && attachmentsOf(activeTabId).length === 0) || !activeTabId) return;
  clearComposerInput();
  persistState();
  const t = activeTab();
  t?.clearCancelledHandoffNotice();
  let runningNote: HTMLElement | undefined;
  if (t && !running) {
    t.pendingSend = true;
    t.setTurnState("running");
  } else if (t && running) {
    runningNote = t.addBlock("system", l10n.t("Added to the running turn"));
  }
  const shown = attachmentsOf(activeTabId);
  const images = shown.length > 0 ? shown.map((im) => ({ mediaType: im.mediaType, data: im.data })) : undefined;
  const finalText = editorContext ? `${l10n.t("Reference: {0}", ctxLocation(editorContext))}\n${text}` : text;
  const context = editorContext;
  editorContext = null;
  renderCtxChip();
  const coord = resumeCoordinators.get(activeTabId);
  const clientToken = crypto.randomUUID();
  const bubble = t?.renderOptimisticUserBubble(finalText, clientToken, images);
  if (bubble && coord && coord.host === "loading") coord.convTouched = true;
  unconfirmedSends.set(clientToken, { tabId: activeTabId, text, finalText, context, runningNote });
  vscode.postMessage({ type: "send", tabId: activeTabId, text: finalText, clientToken });
}

function settleSendDisposition(tabId: string, disp: SendDisposition): void {
  const t = tabs.get(tabId);
  if (disp.disposition === "rejected") t?.settleRejectedSend();
  if (disp.disposition === "rejected" || disp.disposition === "accepted-nonhuman") {
    t?.removeOptimisticBubble(disp.clientToken);
  } else {
    t?.markOptimisticBubbleAccepted(disp.clientToken);
  }
  const sent = unconfirmedSends.get(disp.clientToken);
  unconfirmedSends.delete(disp.clientToken);
  if (disp.disposition !== "rejected" || sent === undefined || !tabs.has(sent.tabId)) return;
  sent.runningNote?.remove();
  const onSentTab = sent.context !== null && activeTabId === sent.tabId;
  const chipRestored = onSentTab && editorContext === null;
  if (chipRestored) {
    editorContext = sent.context;
    renderCtxChip();
  }
  const chipCarriesReference = chipRestored || onSentTab && sameEditorReference(editorContext, sent.context);
  const text = chipCarriesReference ? sent.text : sent.finalText;
  if (text === "") return;
  const current = activeTabId === sent.tabId ? inputEl.value : drafts.get(sent.tabId) ?? "";
  const restored = current.trim() === "" ? text : `${text}\n${current}`;
  drafts.set(sent.tabId, restored);
  if (activeTabId === sent.tabId) {
    inputEl.value = restored;
    autosizeComposer();
  }
  persistState();
}

function initTicker(): void {
  setInterval(() => {
    const nowMs = Date.now();
    activeTab()?.tickStrip();
    activeTab()?.planPanel.tick(nowMs);
    workStageDrawer.refresh(activeTabId);
    if (activeTabId) {
      overviews.get(activeTabId)?.tick(nowMs);
    }
  }, 1000);
}

window.addEventListener("error", (event) => {
  reportWebviewDiagnostic("error", event.error ?? event.message);
});
window.addEventListener("unhandledrejection", (event) => {
  reportWebviewDiagnostic("error", event.reason);
});
for (const [name, step] of [
  ["initLogsScroll", initLogsScroll],
  ["initUsagePanel", initUsagePanel],
  ["initMessageBus", initMessageBus],
  ["initComposer", initComposer],
  ["initMenu", initMenu],
  ["initGlobalShortcuts", initGlobalShortcuts],
  ["initFindBar", initFindBar],
  ["initSuggest", initSuggest],
  ["initTabbarKeys", initTabbarKeys],
  ["initTabbarOverflow", initTabbarOverflow],
  ["initTabDrag", initTabDrag],
  ["initHistory", initHistory],
  ["initTicker", initTicker],
] as const) {
  try {
    step();
  } catch (error) {
    reportWebviewDiagnostic("error", `init ${name} failed: ${String(error)}`);
  }
}
sendReady();
window.__laisoraBootstrap?.complete();
