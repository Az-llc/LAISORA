import * as l10n from "@vscode/l10n";
import { activeTab } from "./main";
import { WELCOME_CLASS } from "./welcome";
import { SEG_TAIL_CLASS } from "./turn-layout";
import { markMatches, unwrapMarks } from "./find-match";
import { onBeforeReshape, revealFoldedMatch } from "./reply-format";
import {
  findBarEl,
  findCloseBtn,
  findCountEl,
  findInputEl,
  findNextBtn,
  findPrevBtn,
  inputEl,
} from "./dom";

const UNSEARCHED = `script, style, textarea, input, .find-bar, .${WELCOME_CLASS}, .turn-label, .conv-clipped-more, .conv-clipped-error, .code-copy-status, .streaming .${SEG_TAIL_CLASS}`;

let currentMarks: HTMLElement[][] = [];
let currentIndex = -1;
let suspended: { readonly index: number; readonly total: number } | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;

export function isFindBarOpen(): boolean {
  return !findBarEl.classList.contains("hidden");
}

function clearHighlights(): void {
  unwrapMarks(currentMarks);
  currentMarks = [];
  currentIndex = -1;
  suspended = null;
}

function suspendHighlights(container: HTMLElement): void {
  if (!currentMarks.some((parts) => parts.some((mark) => container.contains(mark)))) return;
  const position = { index: currentIndex, total: currentMarks.length };
  clearHighlights();
  suspended = position;
  queueMicrotask(() => {
    if (suspended === position) refreshFind("start", false);
  });
}

function countSuffix(): string {
  const state = activeTab()?.convHistoryLoadState() ?? null;
  if (state === "loading") return l10n.t(" (loading history)");
  if (state === "failed") return l10n.t(" (history loading failed; partial count)");
  return "";
}

function updateCount(current: number, total: number): void {
  findCountEl.textContent = `${current} / ${total}${countSuffix()}`;
}

export function refreshFindCount(): void {
  if (!isFindBarOpen()) return;
  updateCount(currentMarks.length === 0 ? 0 : currentIndex + 1, currentMarks.length);
}

function showCurrentMatch(index: number, scroll: boolean): void {
  currentIndex = index;
  const parts = currentMarks[currentIndex];
  parts.forEach((mark) => mark.classList.add("find-match-current"));
  if (scroll) {
    revealFoldedMatch(parts[0]);
    parts[0].scrollIntoView({ block: "center" });
  }
  updateCount(currentIndex + 1, currentMarks.length);
}

function flushPendingSearch(): void {
  if (debounceTimer !== undefined) {
    clearTimeout(debounceTimer);
    debounceTimer = undefined;
    runSearch(findInputEl.value);
  }
}

export function runSearch(query: string, preserveIndex = false, anchor: "start" | "end" = "start", scroll = true): void {
  if (debounceTimer !== undefined) {
    clearTimeout(debounceTimer);
    debounceTimer = undefined;
  }
  const previousIndex = suspended?.index ?? currentIndex;
  const previousTotal = suspended?.total ?? currentMarks.length;
  clearHighlights();
  const q = query.trim();
  if (!q) {
    updateCount(0, 0);
    findInputEl.classList.remove("no-match");
    findInputEl.style.borderColor = "";
    return;
  }

  const convEl = activeTab()?.convEl ?? (document.querySelector(".panel-conv.active") || document.querySelector(".panel-conv")) as HTMLElement | null;
  if (!convEl) {
    updateCount(0, 0);
    return;
  }

  currentMarks = markMatches(convEl, q, UNSEARCHED);

  const total = currentMarks.length;
  if (total > 0) {
    findInputEl.classList.remove("no-match");
    findInputEl.style.borderColor = "";
    let target = 0;
    if (preserveIndex && previousIndex >= 0) {
      const shifted = anchor === "end" ? previousIndex + (total - previousTotal) : previousIndex;
      if (shifted >= 0 && shifted < total) target = shifted;
    }
    showCurrentMatch(target, scroll);
  } else {
    findInputEl.classList.add("no-match");
    findInputEl.style.borderColor = "var(--vscode-inputValidation-warningBorder)";
    currentIndex = -1;
    updateCount(0, 0);
  }
}

export function openFindBar(): void {
  findBarEl.classList.remove("hidden");
  let prefill = "";
  if (inputEl.selectionStart !== null && inputEl.selectionEnd !== null && inputEl.selectionStart !== inputEl.selectionEnd) {
    prefill = inputEl.value.slice(inputEl.selectionStart, inputEl.selectionEnd).trim();
  }
  if (!prefill) {
    const sel = window.getSelection()?.toString().trim();
    if (sel) prefill = sel;
  }
  if (prefill) {
    findInputEl.value = prefill;
  }
  findInputEl.focus();
  findInputEl.select();
  runSearch(findInputEl.value);
}

export function closeFindBar(restoreFocus = true): void {
  if (findBarEl.classList.contains("hidden") && currentMarks.length === 0) return;
  findBarEl.classList.add("hidden");
  clearHighlights();
  findInputEl.classList.remove("no-match");
  findInputEl.style.borderColor = "";
  findCountEl.textContent = "0 / 0";
  if (restoreFocus) {
    inputEl.focus();
  }
}

export function findNext(dir: 1 | -1): void {
  if (currentMarks.length === 0) return;
  currentMarks[currentIndex].forEach((mark) => mark.classList.remove("find-match-current"));
  showCurrentMatch((currentIndex + dir + currentMarks.length) % currentMarks.length, true);
}

export function refreshFind(anchor: "start" | "end" = "start", scroll = anchor === "start"): void {
  if (!isFindBarOpen()) return;
  if (debounceTimer !== undefined) return;
  runSearch(findInputEl.value, true, anchor, scroll);
}

export function initFindBar(): void {
  onBeforeReshape(suspendHighlights);

  findInputEl.addEventListener("input", () => {
    if (debounceTimer !== undefined) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      runSearch(findInputEl.value);
    }, 60);
  });

  findInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      flushPendingSearch();
      findNext(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeFindBar();
    }
  });

  findPrevBtn.addEventListener("click", () => {
    flushPendingSearch();
    findNext(-1);
  });
  findNextBtn.addEventListener("click", () => {
    flushPendingSearch();
    findNext(1);
  });
  findCloseBtn.addEventListener("click", () => closeFindBar());
}
