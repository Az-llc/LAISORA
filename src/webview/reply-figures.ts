import * as l10n from "@vscode/l10n";
import type { MdListNode, MdNode, MdTableNode } from "../markdown-ast";
import { CHANGE_ARROW, FLOW_MARKS, GRADE_MARKS, NOTE_SEPARATOR, RECOMMENDED_WORDS, STATUS_MARKS } from "../reply-figure-syntax";
import { element } from "./element";

export type Inline = readonly MdNode[];
export type StatusState = "ok" | "ng" | "you" | "wait";
export type FlowState = "done" | "now" | "todo";
export type CompareGrade = "good" | "mid" | "bad";

export interface StatusRow { state: StatusState; name: Inline; note: Inline }
export interface ChangePair { before: Inline; after: Inline; removed: [number, number]; added: [number, number] }
export interface CompareCell { mark: string; grade: CompareGrade; criterion: Inline; note: Inline }
export interface CompareOption { title: Inline; recommended: boolean; cells: CompareCell[] }
export interface FlowStep { state: FlowState; title: Inline; meta: Inline; metaText: string }

export type ReplyFigure =
  | { kind: "status"; rows: StatusRow[] }
  | { kind: "change"; pairs: ChangePair[] }
  | { kind: "compare"; options: CompareOption[] }
  | { kind: "flow"; start: number; steps: FlowStep[] };

export type InlineRenderer = (nodes: Inline, into: HTMLElement) => void;

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const markClass = (marks: readonly string[]): string => `[${marks.map(escape).join("")}]`;
const STATUS_MARK = new RegExp(`^(${markClass(Object.values(STATUS_MARKS))})\\s+`);
const FLOW_MARK = new RegExp(`^(${markClass(Object.values(FLOW_MARKS))})\\s+`);
const ANY_ITEM_MARK = new RegExp(`^${markClass([...Object.values(STATUS_MARKS), ...Object.values(FLOW_MARKS)])}`);
const COMPARE_MARK = new RegExp(`^(${markClass(Object.values(GRADE_MARKS))})\\s+`);
const COMPARE_GRADES: Record<string, CompareGrade> = { [GRADE_MARKS.best]: "good", [GRADE_MARKS.good]: "good", [GRADE_MARKS.fair]: "mid", [GRADE_MARKS.poor]: "bad" };
const CHANGE_SPLIT = new RegExp(escape(CHANGE_ARROW));
const NOTE_SPLIT = new RegExp(`${escape(NOTE_SEPARATOR)}|:\\s`);
const RECOMMENDED = new RegExp(`\\s*[（(](?:${RECOMMENDED_WORDS.map(escape).join("|")})[）)]\\s*`, "i");
const TAIL_NOTE = /\s*[（(]([^（）()]*)[）)]$/;
const ADDRESSES_YOU = /あなた|\byou\b/i;
const FIGURE_CLASS = "reply-figure";

interface Flat { text: string; plain: boolean[] }
interface Item { nodes: Inline; flat: Flat }

const isInlineWrapper = (node: MdNode): node is Extract<MdNode, { type: "strong" | "em" | "del" | "link" }> =>
  node.type === "strong" || node.type === "em" || node.type === "del" || node.type === "link";

function flatten(nodes: Inline, flat: Flat = { text: "", plain: [] }): Flat {
  const add = (text: string, plain: boolean): void => {
    flat.text += text;
    for (let i = 0; i < text.length; i++) flat.plain.push(plain);
  };
  for (const node of nodes) {
    if (node.type === "text") add(node.value, true);
    else if (node.type === "code_inline") add(node.value, false);
    else if (node.type === "softbreak" || node.type === "hardbreak") add(" ", true);
    else if (isInlineWrapper(node)) flatten(node.children, flat);
  }
  return flat;
}

const itemOf = (nodes: Inline): Item => ({ nodes, flat: flatten(nodes) });

function sliceInline(nodes: Inline, start: number, end: number): MdNode[] {
  const out: MdNode[] = [];
  let pos = 0;
  for (const node of nodes) {
    const from = pos;
    const to = pos + flatten([node]).text.length;
    pos = to;
    if (to === from) {
      if (from >= start && from < end) out.push(node);
      continue;
    }
    if (to <= start || from >= end) continue;
    const a = Math.max(start, from) - from;
    const b = Math.min(end, to) - from;
    if (node.type === "text" || node.type === "code_inline") out.push({ ...node, value: node.value.slice(a, b) });
    else if (isInlineWrapper(node)) {
      const children = sliceInline(node.children, a, b);
      if (children.length > 0) out.push({ ...node, children });
    } else out.push(node);
  }
  return out;
}

function trimmedSlice(item: Item, start: number, end: number): MdNode[] {
  const { text } = item.flat;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return sliceInline(item.nodes, start, end);
}

function plainMatch(flat: Flat, pattern: RegExp, from = 0): RegExpExecArray | null {
  const re = new RegExp(pattern.source, `${pattern.flags.replace("g", "")}g`);
  re.lastIndex = from;
  for (let match = re.exec(flat.text); match !== null; match = re.exec(flat.text)) {
    if (flat.plain.slice(match.index, match.index + match[0].length).every(Boolean)) return match;
    re.lastIndex = match.index + 1;
  }
  return null;
}

function listItems(list: MdListNode): Item[] | null {
  const items: Item[] = [];
  for (const item of list.children) {
    if (item.type !== "list_item" || item.checked !== undefined || item.children.length !== 1) return null;
    const paragraph = item.children[0];
    if (paragraph.type !== "paragraph") return null;
    items.push(itemOf(paragraph.children));
  }
  return items.length > 0 ? items : null;
}

const afterMark = (item: Item, mark: RegExpMatchArray): Item => itemOf(sliceInline(item.nodes, mark[0].length, item.flat.text.length));

function detectStatus(items: readonly Item[]): ReplyFigure | null {
  const rows: StatusRow[] = [];
  for (const item of items) {
    const mark = item.flat.text.match(STATUS_MARK);
    if (!mark) return null;
    const rest = afterMark(item, mark);
    const split = plainMatch(rest.flat, NOTE_SPLIT);
    const end = rest.flat.text.length;
    const noteStart = split === null ? end : split.index + split[0].length;
    const name = trimmedSlice(rest, 0, split === null ? end : split.index);
    const note = trimmedSlice(rest, noteStart, end);
    const state: StatusState = mark[1] === STATUS_MARKS.ok ? "ok" : mark[1] === STATUS_MARKS.ng ? "ng"
      : ADDRESSES_YOU.test(rest.flat.text.slice(noteStart)) ? "you" : "wait";
    rows.push({ state, name, note });
  }
  return { kind: "status", rows };
}

function codePointOffsets(text: string): number[] {
  const offsets = [0];
  for (const char of text) offsets.push(offsets[offsets.length - 1] + char.length);
  return offsets;
}

function diffRanges(before: string, after: string): { removed: [number, number]; added: [number, number] } {
  const a = Array.from(before);
  const b = Array.from(after);
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const ao = codePointOffsets(before);
  const bo = codePointOffsets(after);
  return { removed: [ao[p], ao[a.length - s]], added: [bo[p], bo[b.length - s]] };
}

function detectChange(items: readonly Item[]): ReplyFigure | null {
  const pairs: ChangePair[] = [];
  for (const item of items) {
    const arrow = plainMatch(item.flat, CHANGE_SPLIT);
    if (arrow === null || plainMatch(item.flat, CHANGE_SPLIT, arrow.index + 1) !== null) return null;
    const before = trimmedSlice(item, 0, arrow.index);
    const after = trimmedSlice(item, arrow.index + arrow[0].length, item.flat.text.length);
    const beforeText = flatten(before).text;
    const afterText = flatten(after).text;
    if (beforeText === "" || afterText === "") return null;
    pairs.push({ before, after, ...diffRanges(beforeText, afterText) });
  }
  return { kind: "change", pairs };
}

function detectFlow(items: readonly Item[], start: number): ReplyFigure | null {
  const steps: FlowStep[] = [];
  for (const item of items) {
    const mark = item.flat.text.match(FLOW_MARK);
    if (!mark && ANY_ITEM_MARK.test(item.flat.text)) return null;
    const state: FlowState = mark === null ? "todo" : mark[1] === FLOW_MARKS.done ? "done" : "now";
    const rest = mark === null ? item : afterMark(item, mark);
    const tail = rest.flat.text.match(TAIL_NOTE);
    const tailAt = tail?.index ?? 0;
    if (tail === null || tailAt === 0 || !rest.flat.plain.slice(tailAt).every(Boolean)) {
      steps.push({ state, title: rest.nodes, meta: [], metaText: "" });
      continue;
    }
    const metaStart = tailAt + tail[0].length - tail[1].length - 1;
    steps.push({ state, title: trimmedSlice(rest, 0, tailAt), meta: sliceInline(rest.nodes, metaStart, metaStart + tail[1].length), metaText: tail[1] });
  }
  return steps.some((step) => step.state !== "todo") ? { kind: "flow", start, steps } : null;
}

function detectCompare(table: MdTableNode): ReplyFigure | null {
  const head = table.head.children.map((cell) => itemOf(cell.children));
  if (head.length < 2 || table.body.length === 0) return null;
  const rows = table.body.map((row) => row.children.map((cell) => itemOf(cell.children)));
  if (!rows.every((row) => row.length === head.length && row.slice(1).every((cell) => COMPARE_MARK.test(cell.flat.text)))) return null;
  const options = head.slice(1).map((header, index): CompareOption => {
    const recommended = plainMatch(header.flat, RECOMMENDED);
    const length = header.flat.text.length;
    const title = recommended === null ? header.nodes : [
      ...trimmedSlice(header, 0, recommended.index),
      ...recommended.index > 0 && recommended.index + recommended[0].length < length ? [{ type: "text" as const, value: " " }] : [],
      ...trimmedSlice(header, recommended.index + recommended[0].length, length),
    ];
    return {
      title,
      recommended: recommended !== null,
      cells: rows.map((row) => {
        const cell = row[index + 1];
        const mark = cell.flat.text.match(COMPARE_MARK)!;
        return { mark: mark[1], grade: COMPARE_GRADES[mark[1]], criterion: row[0].nodes, note: afterMark(cell, mark).nodes };
      }),
    };
  });
  return { kind: "compare", options };
}

export function detectReplyFigure(node: MdNode): ReplyFigure | null {
  if (node.type === "table") return detectCompare(node);
  if (node.type !== "list") return null;
  const items = listItems(node);
  if (items === null) return null;
  if (node.ordered) return detectFlow(items, node.start);
  return detectStatus(items) ?? detectChange(items);
}

type Tone = "ok" | "ng" | "you" | "plain" | "solid";

function pill(tone: Tone, label: string, inline?: { nodes: Inline; render: InlineRenderer }): HTMLElement {
  const node = element("span", `rf-pill rf-pill-${tone}`);
  if (tone === "ng") node.append(element("span", "rf-ng-mark", STATUS_MARKS.ng), " ");
  node.append(label);
  inline?.render(inline.nodes, node);
  return node;
}

function inlineElement(className: string, nodes: Inline, render: InlineRenderer): HTMLElement {
  const node = element("span", className);
  render(nodes, node);
  return node;
}

function frame(kind: ReplyFigure["kind"], label: string): HTMLElement {
  const node = element("div", `${FIGURE_CLASS} rf-${kind}`);
  node.setAttribute("role", "group");
  node.setAttribute("aria-label", label);
  return node;
}

function tally(count: number, total: number, label: string): HTMLElement {
  const big = element("div", "rf-big", `${count}/${total}`);
  big.append(element("small", "", label));
  return big;
}

function strip(states: readonly string[]): HTMLElement {
  const node = element("div", "rf-strip");
  node.setAttribute("aria-hidden", "true");
  for (const state of states) node.append(element("i", state));
  return node;
}

function drawStatus(rows: readonly StatusRow[], render: InlineRenderer): HTMLElement {
  const count = (state: StatusState): number => rows.filter((row) => row.state === state).length;
  const figure = frame("status", l10n.t("Status figure"));
  const top = element("div", "rf-top");
  top.append(tally(count("ok"), rows.length, l10n.t("checks passed")), element("span", "rf-spacer"));
  if (count("ng") > 0) top.append(pill("ng", l10n.t("Failed checks: {0}", count("ng"))));
  if (count("you") > 0) top.append(pill("you", l10n.t("Checks waiting for you: {0}", count("you"))));
  if (count("wait") > 0) top.append(pill("plain", l10n.t("Checks waiting: {0}", count("wait"))));
  figure.append(top, strip(rows.map((row) => row.state)));
  const labels: Record<StatusState, string> = { ok: `${STATUS_MARKS.ok} ${l10n.t("passed")}`, ng: l10n.t("failed"), you: l10n.t("waiting for you"), wait: l10n.t("waiting") };
  const tones: Record<StatusState, Tone> = { ok: "ok", ng: "ng", you: "you", wait: "plain" };
  const list = element("div", "rf-st-rows");
  for (const row of rows) {
    const line = element("div", `rf-st-row ${row.state}`);
    const state = element("span", "");
    state.append(pill(tones[row.state], labels[row.state]));
    line.append(state, inlineElement("rf-st-name", row.name, render), inlineElement("rf-st-note", row.note, render));
    list.append(line);
  }
  figure.append(list);
  return figure;
}

function changeCard(className: string, label: string, nodes: Inline, [from, to]: [number, number], changed: () => HTMLElement, render: InlineRenderer): HTMLElement {
  const card = element("div", `rf-ch-card ${className}`);
  card.dataset.label = label;
  render(sliceInline(nodes, 0, from), card);
  if (to > from) {
    const part = changed();
    render(sliceInline(nodes, from, to), part);
    card.append(part);
  }
  render(sliceInline(nodes, to, flatten(nodes).text.length), card);
  return card;
}

function drawChange(pairs: readonly ChangePair[], render: InlineRenderer): HTMLElement {
  const figure = frame("change", l10n.t("Change figure"));
  const grid = element("div", "rf-ch-grid");
  const before = l10n.t("as it is now");
  const after = l10n.t("after the change");
  const beforeLabel = element("div", "rf-ch-col-label");
  beforeLabel.append(pill("plain", before));
  const afterLabel = element("div", "rf-ch-col-label");
  afterLabel.append(pill("plain", after));
  grid.append(beforeLabel, element("div", "rf-ch-col-label"), afterLabel);
  for (const pair of pairs) {
    const arrow = element("div", "rf-ch-arrow");
    arrow.setAttribute("aria-hidden", "true");
    arrow.append(element("span", "", CHANGE_ARROW.trim()));
    grid.append(
      changeCard("rf-ch-before", before, pair.before, pair.removed, () => element("del", "rf-ch-old"), render),
      arrow,
      changeCard("rf-ch-after", after, pair.after, pair.added, () => element("span", "rf-ch-new"), render),
    );
  }
  figure.append(grid);
  return figure;
}

function drawCompare(options: readonly CompareOption[], render: InlineRenderer): HTMLElement {
  const figure = frame("compare", l10n.t("Comparison figure"));
  const grid = element("div", "rf-cmp");
  grid.style.setProperty("--rf-options", String(options.length));
  for (const option of options) {
    const card = element("div", option.recommended ? "rf-opt rec" : "rf-opt");
    const top = element("div", "rf-opt-top");
    top.append(inlineElement("rf-opt-title", option.title, render));
    if (option.recommended) top.append(element("span", "rf-spacer"), pill("solid", l10n.t("our recommendation")));
    const score = element("div", "rf-opt-score");
    score.setAttribute("aria-hidden", "true");
    for (const cell of option.cells) score.append(element("i", cell.grade));
    card.append(top, score);
    for (const cell of option.cells) {
      const criterion = element("div", "rf-crit");
      criterion.append(element("span", `rf-mk ${cell.grade}`, cell.mark), inlineElement("rf-cl", cell.criterion, render), inlineElement("rf-cn", cell.note, render));
      card.append(criterion);
    }
    grid.append(card);
  }
  figure.append(grid);
  return figure;
}

function flowState(step: FlowStep, render: InlineRenderer): HTMLElement {
  const meta = step.metaText === "" ? undefined : { nodes: step.meta, render };
  if (step.state === "done") return pill("ok", `${FLOW_MARKS.done} ${meta === undefined ? l10n.t("done") : ""}`, meta);
  if (step.state === "now") return pill("you", meta === undefined ? l10n.t("current step") : "", meta);
  return meta === undefined ? element("span", "") : pill("plain", "", meta);
}

function drawFlow(start: number, steps: readonly FlowStep[], render: InlineRenderer): HTMLElement {
  const figure = frame("flow", l10n.t("Flow figure"));
  const top = element("div", "rf-top");
  top.append(tally(steps.filter((step) => step.state === "done").length, steps.length, l10n.t("steps done")));
  figure.append(top, strip(steps.map((step) => step.state === "done" ? "ok" : step.state === "now" ? "you" : "")));
  steps.forEach((step, index) => {
    const row = element("div", `rf-fl-step ${step.state}`);
    if (step.state === "now") row.setAttribute("aria-current", "step");
    row.append(element("span", "rf-fl-no", String(start + index).padStart(2, "0")), inlineElement("rf-fl-title", step.title, render), flowState(step, render));
    figure.append(row);
  });
  return figure;
}

export function drawReplyFigure(figure: ReplyFigure, render: InlineRenderer): HTMLElement {
  switch (figure.kind) {
    case "status": return drawStatus(figure.rows, render);
    case "change": return drawChange(figure.pairs, render);
    case "compare": return drawCompare(figure.options, render);
    case "flow": return drawFlow(figure.start, figure.steps, render);
  }
}

const SOURCE_ATTRIBUTE = "data-reply-figure";
export const REPLY_FIGURE_SELECTOR = `[${SOURCE_ATTRIBUTE}], .${FIGURE_CLASS}`;
const figureOfSource = new WeakMap<HTMLElement, { model: ReplyFigure; render: InlineRenderer; drawn?: HTMLElement }>();
const sourceOfFigure = new WeakMap<HTMLElement, HTMLElement>();
export const replyFigureSource = (figure: HTMLElement): HTMLElement | undefined => sourceOfFigure.get(figure);
let enabled = false;

function figureFor(source: HTMLElement): HTMLElement | null {
  const entry = figureOfSource.get(source);
  if (entry === undefined) return null;
  if (entry.drawn === undefined) {
    entry.drawn = drawReplyFigure(entry.model, entry.render);
    sourceOfFigure.set(entry.drawn, source);
  }
  return entry.drawn;
}

export function placeReplyFigure(node: MdNode, plain: HTMLElement, render: InlineRenderer): HTMLElement {
  const model = detectReplyFigure(node);
  if (model === null) return plain;
  plain.setAttribute(SOURCE_ATTRIBUTE, model.kind);
  figureOfSource.set(plain, { model, render });
  return enabled ? figureFor(plain) ?? plain : plain;
}

export function swapReplyFigures(root: ParentNode): void {
  if (enabled) {
    for (const source of Array.from(root.querySelectorAll<HTMLElement>(`[${SOURCE_ATTRIBUTE}]`))) {
      const figure = figureFor(source);
      if (figure !== null) source.replaceWith(figure);
    }
  } else {
    for (const figure of Array.from(root.querySelectorAll<HTMLElement>(`.${FIGURE_CLASS}`))) {
      const source = sourceOfFigure.get(figure);
      if (source !== undefined) figure.replaceWith(source);
    }
  }
}

export function setReplyFiguresEnabled(next: boolean): boolean {
  if (next === enabled) return false;
  enabled = next;
  swapReplyFigures(document);
  return true;
}
