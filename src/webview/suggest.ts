import { REMOTE_CONTROL_SLASH_COMMANDS } from "./remote-control-view";
import { isComposingKey } from "./composing";
import * as l10n from "@vscode/l10n";
import { inputEl, suggestEl, vscode } from "./dom";
import { activeTab, persistState } from "./main";
import { isComposerSendKey } from "./menu";
import { fileSuggestCancelled, fileSuggestEnter, fileSuggestResult, fileSuggestTyped, type FileSuggest } from "./suggest-state";
import { composerFileReference } from "../composer-file-reference";
import type { FileSuggestRow } from "../protocol";
import { fileLinkHostPlatform } from "../markdown-ast";

export function composerReferenceText(absolutePath: string, cwd = activeTab()?.cwd ?? ""): string {
  return composerFileReference(absolutePath, cwd, fileLinkHostPlatform());
}

type SuggestKind = "command" | "file";
interface SuggestState {
  kind: SuggestKind;
  triggerIndex: number;
  items: string[];
  descriptions: Map<string, string>;
  selected: number;
}

let suggestState: SuggestState | null = null;
let fileQuerySeq = 0;
let fileQueryTimer: ReturnType<typeof setTimeout> | null = null;
let fileState: FileSuggest | null = null;

export function closeSuggest(): void {
  suggestState = null;
  if (fileState !== null) fileState = fileSuggestCancelled(fileState);
  suggestEl.classList.add("hidden");
  suggestEl.textContent = "";
  if (fileQueryTimer) {
    clearTimeout(fileQueryTimer);
    fileQueryTimer = null;
  }
}

function renderSuggest(): void {
  suggestEl.textContent = "";
  if (!suggestState || suggestState.items.length === 0) {
    suggestEl.classList.add("hidden");
    return;
  }
  suggestState.items.forEach((item, idx) => {
    const row = document.createElement("div");
    row.className = "suggest-item";
    if (idx === suggestState!.selected) row.classList.add("active");
    row.setAttribute("role", "option");
    const nameEl = document.createElement("span");
    nameEl.className = "suggest-name";
    nameEl.textContent = item;
    row.appendChild(nameEl);
    const desc = suggestState!.descriptions.get(item);
    if (desc) {
      const descEl = document.createElement("span");
      descEl.className = "suggest-desc";
      descEl.textContent = desc;
      row.title = desc;
      row.appendChild(descEl);
    }
    row.onclick = () => {
      commitSuggest(idx);
    };
    suggestEl.appendChild(row);
  });
  suggestEl.classList.remove("hidden");
  suggestEl.querySelector(".suggest-item.active")?.scrollIntoView({ block: "nearest" });
}

function commitSuggest(idx: number): void {
  if (!suggestState) return;
  const curCaret = inputEl.selectionStart ?? inputEl.value.length;
  const expectedChar = suggestState.kind === "command" ? "/" : "@";
  if (curCaret < suggestState.triggerIndex) {
    closeSuggest();
    return;
  }
  const span = inputEl.value.slice(suggestState.triggerIndex, curCaret);
  if (!span.startsWith(expectedChar) || span.slice(1).includes(" ") || span.includes("\n")) {
    closeSuggest();
    return;
  }
  const item = suggestState.items[idx];
  if (item === undefined) return;
  replaceInputRange(suggestState.triggerIndex, curCaret, suggestState.kind === "command" ? `/${item} ` : `@${item} `);
}

function replaceInputRange(start: number, end: number, replacement: string): void {
  const before = inputEl.value.slice(0, start);
  const after = inputEl.value.slice(end);
  inputEl.value = before + replacement + after;
  const caret = before.length + replacement.length;
  inputEl.setSelectionRange(caret, caret);
  closeSuggest();
  persistState();
  inputEl.focus();
}

export function filePathsText(before: string, paths: readonly string[], cwd?: string): string {
  const gap = before === "" || /\s$/.test(before) ? "" : " ";
  return gap + paths.map((path) => `@${composerReferenceText(path, cwd)} `).join("");
}

export function insertFilePaths(paths: readonly string[]): void {
  if (paths.length === 0) return;
  const caret = inputEl.selectionStart ?? inputEl.value.length;
  replaceInputRange(caret, caret, filePathsText(inputEl.value.slice(0, caret), paths));
}

function updateCommandSuggest(triggerIndex: number, query: string): void {
  const t = activeTab();
  const cliCommands = t?.commands ?? [];
  const commands = [...cliCommands, ...REMOTE_CONTROL_SLASH_COMMANDS.filter((local) => !cliCommands.some((command) => command.name === local.name))];
  const filtered = commands.filter(
    (command) => command.name.startsWith(query) || command.aliases?.some((alias) => alias.startsWith(query))
  );
  if (filtered.length === 0) {
    closeSuggest();
    return;
  }
  const descriptions = new Map<string, string>();
  for (const command of filtered) {
    const alias = !command.name.startsWith(query) && command.aliases?.find((value) => value.startsWith(query));
    descriptions.set(command.name, alias ? l10n.t("{0} (alias: /{1})", command.description, alias) : command.description);
  }
  fileState = null;
  suggestState = {
    kind: "command",
    triggerIndex,
    items: filtered.map((c) => c.name),
    descriptions,
    selected: 0,
  };
  renderSuggest();
}

function showFileState(state: FileSuggest): void {
  fileState = state;
  suggestState = { kind: "file", triggerIndex: state.triggerIndex, items: state.items.map((row) => row.text), descriptions: new Map(), selected: state.selected };
  renderSuggest();
}

function updateFileSuggest(triggerIndex: number, query: string): void {
  const reqId = ++fileQuerySeq;
  showFileState(fileSuggestTyped(suggestState?.kind === "file" ? fileState : null, triggerIndex, reqId, query, Date.now()));
  if (fileQueryTimer) clearTimeout(fileQueryTimer);
  fileQueryTimer = setTimeout(() => {
    const tab = activeTab();
    if (tab) vscode.postMessage({ type: "queryFiles", tabId: tab.tabId, reqId, query });
  }, 150);
}

export function handleFilesResponse(reqId: number, rows: readonly FileSuggestRow[]): void {
  if (fileState === null || suggestState?.kind !== "file") return;
  const next = fileSuggestResult(fileState, reqId, rows);
  if (next !== fileState) showFileState(next);
}

function selectSuggest(selected: number): void {
  if (!suggestState) return;
  suggestState.selected = selected;
  if (suggestState.kind === "file" && fileState !== null) fileState = { ...fileState, selected };
  renderSuggest();
}

function detectTrigger(): { kind: SuggestKind; triggerIndex: number; query: string } | null {
  const caret = inputEl.selectionStart ?? inputEl.value.length;
  const value = inputEl.value;
  const lineStart = value.lastIndexOf("\n", caret - 1) + 1;
  const beforeCaret = value.slice(lineStart, caret);
  const slash = beforeCaret.lastIndexOf("/");
  if (slash !== -1) {
    const prevChar = slash === 0 ? "" : beforeCaret[slash - 1];
    const query = beforeCaret.slice(slash + 1);
    const queryOk = slash === 0 ? true : query.length > 0;
    if ((slash === 0 || /\s/.test(prevChar)) && !query.includes(" ") && queryOk) {
      return { kind: "command", triggerIndex: lineStart + slash, query };
    }
  }
  const at = beforeCaret.lastIndexOf("@");
  if (at !== -1) {
    const prevChar = at === 0 ? "" : beforeCaret[at - 1];
    const query = beforeCaret.slice(at + 1);
    if ((at === 0 || /\s/.test(prevChar)) && !query.includes(" ")) {
      return { kind: "file", triggerIndex: lineStart + at, query };
    }
  }
  return null;
}

function refreshSuggest(): void {
  const trig = detectTrigger();
  if (!trig) {
    closeSuggest();
    return;
  }
  if (trig.kind === "command") updateCommandSuggest(trig.triggerIndex, trig.query);
  else updateFileSuggest(trig.triggerIndex, trig.query);
}

export function initSuggest(): void {
  inputEl.addEventListener("input", (e) => {
    if (isComposingKey(e as InputEvent)) return;
    refreshSuggest();
  });

  inputEl.addEventListener("click", () => {
    refreshSuggest();
  });
  inputEl.addEventListener("keyup", (e) => {
    if (isComposingKey(e)) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
      refreshSuggest();
    }
  });

  inputEl.addEventListener(
    "keydown",
    (e) => {
      if (isComposingKey(e)) return;
      if (suggestState?.kind === "file" && fileState !== null) {
        if (e.key === "Escape" && suggestEl.classList.contains("hidden")) {
          closeSuggest();
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          const action = fileSuggestEnter(fileState, Date.now());
          if (action === "commit" || action === "hold" && isComposerSendKey(e)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (action === "commit") commitSuggest(fileState.selected);
            return;
          }
          closeSuggest();
          return;
        }
      }
      if (!suggestState || suggestEl.classList.contains("hidden")) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (suggestState.items.length > 0) selectSuggest((suggestState.selected + 1) % suggestState.items.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (suggestState.items.length > 0) selectSuggest(((suggestState.selected < 0 ? 0 : suggestState.selected) - 1 + suggestState.items.length) % suggestState.items.length);
      } else if (e.key === "Enter" || e.key === "Tab") {
        if (suggestState.items.length > 0) {
          e.preventDefault();
          e.stopImmediatePropagation();
          commitSuggest(suggestState.selected);
        } else {
          closeSuggest();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeSuggest();
      }
    },
    true
  );
}
