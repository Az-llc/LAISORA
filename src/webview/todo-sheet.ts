import { isComposingKey } from "./composing";
import * as l10n from "@vscode/l10n";
import { type TodoEdit, type TodoListItem } from "../protocol";
import { TODO_ESTIMATE_PATTERN, TODO_TAGS_MAX, TODO_TITLE_MAX, TODO_WAITING_MAX, type TodoPriority, type TodoState } from "../todo-model";
import {
  TODO_FIELD_LABELS,
  todoButton,
  todoCloseButton,
  todoFieldGrid,
  todoGroupSelect,
  todoNewTitlePlaceholder,
  todoOverlayTop,
  todoParentSelect,
  todoEstimateField,
  todoRepeatSelect,
  todoScheduleRows,
  todoTagsField,
  todoTitleLabel,
  todoWaitingField,
  todoWhereParts,
  todoMemoArea,
  type TodoFieldKey,
} from "./todo-edit";
import { todoInsertPosition, type TodoInsertSlot } from "./todo-rows";
import { element as el, focusAtEnd, labelledElement, textInput } from "./element";

export interface TodoSheetDraft {
  title: string;
  parentId: string | null;
  group: string | null;
  before: string | null;
  state: TodoState;
  priority: TodoPriority | "";
  start: string;
  due: string;
  userMemo: string;
  waiting: string;
  repeat: string;
  estimate: string;
  tags: string;
}

export interface TodoSheetHost {
  items(): readonly TodoListItem[];
  groups(): readonly string[];
  numberOf(id: string): string;
  send(edit: TodoEdit, done: (ok: boolean) => void): void;
  closed(draft: TodoSheetDraft | null): void;
}

export function blankTodoSheetDraft(seed: Partial<TodoSheetDraft> = {}): TodoSheetDraft {
  return { title: "", parentId: null, group: null, before: null, state: "todo", priority: "", start: "", due: "", userMemo: "",
    waiting: "", repeat: "", estimate: "", tags: "", ...seed };
}

export function todoSheetEdit(draft: TodoSheetDraft, items: readonly TodoListItem[]): Extract<TodoEdit, { kind: "add" }> | null {
  const title = draft.title.trim();
  if (!title) return null;
  const parentId = draft.parentId !== null && items.some(item => item.id === draft.parentId) ? draft.parentId : null;
  const group = parentId === null ? draft.group : null;
  const slot: TodoInsertSlot = { parentId, group, before: draft.before };
  const position = todoInsertPosition(items, slot);
  const state = draft.state;
  const priority = draft.priority || undefined;
  const due = draft.due || undefined;
  return {
    kind: "add", parentId, title,
    ...(group ? { group } : {}), ...(due ? { due } : {}), ...(draft.start ? { start: draft.start } : {}),
    ...(priority ? { priority } : {}), ...(state !== "todo" ? { state } : {}),
    ...(draft.userMemo.trim() ? { userMemo: draft.userMemo } : {}), ...(position !== undefined ? { position } : {}),
    ...(draft.waiting.trim() ? { waiting: draft.waiting.trim().slice(0, TODO_WAITING_MAX) } : {}), ...(draft.repeat ? { repeat: draft.repeat } : {}),
    ...(TODO_ESTIMATE_PATTERN.test(draft.estimate.trim()) ? { estimate: draft.estimate.trim() } : {}),
    ...(draft.tags.trim() ? { tags: draft.tags.trim().slice(0, TODO_TAGS_MAX) } : {}),
  };
}

export class TodoAddSheet {
  readonly root: HTMLElement;
  private draft: TodoSheetDraft | null = null;
  private keep = false;
  private added: string[] = [];
  private pending = false;

  constructor(private readonly host: TodoSheetHost) {
    this.root = labelledElement("aside", "todo-sheet", "dialog", l10n.t("Add an item"));
    this.root.hidden = true;
    this.root.addEventListener("keydown", (e) => this.onKey(e));
  }

  open(draft: TodoSheetDraft): void {
    this.draft = draft;
    this.added = [];
    this.pending = false;
    this.root.hidden = false;
    this.root.style.top = `${todoOverlayTop()}px`;
    this.render();
    this.focusTitle();
  }

  close(cancelled: boolean): void {
    const draft = this.draft;
    if (!draft) return;
    this.draft = null;
    this.root.hidden = true;
    this.root.replaceChildren();
    this.host.closed(cancelled && draft.title.trim() ? draft : null);
  }

  setVisible(visible: boolean): void {
    this.root.hidden = !visible || this.draft === null;
  }

  private focusTitle(): void {
    const input = this.root.querySelector<HTMLInputElement>(".todo-sheet-title");
    if (!input) return;
    focusAtEnd(input);
  }

  private onKey(e: KeyboardEvent): void {
    if (isComposingKey(e)) return;
    const target = e.target as HTMLElement;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.close(true);
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey || target.matches("input:not([type=checkbox])"))) {
      e.preventDefault();
      this.submit();
    }
  }

  private submit(): void {
    const draft = this.draft;
    if (!draft || this.pending) return;
    const edit = todoSheetEdit(draft, this.host.items());
    if (!edit) return;
    this.pending = true;
    this.host.send(edit, ok => {
      this.pending = false;
      if (!ok || this.draft !== draft) return;
      if (!this.keep) {
        this.close(false);
        return;
      }
      this.added = [...this.added, edit.title];
      draft.title = "";
      this.render();
      this.focusTitle();
    });
  }

  private render(): void {
    const draft = this.draft;
    if (!draft) return;
    const focused = this.root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.sheetKey : undefined;
    const rerender = () => this.render();
    const scroll = el("div", "todo-sheet-scroll");
    const head = el("header", "todo-sheet-head");
    const heading = el("h2", "todo-where todo-sheet-heading");
    heading.append(...todoWhereParts(l10n.t("Add"), l10n.t("New item")));
    head.append(heading, todoCloseButton(() => this.close(true)));

    const titleLabel = el("label", "todo-sheet-field");
    const titleCaption = el("span", "todo-fl", todoTitleLabel());
    const title = textInput("todo-sheet-title", { maxLength: TODO_TITLE_MAX, placeholder: todoNewTitlePlaceholder(), autocomplete: "off" });
    title.value = draft.title;
    title.dataset.sheetKey = "title";
    title.addEventListener("input", () => {
      draft.title = title.value;
      save.disabled = !title.value.trim();
    });
    titleLabel.append(titleCaption, title);
    scroll.append(titleLabel, this.fields(draft, rerender));
    if (this.added.length) {
      const list = el("div", "todo-sheet-added");
      list.append(el("span", "todo-fl", l10n.t("Added in a row: {0}", this.added.length)));
      const ol = el("ol", "");
      for (const entry of this.added) ol.append(el("li", "", entry));
      list.append(ol);
      scroll.append(list);
    }

    const foot = el("div", "todo-sheet-foot");
    const save = todoButton("todo-sheet-btn primary", l10n.t("Add"), () => this.submit(), l10n.t("Add (Enter)"));
    save.disabled = !draft.title.trim();
    const keepLabel = el("label", "todo-sheet-keep");
    const keep = el("input", "");
    keep.type = "checkbox";
    keep.checked = this.keep;
    keep.dataset.sheetKey = "keep";
    keep.addEventListener("change", () => { this.keep = keep.checked; });
    keepLabel.append(keep, document.createTextNode(l10n.t("Keep adding")));
    foot.append(save, keepLabel);
    this.root.replaceChildren(head, scroll, foot);
    if (focused) this.root.querySelector<HTMLElement>(`[data-sheet-key="${CSS.escape(focused)}"]`)?.focus();
  }

  private fields(draft: TodoSheetDraft, rerender: () => void): HTMLElement {
    const { grid, field: row } = todoFieldGrid("todo-fg todo-sheet-fields");
    const field = (key: TodoFieldKey, ...controls: HTMLElement[]) => {
      controls[0].dataset.sheetKey = key;
      row(TODO_FIELD_LABELS[key](), ...controls);
    };
    const items = this.host.items();
    for (const [key, control] of todoScheduleRows({ state: draft.state, priority: draft.priority, start: draft.start || undefined, due: draft.due || undefined }, {
      state: state => { draft.state = state; rerender(); },
      priority: priority => { draft.priority = priority; rerender(); },
      start: start => { draft.start = start ?? ""; rerender(); },
      due: due => { draft.due = due ?? ""; rerender(); },
    })) field(key, control);
    if (draft.parentId === null) {
      field("group", todoGroupSelect(draft.group ?? undefined, this.host.groups(), group => { if (draft.group !== group) draft.before = null; draft.group = group; rerender(); }));
    } else {
      field("group", el("span", "todo-ro", l10n.t("Follows the parent")));
    }
    field("parent", todoParentSelect(items, id => this.host.numberOf(id), draft.parentId, null, parentId => {
      draft.parentId = parentId;
      draft.before = null;
      rerender();
    }));
    const memo = todoMemoArea("todo-sheet-memo", 3, draft.userMemo);
    memo.addEventListener("input", () => { draft.userMemo = memo.value; });
    field("waiting", todoWaitingField(draft.waiting, value => { draft.waiting = value; }));
    field("repeat", todoRepeatSelect(draft.repeat, value => { draft.repeat = value; }));
    field("estimate", todoEstimateField(draft.estimate, value => { draft.estimate = value; }));
    field("tags", todoTagsField(draft.tags, value => { draft.tags = value; }));
    field("memo", memo);
    return grid;
  }
}
