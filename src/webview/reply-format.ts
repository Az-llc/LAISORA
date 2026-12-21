import * as l10n from "@vscode/l10n";
import { REPLY_SHAPE_EDITIONS, REPLY_SHAPE_PARTS, REPLY_SHAPE_SEPARATORS, REPLY_SHAPE_WORDS, replyShapeWords, type ReplyShapePart } from "../reply-shape";
import { escapeRegExp } from "../regexp-escape";
import { DEFAULT_REPLY_FORMAT, REPLY_LINE_HEIGHTS, replyFontScale, type ReplyFormatSettings } from "../reply-format-settings";
import { KV_KEY } from "../reply-figure-syntax";
import { REPLY_FIGURE_SELECTOR, replyFigureSource } from "./reply-figures";
import { SEG_CHUNK_CLASS, SEG_COMMITTED_CLASS, SEG_TAIL_CLASS } from "./turn-layout";

export type SectionKind = "lead" | "action" | "basis" | "unsure" | "other" | "sources";

export const REPLY_ROOTS = ".assistant-seg, .block.assistant";
export const SOURCES_LABELS: readonly string[] = ["Sources", "出典"];

const PART_KINDS: Readonly<Record<ReplyShapePart, SectionKind>> = { conclusion: "lead", youDo: "action", premise: "other", options: "other", evidence: "basis", unverified: "unsure", details: "other" };
const HEADING_KINDS = Object.entries(PART_KINDS).filter(([, kind]) => kind !== "other");
const SHAPE_WORDS = Object.values(REPLY_SHAPE_WORDS);
const TAG_KINDS: ReadonlyMap<string, SectionKind> = new Map(REPLY_SHAPE_EDITIONS.flatMap(({ locale, variant }) => {
  const words = replyShapeWords(locale, variant);
  return REPLY_SHAPE_PARTS.map((part) => [words[part].toLowerCase(), PART_KINDS[part]] as const);
}));
const PART_NAMES: ReadonlySet<string> = new Set(REPLY_SHAPE_EDITIONS.flatMap(({ locale, variant }) => {
  const words = replyShapeWords(locale, variant);
  return REPLY_SHAPE_PARTS.flatMap((part) => nameParts(words[part]));
}));
const MARKER = new RegExp(`^(\\s*)(.+?)(\\s*)(${REPLY_SHAPE_SEPARATORS.map(escapeRegExp).join("|")})(\\s*)`);

export interface HeadingMarker { readonly kind: SectionKind; readonly tagStart: number; readonly tagEnd: number; readonly barStart: number; readonly barEnd: number; readonly summaryStart: number }

export function headingMarker(heading: string): HeadingMarker | null {
  const m = MARKER.exec(heading);
  const kind = m === null ? undefined : TAG_KINDS.get(m[2].toLowerCase());
  if (m === null || kind === undefined) return null;
  const tagEnd = m[1].length + m[2].length;
  const barStart = tagEnd + m[3].length;
  return { kind, tagStart: m[1].length, tagEnd, barStart, barEnd: barStart + m[4].length, summaryStart: m[0].length };
}

function nameParts(word: string): string[] {
  const name = word.toLowerCase();
  return [name, ...name.split(/\s*[・/]\s*/)].filter((part) => part !== "");
}

function headingName(heading: string): string {
  return heading.trim().replace(/\s*[:：]$/, "").toLowerCase();
}

export function sectionKindOf(heading: string): SectionKind {
  const marker = headingMarker(heading);
  if (marker !== null) return marker.kind;
  const name = headingName(heading);
  if (SOURCES_LABELS.some((label) => label.toLowerCase() === name)) return "sources";
  return HEADING_KINDS.find(([key]) => SHAPE_WORDS.some((words) => nameParts(words[key]).includes(name)))?.[1] ?? "other";
}

function isShapeHeading(heading: string): boolean {
  const kind = sectionKindOf(heading);
  return kind !== "other" && kind !== "sources";
}

function isNoneText(text: string): boolean {
  const body = text.trim().replace(/[。.]$/, "").toLowerCase();
  return SHAPE_WORDS.some((words) => words.none.toLowerCase() === body);
}

const COUNT_UNITS = [
  "組", "件", "種類", "割", "個", "本", "回", "つ", "点", "ピクセル", "行", "時間", "分", "秒",
  "%", "KB", "MB", "GB", "ms", "s", "min", "h", "px",
  "passed", "failed", "files", "file", "tests", "test", "lines", "line", "errors", "error", "warnings", "warning", "items", "item",
];
const UNIT = `(?:${[...COUNT_UNITS].sort((a, b) => b.length - a.length).join("|")})(?:前後|以上|以下|程度|ほど)?`;
const UNIT_END = String.raw`(?=$|[\s。、，．.,;:!?)）」』（(「\[→⇒]|[-=]>)`;
const NUMBER = String.raw`\d[\d,]*(?:\.\d+)?`;
const COUNTED_NUMBER = new RegExp(`${NUMBER}(?=\\s?${UNIT}(?:\\s?${NUMBER}\\s?${UNIT})*${UNIT_END})`, "g");
const ENGLISH_QUALIFIERS = ["about", "around", "approx.", "approx", "approximately", "up to", "at least"].map((word) => `[${word[0].toUpperCase()}${word[0]}]${word.slice(1).replace(".", "\\.")}`);
const QUALIFIER = `(?:(?:約|計|合計|最大|最小|延べ|残り|およそ|おおよそ|~|(?:${ENGLISH_QUALIFIERS.join("|")})(?=\\s))\\s*)?`;
const ARROW = "(?:[→⇒]|[-=]>)";
const CONTINUED = `(?!\\s*(?:${ARROW}|[〜～~/／–-])?\\s*${QUALIFIER}\\d)`;
const VALUE_PART = new RegExp(`(?:${ARROW}\\s*)?${QUALIFIER}${NUMBER}\\s?${UNIT}`, "g");
const METRIC_VALUE = new RegExp(`^(\\s*${QUALIFIER})(${NUMBER})(\\s?${UNIT})((?:\\s*(?:${ARROW}\\s*${QUALIFIER})?${NUMBER}\\s?${UNIT})*)${UNIT_END}${CONTINUED}([。.、，,]?)`);
const SOURCES_LINE = /^\s*([^:：\n]{1,24})[:：]/;

export interface MetricValue { prefix: string; number: string; unit: string; more: string; stop: string; rest: string }

export function metricValueMatch(text: string): MetricValue | null {
  const m = METRIC_VALUE.exec(text);
  if (m === null) return null;
  return { prefix: m[1], number: m[2], unit: m[3], more: m[4], stop: m[5], rest: text.slice(m[0].length) };
}

export function kvKeyMatch(text: string): string | null {
  return KV_KEY.exec(text)?.[1] ?? null;
}

const PREVIEW_CHARS = 120;
const PREVIEW_SKIP = "ul, ol, .codeblock-head, .codeblock-more, .code-copy-status, button:not(.file-link)";
const PREVIEW_BREAKS = "th, td, br, .md-line";
const WRAP_ATTRIBUTE = "data-rv-wrap";
const SECTION_CLASS = "rv-sec";
const FOLD_HEAD_CLASS = "rv-fold-head";
const HEADING_CLASS = "md-h4";
const NONE_CLASS = "md-h-none";
const TAG_CLASS = "rv-tag";
const TAG_SEP_CLASS = "rv-tag-sep";
const TAG_GAP_CLASS = "rv-tag-gap";
const HEAD_LINE_CLASS = "rv-head-line";
const HEAD_TEXT_CLASS = "rv-head-text";
const HEAD_TAG_CLASS = "rv-head-tag";
const UNIT_CLASS = "rv-metric-unit";
const CHUNKS_CLASS = "rv-chunks";
const CHUNK_START_CLASS = "rv-chunk-start";
const CHUNK_END_CLASS = "rv-chunk-end";
const MARKABLE_BLOCKS = ".md-line, ul, ol, .md-quote, .md-table";
const NUMBER_SKIP = "code, a, .file-link, .md-h, .rv-metric-val, button, .code-copy-status, mark, input";
const UNFOLDED_KINDS: readonly SectionKind[] = ["lead", "action"];
const METRIC_KINDS: readonly SectionKind[] = ["basis", "other"];
const KV_PANEL_KINDS: readonly SectionKind[] = ["basis", "unsure", "other"];
const KV_PANEL_CLASS = "rv-kv";
const MIN_KV_ITEMS = 2;
const KV_KEY_ELEMENTS = "strong, code, a, .file-link";
const LINK_CONTROLS = ".link-copy-button, .code-copy-status";
const LEADING_COLON = /^\s*[:：](?![\d\\/])/;
const TRAILING_COLON = /[:：]\s*$/;

// Text split by foreign marks stops metricValueMatch and kvKeyMatch from matching, so find highlights come off before any reshape (RFM-dom-find).
let beforeReshape: (container: HTMLElement) => void = () => undefined;

export function onBeforeReshape(listener: (container: HTMLElement) => void): void {
  beforeReshape = listener;
}

const markdownNodes = new WeakSet<Node>();
const noneLines = new WeakMap<HTMLElement, HTMLElement>();

function isElement(node: Node | null): node is HTMLElement {
  return node !== null && node.nodeType === Node.ELEMENT_NODE;
}

function isText(node: Node | null): node is Text {
  return node !== null && node.nodeType === Node.TEXT_NODE;
}

function isBlock(node: Node): boolean {
  return markdownNodes.has(node) || (isElement(node) && node.matches(REPLY_FIGURE_SELECTOR));
}

function isHeading(node: Node | null): node is HTMLElement {
  return isElement(node) && markdownNodes.has(node) && node.classList.contains(HEADING_CLASS);
}

function isSourcesLine(node: Node | null): boolean {
  return isElement(node) && node.classList.contains("md-line") && sectionKindOf(SOURCES_LINE.exec(node.textContent ?? "")?.[1] ?? "") === "sources";
}

function headingText(heading: HTMLElement): string {
  return Array.from(heading.childNodes).filter((node) => !(isElement(node) && node.classList.contains(NONE_CLASS))).map((node) => node.textContent ?? "").join("");
}

function isShaped(container: HTMLElement): boolean {
  return Array.from(container.querySelectorAll<HTMLElement>(`.${HEADING_CLASS}`)).some((heading) => isHeading(heading) && isShapeHeading(headingText(heading)));
}

function takesFormat(container: HTMLElement, settings: ReplyFormatSettings): boolean {
  return settings.style !== "off" && isShaped(container);
}

function isFinished(root: HTMLElement): boolean {
  return root.querySelector(`:scope > .${SEG_TAIL_CLASS}`) === null;
}

function wrapper<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  el.setAttribute(WRAP_ATTRIBUTE, "");
  return el;
}

function wrapNodes(nodes: readonly Node[], className: string): HTMLSpanElement {
  const span = wrapper("span", className);
  nodes[0].parentNode?.insertBefore(span, nodes[0]);
  span.append(...nodes);
  return span;
}

function lastBlockOf(el: Element): Element {
  let block = el;
  while (block.hasAttribute(WRAP_ATTRIBUTE) && block.lastElementChild !== null) block = block.lastElementChild;
  return block;
}

function chunkHolder(committed: HTMLElement): HTMLElement | null {
  return committed.querySelector<HTMLElement>(`:scope > .${CHUNKS_CLASS}`);
}

// Sections span streaming chunks, so chunk contents move out; the emptied chunks stay connected because src/webview/tab.ts#Tab.legacyAskAnchors resolves the seg through closest() on them.
function flattenChunks(committed: HTMLElement): Node[] {
  const chunks = Array.from(committed.children).filter((child) => child.classList.contains(SEG_CHUNK_CLASS));
  if (chunks.length === 0) return [];
  let holder = chunkHolder(committed);
  if (holder === null) {
    holder = document.createElement("div");
    holder.className = CHUNKS_CLASS;
    holder.hidden = true;
    committed.prepend(holder);
  }
  const moved: Node[] = [];
  for (const chunk of chunks) {
    const before = chunk.previousElementSibling;
    const last = before === null ? null : lastBlockOf(before);
    if (last?.classList.contains("md-h")) last.classList.remove(CHUNK_END_CLASS);
    else if (before !== null && before !== holder) chunk.firstElementChild?.classList.add(CHUNK_START_CLASS);
    chunk.lastElementChild?.classList.add(CHUNK_END_CLASS);
    const nodes = Array.from(chunk.childNodes);
    chunk.before(...nodes);
    holder.appendChild(chunk);
    moved.push(...nodes);
  }
  return moved;
}

function topNodesAfter(container: HTMLElement, anchor: Node | null): Node[] {
  const nodes: Node[] = [];
  for (let node = anchor === null ? container.firstChild : anchor.nextSibling; node !== null; node = node.nextSibling) {
    if (!(isElement(node) && node.classList.contains(CHUNKS_CLASS))) nodes.push(node);
  }
  return nodes;
}

function noneHeadOf(line: HTMLElement): Element | null {
  if (!markdownNodes.has(line) || !line.classList.contains("md-line") || !isNoneText(line.textContent ?? "")) return null;
  const before = line.previousElementSibling;
  const head = before === null ? null : lastBlockOf(before);
  return isHeading(head) ? head : null;
}

function mergeNone(nodes: readonly Node[], finished: boolean): void {
  for (const line of nodes) {
    if (!isElement(line)) continue;
    const head = noneHeadOf(line);
    if (head === null) continue;
    const next = line.nextElementSibling;
    const atEnd = next === null || !isBlock(next);
    if (atEnd ? !finished : !(isHeading(next) || isSourcesLine(next))) continue;
    const none = document.createElement("div");
    none.className = NONE_CLASS;
    none.append(...Array.from(line.childNodes));
    head.appendChild(none);
    line.remove();
    noneLines.set(none, line);
  }
}

function headingContent(heading: HTMLElement, after: Node | null): Node[] {
  const nodes: Node[] = [];
  for (let node = after === null ? heading.firstChild : after.nextSibling; node !== null; node = node.nextSibling) if (!(isElement(node) && node.classList.contains(NONE_CLASS))) nodes.push(node);
  return nodes;
}

function markHeadingTag(heading: HTMLElement): void {
  const text = headingText(heading);
  const marker = headingMarker(text);
  const first = heading.firstChild;
  if (marker === null) {
    const content = headingContent(heading, null);
    if (PART_NAMES.has(headingName(text)) && content.length > 0) wrapNodes(content, HEAD_TAG_CLASS);
    return;
  }
  if (!isText(first) || first.data.length < marker.summaryStart) return;
  const tag = first.splitText(marker.tagStart);
  const gapBefore = tag.splitText(marker.tagEnd - marker.tagStart);
  const bar = gapBefore.splitText(marker.barStart - marker.tagEnd);
  const gapAfter = bar.splitText(marker.barEnd - marker.barStart);
  const after = gapAfter.splitText(marker.summaryStart - marker.barEnd);
  const line = wrapNodes(headingContent(heading, tag.previousSibling), HEAD_LINE_CLASS);
  wrapNodes([tag], TAG_CLASS);
  for (const gap of [gapBefore, gapAfter]) if (gap.data !== "") wrapNodes([gap], TAG_GAP_CLASS);
  wrapNodes([bar], TAG_SEP_CLASS);
  const parts = Array.from(line.childNodes);
  const summary = wrapNodes(parts.slice(parts.indexOf(after)), HEAD_TEXT_CLASS);
  if (isNoneText(summary.textContent ?? "")) summary.classList.add(NONE_CLASS);
}

function section(kind: SectionKind): HTMLElement {
  const sec = wrapper("section", SECTION_CLASS);
  sec.dataset.kind = kind;
  return sec;
}

function wrapSections(nodes: readonly Node[]): HTMLElement[] {
  const sections: HTMLElement[] = [];
  let current: HTMLElement | null = null;
  for (const node of nodes) {
    if (!isBlock(node)) {
      current = null;
      continue;
    }
    if (isHeading(node)) {
      markHeadingTag(node);
      current = section(sectionKindOf(headingText(node)));
      node.before(current);
      sections.push(current);
    }
    current?.appendChild(node);
  }
  return sections.flatMap(splitSources);
}

function splitSources(sec: HTMLElement): HTMLElement[] {
  const line = Array.from(sec.children).find(isSourcesLine);
  if (line === undefined) return [sec];
  const sources = section("sources");
  const moved: Node[] = [];
  for (let node: Node | null = line; node !== null; node = node.nextSibling) moved.push(node);
  sources.append(...moved);
  sec.after(sources);
  return [sec, sources];
}

function itemBody(li: HTMLElement): HTMLElement {
  const first = li.firstChild;
  return isElement(first) && first.classList.contains("md-line") ? first : li;
}

function markKvKey(li: HTMLElement): void {
  const first = itemBody(li).firstChild;
  if (!isText(first)) return;
  const key = kvKeyMatch(first.data);
  if (key === null) return;
  first.splitText(key.length);
  wrapNodes([first], "rv-kv-key");
}

function textFrom(first: Node): string {
  let text = "";
  for (let node: Node | null = first; node !== null; node = node.nextSibling) text += node.textContent ?? "";
  return text;
}

function wrapValueParts(value: Text): void {
  const text = value.data;
  let rest = value;
  let consumed = 0;
  for (const m of text.matchAll(VALUE_PART)) {
    const part = rest.splitText(m.index - consumed);
    rest = part.splitText(m[0].length);
    consumed = m.index + m[0].length;
    wrapNodes([part], "rv-metric-part");
  }
}

function markMetricRow(li: HTMLElement): void {
  const body = itemBody(li);
  if (li.parentElement?.tagName !== "UL" || (body === li ? li.querySelector(":scope > ul, :scope > ol") !== null : li.childElementCount > 1)) return;
  const key = body.firstChild;
  if (!isElement(key) || !key.classList.contains("rv-kv-key")) return;
  const valueText = key.nextSibling;
  if (!isText(valueText)) return;
  const value = metricValueMatch(valueText.data);
  if (value === null || metricValueMatch(textFrom(valueText))?.more !== value.more) return;
  const stopText = valueText.splitText(value.prefix.length + value.number.length + value.unit.length + value.more.length);
  const restText = stopText.splitText(value.stop.length);
  if (value.rest === "") restText.remove();
  const val = wrapNodes([valueText, stopText], "rv-metric-val");
  if (value.stop === "") stopText.remove();
  else wrapNodes([stopText], "rv-metric-stop");
  if (value.more === "") {
    const numberText = valueText.splitText(value.prefix.length);
    const unitText = numberText.splitText(value.number.length);
    if (value.prefix === "") valueText.remove();
    wrapNodes([numberText], "rv-num");
    wrapNodes([unitText], UNIT_CLASS);
  } else {
    wrapValueParts(valueText);
    markNumbers(val);
  }
  const rest: Node[] = [];
  for (let node = val.nextSibling; node !== null; node = node.nextSibling) rest.push(node);
  if (rest.some((node) => isElement(node) || (node.textContent ?? "").trim() !== "")) wrapNodes(rest, "rv-metric-note");
  li.classList.add("rv-metric");
}

function shareUnitWidth(list: HTMLElement): void {
  const units = Array.from(list.querySelectorAll<HTMLElement>(`:scope > li.rv-metric .${UNIT_CLASS}`));
  const widths = [...new Set(units.map((unit) => unit.textContent ?? ""))].join("\n");
  for (const unit of units) unit.dataset.units = widths;
}

function textNodesOf(el: Element, out: Text[]): Text[] {
  for (const node of Array.from(el.childNodes)) {
    if (isText(node)) out.push(node);
    else if (isElement(node) && !node.matches(NUMBER_SKIP)) textNodesOf(node, out);
  }
  return out;
}

function markNumbers(block: HTMLElement): void {
  for (const node of textNodesOf(block, [])) {
    const text = node.data;
    let rest = node;
    let consumed = 0;
    for (const m of text.matchAll(COUNTED_NUMBER)) {
      if (/[\d.]/.test(text[m.index - 1] ?? "")) continue;
      const number = rest.splitText(m.index - consumed);
      rest = number.splitText(m[0].length);
      consumed = m.index + m[0].length;
      wrapNodes([number], "rv-num");
    }
  }
}

interface KvPlan { body: HTMLElement; keyNodes: number; cut: number | null }

function kvPlan(li: HTMLElement): KvPlan | null {
  if (li.classList.contains("rv-metric")) return null;
  const body = itemBody(li);
  if (body === li ? li.querySelector(":scope > ul, :scope > ol") !== null : li.childNodes.length > 1) return null;
  const nodes = Array.from(body.childNodes);
  const lead = nodes.findIndex((node) => !(isText(node) && node.data === ""));
  if (lead < 0) return null;
  const first = nodes[lead];
  let end = lead + 1;
  while (end < nodes.length && isElement(nodes[end]) && (nodes[end] as HTMLElement).matches(LINK_CONTROLS)) end++;
  const next = nodes[end];
  let plan: KvPlan;
  if (isElement(first) && (first.classList.contains("rv-kv-key") || (first.matches(KV_KEY_ELEMENTS) && TRAILING_COLON.test(first.textContent ?? "")))) plan = { body, keyNodes: end, cut: null };
  else if (isElement(first) && first.matches(KV_KEY_ELEMENTS) && next !== undefined && isText(next)) {
    const colon = LEADING_COLON.exec(next.data);
    if (colon === null) return null;
    plan = { body, keyNodes: end, cut: colon[0].length };
  } else return null;
  const valueStart = nodes[plan.keyNodes];
  const value = valueStart === undefined ? "" : textFrom(valueStart).slice(plan.cut ?? 0);
  return value.trim() === "" || metricValueMatch(value) !== null ? null : plan;
}

function hideColon(key: HTMLElement): void {
  const walker = document.createTreeWalker(key, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) if (TRAILING_COLON.test((node as Text).data)) last = node as Text;
  if (last === null) return;
  const colon = last.splitText(last.data.search(TRAILING_COLON));
  colon.splitText(1);
  wrapNodes([colon], "l-visually-hidden");
}

function markKvPanel(list: HTMLElement): void {
  const items = Array.from(list.children).filter(isElement);
  if (items.length < MIN_KV_ITEMS || items.some((li) => li.tagName !== "LI")) return;
  const plans = items.map(kvPlan);
  if (plans.some((plan) => plan === null)) return;
  for (const plan of plans as KvPlan[]) {
    const nodes = Array.from(plan.body.childNodes);
    const keyNodes = nodes.slice(0, plan.keyNodes);
    if (plan.cut !== null) {
      const colon = nodes[plan.keyNodes] as Text;
      colon.splitText(plan.cut);
      keyNodes.push(colon);
    }
    const key = wrapNodes(keyNodes, "rv-kv-name");
    hideColon(key);
    const rest: Node[] = [];
    for (let node = key.nextSibling; node !== null; node = node.nextSibling) rest.push(node);
    wrapNodes(rest, "rv-kv-text");
  }
  list.classList.add(KV_PANEL_CLASS);
}

function markBlocks(nodes: readonly Node[], kind: SectionKind, alignNumbers: boolean): void {
  for (const block of nodes) {
    if (!isElement(block) || !block.matches(MARKABLE_BLOCKS)) continue;
    const items = Array.from(block.querySelectorAll<HTMLElement>("li"));
    items.forEach(markKvKey);
    if (alignNumbers && METRIC_KINDS.includes(kind)) {
      items.forEach(markMetricRow);
      new Set(items.map((li) => li.parentElement)).forEach((list) => { if (list !== null) shareUnitWidth(list); });
    }
    if (block.tagName === "UL" && KV_PANEL_KINDS.includes(kind)) markKvPanel(block);
    markNumbers(block);
  }
}

function kindOf(sec: HTMLElement): SectionKind {
  return sec.dataset.kind as SectionKind;
}

function previewOf(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll(PREVIEW_SKIP).forEach((part) => part.remove());
  clone.querySelectorAll(PREVIEW_BREAKS).forEach((part) => part.append(" "));
  const chars = Array.from((clone.textContent ?? "").replace(/\s+/g, " ").trim());
  return chars.length > PREVIEW_CHARS ? `${chars.slice(0, PREVIEW_CHARS).join("")}…` : chars.join("");
}

function describeFold(details: HTMLElement, summary: HTMLElement): void {
  const blocks = Array.from(details.children).filter((el) => el !== summary).map((el) => replyFigureSource(el as HTMLElement) ?? el);
  const lists = blocks.filter((el) => el.matches("ul, ol"));
  const items = lists.reduce((count, list) => count + list.children.length, 0);
  if (items > 0) summary.dataset.count = items === 1 ? l10n.t("1 list item") : l10n.t("{0} list items", items);
  else delete summary.dataset.count;
  let preview = "";
  for (const el of [...Array.from(lists[0]?.children ?? []).slice(0, 1), ...blocks]) {
    preview = previewOf(el);
    if (preview !== "") break;
  }
  if (preview !== "") summary.dataset.preview = preview;
  else delete summary.dataset.preview;
}

function foldSection(sec: HTMLElement): void {
  if (UNFOLDED_KINDS.includes(kindOf(sec)) || sec.childElementCount < 2 || sec.querySelector(`.${NONE_CLASS}`) !== null) return;
  const head = sec.querySelector<HTMLElement>(`:scope > .${HEADING_CLASS}`) ?? sec.querySelector<HTMLElement>(":scope > .md-line");
  if (head === null) return;
  const details = wrapper("details", SECTION_CLASS);
  details.dataset.kind = sec.dataset.kind;
  const summary = wrapper("summary", FOLD_HEAD_CLASS);
  sec.before(details);
  details.append(...Array.from(sec.childNodes));
  sec.remove();
  head.before(summary);
  summary.appendChild(head);
  describeFold(details, summary);
}

function foldHeadOf(details: Element): Element | null {
  return details.querySelector(`:scope > .${FOLD_HEAD_CLASS}`)?.firstElementChild ?? null;
}

interface FoldState { readonly open: Set<Element>; readonly focused: Element | null }

function captureFold(container: HTMLElement, nodes: readonly Node[]): FoldState {
  const open = new Set<Element>();
  const active = (container.getRootNode() as Document | ShadowRoot).activeElement;
  let focused: Element | null = null;
  for (const node of nodes) {
    if (!isElement(node) || node.tagName !== "DETAILS") continue;
    const head = foldHeadOf(node);
    if (head === null) continue;
    if ((node as HTMLDetailsElement).open) open.add(head);
    if (active !== null && active === head.parentElement) focused = head;
  }
  return { open, focused };
}

function restoreFold(container: HTMLElement, state: FoldState): void {
  for (const details of Array.from(container.querySelectorAll<HTMLDetailsElement>(`:scope > details.${SECTION_CLASS}`))) {
    const head = foldHeadOf(details);
    if (head === null) continue;
    if (state.open.has(head)) details.open = true;
    if (head === state.focused) (head.parentElement as HTMLElement).focus({ preventScroll: true });
  }
}

function revertNodes(container: HTMLElement, nodes: readonly Node[]): void {
  const elements = nodes.filter(isElement);
  for (const el of elements) {
    for (const none of Array.from(el.querySelectorAll<HTMLElement>(`.${NONE_CLASS}`))) {
      const line = noneLines.get(none);
      const head = none.parentElement;
      if (line === undefined || head === null) continue;
      line.append(...Array.from(none.childNodes));
      none.remove();
      head.after(line);
    }
    for (const [selector, name] of [["li.rv-metric", "rv-metric"], [`ul.${KV_PANEL_CLASS}`, KV_PANEL_CLASS]]) {
      [...(el.matches(selector) ? [el] : []), ...Array.from(el.querySelectorAll(selector))].forEach((marked) => {
        marked.classList.remove(name);
        if (marked.classList.length === 0) marked.removeAttribute("class");
      });
    }
  }
  const wrappers = elements.flatMap((el) => [...(el.hasAttribute(WRAP_ATTRIBUTE) ? [el] : []), ...Array.from(el.querySelectorAll<HTMLElement>(`[${WRAP_ATTRIBUTE}]`))]);
  const parents = new Set<Node>();
  for (const el of wrappers.reverse()) {
    const parent = el.parentNode;
    if (parent === null) continue;
    if (parent !== container) parents.add(parent);
    el.replaceWith(...Array.from(el.childNodes));
  }
  parents.forEach((parent) => { if (parent.isConnected) parent.normalize(); });
}

function formatRange(container: HTMLElement, anchor: Node | null, settings: ReplyFormatSettings, finished: boolean): void {
  beforeReshape(container);
  const before = topNodesAfter(container, anchor);
  const fold = captureFold(container, before);
  revertNodes(container, before);
  flattenChunks(container);
  const start = anchor === null ? chunkHolder(container) : anchor;
  mergeNone(topNodesAfter(container, start), finished);
  const sections = wrapSections(topNodesAfter(container, start));
  for (const sec of sections) markBlocks(Array.from(sec.childNodes), kindOf(sec), settings.alignNumbers);
  if (settings.foldSections) sections.forEach(foldSection);
  restoreFold(container, fold);
}

function lastSection(container: HTMLElement, headed: boolean): HTMLElement | null {
  for (let node = container.lastElementChild; node !== null; node = node.previousElementSibling) {
    if (!node.hasAttribute(WRAP_ATTRIBUTE) || !node.classList.contains(SECTION_CLASS)) continue;
    const first = node.firstElementChild;
    if (!headed || isHeading(first) || (first?.classList.contains(FOLD_HEAD_CLASS) === true && isHeading(first.firstElementChild))) return node as HTMLElement;
  }
  return null;
}

function containerOf(root: HTMLElement): HTMLElement {
  return root.querySelector<HTMLElement>(`:scope > .${SEG_COMMITTED_CLASS}`) ?? root;
}

export function revertReplyFormat(root: HTMLElement): void {
  const container = containerOf(root);
  if (container.querySelector(`[${WRAP_ATTRIBUTE}]`) === null) return;
  beforeReshape(container);
  revertNodes(container, topNodesAfter(container, null));
}

export function formatReply(root: HTMLElement, settings: ReplyFormatSettings): void {
  const container = containerOf(root);
  if (!takesFormat(container, settings)) {
    revertReplyFormat(root);
    return;
  }
  formatRange(container, null, settings, isFinished(root));
}

function appendToSection(sec: HTMLElement, nodes: readonly Node[], settings: ReplyFormatSettings): void {
  sec.append(...nodes);
  markBlocks(nodes, kindOf(sec), settings.alignNumbers);
  const summary = sec.querySelector<HTMLElement>(`:scope > .${FOLD_HEAD_CLASS}`);
  if (summary !== null) describeFold(sec, summary);
  else if (settings.foldSections) foldSection(sec);
}

function formatChunk(root: HTMLElement, committed: HTMLElement, settings: ReplyFormatSettings): void {
  if (settings.style === "off") return;
  const holder = chunkHolder(committed);
  if (holder === null) {
    if (takesFormat(committed, settings)) formatRange(committed, null, settings, isFinished(root));
    return;
  }
  const last = lastSection(committed, false);
  const added = flattenChunks(committed);
  const inSources = last !== null && kindOf(last) === "sources";
  const continues = (node: Node): boolean => isBlock(node) && !(isElement(node) && node.classList.contains("md-h")) && (inSources || !isSourcesLine(node));
  if (last !== null && added.length > 0 && added.every(continues)) {
    appendToSection(last, added, settings);
    return;
  }
  const headed = lastSection(committed, true);
  formatRange(committed, headed === null ? holder : headed.previousSibling, settings, isFinished(root));
}

export function formatRenderedReply(container: HTMLElement, settings: ReplyFormatSettings): void {
  container.childNodes.forEach((node) => markdownNodes.add(node));
  const root = container.closest<HTMLElement>(REPLY_ROOTS);
  if (root === null) return;
  const committed = container.parentElement;
  if (container.classList.contains(SEG_CHUNK_CLASS) && committed !== null && committed.classList.contains(SEG_COMMITTED_CLASS)) formatChunk(root, committed, settings);
  else formatReply(root, settings);
}

export function finishReply(root: HTMLElement, settings: ReplyFormatSettings): void {
  const committed = containerOf(root);
  if (settings.style === "off" || chunkHolder(committed) === null) return;
  const headed = lastSection(committed, true);
  const last = headed?.lastElementChild ?? null;
  if (headed !== null && isElement(last) && noneHeadOf(last) !== null) formatRange(committed, headed.previousSibling, settings, isFinished(root));
}

export function revealFoldedMatch(el: Element): void {
  const details = el.closest<HTMLDetailsElement>(`details.${SECTION_CLASS}[${WRAP_ATTRIBUTE}]`);
  if (details !== null && !details.open && details.querySelector(`:scope > .${FOLD_HEAD_CLASS}`)?.contains(el) !== true) details.open = true;
}

export function installReplyFormat(el: HTMLElement, settings: ReplyFormatSettings): void {
  el.dataset.replyStyle = settings.style;
  el.style.setProperty("--reply-line-height", String(REPLY_LINE_HEIGHTS[settings.lineHeight]));
  el.style.setProperty("--reply-font-scale", String(replyFontScale(settings)));
}

let chatSettings: ReplyFormatSettings = DEFAULT_REPLY_FORMAT;

export function installChatReplyFormat(): void {
  installReplyFormat(document.body, chatSettings);
}

export function setReplyFormat(next: ReplyFormatSettings, reshape = false): boolean {
  const restructure = reshape || (next.style === "off") !== (chatSettings.style === "off") || next.alignNumbers !== chatSettings.alignNumbers || next.foldSections !== chatSettings.foldSections;
  chatSettings = next;
  installChatReplyFormat();
  if (!restructure) return false;
  document.querySelectorAll<HTMLElement>(REPLY_ROOTS).forEach((root) => formatReply(root, next));
  return true;
}

export function formatChatReply(container: HTMLElement): void {
  formatRenderedReply(container, chatSettings);
}

export function finishChatReply(root: HTMLElement): void {
  finishReply(root, chatSettings);
}
