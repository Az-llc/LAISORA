import { installAccent } from "./accent";
import { setDisplayName } from "./user-label";
import { prependPreservingView } from "./history-scroll";
import * as l10n from "@vscode/l10n";
import { CLOSE_GLYPH, closeGlyphButton } from "./close-button";
import { closeOnOutsideClick, popupToggle } from "./popup";
import { installMarkProperties } from "./marks";
import { installChatReplyFormat } from "./reply-format";

const applyAccent = installAccent();
installMarkProperties(document.documentElement);
installChatReplyFormat();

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
import { ACCOUNT_USAGE_REPLY_WAIT_MS, ALLOWED_IMAGE_MEDIA_TYPES, DROPPED_FILE_MAX_COUNT, clearDuringTurnText, fallbackUnresolved, handoffSendLockedText, renameUsageText, isCurrentAccountUsageRow, isHistoryEvent, PROTOCOL_VERSION, RENAME_TITLE_MAX, isHostToWebview, type HostToWebview, transcriptWriteLockedText, withLocalEventDrop } from "../protocol";
import { composerActionState, composerLockOf, type ComposerLockReason } from "./composer-action";
import { paintComposerAction } from "./chrome-buttons";
import { hasSessionRecord } from "../session-record";
import { contextUsageTitle } from "../context-breakdown";
import { planTokens } from "./plan-panel";
import { followsDirectly, historyAnchorIndex, transcriptAnchorUuids, windowEvents } from "../event-window";
import { modelsLoadingText, resolveModelDisplayName } from "../model-display-name";
import { shownModelId } from "./shown-model";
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
import { decorativeIcon, dragOverMark, markDropSide, menuTrigger, setTitleAndAriaLabel } from "./element";
import { applySessionChunk, applySessionHiddenChanged, applySessionListActionFailed, applySessionRenamed, historyTitleCell, initHistory, openHistPanel, refreshHistList, reloadHistList, setHistoryTodoOpened } from "./history";
import {
  applyUserSettings,
  closeAuthPicker,
  closeModeMenu,
  composerPlaceholder,
  effortSelection,
  isComposerSendKey,
  initMenu,
  openAuthPicker,
  renderAuthPicker,
  setTodoAvailable,
  sourcedEffortLabel,
  syncMenuCursor,
} from "./menu";
import { VSCODE_URI_LIST_TYPE, droppedItemsSkippedText, droppedUris } from "../dropped-files";
import { closeSuggest, composerReferenceText, filePathsText, handleFilesResponse, initSuggest, insertFilePaths } from "./suggest";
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
  attachLightboxHandlers,
  closeLightbox,
  closeTabAction,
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
import { createStagedWork, finishBeforeUserActs } from "./staged-work";
import { noteHostMessage, watchStartupInputLag } from "./startup-input-lag";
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
let tabOpened = false;
let typedBeforeTab = false;
const imagesBeforeTab: File[] = [];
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
    tabs: () => [...tabs.values()].map((t) => ({ tabId: t.tabId, sessionId: t.auth?.sessionId ?? t.resumeSessionId, title: t.title, reader: t.youItems, messageOf: (item: Parameters<Tab["youMessageOf"]>[0]) => t.youMessageOf(item) })),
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

const COMPOSER_TYPING_REPORT_MS = 1_000;
let composerDraftsReportedAt = 0;

function reportComposerDrafts(typing = false): void {
  if (activeTabId) drafts.set(activeTabId, inputEl.value);
  const tabIds = [...tabs.keys()].filter((tabId) => (drafts.get(tabId) ?? "").trim().length > 0
    || attachmentsOf(tabId).length > 0);
  const key = tabIds.join("\n");
  if (key === reportedComposerDrafts && !(typing && Date.now() - composerDraftsReportedAt >= COMPOSER_TYPING_REPORT_MS)) return;
  composerDraftsReportedAt = Date.now();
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

function saveLeavingTabState(tabId: string): void {
  drafts.set(tabId, inputEl.value);
  const leaving = tabs.get(tabId)!;
  leaving.noteScroll();
  leaving.noteLeavingScroll();
}

function refreshUsagePanel(): void {
  if (!usagePanelEl.classList.contains("hidden")) renderUsagePanel();
}

function closeSurfacePopups(nextTabId: string | null, keepSuggest = false): void {
  if (!keepSuggest) closeSuggest();
  closeModeMenu();
  closeAuthPicker();
  closeLightbox();
  if (nextTabId === null || nextTabId !== activeTabId) closeUsagePanel();
  else refreshUsagePanel();
  closeFindBar(false);
}

function markActiveTabButtons(activeId: string | null): void {
  for (const [id, t] of tabs) {
    const active = id === activeId;
    t.tabBtn.classList.toggle("active", active);
    t.tabBtn.setAttribute("aria-selected", active ? "true" : "false");
    t.logEl.classList.toggle("active", active);
    t.setSessionMenuActive(active);
  }
}

export function setActiveTab(tabId: string, user = true, rebuilt = false): void {
  if (!tabs.has(tabId)) return;
  todoTab.setShown(false);
  closeSurfacePopups(tabId, rebuilt);
  if (activeTabId && activeTabId !== tabId && tabs.has(activeTabId)) {
    saveLeavingTabState(activeTabId);
  }
  if (activeTabId !== tabId && !(typedBeforeTab && !drafts.has(tabId))) inputEl.value = drafts.get(tabId) ?? "";
  activeTabId = tabId;
  tabOpened = true;
  typedBeforeTab = false;
  attachImageFiles(imagesBeforeTab.splice(0));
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
    markActiveTabButtons(tabId);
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
  closeSurfacePopups(null);
  if (activeTabId && tabs.has(activeTabId)) {
    saveLeavingTabState(activeTabId);
    todoReturnTabId = activeTabId;
  }
  activeTabId = null;
  vscode.postMessage({ type: "conversationHidden" });
  todoDrawer.setActiveTab(null);
  workStageDrawer.setActiveTab(null);
  noteSurfaceChange();
  markActiveTabButtons(null);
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

let surfaceSizePending = false;
function reportSurfaceSize(): void {
  if (surfaceSizePending) return;
  surfaceSizePending = true;
  setTimeout(() => {
    surfaceSizePending = false;
    vscode.postMessage({
      type: "surfaceSize", width: window.innerWidth, height: window.innerHeight,
      windowWidth: window.outerWidth, windowHeight: window.outerHeight, scale: window.devicePixelRatio,
    });
  }, 50);
}
window.addEventListener("resize", reportSurfaceSize);
reportSurfaceSize();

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

function applyTabLock(tabId: string, key: "handoffSendLocked" | "transcriptWriteLocked", locked: boolean): void {
  const t = tabs.get(tabId);
  if (!t) return;
  t[key] = locked;
  t.syncAskChoiceLock();
  if (activeTabId === tabId) refreshChrome();
}

export function refreshChrome(): void {
  const t = activeTab();
  const lock = t === null ? null : composerLockOf(t);
  const action = composerActionState(t?.turnState ?? "idle", lock !== null);
  paintComposerAction(actionBtn, action.action);
  actionBtn.disabled = action.disabled;
  renderComposerLock(lock);
  convPrevBtn.disabled = t === null;
  convNextBtn.disabled = t === null;
  renderAuth(t);
  renderUsage(t?.usage ?? null, t?.contextUsage ?? null);
  refreshUsagePanel();
  renderMode(t);
}

function renderMode(t: Tab | null): void {
  const mode = t?.permissionMode ?? "default";
  modeBtn.textContent = MODE_LABELS[mode];
  modeBtn.title = MODE_LABELS[mode];
  modeBtn.className = mode === "bypassPermissions" ? "mode-chip mode-danger" : "mode-chip";
}

export function displayModelName(t: Tab | null): string | undefined {
  return t === null ? undefined : resolveModelDisplayName(t.models, shownModelId(t));
}

export function renderAuth(t: Tab | null): void {
  const auth = t?.auth ?? null;
  const { level, source } = effortSelection(t);
  const effort = level === null ? l10n.t("Not used")
    : level === undefined ? l10n.t("Unconfirmed")
      : source === "requested" ? l10n.t("{0} (requested)", level)
        : source === "configured" || source === "default" ? sourcedEffortLabel(level, source) : level;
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

function refreshActiveAuth(t: Tab): void {
  if (activeTabId !== t.tabId) return;
  renderAuth(t);
  if (!authPickerEl.classList.contains("hidden")) {
    renderAuthPicker();
    syncMenuCursor(authPickerEl);
  }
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

function tokenCountText(value: number | undefined): string {
  return typeof value === "number" ? String(value) : l10n.t("not fetched");
}

function costText(totalCostUsd: number | undefined): string {
  return typeof totalCostUsd === "number" ? `$${totalCostUsd.toFixed(4)}` : l10n.t("cost not fetched");
}

function renderUsage(u: UsageSnapshot | null, contextUsage: Tab["contextUsage"] | null): void {
  const contextTitle = contextUsage ? contextUsageTitle(contextUsageLine(contextUsage), contextUsage.breakdown, planTokens) : null;
  const chipText = contextUsage ? `ctx ${contextUsage.percentage}%` : CONTEXT_CHIP_EMPTY;
  if (!u) {
    usageEl.textContent = chipText;
    if (contextTitle) usageEl.title = contextTitle;
    else usageEl.removeAttribute("title");
    return;
  }
  const cost = costText(u.totalCostUsd);
  const usageText =
    u.cacheCreationInputTokens !== undefined || u.cacheReadInputTokens !== undefined
      ? l10n.t(
          "Input {0} (cache write {1} / read {2}) · Output {3} · {4}",
          tokenCountText(u.inputTokens),
          tokenCountText(u.cacheCreationInputTokens),
          tokenCountText(u.cacheReadInputTokens),
          tokenCountText(u.outputTokens),
          cost
        )
      : l10n.t("Input {0} · Output {1} · {2}", tokenCountText(u.inputTokens), tokenCountText(u.outputTokens), cost);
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
    refreshUsagePanel();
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
  line.textContent = u
    ? l10n.t(
        "Last turn: input {0} / output {1} / cache write {2} read {3} / {4}",
        tokenCountText(u.inputTokens),
        tokenCountText(u.outputTokens),
        tokenCountText(u.cacheCreationInputTokens),
        tokenCountText(u.cacheReadInputTokens),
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
      refreshUsagePanel();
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
  usageEl.addEventListener("click", popupToggle(usagePanelEl, openUsagePanel, closeUsagePanel));
  closeOnOutsideClick(usagePanelEl, usageEl, closeUsagePanel);
}

const REPLAY_MAX = 1500;
const CONV_FIRST_TRANSCRIPT_TIMEOUT_MS = 120_000;
const CONV_FIRST_CHUNK_RETRY_MAX = 3;
const CONV_FIRST_CHUNK_RETRY_DELAY_MS = 2_000;

interface HistoryPager {
  anchorUuids?: string[];
  phase: "events" | "transcript";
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

function pagingStallReason(
  tabId: string,
  pager: HistoryPager,
  usedCursor: string | undefined,
  page: { nextCursor?: string; coverage: { remainingOlderCount: number } },
  returnedCount: number
): string | undefined {
  if (page.nextCursor === usedCursor) return `cursor が進んでいない (tab=${tabId})`;
  if (returnedCount === 0) return `0件の chunk で hasMore=true (tab=${tabId})`;
  const remaining = page.coverage.remainingOlderCount;
  if (pager.lastRemainingOlder !== undefined && remaining >= pager.lastRemainingOlder) {
    return `残件数が減らない (${pager.lastRemainingOlder} -> ${remaining}, tab=${tabId})`;
  }
  return undefined;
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
  const stall = pagingStallReason(tabId, pager, usedCursor, page, returnedCount);
  if (stall !== undefined) {
    stopConvChase(pager);
    reportWebviewDiagnostic("error", `conv auto-chase stopped: ${stall}`);
    return false;
  }
  const remaining = page.coverage.remainingOlderCount;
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

function dropPager(pagers: Map<string, HistoryPager>, tabId: string): void {
  const pager = pagers.get(tabId);
  if (pager?.timer !== undefined) clearTimeout(pager.timer);
  pagers.delete(tabId);
}

function claimPagerResponse(
  pagers: Map<string, HistoryPager>,
  tabId: string,
  requestId: string | undefined
): HistoryPager | undefined {
  const pager = pagers.get(tabId);
  if (pager === undefined || pager.requestId !== requestId) return undefined;
  if (pager.timer !== undefined) clearTimeout(pager.timer);
  pager.timer = undefined;
  pager.requestId = undefined;
  return pager;
}

function convPaneVisible(tabId: string): boolean {
  const t = tabs.get(tabId);
  return t !== undefined && activeTabId === tabId && t.viewMode === "conv";
}

function loadedRatio(remaining: number, total: number): number {
  return total > 0 ? Math.min(1, Math.max(0, 1 - remaining / total)) : 1;
}

function pagerRequestTimeoutMs(pager: HistoryPager): number {
  return pager.phase === "transcript" && pager.cursor === undefined ? CONV_FIRST_TRANSCRIPT_TIMEOUT_MS : HISTORY_REQUEST_TIMEOUT_MS;
}

function beginPagerRequest(pager: HistoryPager, requestId: string, onTimeout: () => void): void {
  pager.requestId = requestId;
  pager.status = "inflight";
  if (pager.timer !== undefined) clearTimeout(pager.timer);
  pager.timer = setTimeout(() => {
    if (pager.requestId !== requestId) return;
    pager.timer = undefined;
    pager.status = "error";
    pager.requestId = undefined;
    onTimeout();
  }, pagerRequestTimeoutMs(pager));
}

function cursorOrAnchor(pager: HistoryPager, anchor: HistoryPager["anchor"]): { cursor: string } | { anchor: NonNullable<HistoryPager["anchor"]> } {
  return pager.cursor !== undefined ? { cursor: pager.cursor } : { anchor: anchor! };
}

function showConvChaseProgress(tabId: string, pager: HistoryPager, remaining: number): void {
  const coord = resumeCoordinators.get(tabId);
  if (coord) coord.convPager = "running";
  const t = tabs.get(tabId);
  if (t === undefined) return;
  if (pager.phaseInitialRemaining === undefined) pager.phaseInitialRemaining = remaining;
  t.setConvLoadProgress({ phase: "loading", remaining, ratio: loadedRatio(remaining, pager.phaseInitialRemaining) });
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

function reportPrependPartialFailure(label: string, result: { failed: number; failures: string[] }, tabId: string): void {
  if (result.failed <= 0) return;
  reportWebviewDiagnostic(
    "error",
    `${label} prepend partial failure: ${result.failed}件 ${result.failures.join(" | ")} (tab=${tabId})`
  );
}

function reportPrependConnectedMismatch(
  label: string,
  result: { connected: number; expectedConnected: number },
  tabId: string
): void {
  if (result.connected === result.expectedConnected) return;
  reportWebviewDiagnostic(
    "error",
    `${label} prepend accounting mismatch: connected=${result.connected} ` +
      `expected=${result.expectedConnected} (tab=${tabId})`
  );
}

function reportPrependAccounting(label: string, total: number, counts: Readonly<Record<string, number>>, tabId: string): void {
  if (Object.values(counts).reduce((sum, count) => sum + count, 0) === total) return;
  const parts = Object.entries(counts).map(([name, count]) => `${name}=${count}`).join(" ");
  reportWebviewDiagnostic("error", `${label} prepend accounting mismatch: total=${total} ${parts} (tab=${tabId})`);
}

function pauseHiddenConvPager(tabId: string, pager: HistoryPager): boolean {
  pager.retried = false;
  if (convPaneVisible(tabId)) return false;
  pager.status = "idle";
  pager.chasePaused = true;
  return true;
}

function prependConvPage<R extends { total: number; failed: number; failures: string[]; connected: number; expectedConnected: number }>(
  tabId: string,
  t: Tab,
  pager: HistoryPager,
  label: string,
  prepend: () => R,
  counts: (result: R) => Record<string, number>
): R | undefined {
  let result: R;
  try {
    result = prependPreservingView(logsEl, t.convEl, prepend);
    t.noteConvContentShift();
  } catch (error) {
    pager.status = "error";
    stopConvChase(pager);
    failConvChaseProgress(tabId, "prepend-failed");
    reportWebviewDiagnostic("error", `${label} prepend failed: ${String(error)} (tab=${tabId})`);
    return undefined;
  }
  reportPrependPartialFailure(label, result, tabId);
  reportPrependAccounting(label, result.total, counts(result), tabId);
  reportPrependConnectedMismatch(label, result, tabId);
  return result;
}

function isTransientChunkError(reason: string): boolean {
  return reason === "invalid-cursor" || reason === "unknown-anchor" || reason === "stale-request";
}

function finishIdlePagers(coord: ResumeLoadCoordinator, tabId: string): void {
  if (coord.convPager === "exhausted" || !convPagers.has(tabId)) {
    coord.convPager = "exhausted";
    finishConvChaseProgress(tabId);
  }
  if (coord.workPager === "exhausted" || !historyPagers.has(tabId)) {
    coord.workPager = "exhausted";
    finishWorklogBackfill(tabId);
  }
}

function showHydrationFailed(t: Tab, reason: string): void {
  const progress = {
    phase: "failed",
    reason,
    onRetry: () => vscode.postMessage({ type: "resumeHydrationRetry", tabId: t.tabId }),
  } as const;
  t.setConvLoadProgress(progress);
  t.setWorkLoadProgress(progress);
}

function dropTabPagers(tabId: string): void {
  dropPager(historyPagers, tabId);
  dropPager(convPagers, tabId);
}

function refreshFindAfterPrepend(tabId: string): void {
  if (tabId === activeTabId) refreshFind("end");
}

function settlePagerLoad(
  tabId: string,
  mode: "conv" | "work",
  outcome: "exhausted" | "failed"
): ResumeLoadCoordinator | undefined {
  tabs.get(tabId)?.stopAwaitingScrollAnchor(mode);
  const coord = resumeCoordinators.get(tabId);
  if (coord) coord[mode === "conv" ? "convPager" : "workPager"] = outcome;
  return coord;
}

function hostLoadSettled(coord: ResumeLoadCoordinator | undefined): boolean {
  return coord === undefined || coord.host === "complete";
}

function finishConvChaseProgress(tabId: string): void {
  if (hostLoadSettled(settlePagerLoad(tabId, "conv", "exhausted"))) tabs.get(tabId)?.setConvLoadProgress({ phase: "done" });
}

function failConvChaseProgress(tabId: string, reason: string, detail?: string): void {
  settlePagerLoad(tabId, "conv", "failed");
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
  dropPager(convPagers, tabId);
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
  beginPagerRequest(pager, requestId, () => {
    stopConvChase(pager);
    failConvChaseProgress(tabId, "timeout");
  });
  if (pager.phase === "events") {
    vscode.postMessage({ type: "historyChunkRequest", tabId, requestId, ...cursorOrAnchor(pager, pager.eventAnchor) });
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
    dropPager(convPagers, tabId);
    return;
  }
  if (pauseHiddenConvPager(tabId, pager)) return;
  const usedCursor = pager.cursor;
  const result = prependConvPage(tabId, t, pager, "conv event", () => t.prependPastConvEvents(page.items),
    (r) => ({ rendered: r.rendered, continued: r.continued, skipped: r.skipped, duplicates: r.duplicates, failed: r.failed }));
  if (result === undefined) return;
  if (result.failed > 0) {
    pager.renderFailedTotal = (pager.renderFailedTotal ?? 0) + result.failed;
    const renderNote = conversationRenderFailureNote(pager.renderFailedTotal);
    if (renderNote !== undefined) t.setConvHistoryNote(renderNote);
  }
  refreshFindAfterPrepend(tabId);
  t.realignScrollAnchor("conv");
  const oldest = page.items[0];
  if (oldest !== undefined) pager.eventAnchor = { generation: oldest.generation, seq: oldest.seq };
  if (continueConvPaging(tabId, pager, usedCursor, page)) return;
  pager.cursor = undefined;
  pager.eventAnchor = undefined;
  const anchorUuids = convTranscriptAnchors(t, tabId);
  pager.anchorUuids = anchorUuids;
  if (anchorUuids.length > 0) {
    enterTranscriptPhase(pager, anchorUuids);
    if (pager.autoSteps !== undefined) {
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

function enterTranscriptPhase(pager: HistoryPager, anchorUuids: string[]): void {
  pager.phase = "transcript";
  pager.cursor = undefined;
  pager.eventAnchor = undefined;
  pager.anchorUuids = anchorUuids;
  pager.phaseInitialRemaining = undefined;
  pager.lastRemainingOlder = undefined;
  pager.retried = false;
  pager.status = "idle";
}

function continueConvPaging(
  tabId: string,
  pager: HistoryPager,
  usedCursor: string | undefined,
  page: { items: readonly unknown[]; nextCursor?: string; hasMore: boolean; coverage: { remainingOlderCount: number } }
): boolean {
  if (!page.hasMore || page.nextCursor === undefined) return false;
  const chase = convChaseContinues(tabId, pager, usedCursor, page, page.items.length);
  pager.cursor = page.nextCursor;
  pager.status = "idle";
  showConvChaseProgress(tabId, pager, page.coverage.remainingOlderCount);
  if (chase) requestConversationChunk(tabId);
  else failConvChaseProgress(tabId, "stalled");
  return true;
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
  const pager = claimPagerResponse(convPagers, tabId, requestId);
  if (pager === undefined) return;
  const t = tabs.get(tabId);
  if (t === undefined) {
    dropPager(convPagers, tabId);
    return;
  }
  if (pauseHiddenConvPager(tabId, pager)) return;
  pager.receivedTranscriptChunk = true;
  pager.firstChunkRetries = 0;
  const usedCursor = pager.cursor;
  const result = prependConvPage(tabId, t, pager, "conversation", () => t.prependPastMessages(page.items),
    (r) => ({ rendered: r.rendered, duplicates: r.duplicates, failed: r.failed }));
  if (result === undefined) return;
  const gapNote = conversationHistoryGapNote(page.coverage);
  if (result.failed > 0) pager.renderFailedTotal = (pager.renderFailedTotal ?? 0) + result.failed;
  const renderNote = conversationRenderFailureNote(pager.renderFailedTotal ?? 0);
  const historyNote = [gapNote, renderNote].filter((n): n is string => n !== undefined).join(" ");
  if (historyNote.length > 0) t.setConvHistoryNote(historyNote);
  refreshFindAfterPrepend(tabId);
  t.realignScrollAnchor("conv");
  const oldest = page.items[0];
  if (oldest !== undefined) pager.anchorUuids = [oldest.uuid];
  if (continueConvPaging(tabId, pager, usedCursor, page)) return;
  pager.status = "exhausted";
  stopConvChase(pager);
  finishConvChaseProgress(tabId);
}

function onConvEventChunkError(tabId: string, reason: string): void {
  const pager = convPagers.get(tabId)!;
  const t = tabs.get(tabId);
  const transient = isTransientChunkError(reason);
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
    enterTranscriptPhase(pager, anchorUuids);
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
  const pager = claimPagerResponse(convPagers, tabId, requestId);
  if (pager === undefined) return;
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
  t.setWorkLoadProgress({ phase: "loading", remaining, ratio: loadedRatio(remaining, pager.backfillTotal) });
}

function failWorklogBackfill(tabId: string, reason: string): void {
  settlePagerLoad(tabId, "work", "failed");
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
  if (hostLoadSettled(settlePagerLoad(tabId, "work", "exhausted"))) tabs.get(tabId)?.setWorkLoadProgress({ phase: "done" });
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
  const stall = pagingStallReason(tabId, pager, usedCursor, page, returnedCount);
  if (stall !== undefined) {
    reportWebviewDiagnostic("error", `worklog backfill stopped: ${stall}`);
    return false;
  }
  const remaining = page.coverage.remainingOlderCount;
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
  dropPager(historyPagers, tabId);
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
  const missing = localEventDrops.get(tabId) ?? 0;
  const pager = historyPagers.get(tabId);
  const base = coverageUnreachableBase(tabId);
  const coord = resumeCoordinators.get(tabId);
  const settled =
    pager === undefined ? coord === undefined || coord.workPager === "exhausted" : pager.status === "exhausted";
  const stopped = pager?.status === "error";
  const undrawn = pager?.status === "exhausted" ? missing : 0;
  const pending = missing - undrawn;
  const unread =
    !settled && !stopped
      ? 0
      : pager?.phase === "transcript"
        ? pager.transcriptRemaining ?? base
        : base;
  const unreachable = unread + undrawn;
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
  setLocalEventDrops(tabId, Math.max(0, (localEventDrops.get(tabId) ?? 0) - by));
}

function setLocalEventDrops(tabId: string, next: number): void {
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

function onHistoryChunkResult(
  tabId: string,
  requestId: string,
  page: HistoryChunkPagePayload
): void {
  const pager = claimPagerResponse(historyPagers, tabId, requestId);
  if (pager === undefined) return;
  const t = tabs.get(tabId);
  if (t === undefined) {
    dropPager(historyPagers, tabId);
    return;
  }
  pager.retried = false;
  const usedCursor = pager.cursor;
  if (!takeWorklogPage(t, tabId, pager, page.items, "history")) return;
  if (continueWorklogPaging(tabId, pager, usedCursor, page, page.coverage.remainingOlderCount)) return;
  if (armTranscriptBackfill(tabId, pager, t.resumeSessionId)) {
    showWorklogBackfillProgress(tabId, pager, localEventDrops.get(tabId) ?? 0);
    requestHistoryChunk(tabId);
    return;
  }
  pager.status = "exhausted";
  finishWorklogBackfill(tabId);
  refreshLocalDropViews(tabId);
}

function takeWorklogPage(t: Tab, tabId: string, pager: HistoryPager, items: HistoryChunkPagePayload["items"], label: string): boolean {
  const result = prependWorklogPage(t, tabId, pager, items, label);
  if (result === undefined) return false;
  if (result.failed > 0) {
    pager.renderFailedTotal = (pager.renderFailedTotal ?? 0) + result.failed;
    const text = worklogRenderFailureNote(pager.renderFailedTotal);
    if (pager.renderFailNoteEl === undefined || !pager.renderFailNoteEl.isConnected) {
      pager.renderFailNoteEl = t.addHistoryNotice(text);
    } else {
      pager.renderFailNoteEl.textContent = text;
    }
  }
  reduceLocalEventDrops(tabId, result.rendered + result.skipped);
  reportWorklogPrependMismatch(label, result, tabId);
  t.realignScrollAnchor("work");
  pager.anchor = resolveContiguousHistoryAnchor(pager.anchor, items);
  return true;
}

function prependWorklogPage(
  t: Tab,
  tabId: string,
  pager: HistoryPager,
  items: HistoryChunkPagePayload["items"],
  label: string
): ReturnType<Tab["prependPastEvents"]> | undefined {
  const correct = mayCorrectScroll(tabId);
  const pinned = worklogPinnedNow(t);
  let result: ReturnType<Tab["prependPastEvents"]>;
  try {
    result = correct
      ? withoutScrollAnchoring(() => {
        const before = logsEl.scrollHeight;
        const prepended = t.prependPastEvents(items);
        const after = logsEl.scrollHeight;
        logsEl.scrollTop = pinned ? after : logsEl.scrollTop + after - before;
        return prepended;
      })
      : t.prependPastEvents(items);
  } catch (error) {
    pager.status = "error";
    failWorklogBackfill(tabId, "prepend-failed");
    reportWebviewDiagnostic("error", `${label} prepend failed: ${String(error)} (tab=${tabId})`);
    return undefined;
  }
  reportPrependPartialFailure(label, result, tabId);
  return result;
}

function reportWorklogPrependMismatch(label: string, result: ReturnType<Tab["prependPastEvents"]>, tabId: string): void {
  reportPrependAccounting(label, result.total, { rendered: result.rendered, skipped: result.skipped, duplicates: result.duplicates, failed: result.failed }, tabId);
  reportPrependConnectedMismatch(label, result, tabId);
}

function continueWorklogPaging(
  tabId: string,
  pager: HistoryPager,
  usedCursor: string | undefined,
  page: HistoryChunkPagePayload,
  remaining: number
): boolean {
  if (!page.hasMore || page.nextCursor === undefined) return false;
  const chase = worklogBackfillContinues(tabId, pager, usedCursor, page, page.items.length);
  pager.cursor = page.nextCursor;
  pager.status = "idle";
  showWorklogBackfillProgress(tabId, pager, remaining);
  if (chase) {
    requestHistoryChunk(tabId);
    return true;
  }
  pager.status = "error";
  failWorklogBackfill(tabId, "stalled");
  return true;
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
  localEventDrops.set(tabId, hostDropped + (pager.renderFailedTotal ?? 0));
  refreshLocalDropViews(tabId);
  pager.status = "idle";
  return true;
}

function onWorklogBackfillError(tabId: string, requestId: string, reason: string): void {
  const pager = claimPagerResponse(historyPagers, tabId, requestId);
  if (pager === undefined) return;
  const t = tabs.get(tabId);
  const transient = isTransientChunkError(reason);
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
  const pager = claimPagerResponse(historyPagers, tabId, requestId);
  if (pager === undefined) return;
  const t = tabs.get(tabId);
  if (t === undefined) {
    dropPager(historyPagers, tabId);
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
  if (!takeWorklogPage(t, tabId, pager, page.items, "worklog transcript")) return;
  pager.transcriptRemaining = Math.max(0, page.coverage.remainingOlderCount);
  if (continueWorklogPaging(tabId, pager, usedCursor, page, page.coverage.remainingOlderCount | 0)) return;
  pager.status = "exhausted";
  finishWorklogBackfill(tabId);
  setLocalEventDrops(tabId, pager.renderFailedTotal ?? 0);
}

function requestHistoryChunk(tabId: string): void {
  const pager = historyPagers.get(tabId);
  if (pager === undefined) return;
  if (pager.status === "inflight" || pager.status === "exhausted") return;
  if (pager.cursor === undefined && pager.anchor === undefined) return;
  if (activeTabId !== tabId) return;
  if (!mayRequestBackfill(tabId)) return;
  const requestId = `hist-${++historyRequestSeq}`;
  beginPagerRequest(pager, requestId, () => failWorklogBackfill(tabId, "timeout"));
  if (pager.phase === "transcript") {
    vscode.postMessage({ type: "worklogTranscriptRequest", tabId, requestId, ...cursorOrAnchor(pager, pager.anchor) });
    return;
  }
  vscode.postMessage({ type: "historyChunkRequest", tabId, requestId, ...cursorOrAnchor(pager, pager.anchor) });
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

function reportWebviewDiagnostic(kind: "error" | "ready-retry" | "first-paint" | "input-lag", message: unknown): void {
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

function runToEnd<T>(steps: Generator<void, T>): T {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

function addTab(snap: TabSnapshot, scrollCarry?: ScrollCarry): Tab {
  return runToEnd(addTabSteps(snap, scrollCarry));
}

function* addTabSteps(snap: TabSnapshot, scrollCarry?: ScrollCarry): Generator<void, Tab> {
  const savedView = vscode.getState()?.views?.[snap.tabId];
  const savedWorkView = vscode.getState()?.workViews?.[snap.tabId];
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

  const installWorkModel = (droppedCount: number): WorkModelPayload | undefined => {
    localEventDrops.set(snap.tabId, droppedCount);
    if (snap.state.workModel !== undefined) lastWorkModels.set(snap.tabId, snap.state.workModel);
    const model = withLocalEventDrop(snap.state.workModel, droppedCount);
    t.applyWorkModel(model);
    return model;
  };

  const replaySnapshot = function* (): Generator<void, {
    windowed: ReturnType<typeof windowEvents>;
    droppedNoticeEl: HTMLElement | undefined;
  }> {
    const windowed = withHeadOmitted(windowEvents(snap.state.events, REPLAY_MAX), snap.state.headOmitted);
    let droppedNoticeEl: HTMLElement | undefined;
    if (windowed.droppedCount > 0) {
      droppedNoticeEl = t.addBlock("system", omittedEventsNote(windowed.droppedCount));
    }
    const model = installWorkModel(windowed.droppedCount);
    const events = windowed.events;
    t.noteModelObservations(snap.state.events);
    for (const ev of events) {
      t.handleEvent(ev);
      yield;
    }
    t.applyWorkModel(model);
    yield;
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
    const { windowed, droppedNoticeEl } = yield* replaySnapshot();
    installPagers(windowed, droppedNoticeEl);
  } else if (hydration.phase === "loading") {
    const coord = getOrCreateCoordinator(snap.tabId, "loading");
    coord.workPager = "not-installed";
    coord.convPager = "not-installed";
    coord.convTouched = false;
    dropTabPagers(snap.tabId);
    t.renderResumePreview(hydration.previewMessages ?? []);
    t.setConvLoadProgress({ phase: "preparing" });
    t.setWorkLoadProgress({ phase: "preparing" });
    installWorkModel(0);
    t.installHistoryHead();
  } else if (hydration.phase === "failed") {
    const coord = getOrCreateCoordinator(snap.tabId, "failed");
    coord.workPager = "failed";
    coord.convPager = "failed";
    dropTabPagers(snap.tabId);
    t.renderResumePreview(hydration.previewMessages ?? []);
    yield* replaySnapshot();
    const reason = hydration.failureReason ?? "hydration-failed";
    showHydrationFailed(t, reason);
  } else {
    const coord = getOrCreateCoordinator(snap.tabId, "complete");
    const { windowed, droppedNoticeEl } = yield* replaySnapshot();
    installPagers(windowed, droppedNoticeEl);
    if (convPagers.has(snap.tabId)) t.setConvLoadProgress({ phase: "preparing" });
    if (historyPagers.has(snap.tabId)) t.setWorkLoadProgress({ phase: "preparing" });
    finishIdlePagers(coord, snap.tabId);
  }
  if (snap.state.resumeSessionId) t.resumeSessionId = snap.state.resumeSessionId;
  if (hydration === undefined && welcomeApplies(snap.state.welcome, snap.state.events, snap.state.headOmitted?.hasConvEvent === true)) t.showWelcome(snap.state.welcome);
  t.replaceAutoResumeReservation(snap.state.autoResumeAt ?? null);
  t.setRemoteControl(snap.state.remoteControl);
  t.handoffSendLocked = snap.state.handoffSendLocked === true;
  t.transcriptWriteLocked = snap.state.transcriptWriteLocked === true;
  t.syncAskChoiceLock();
  t.setTurnState(snap.state.turnState);
  if (savedView === "work") t.setViewMode("work", false, false);
  t.syncConvAttention();
  if (scrollCarry === undefined) t.resetScrollPosition();
  yield;
  let restoringWorkView = true;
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
  yield;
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

function setTabOrder(ordered: readonly Tab[]): void {
  tabs.clear();
  for (const t of ordered) tabs.set(t.tabId, t);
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
  setTabOrder(ordered);
  persistState();
}

function rebuildTabInPlace(snap: TabSnapshot, preserveScroll: boolean): void {
  runToEnd(rebuildTabSteps(snap, preserveScroll));
}

function* rebuildTabSteps(snap: TabSnapshot, preserveScroll: boolean): Generator<void, void> {
  const old = tabs.get(snap.tabId);
  if (!old) return;
  const order = [...tabs.keys()];
  const btnNext = old.tabBtn.nextSibling;
  const logNext = old.logEl.nextSibling;
  const scrollCarry = preserveScroll ? old.captureScrollCarry() : undefined;
  const unread = old.unreadCount;
  disposeTab(old);
  logsEl.insertBefore(old.logEl, logNext);
  let t: Tab;
  try {
    const steps = addTabSteps(snap, scrollCarry);
    let step = steps.next();
    const building = tabs.get(snap.tabId);
    if (building) tabbarEl.insertBefore(building.tabBtn, btnNext);
    if (!todoTab.shown) markActiveTabButtons(activeTabId);
    building?.logEl.classList.remove("active");
    setTabOrder(order.map((tabId) => tabs.get(tabId)!));
    while (!step.done) {
      yield;
      step = steps.next();
    }
    t = step.value;
  } finally {
    old.logEl.remove();
  }
  t.carryUnread(unread);
  logsEl.insertBefore(t.logEl, logNext);
  if (activeTabId === snap.tabId) setActiveTab(snap.tabId, false, true);
  else if (!preserveScroll) persistState();
  drawerSlot.relayout();
}

function disposeTab(t: Tab): void {
  t.destroy();
  tabs.delete(t.tabId);
  overviews.delete(t.tabId);
}

function tabLoadStateMaps(): Map<string, unknown>[] {
  return [localEventDrops, hostDroppedAtInstall, lastWorkModels, lastSemanticModels, resumeCoordinators, historyPagers, convPagers];
}

function forgetTabLoadState(tabId: string): void {
  dropTabPagers(tabId);
  for (const state of tabLoadStateMaps()) state.delete(tabId);
}

function forgetAllTabLoadState(): void {
  for (const tabId of new Set(tabLoadStateMaps().flatMap((state) => [...state.keys()]))) forgetTabLoadState(tabId);
}

function discardTab(tabId: string): void {
  const broken = tabs.get(tabId);
  tabs.delete(tabId);
  overviews.delete(tabId);
  forgetTabLoadState(tabId);
  try {
    broken?.destroy();
  } catch (error) {
    reportWebviewDiagnostic("error", `destroy failed: ${String(error)}`);
  }
}

function openTabOrFirst(...preferred: ReadonlyArray<string | null | undefined>): string | null {
  return preferred.find((id): id is string => typeof id === "string" && tabs.has(id)) ?? tabs.keys().next().value ?? null;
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
    if (!stagedWork.hold(e.data)) receiveHostMessage(e.data);
  });
}

const REPLIES_TO_TYPING: ReadonlySet<unknown> = new Set<HostToWebview["type"]>(["files", "pasteText"]);

const stagedWork = createStagedWork({
  passes: (message) => REPLIES_TO_TYPING.has((message as { type?: unknown } | null)?.type),
  receive: (message) => receiveHostMessage(message),
  failed: (error) => reportWebviewDiagnostic("error", `message handler failed: ${String(error)}`),
  mustNotWait: () => document.hidden,
  later: (run) => { setTimeout(run, 0); },
  now: () => performance.now(),
});
finishBeforeUserActs(stagedWork, logsEl);

function receiveHostMessage(raw: unknown): void {
    const receivedAt = performance.now();
    try {
    if (!isHostToWebview(raw)) {
      console.warn("[drop] invalid host message", (raw as { type?: unknown })?.type);
      return;
    }
    const msg = raw;
    switch (msg.type) {
      case "init": {
        const initAt = performance.now();
        const scrollCarries = new Map([...tabs].map(([tabId, t]) => [tabId, t.captureScrollCarry()]));
        for (const t of [...tabs.values()]) disposeTab(t);
        forgetAllTabLoadState();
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
        const hostChosen = msg.activeTabId !== undefined && tabs.has(msg.activeTabId) ? msg.activeTabId : null;
        const todoWasShown = todoTab.shown;
        if (hostChosen !== null) {
          todoTab.dropRestore();
          todoShowPending = false;
        }
        const chosen = openTabOrFirst(hostChosen, activeTabId, msg.restoredFrontTabId, todoReturnTabId);
        if (chosen) {
          const typedInto = typedBeforeTab && (activeTabId === null || !tabs.has(activeTabId)) ? chosen : activeTabId;
          const settled = composerDraftsAfterInit(Object.fromEntries(drafts), typedInto, chosen, inputEl.value);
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
              showHydrationFailed(t, reason);
            }
          } else if (msg.phase === "complete") {
            finishIdlePagers(coord, msg.tabId);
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
        if (claimPagerResponse(convPagers, msg.tabId, msg.requestId) !== undefined) {
          onConvEventChunkResult(msg.tabId, msg.page);
          break;
        }
        onHistoryChunkResult(msg.tabId, msg.requestId, msg.page);
        break;
      }
      case "historyChunkError": {
        if (claimPagerResponse(convPagers, msg.tabId, msg.requestId) !== undefined) {
          onConvEventChunkError(msg.tabId, msg.reason);
          break;
        }
        onWorklogBackfillError(msg.tabId, msg.requestId, msg.reason);
        break;
      }
      case "worklogTranscriptResult": {
        onWorklogTranscriptResult(msg.tabId, msg.requestId, msg.page);
        break;
      }
      case "worklogTranscriptError": {
        onWorklogBackfillError(msg.tabId, msg.requestId, msg.reason);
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
          else if (msg.activate && todoTab.shown && todoReturnTabId === activeTabAfterInit) {
            todoReturnTabId = msg.tab.tabId;
            persistState();
          }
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
      case "handoffSourceTitle": {
        tabs.get(msg.tabId)?.fillHandoffSourceTitle(msg.sourceSessionId, msg.title);
        break;
      }
      case "handoffStatus": {
        tabs.get(msg.tabId)?.showHandoffStatus(msg);
        break;
      }
      case "handoffSendLock": {
        applyTabLock(msg.tabId, "handoffSendLocked", msg.locked);
        break;
      }
      case "transcriptWriteLock": {
        applyTabLock(msg.tabId, "transcriptWriteLocked", msg.locked);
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
          refreshActiveAuth(t);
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
          refreshActiveAuth(t);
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
          refreshActiveAuth(t);
        }
        break;
      }
      case "effortChanged": {
        const t = tabs.get(msg.tabId);
        if (t) {
          if (msg.notice) t.addBlock("system", msg.notice);
          t.effortOverride = msg.effort;
          if (t.auth) t.auth = { ...t.auth, effort: undefined };
          refreshActiveAuth(t);
        }
        break;
      }
      case "files": {
        handleFilesResponse(msg.reqId, msg.rows);
        break;
      }
      case "pickedFiles": {
        onPickedFiles(msg.tabId, msg.paths);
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
        refreshUsagePanel();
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
          const back = openTabOrFirst(todoReturnTabId);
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
        stagedWork.start(rebuildTabSteps(msg.tab, false));
        break;
      }
      case "tabRestored": {
        rebuildTabInPlace(msg.tab, true);
        break;
      }
      case "tabClosed": {
        const t = tabs.get(msg.tabId);
        if (t) {
          disposeTab(t);
          forgetTabLoadState(msg.tabId);
          drafts.delete(msg.tabId);
          attachmentsByTab.delete(msg.tabId);
          forgottenTabIds.add(msg.tabId);
          if (activeTabId === msg.tabId) {
            activeTabId = null;
            closeSurfacePopups(null);
          }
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
    } finally {
      noteHostMessage(String((raw as { type?: unknown } | null)?.type), receivedAt);
    }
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
  img.draggable = false;
  attachLightboxHandlers(img, tabId, { inline: { mediaType: im.mediaType, data: im.data } });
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
  }), () => tabs.get(tabId)?.addBlock("system", l10n.t("The image could not be read.")));
  return undefined;
}

function openFilePicker(): void {
  if (!activeTabId) return;
  vscode.postMessage({ type: "pickFiles", tabId: activeTabId });
}

function onPickedFiles(tabId: string, paths: string[]): void {
  const tab = tabs.get(tabId);
  if (!tab || paths.length === 0) return;
  if (activeTabId === tabId) {
    insertFilePaths(paths);
    return;
  }
  const draft = drafts.get(tabId) ?? "";
  drafts.set(tabId, draft + filePathsText(draft, paths, tab.cwd));
  persistState();
}

const isAttachableImage = (type: string): boolean => ALLOWED_IMAGE_MEDIA_TYPES.includes(type as ImageAttachment["mediaType"]);

function attachImageFiles(files: readonly File[]): void {
  if (!tabOpened) {
    imagesBeforeTab.push(...files);
    return;
  }
  const tabId = activeTabId;
  if (!tabId) return;
  const rejections = new Set<ImageAttachRejection>();
  const totals = pendingImageTotals(attachmentsOf(tabId));
  for (const file of files) {
    const rejection = addImageFile(file, file.type, totals);
    if (rejection !== undefined) rejections.add(rejection);
  }
  for (const rejection of rejections) tabs.get(tabId)?.addBlock("system", imageAttachRejectionText(rejection));
}

function dropOnComposer(e: DragEvent): void {
  const data = e.dataTransfer;
  if (!data) return;
  const { files: uris, skipped } = droppedUris(data.getData(VSCODE_URI_LIST_TYPE), data.getData("text/uri-list"));
  const files = Array.from(data.files);
  if (uris.length === 0 && skipped === 0 && files.length === 0) return;
  e.preventDefault();
  if (!activeTabId || renderedComposerLock !== null) return;
  if (skipped > 0) activeTab()?.addBlock("system", droppedItemsSkippedText());
  if (uris.length > 0) vscode.postMessage({ type: "dropFiles", tabId: activeTabId, uris: uris.slice(0, DROPPED_FILE_MAX_COUNT) });
  if (uris.length > 0 || skipped > 0) return;
  const images = files.filter((file) => isAttachableImage(file.type));
  attachImageFiles(images);
  if (images.length < files.length) {
    activeTab()?.addBlock("system", l10n.t("Files dropped from outside VS Code can be attached only if they are PNG, JPEG, GIF or WebP images. Add other files with the + button."));
  }
}

function initComposerDrop(): void {
  const composer = document.getElementById("composer")!;
  const markDragOver = dragOverMark(composer);
  composer.addEventListener("dragover", (e) => {
    const types = e.dataTransfer?.types ?? [];
    if (!types.includes("Files") && !types.includes(VSCODE_URI_LIST_TYPE)) return;
    e.preventDefault();
    const open = renderedComposerLock === null;
    e.dataTransfer!.dropEffect = open ? "copy" : "none";
    markDragOver(open);
  });
  composer.addEventListener("drop", dropOnComposer);
}

function initComposer(): void {
  initComposerDrop();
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
    const files = Array.from(items)
      .filter((item) => isAttachableImage(item.type))
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    if (files.length === 0) return;
    e.preventDefault();
    attachImageFiles(files);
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
    if (!tabOpened) typedBeforeTab = true;
    autosizeComposer();
    persistState();
    reportComposerDrafts(true);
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
    for (const t of tabs.values()) {
      markDropSide(t.tabBtn);
      t.tabBtn.classList.remove("dragging");
    }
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
    for (const t of tabs.values()) markDropSide(t.tabBtn);
    if (slot) markDropSide(slot.target.tabBtn, slot.after);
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
    setTabOrder(order);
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
    dismiss: closeTabAction(t.tabId, t.title),
  }));
  if (!todoTab.enabled) return conversations;
  return [...conversations, { label: TODO_TAB_LABEL, checked: todoTab.shown, separator: true, run: () => showTodoTab() }];
}

function tabsFit(spareWidth = 0): boolean {
  return tabbarEl.scrollWidth <= tabbarEl.clientWidth + spareWidth;
}

function syncTabOverflow(): void {
  const shown = tabListBtn.hidden ? 0 : tabListBtn.getBoundingClientRect().width;
  const listOpen = tabListBtn.getAttribute("aria-expanded") === "true";
  const hide = !listOpen && tabsFit(shown);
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
  setTitleAndAriaLabel(tabListBtn, label);
  menuTrigger(tabListBtn);
  tabListBtn.append(decorativeIcon("chevron-down"));
  tabListBtn.addEventListener("click", () => {
    tabListMenu = openTodoMenu(tabListBtn, tabListEntries(), label, { className: "tab-list-menu", onClose: scheduleTabOverflow });
  });
  tabbarEl.after(tabListBtn);
  tabbarEl.addEventListener("wheel", (e) => {
    if (e.ctrlKey || e.deltaY === 0 || e.deltaX !== 0 || tabsFit()) return;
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
    closeGlyphButton(rm, l10n.t("Remove reference"), l10n.t("Remove reference"));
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
watchStartupInputLag((line) => reportWebviewDiagnostic("input-lag", line));
sendReady();
window.__laisoraBootstrap?.complete();
