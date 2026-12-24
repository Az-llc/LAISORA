import * as l10n from "@vscode/l10n";
import type { AskBlock } from "../ask-parser";
import { parseMarkdown } from "../markdown-ast";
import type { AskMarks, TodoAskSourceMessage, TodoAskSourceMessageEnvelope, TodoAskSourceRef, TodoAskWhere, TodoTabItem, WebviewToHost } from "../protocol";
import { todoButton } from "./todo-edit";
import { askStale, askStateLookup, createYouItems, isDeclaredAsk, isWaitingYouItem, nextAskStaleAt, type AskIdentity, type AskStale, type AskStateKey, type YouItem, type YouItemsReader } from "./you-items";
import { askStaleLabel, youKindLabel, youSquare } from "./you-list";
import { element as el } from "./element";
import { listenerSet } from "../listener-set";

export const TODO_ASK_OPEN_WAIT_MS = 60_000;
const TODO_ASK_JUMP_POLL_MS = 500;

export function askNodesIn(text: string): Array<{ ask: AskBlock; offset: number }> {
  const found: Array<{ ask: AskBlock; offset: number }> = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) { for (const entry of value) visit(entry); return; }
    if (typeof value !== "object" || value === null) return;
    const node = value as Record<string, unknown>;
    if (node.type === "ask") { found.push({ ask: node.ask as AskBlock, offset: node.offset as number }); return; }
    for (const child of Object.values(node)) if (typeof child === "object" && child !== null) visit(child);
  };
  visit(parseMarkdown(text));
  return found.sort((a, b) => a.offset - b.offset);
}

export interface AskCheckState {
  readonly checked: Readonly<Record<string, readonly boolean[]>>;
  readonly checkedTags: Readonly<Record<string, string>>;
  readonly checkedPosted?: Readonly<Record<string, true>>;
}

export type SavedMessageAskState = AskMarks;

let sharedTicked: ReadonlySet<string> = new Set();
let linkedAskTabs: ReadonlySet<string> = new Set();
const askSharingListeners = listenerSet();

export function onAskCheckSharing(listener: () => void): () => void {
  return askSharingListeners.subscribe(listener);
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every(value => b.has(value));
}

function setAskCheckSharing(ticked: ReadonlySet<string>, linked: ReadonlySet<string>): boolean {
  if (sameSet(ticked, sharedTicked) && sameSet(linked, linkedAskTabs)) return false;
  sharedTicked = ticked;
  linkedAskTabs = linked;
  askSharingListeners.notify();
  return true;
}

export function isAskTabLinked(tabId: string): boolean {
  return linkedAskTabs.has(tabId);
}

export interface AskCheckReading { readonly ticks: readonly boolean[]; readonly resolved: boolean; readonly post: boolean }

export interface OwnAskChecks { readonly steps: readonly boolean[]; readonly posted: boolean }

export function readAskCheck(stepCount: number, own: OwnAskChecks | undefined, linked: boolean, marked: boolean): AskCheckReading {
  if (linked && marked) return { ticks: Array.from({ length: stepCount }, () => true), resolved: true, post: false };
  const ticks = Array.from({ length: stepCount }, (_, step) => own?.steps[step] === true);
  const complete = stepCount > 0 && ticks.every(Boolean);
  return { ticks, resolved: !linked && complete, post: linked && complete && own?.posted !== true };
}

export function askCheckReading(key: AskStateKey | undefined, stepCount: number, own: OwnAskChecks | undefined, linked: boolean): AskCheckReading {
  return readAskCheck(stepCount, own, linked && key !== undefined, key !== undefined && sharedTicked.has(key.message));
}

export function ownAskChecks(key: AskStateKey | undefined, local: AskCheckState): OwnAskChecks | undefined {
  const found = key === undefined ? undefined : askStateLookup(key, local.checked, local.checkedTags);
  return found === undefined ? undefined : { steps: found.value, posted: local.checkedPosted?.[found.message] === true };
}

export function recordAskStore(sessionId: string, messages: readonly TodoAskSourceMessage[], saved: SavedMessageAskState) {
  const store = createYouItems(`record:${sessionId}`, { messages: saved.dismissed, resolvedMessages: saved.resolved }, (replyId) => ({ message: replyId, start: 0 }));
  const checks: string[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      store.reply(message.uuid, message.timestamp, undefined, undefined, message.text, message.remote === true);
      continue;
    }
    for (const { ask, offset } of askNodesIn(message.text)) {
      const anchor = store.ask(ask, { replyId: message.uuid, offset, createdAt: message.timestamp });
      if (ask.kind === "check") checks.push(anchor);
    }
  }
  const retick = (local: AskCheckState): void => {
    for (const anchor of checks) {
      const key = store.stateKeyOf(anchor);
      const steps = store.reader.get().find(item => item.anchor.id === anchor)?.steps?.length ?? 0;
      store.tick(anchor, askCheckReading(key, steps, ownAskChecks(key, local), true).resolved);
    }
  };
  retick(saved);
  return Object.assign(store, { retick });
}

export interface TodoAskTabView {
  readonly items: readonly YouItem[];
  messageOf(item: YouItem): string | undefined;
}

export interface TodoAskRecordView extends TodoAskTabView {
  readonly endedAt: number;
}

function withTabState(item: YouItem, tab: YouItem): YouItem {
  const { resolvedAt: _resolvedAt, resolution: _resolution, ...rest } = item;
  return { ...rest, ...(tab.resolvedAt !== undefined ? { resolvedAt: tab.resolvedAt } : {}), ...(tab.resolution !== undefined ? { resolution: tab.resolution } : {}) };
}

export function todoAskTabMerge(record: TodoAskRecordView | undefined, tabs: readonly TodoAskTabView[]): { record: YouItem[]; tabs: YouItem[][] } {
  if (record === undefined) return { record: [], tabs: tabs.map(tab => [...tab.items]) };
  const keys = new Set(record.items.flatMap(item => record.messageOf(item) ?? []));
  const shown = new Map<string, YouItem>();
  const added = tabs.map(tab => tab.items.filter(item => {
    if (!isDeclaredAsk(item)) return true;
    const key = tab.messageOf(item);
    if (key === undefined) return item.createdAt > record.endedAt;
    if (!keys.has(key)) return true;
    shown.set(key, item);
    return false;
  }));
  const merged = record.items.map(item => {
    const key = record.messageOf(item);
    const tab = key === undefined ? undefined : shown.get(key);
    return tab === undefined ? item : withTabState(item, tab);
  });
  return { record: merged, tabs: added };
}

export type TodoAskOrigin =
  | { readonly kind: "tab"; readonly tabId: string; readonly sessionId?: string; readonly title: string }
  | { readonly kind: "record"; readonly sessionId: string; readonly where: TodoAskWhere; readonly title?: string };

export interface TodoAskEntry {
  readonly origin: TodoAskOrigin;
  readonly items: readonly YouItem[];
  readonly message?: (item: YouItem) => string | undefined;
}

export interface TodoAskSource {
  readonly itemId: string;
  readonly entries: readonly TodoAskEntry[];
  readonly unreadable?: boolean;
}


export interface TodoAskRow {
  readonly key: string;
  readonly itemId: string;
  readonly item: YouItem;
  readonly origin: TodoAskOrigin;
  readonly message?: string;
  readonly answerOnly: boolean;
  readonly stale: AskStale | null;
}

const originKey = (origin: TodoAskOrigin): string => origin.kind === "tab" ? `tab:${origin.tabId}` : `record:${origin.sessionId}`;

function conversationItems(entries: readonly TodoAskEntry[]): (entry: TodoAskEntry) => readonly YouItem[] {
  const recordHere = entries.find(({ origin }) => origin.kind === "record" && origin.where === "here");
  const unnamedTab = entries.find(({ origin }) => origin.kind === "tab" && origin.sessionId === undefined);
  const recordOpen = recordHere !== undefined && entries.some(({ origin }) => origin.kind === "tab" && origin.sessionId === recordHere.origin.sessionId);
  const keyOf = (entry: TodoAskEntry): string =>
    entry === unnamedTab && recordHere !== undefined && !recordOpen ? keyOf(recordHere) : entry.origin.sessionId ?? originKey(entry.origin);
  const pooled = new Map<string, YouItem[]>();
  for (const entry of entries) pooled.set(keyOf(entry), [...(pooled.get(keyOf(entry)) ?? []), ...entry.items]);
  return entry => pooled.get(keyOf(entry)) ?? [];
}

export function todoAskRows(sources: readonly TodoAskSource[], now: number): { byItem: Map<string, TodoAskRow[]>; count: number; nextStaleAt: number | null; unreadable: Set<string> } {
  const byItem = new Map<string, TodoAskRow[]>();
  const unreadable = new Set<string>();
  let count = 0;
  for (const source of sources) {
    if (source.unreadable) unreadable.add(source.itemId);
    const siblingsOf = conversationItems(source.entries);
    for (const entry of source.entries) {
      const siblings = siblingsOf(entry);
      for (const item of entry.items) {
        if (!isWaitingYouItem(item)) continue;
        let rows = byItem.get(source.itemId);
        if (!rows) byItem.set(source.itemId, rows = []);
        const stale = askStale(item, siblings, now);
        const message = entry.message?.(item);
        rows.push({ key: `${originKey(entry.origin)}|${item.id}`, itemId: source.itemId, item, origin: entry.origin, ...(message !== undefined ? { message } : {}),
          answerOnly: item.anchor.approvalRef !== undefined, stale });
        if (stale) continue;
        count++;
      }
    }
  }
  for (const rows of byItem.values()) rows.sort((a, b) => Number(a.stale !== null) - Number(b.stale !== null) || a.item.createdAt - b.item.createdAt || a.key.localeCompare(b.key));
  return { byItem, count, nextStaleAt: nextAskStaleAt(sources.flatMap(source => source.entries.flatMap(entry => entry.items)), now), unreadable };
}

export interface TodoAskTab {
  readonly tabId: string;
  readonly sessionId?: string;
  readonly title: string;
  readonly reader: YouItemsReader;
  messageOf(item: YouItem): string | undefined;
}

export type TodoAskHistoryState = "loading" | "done" | "failed";

export interface TodoAskHost {
  tabs(): readonly TodoAskTab[];
  open(tabId: string, item: YouItem): void;
  activate(tabId: string): void;
  dismiss(tabId: string, item: YouItem): void;
  findByMessage(tabId: string, message: string): YouItem | undefined;
  historyState(tabId: string): TodoAskHistoryState;
  applyDismissals(messages: readonly string[]): void;
  persistDismissals(identities: readonly AskIdentity[]): void;
  savedState(): SavedMessageAskState;
  notice(text: string): void;
  post(message: WebviewToHost): void;
}

type RecordStore = ReturnType<typeof recordAskStore>;

interface PendingJump {
  readonly sessionId: string;
  readonly message: string;
  readonly openBy: number;
  activated?: string;
}

let closedInTodo: ReadonlySet<string> = new Set();
const closedInTodoListeners = listenerSet();

export function todoAsksClosedInTodo(): ReadonlySet<string> {
  return closedInTodo;
}

export function onTodoAsksClosedInTodo(listener: () => void): () => void {
  return closedInTodoListeners.subscribe(listener);
}

function setClosedInTodo(messages: Iterable<string>): void {
  const next = new Set(messages);
  if (next.size === closedInTodo.size && [...next].every(message => closedInTodo.has(message))) return;
  closedInTodo = next;
  closedInTodoListeners.notify();
}

export class TodoAskBoard {
  private dismissingInTodo = false;
  private readonly todoDismissedContent = new Set<string>();
  private tabItems: readonly TodoTabItem[] = [];
  private refs: readonly TodoAskSourceRef[] = [];
  private dismissals = new Set<string>();
  private readonly records = new Map<string, { key: string; endedAt: number; store: RecordStore }>();
  private readonly failed = new Set<string>();
  private readonly requested = new Map<string, { requestId: number; key: string }>();
  private requestSeq = 0;
  private readonly subscriptions = new Map<string, { reader: YouItemsReader; unsubscribe: () => void }>();
  private pending: PendingJump | null = null;
  private pendingTimer: ReturnType<typeof setInterval> | undefined;
  private scheduled = false;

  constructor(private readonly host: TodoAskHost, private readonly changed: () => void) {}

  apply(tabItems: readonly TodoTabItem[], refs: readonly TodoAskSourceRef[], dismissals: readonly string[], closed: readonly string[], ticked: readonly string[]): void {
    setClosedInTodo(closed);
    if (setAskCheckSharing(new Set(ticked), new Set(tabItems.map(entry => entry.tabId)))) this.retickRecords();
    this.tabItems = tabItems;
    this.refs = refs;
    const wanted = new Map(refs.map(ref => [ref.sessionId, ref]));
    for (const sessionId of [...this.records.keys(), ...this.requested.keys(), ...this.failed]) {
      if (wanted.has(sessionId)) continue;
      this.records.delete(sessionId);
      this.requested.delete(sessionId);
      this.failed.delete(sessionId);
    }
    for (const ref of refs) {
      if (ref.key === null) {
        this.records.delete(ref.sessionId);
        this.requested.delete(ref.sessionId);
        this.failed.add(ref.sessionId);
        continue;
      }
      if (this.records.get(ref.sessionId)?.key === ref.key || this.requested.get(ref.sessionId)?.key === ref.key) continue;
      const requestId = ++this.requestSeq;
      this.requested.set(ref.sessionId, { requestId, key: ref.key });
      this.host.post({ type: "todoAskSourceRequest", sessionId: ref.sessionId, requestId });
    }
    const added = dismissals.filter(message => !this.dismissals.has(message));
    this.dismissals = new Set(dismissals);
    if (added.length > 0) this.spreadDismissals(added);
    this.syncTabs();
    this.tryJump();
  }

  clear(): void {
    setAskCheckSharing(new Set(), new Set());
    this.tabItems = [];
    this.refs = [];
    this.dismissals.clear();
    this.todoDismissedContent.clear();
    setClosedInTodo([]);
    this.records.clear();
    this.failed.clear();
    this.requested.clear();
    this.stopJump();
    for (const entry of this.subscriptions.values()) entry.unsubscribe();
    this.subscriptions.clear();
  }

  receive(message: TodoAskSourceMessageEnvelope): void {
    if (this.requested.get(message.sessionId)?.requestId !== message.requestId) return;
    this.requested.delete(message.sessionId);
    if (message.key === null) {
      this.records.delete(message.sessionId);
      this.failed.add(message.sessionId);
    } else {
      this.failed.delete(message.sessionId);
      const saved = this.host.savedState();
      this.records.set(message.sessionId, { key: message.key, endedAt: message.endedAt,
        store: recordAskStore(message.sessionId, message.messages, { ...saved, dismissed: [...saved.dismissed, ...this.dismissals] }) });
    }
    this.schedule();
    this.tryJump();
  }

  noteTabDismissal(tabId: string, identity: AskIdentity): void {
    const itemId = this.tabItems.find(entry => entry.tabId === tabId)?.itemId;
    if (this.dismissingInTodo && identity.message === undefined) this.todoDismissedContent.add(identity.content);
    if (identity.message === undefined || itemId === undefined) return;
    const place = this.dismissingInTodo || this.todoDismissedContent.delete(identity.content) ? "todo" : "chat";
    this.dismissals.add(identity.message);
    if (place === "todo") setClosedInTodo([...closedInTodo, identity.message]);
    for (const record of this.records.values()) record.store.dismissMessages([identity.message]);
    this.host.post({ type: "todoAskDismiss", itemId, message: identity.message, place });
    this.schedule();
  }

  noteTabCheck(tabId: string, key: AskStateKey, steps: readonly boolean[]): void {
    const itemId = this.tabItems.find(entry => entry.tabId === tabId)?.itemId;
    if (itemId === undefined) return;
    const complete = steps.length > 0 && steps.every(Boolean);
    if (complete === sharedTicked.has(key.message)) return;
    const next = new Set(sharedTicked);
    if (complete) next.add(key.message); else next.delete(key.message);
    if (setAskCheckSharing(next, linkedAskTabs)) this.retickRecords();
    this.host.post(complete ? { type: "todoAskDismiss", itemId, message: key.message, place: "ticked" } : { type: "todoAskUntick", itemId, message: key.message });
    this.schedule();
  }

  private retickRecords(): void {
    const local = this.host.savedState();
    for (const record of this.records.values()) record.store.retick(local);
  }

  rereadMarks(): void {
    const local = this.host.savedState();
    for (const record of this.records.values()) record.store.adoptSaved({ messages: local.dismissed, resolvedMessages: local.resolved });
    this.retickRecords();
    this.schedule();
  }

  syncTabs(): void {
    const tabs = this.host.tabs();
    const present = new Set(tabs.map(tab => tab.tabId));
    for (const [tabId, entry] of this.subscriptions) {
      if (present.has(tabId)) continue;
      entry.unsubscribe();
      this.subscriptions.delete(tabId);
    }
    let added = false;
    for (const tab of tabs) {
      const known = this.subscriptions.get(tab.tabId);
      if (known?.reader === tab.reader) continue;
      known?.unsubscribe();
      added = true;
      this.subscriptions.set(tab.tabId, { reader: tab.reader, unsubscribe: tab.reader.subscribe(() => this.onTabItems()) });
    }
    if (added && this.dismissals.size > 0) this.host.applyDismissals([...this.dismissals]);
    this.schedule();
  }

  rows(liveItemIds: ReadonlySet<string>, now: number): ReturnType<typeof todoAskRows> {
    const tabs = new Map(this.host.tabs().map(tab => [tab.tabId, tab]));
    const tabsOf = new Map<string, TodoAskTab[]>();
    for (const entry of this.tabItems) {
      const tab = tabs.get(entry.tabId);
      if (!tab) continue;
      const list = tabsOf.get(entry.itemId) ?? [];
      list.push(tab);
      tabsOf.set(entry.itemId, list);
    }
    const refOf = new Map(this.refs.map(ref => [ref.itemId, ref]));
    const sources: TodoAskSource[] = [];
    for (const itemId of new Set([...refOf.keys(), ...tabsOf.keys()])) {
      if (!liveItemIds.has(itemId)) continue;
      const ref = refOf.get(itemId);
      const record = ref ? this.records.get(ref.sessionId) : undefined;
      const itemTabs = tabsOf.get(itemId) ?? [];
      const recordTab = ref && itemTabs.find(tab => tab.sessionId === ref.sessionId);
      const entries: TodoAskEntry[] = [];
      const store = ref && record ? record.store : undefined;
      const message = (item: YouItem) => store?.messageOf(item.anchor.id);
      const merged = todoAskTabMerge(store && record ? { items: store.reader.get(), endedAt: record.endedAt, messageOf: message } : undefined,
        itemTabs.map(tab => ({ items: tab.reader.get(), messageOf: (item: YouItem) => tab.messageOf(item) })));
      if (ref && store) {
        entries.push({ origin: { kind: "record", sessionId: ref.sessionId, where: ref.where, ...(recordTab ? { title: recordTab.title } : {}) },
          items: merged.record, message });
      }
      itemTabs.forEach((tab, index) => entries.push({ origin: { kind: "tab", tabId: tab.tabId, ...(tab.sessionId !== undefined ? { sessionId: tab.sessionId } : {}), title: tab.title }, items: merged.tabs[index] }));
      sources.push({ itemId, entries, unreadable: ref !== undefined && ref.where !== "here" && this.failed.has(ref.sessionId) });
    }
    return todoAskRows(sources, now);
  }

  answer(row: TodoAskRow): void {
    if (row.origin.kind === "tab") {
      this.host.open(row.origin.tabId, row.item);
      return;
    }
    if (row.message === undefined) return;
    this.stopJump();
    this.pending = { sessionId: row.origin.sessionId, message: row.message, openBy: Date.now() + TODO_ASK_OPEN_WAIT_MS };
    this.pendingTimer = setInterval(() => this.tryJump(), TODO_ASK_JUMP_POLL_MS);
    this.host.post({ type: "todoOpenConversation", itemId: row.itemId, fresh: false });
    this.tryJump();
  }

  done(row: TodoAskRow): void {
    if (row.answerOnly) return;
    if (row.origin.kind === "tab") {
      this.dismissingInTodo = true;
      try { this.host.dismiss(row.origin.tabId, row.item); } finally { this.dismissingInTodo = false; }
      return;
    }
    const message = row.message;
    if (message === undefined) return;
    const store = this.records.get(row.origin.sessionId)?.store;
    const identity = store?.dismiss(row.item.id);
    this.dismissals.add(message);
    if (identity !== undefined) this.host.persistDismissals([identity]);
    setClosedInTodo([...closedInTodo, message]);
    this.host.applyDismissals([message]);
    this.host.post({ type: "todoAskDismiss", itemId: row.itemId, message, place: "todo" });
    this.schedule();
  }

  private spreadDismissals(messages: readonly string[]): void {
    for (const record of this.records.values()) record.store.dismissMessages(messages);
    this.host.applyDismissals(messages);
    this.schedule();
  }

  private stopJump(): void {
    clearInterval(this.pendingTimer);
    this.pendingTimer = undefined;
    this.pending = null;
  }

  private tryJump(): void {
    const pending = this.pending;
    if (pending === null) return;
    const tabId = this.host.tabs().find(tab => tab.sessionId === pending.sessionId && this.subscriptions.has(tab.tabId))?.tabId;
    if (tabId === undefined) {
      if (Date.now() <= pending.openBy) return;
      this.stopJump();
      this.host.notice(l10n.t("The conversation of this question did not open in this window."));
      return;
    }
    if (pending.activated !== tabId) {
      pending.activated = tabId;
      this.host.activate(tabId);
    }
    const item = this.host.findByMessage(tabId, pending.message);
    if (item) {
      this.stopJump();
      setTimeout(() => this.host.open(tabId, item), 0);
      return;
    }
    if (this.host.historyState(tabId) === "loading") return;
    this.stopJump();
    this.host.notice(l10n.t("This question could not be found in the conversation's history. Look for it in the conversation."));
  }

  private onTabItems(): void {
    this.tryJump();
    this.schedule();
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.changed();
    });
  }
}

export function todoAskOriginLabel(origin: TodoAskOrigin): string {
  if (origin.kind === "tab" || origin.title !== undefined) return l10n.t("Conversation “{0}”", origin.title!);
  return origin.where === "elsewhere" ? l10n.t("Open in another window") : origin.where === "here" ? l10n.t("Open conversation") : l10n.t("Closed conversation");
}

export interface TodoAskActions {
  answer(row: TodoAskRow): void;
  done(row: TodoAskRow): void;
}

function focusAfterRemoval(node: HTMLElement): void {
  let next: Element | null = node.nextElementSibling;
  while (next && !next.classList.contains("todo-ask") && !next.classList.contains("todo-row")) next = next.nextElementSibling;
  const target = next?.classList.contains("todo-ask") ? next.querySelector<HTMLElement>("[data-focus-key]") : null;
  let row: Element | null = node.previousElementSibling;
  while (row && !row.classList.contains("todo-row")) row = row.previousElementSibling;
  const key = (target ?? (row as HTMLElement | null))?.dataset.focusKey;
  if (key === undefined) return;
  setTimeout(() => document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)?.focus(), 0);
}

export function todoAskNoteEl(text: string, depth: number): HTMLElement {
  const node = el("div", "todo-ask todo-ask-note", text);
  node.setAttribute("role", "listitem");
  node.style.setProperty("--todo-depth", String(depth));
  return node;
}

export function todoAskRowEl(row: TodoAskRow, depth: number, actions: TodoAskActions, focusKey: (kind: string, id: string) => string): HTMLElement {
  const node = el("div", `todo-ask${row.stale ? " stale" : ""}`);
  node.setAttribute("role", "listitem");
  node.style.setProperty("--todo-depth", String(depth));
  node.dataset.askKey = row.key;
  const square = youSquare();
  const meta = el("div", "todo-ask-meta");
  if (row.stale) {
    const tag = el("span", "todo-ask-stale", askStaleLabel());
    tag.title = row.stale === "age"
      ? l10n.t("Asked a week or more ago and still not answered. It is not counted as waiting; mark it as done if it is settled.")
      : l10n.t("The conversation has moved on since this question. It is not counted as waiting; mark it as done if it is settled.");
    meta.append(tag);
  }
  meta.append(el("span", "todo-ask-src", todoAskOriginLabel(row.origin)));
  const acts = el("div", "todo-ask-acts");
  const answer = todoButton("todo-link", l10n.t("Answer in the conversation"), () => actions.answer(row),
    l10n.t("Go to this question in its conversation and answer there"));
  answer.dataset.focusKey = focusKey("ask-answer", row.key);
  acts.append(answer);
  if (!row.answerOnly) {
    const done = todoButton("todo-link", l10n.t("Mark as done"), () => {
      focusAfterRemoval(node);
      actions.done(row);
    }, l10n.t("Close without answering (when it was settled elsewhere). It closes in its conversation too, in every window."));
    done.dataset.focusKey = focusKey("ask-done", row.key);
    acts.append(done);
  }
  node.append(square, el("span", "you-kind", youKindLabel(row.item)), el("div", "todo-ask-q", row.item.title), meta, acts);
  return node;
}
