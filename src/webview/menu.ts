import { isComposingKey } from "./composing";
import * as l10n from "@vscode/l10n";
import {
  INPUT_PLACEHOLDER,
  authEl,
  authPickerEl,
  inputEl,
  modeBtn,
  modeMenuEl,
  usagePanelEl,
  vscode,
} from "./dom";
import { MODE_LABELS, activeTab, activeTabId, closeUsagePanel } from "./main";
import { PERMISSION_MODES, type ComposerSendKey, type HostToWebview, type ModelInfo } from "../protocol";
import { CLAUDE_EFFORTS } from "../orchestration-executors";
import { setImprovementMenuShown, setSessionMenuExtras, type SessionMenuExtra } from "./session-header";
import type { Tab } from "./tab";
import { REMOTE_CONTROL_CARD_HIDDEN_CLASS } from "./remote-control-view";
import { MARKS } from "./marks";
import { listenerSet } from "../listener-set";
import { element, labelledElement, menuTrigger } from "./element";
import { clampToViewport } from "./clamp";
import { closeOnOutsideClick, popupToggle } from "./popup";
import { setReplyFiguresEnabled } from "./reply-figures";
import { setReplyFormat } from "./reply-format";
import { DEFAULT_REPLY_FORMAT } from "../reply-format-settings";
import { refreshFind } from "./find-bar";

const INPUT_PLACEHOLDER_SHIFT_ENTER = l10n.t("Type a message (Shift+Enter to send / Enter for a new line)");

let sendKey: ComposerSendKey = "enter";
let askQualityCheck = false;
let waitNotify = false;
let editSummary = false;
const editSummaryListeners = listenerSet();
const waitNotifyListeners = listenerSet();
const REPLY_TODO_SHOWN_CLASS = "reply-todo-shown";

export function setTodoAvailable(available: boolean): void {
  document.body.classList.toggle(REPLY_TODO_SHOWN_CLASS, available);
}

export function applyUserSettings(msg: Extract<HostToWebview, { type: "userSettings" }>): void {
  sendKey = msg.composerSendKey;
  askQualityCheck = msg.askQualityCheck === true;
  const nextWaitNotify = msg.waitNotify === true;
  if (nextWaitNotify !== waitNotify) {
    waitNotify = nextWaitNotify;
    waitNotifyListeners.notify();
  }
  document.body.classList.toggle(REMOTE_CONTROL_CARD_HIDDEN_CLASS, msg.remoteControlCard === false);
  setImprovementMenuShown(msg.improvementMenu !== false);
  if (setReplyFormat(msg.replyFormat ?? DEFAULT_REPLY_FORMAT, setReplyFiguresEnabled(msg.replyFiguresEnabled === true))) refreshFind();
  const nextEditSummary = msg.editSummaryEnabled === true;
  if (nextEditSummary === editSummary) return;
  editSummary = nextEditSummary;
  editSummaryListeners.notify();
}

export function onEditSummaryChange(listener: () => void): () => void {
  return editSummaryListeners.subscribe(listener);
}

export function onWaitNotifyChange(listener: () => void): () => void {
  return waitNotifyListeners.subscribe(listener);
}

export function askQualityCheckEnabled(): boolean {
  return askQualityCheck;
}

export function waitNotifyEnabled(): boolean {
  return waitNotify;
}

export function editSummaryEnabled(): boolean {
  return editSummary;
}

export function composerSendKey(): ComposerSendKey {
  return sendKey;
}

export function isComposerSendKey(e: KeyboardEvent): boolean {
  return e.key === "Enter" && e.shiftKey === (sendKey === "shiftEnter");
}

export function composerPlaceholder(): string {
  return sendKey === "shiftEnter" ? INPUT_PLACEHOLDER_SHIFT_ENTER : INPUT_PLACEHOLDER;
}

export function sessionMenuSettingsItems(): SessionMenuExtra[] {
  return [
    {
      label: l10n.t("Settings"),
      icon: "⚙",
      run: () => vscode.postMessage({ type: "runHostAction", action: "openSettings" }),
    },
  ];
}

interface MenuKbdState {
  container: HTMLElement;
  cursorKey: string | null;
  opener: HTMLElement;
}
let menuKbd: MenuKbdState | null = null;
let olderMenu: HTMLElement | null = null;
const OLDER_KEY = "models:older";
const OLDER_LABEL = l10n.t("Older versions");

function closeOlderModels(): void {
  if (!olderMenu || olderMenu.classList.contains("hidden")) return;
  olderMenu.classList.add("hidden");
  authPickerEl.querySelector('[data-older-models]')?.setAttribute("aria-expanded", "false");
  if (menuKbd?.container === olderMenu) {
    menuKbd.container = authPickerEl;
    menuKbd.cursorKey = OLDER_KEY;
    syncMenuCursor(authPickerEl);
    authPickerEl.focus();
  }
}

function openOlderModels(parent: HTMLElement, models: ModelInfo[], t: Tab | null): void {
  if (!menuKbd) return;
  applyCursorTo(authPickerEl, menuIdPrefix(authPickerEl), parent, menuItems(authPickerEl));
  if (!olderMenu) {
    olderMenu = labelledElement("div", "auth-picker auth-submenu hidden", "menu", OLDER_LABEL);
    olderMenu.id = "older-model-menu";
    olderMenu.tabIndex = -1;
    olderMenu.addEventListener("keydown", onMenuKeydown);
    document.body.appendChild(olderMenu);
  }
  olderMenu.textContent = "";
  const back = menuItem("models:back");
  back.textContent = `${MARKS.back} ${l10n.t("Back to models")}`;
  back.onclick = closeOlderModels;
  olderMenu.appendChild(back);
  for (const model of models) olderMenu.appendChild(buildModelRow(t, model));
  const add = menuItem("models:add");
  add.textContent = l10n.t("Add by model ID…");
  add.onclick = () => {
    if (activeTabId) vscode.postMessage({ type: "runHostAction", action: "addClaudeModel", tabId: activeTabId });
    closeAuthPicker();
  };
  olderMenu.appendChild(add);
  olderMenu.classList.remove("hidden");
  parent.setAttribute("aria-expanded", "true");
  parent.setAttribute("aria-controls", olderMenu.id);
  const rect = parent.getBoundingClientRect();
  const viewportWidth = Math.min(window.innerWidth, window.outerWidth || window.innerWidth);
  const width = Math.min(320, viewportWidth - 16);
  olderMenu.style.minWidth = "0";
  olderMenu.style.boxSizing = "border-box";
  olderMenu.style.overflowWrap = "anywhere";
  olderMenu.style.width = `${width}px`;
  const left = rect.right + width + 4 <= viewportWidth - 8 ? rect.right + 4
    : rect.left - width - 4 >= 8 ? rect.left - width - 4 : Math.max(8, viewportWidth - width - 8);
  olderMenu.style.left = `${left}px`;
  olderMenu.style.top = `${clampToViewport(rect.top, olderMenu.offsetHeight, window.innerHeight, 8)}px`;
  menuKbd.container = olderMenu;
  menuKbd.cursorKey = models.find((m) => isSelectedRow(t, m))
    ? `model:${models.find((m) => isSelectedRow(t, m))!.id}` : "models:back";
  syncMenuCursor(olderMenu);
  olderMenu.focus();
}
function menuIdPrefix(container: HTMLElement): string {
  if (container === authPickerEl) return "ap-item-";
  if (container === olderMenu) return "older-item-";
  return "mm-item-";
}

function menuItems(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemcheckbox"]')).filter(
    (el) => el.getAttribute("aria-disabled") !== "true"
  );
}

export function syncMenuCursor(container: HTMLElement): void {
  if (menuKbd?.container !== container) return;
  const items = menuItems(container);
  for (const el of items) {
    el.classList.remove("cursor");
    el.removeAttribute("id");
  }
  if (items.length === 0) {
    container.removeAttribute("aria-activedescendant");
    return;
  }
  const firstSection = container.querySelector(".auth-picker-section");
  const target =
    (menuKbd?.cursorKey ? items.find((el) => el.dataset.menuKey === menuKbd!.cursorKey) : undefined) ??
    items.find((el) => el.classList.contains("selected") && (!firstSection || firstSection.contains(el))) ??
    items[0];
  applyCursorTo(container, menuIdPrefix(container), target, items);
}

function applyCursorTo(
  container: HTMLElement,
  idPrefix: string,
  target: HTMLElement,
  items: HTMLElement[]
): void {
  for (const el of items) {
    el.classList.remove("cursor");
    el.removeAttribute("id");
  }
  const idx = items.indexOf(target);
  target.classList.add("cursor");
  target.id = `${idPrefix}${idx}`;
  container.setAttribute("aria-activedescendant", target.id);
  if (menuKbd) {
    const key = target.dataset.menuKey;
    const dup = key ? items.filter((el) => el.dataset.menuKey === key).length > 1 : false;
    if (!key || dup) target.dataset.menuKey = `idx:${idx}`;
    menuKbd.cursorKey = target.dataset.menuKey ?? `idx:${idx}`;
  }
  target.scrollIntoView({ block: "nearest" });
}

function moveMenuCursor(delta: number | "home" | "end"): void {
  if (!menuKbd) return;
  const items = menuItems(menuKbd.container);
  if (items.length === 0) return;
  const cur = items.findIndex((el) => el.classList.contains("cursor"));
  let next: number;
  if (delta === "home") next = 0;
  else if (delta === "end") next = items.length - 1;
  else if (cur === -1) next = delta > 0 ? 0 : items.length - 1;
  else next = (cur + delta + items.length) % items.length;
  applyCursorTo(menuKbd.container, menuIdPrefix(menuKbd.container), items[next], items);
}

function closeCurrentMenu(): void {
  if (!menuKbd) return;
  if (menuKbd.container === authPickerEl || menuKbd.container === olderMenu) {
    closeAuthPicker();
  } else {
    closeModeMenu();
  }
}

function menuOpener(chip: HTMLElement): HTMLElement {
  return document.activeElement === chip ? chip : inputEl;
}

function onMenuKeydown(e: KeyboardEvent): void {
  if (!menuKbd || menuKbd.container.classList.contains("hidden")) return;
  if (isComposingKey(e)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  switch (e.key) {
    case "ArrowDown":
      e.preventDefault();
      moveMenuCursor(1);
      break;
    case "ArrowUp":
      e.preventDefault();
      moveMenuCursor(-1);
      break;
    case "Home":
      e.preventDefault();
      moveMenuCursor("home");
      break;
    case "End":
      e.preventDefault();
      moveMenuCursor("end");
      break;
    case "Enter":
    case " ": {
      e.preventDefault();
      const el = menuKbd.container.querySelector<HTMLElement>(".cursor");
      const opener = menuKbd.opener;
      if (el?.dataset.olderModels || el?.dataset.menuKey === "models:back") {
        el.click();
        break;
      }
      if (el?.dataset.effortRow) {
        closeCurrentMenu();
        opener.focus();
        break;
      }
      el?.click();
      opener.focus();
      break;
    }
    case "Escape": {
      e.preventDefault();
      e.stopPropagation();
      if (menuKbd.container === olderMenu) { closeOlderModels(); break; }
      const opener = menuKbd.opener;
      closeCurrentMenu();
      opener.focus();
      break;
    }
    case "ArrowRight":
    case "ArrowLeft": {
      if (e.key === "ArrowLeft" && menuKbd.container === olderMenu) {
        e.preventDefault(); closeOlderModels(); break;
      }
      const parent = menuKbd.container.querySelector<HTMLElement>(".cursor[data-older-models]");
      if (e.key === "ArrowRight" && parent) { e.preventDefault(); parent.click(); break; }
      const onEffortRow = menuKbd.container.querySelector<HTMLElement>(".cursor[data-effort-row]");
      if (onEffortRow) {
        e.preventDefault();
        stepEffort(e.key === "ArrowRight" ? 1 : -1);
        break;
      }
      break;
    }
    case "Tab": {
      e.preventDefault();
      e.stopPropagation();
      const onEffort = menuKbd.container.querySelector<HTMLElement>(".cursor[data-effort-row]");
      if (onEffort) stepEffort(e.shiftKey ? -1 : 1);
      else moveMenuCursor(e.shiftKey ? -1 : 1);
      break;
    }
  }
}

function dismissMenu(menu: HTMLElement, chip: HTMLElement): void {
  const isKbd = menuKbd?.container === menu;
  if (isKbd && menu.contains(document.activeElement)) menuKbd!.opener.focus();
  menu.classList.add("hidden");
  menu.textContent = "";
  menu.removeAttribute("aria-activedescendant");
  chip.setAttribute("aria-expanded", "false");
  if (isKbd) menuKbd = null;
}

export function closeModeMenu(): void {
  dismissMenu(modeMenuEl, modeBtn);
}

function openModeMenu(): void {
  closeAuthPicker();
  closeUsagePanel();
  const t = activeTab();
  modeMenuEl.textContent = "";
  for (const mode of PERMISSION_MODES) {
    const item = menuItem(mode);
    if (mode === "bypassPermissions") item.classList.add("mode-danger");
    if (t?.permissionMode === mode) item.classList.add("selected");
    item.textContent = MODE_LABELS[mode];
    item.onclick = () => {
      if (activeTabId) vscode.postMessage({ type: "setMode", tabId: activeTabId, mode });
      closeModeMenu();
    };
    modeMenuEl.appendChild(item);
  }
  menuKbd = { container: modeMenuEl, cursorKey: null, opener: menuOpener(modeBtn) };
  modeMenuEl.classList.remove("hidden");
  modeBtn.setAttribute("aria-expanded", "true");
  syncMenuCursor(modeMenuEl);
  modeMenuEl.focus();
}

export function closeAuthPicker(): void {
  closeOlderModels();
  dismissMenu(authPickerEl, authEl);
}

function buildEffortDots(level: number): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = "effort-dots";
  for (let i = 1; i <= CLAUDE_EFFORTS.length; i++) {
    const value = CLAUDE_EFFORTS[i - 1];
    const dot = document.createElement("span");
    dot.className = i === level ? "effort-dot on" : "effort-dot";
    dot.dataset.effortLevel = value;
    dot.title = value;
    dot.setAttribute("role", "presentation");
    dot.onclick = (ev) => {
      ev.stopPropagation();
      setEffortLevel(value);
    };
    wrap.appendChild(dot);
  }
  return wrap;
}

export function sourcedEffortLabel(level: string, source: "configured" | "default"): string {
  return source === "configured" ? l10n.t("{0} (configured)", level) : l10n.t("{0} (default)", level);
}

export interface EffortSelection {
  level: string | null | undefined;
  source: "auth" | "requested" | "configured" | "default" | "applied";
}

export function effortSelection(t: Tab | null): EffortSelection {
  if (t?.auth?.effort !== undefined) return { level: t.auth.effort, source: "auth" };
  if (t?.effortOverride) return { level: t.effortOverride, source: "requested" };
  if (t?.configEffort) return { level: t.configEffort, source: "configured" };
  if (t?.defaultEffort) return { level: t.defaultEffort, source: "default" };
  return { level: t?.appliedEffort, source: "applied" };
}

function renderEffortRow(row: HTMLElement, { level, source }: EffortSelection): void {
  row.textContent = "";
  const name = document.createElement("span");
  name.className = "effort-name";
  const shown = !level ? "-" : source === "configured" || source === "default" ? sourcedEffortLabel(level, source) : level;
  name.textContent = l10n.t("Effort ({0})", shown);
  const idx = level ? CLAUDE_EFFORTS.indexOf(level as (typeof CLAUDE_EFFORTS)[number]) + 1 : 0;
  row.append(name, buildEffortDots(idx));
}

function currentEffort(t: Tab | null): string | null {
  return effortSelection(t).level ?? null;
}

function setEffortLevel(level: string): void {
  const t = activeTab();
  if (!t || !activeTabId) return;
  vscode.postMessage({ type: "setEffort", tabId: activeTabId, effort: level });
}

function stepEffort(dir: 1 | -1): void {
  const t = activeTab();
  if (!t || !activeTabId) return;
  const scale: string[] = [...CLAUDE_EFFORTS];
  const cur = currentEffort(t);
  const i = cur ? scale.indexOf(cur) : -1;
  const next = i < 0 ? (dir > 0 ? scale[0] : scale[scale.length - 1]) : scale[(i + dir + scale.length) % scale.length];
  vscode.postMessage({ type: "setEffort", tabId: activeTabId, effort: next });
}

let authPickerMode: "all" | "effort" = "all";

function isSelectedRow(t: Tab | null, model: ModelInfo): boolean {
  const override = t?.modelOverride;
  if (override === undefined) return (t?.auth?.model ?? t?.configModel) === model.id;
  if (override === null) return model.id === "default";
  return override === model.id;
}

function menuItem(menuKey: string, extraClass?: string): HTMLDivElement {
  const item = element("div", extraClass ? `mode-menu-item ${extraClass}` : "mode-menu-item");
  item.setAttribute("role", "menuitem");
  item.dataset.menuKey = menuKey;
  return item;
}

function buildModelRow(
  t: Tab | null,
  model: ModelInfo,
  overrideLabel?: string,
  extraClass?: string
): HTMLElement {
  const item = menuItem(`model:${model.id}`, extraClass);
  if (isSelectedRow(t, model)) item.classList.add("selected");

  const label = document.createElement("span");
  label.textContent = overrideLabel ?? model.label;
  item.appendChild(label);

  item.title = overrideLabel ?? model.label;

  item.onclick = () => {
    if (activeTabId) {
      vscode.postMessage({
        type: "setModel",
        tabId: activeTabId,
        model: model.id === "default" ? null : model.id,
      });
    }
    closeAuthPicker();
  };
  return item;
}

export function renderAuthPicker(): void {
  const t = activeTab();
  const reopenOlder = olderMenu !== null && !olderMenu.classList.contains("hidden");
  const olderCursor = reopenOlder ? menuKbd?.cursorKey : null;
  authPickerEl.textContent = "";

  const modelSection = document.createElement("div");
  modelSection.className = "auth-picker-section";
  const modelHeading = document.createElement("div");
  modelHeading.className = "auth-picker-heading";
  modelHeading.textContent = l10n.t("Model");
  modelSection.appendChild(modelHeading);

  const allModels = t?.models ?? [];

  if (allModels.length === 0) {
    const loading = document.createElement("div");
    loading.className = "mode-menu-item auth-picker-loading";
    loading.setAttribute("role", "menuitem");
    loading.setAttribute("aria-disabled", "true");
    loading.textContent = l10n.t("Fetching model list…");
    modelSection.appendChild(loading);
  } else {
    const groups = { current: allModels.filter((m) => !m.olderVersion), older: allModels.filter((m) => m.olderVersion) };
    for (const model of groups.current) {
      const row = buildModelRow(t, model);
      modelSection.appendChild(row);
    }
    {
      const parent = menuItem(OLDER_KEY, "auth-picker-parent");
      parent.dataset.olderModels = "1";
      menuTrigger(parent);
      if (groups.older.some((m) => isSelectedRow(t, m))) parent.classList.add("selected");
      const label = document.createElement("span");
      label.textContent = OLDER_LABEL;
      const arrow = document.createElement("span");
      arrow.textContent = MARKS.submenu;
      arrow.style.marginLeft = "auto";
      arrow.setAttribute("aria-hidden", "true");
      parent.append(label, arrow);
      parent.onclick = () => openOlderModels(parent, groups.older, t);
      parent.onmouseenter = () => { if (menuKbd?.container === authPickerEl) parent.click(); };
      modelSection.appendChild(parent);
    }
  }

  const effortSection = document.createElement("div");
  effortSection.className = "auth-picker-section";
  const effortHeading = document.createElement("div");
  effortHeading.className = "auth-picker-heading";
  effortHeading.textContent = "effort";
  effortSection.appendChild(effortHeading);

  const effortRow = menuItem("effort:row", "effort-item");
  effortRow.dataset.effortRow = "1";
  renderEffortRow(effortRow, effortSelection(t));
  effortRow.onclick = () => stepEffort(1);
  effortSection.appendChild(effortRow);

  if (reopenOlder && (authPickerMode === "effort" || !modelSection.querySelector("[data-older-models]"))) closeOlderModels();
  if (authPickerMode === "effort") {
    authPickerEl.append(effortSection);
    return;
  }
  authPickerEl.append(modelSection, effortSection);
  if (reopenOlder && authPickerMode === "all") {
    authPickerEl.querySelector<HTMLElement>("[data-older-models]")?.click();
    if (menuKbd?.container === olderMenu && olderCursor) {
      menuKbd.cursorKey = olderCursor;
      syncMenuCursor(olderMenu!);
    }
  }

}

export function openAuthPicker(opener?: HTMLElement, focusSection: "model" | "effort" = "model"): void {
  closeOlderModels();
  closeModeMenu();
  closeUsagePanel();
  authPickerMode = focusSection === "effort" ? "effort" : "all";
  const t0 = activeTab();
  const wanted =
    focusSection === "effort"
      ? t0?.effortOverride
        ? `effort:${t0.effortOverride}`
        : "effort:default"
      : t0?.modelOverride
        ? `model:${t0.modelOverride}`
        : "model:default";
  menuKbd = { container: authPickerEl, cursorKey: wanted, opener: opener ?? menuOpener(authEl) };
  renderAuthPicker();
  authPickerEl.classList.remove("hidden");
  authEl.setAttribute("aria-expanded", "true");
  syncMenuCursor(authPickerEl);
  authPickerEl.focus();
}

export function initMenu(): void {
  setSessionMenuExtras(sessionMenuSettingsItems);
  modeMenuEl.addEventListener("keydown", onMenuKeydown);
  authPickerEl.addEventListener("keydown", onMenuKeydown);
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && e.shiftKey && !isComposingKey(e)) {
      e.preventDefault();
      const t = activeTab();
      if (!t || !activeTabId) return;
      const next = PERMISSION_MODES[(PERMISSION_MODES.indexOf(t.permissionMode) + 1) % PERMISSION_MODES.length];
      vscode.postMessage({ type: "setMode", tabId: activeTabId, mode: next });
    }
  });

  modeBtn.onclick = popupToggle(modeMenuEl, openModeMenu, closeModeMenu);
  closeOnOutsideClick(modeMenuEl, modeBtn, closeModeMenu);

  authEl.onclick = popupToggle(authPickerEl, openAuthPicker, closeAuthPicker);
  closeOnOutsideClick(authPickerEl, authEl, closeAuthPicker, () => olderMenu);

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!authPickerEl.classList.contains("hidden")) {
      e.preventDefault();
      closeAuthPicker();
    } else if (!modeMenuEl.classList.contains("hidden")) {
      e.preventDefault();
      closeModeMenu();
    } else if (!usagePanelEl.classList.contains("hidden")) {
      e.preventDefault();
      closeUsagePanel();
    }
  });
}
