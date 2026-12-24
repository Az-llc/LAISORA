const JAPANESE_TEXT = /[぀-ヿ㐀-鿿]/;

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function inlineCodeElement(text: string): HTMLElement {
  return element("code", "inline-code", text);
}

export function buttonElement(className: string, text?: string): HTMLButtonElement {
  const button = element("button", className, text);
  button.type = "button";
  return button;
}

export function labelledElement<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, role: string, label: string): HTMLElementTagNameMap[K] {
  const node = element(tag, className);
  node.setAttribute("role", role);
  node.setAttribute("aria-label", label);
  return node;
}

export function labellingElement<K extends keyof HTMLElementTagNameMap>(owner: HTMLElement, tag: K, className: string, text: string, id: string): HTMLElementTagNameMap[K] {
  const node = element(tag, className, text);
  node.id = id;
  owner.setAttribute("aria-labelledby", id);
  return node;
}

export function liveStatus<T extends HTMLElement>(node: T): T {
  node.setAttribute("role", "status");
  node.setAttribute("aria-live", "polite");
  return node;
}

export function setTitleAndAriaLabel<T extends HTMLElement>(node: T, label: string): T {
  node.title = label;
  node.setAttribute("aria-label", label);
  return node;
}

export function togglePressed(target: Element, className: string, button: Element | null, on: boolean): void {
  target.classList.toggle(className, on);
  button?.setAttribute("aria-pressed", String(on));
}

export function menuTrigger<T extends Element>(trigger: T): T {
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.setAttribute("aria-expanded", "false");
  return trigger;
}

export function switchTrack<T extends HTMLElement>(node: T): T {
  node.className = "l-switch";
  node.appendChild(element("span", "l-switch-thumb"));
  return node;
}

export function setDisclosure(panel: HTMLElement, trigger: Element, open: boolean): void {
  panel.hidden = !open;
  trigger.setAttribute("aria-expanded", String(open));
}

export function markDropSide(target: Element, after?: boolean): void {
  target.classList.toggle("drop-before", after === false);
  target.classList.toggle("drop-after", after === true);
}

export function dragOverMark(target: HTMLElement): (over: boolean) => void {
  const mark = (over: boolean): void => void target.classList.toggle("drag-over", over);
  target.addEventListener("dragleave", (e) => {
    if (!(e.relatedTarget instanceof Node && target.contains(e.relatedTarget))) mark(false);
  });
  target.addEventListener("drop", () => mark(false));
  return mark;
}

export function closeOnBackdropClick(host: HTMLElement, panel: HTMLElement, close: () => void): void {
  const onBackdrop = (e: MouseEvent): boolean => {
    const box = panel.getBoundingClientRect();
    return e.target === host && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom);
  };
  let pressedInside = false;
  host.addEventListener("pointerdown", (e) => {
    pressedInside = !onBackdrop(e);
  });
  host.addEventListener("click", (e) => {
    const dragged = pressedInside;
    pressedInside = false;
    if (!dragged && onBackdrop(e)) close();
  });
}

export const SVG_NS = "http://www.w3.org/2000/svg";

export function svgElement<K extends keyof SVGElementTagNameMap>(name: K): SVGElementTagNameMap[K] {
  return document.createElementNS(SVG_NS, name);
}

export function roundStroke(path: SVGElement, width: string): void {
  path.setAttribute("fill", "none");
  path.setAttribute("stroke-width", width);
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
}

export function decorativeSvg(svg: SVGSVGElement, viewBox: string): SVGSVGElement {
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  return svg;
}

export function decorativeIcon(name: string, className?: string): HTMLSpanElement {
  const icon = element("span", className === undefined ? `l-icon l-icon-${name}` : `l-icon l-icon-${name} ${className}`);
  icon.setAttribute("aria-hidden", "true");
  return icon;
}

export function textInput(className: string, { maxLength, placeholder, label, autocomplete }: { maxLength?: number; placeholder?: string; label?: string; autocomplete?: HTMLInputElement["autocomplete"] } = {}): HTMLInputElement {
  const input = element("input", className);
  input.type = "text";
  if (maxLength !== undefined) input.maxLength = maxLength;
  input.spellcheck = false;
  if (placeholder !== undefined) input.placeholder = placeholder;
  if (label !== undefined) input.setAttribute("aria-label", label);
  if (autocomplete !== undefined) input.autocomplete = autocomplete;
  return input;
}

export function focusAtEnd(field: HTMLInputElement | HTMLTextAreaElement): void {
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
}

export function flashClass(node: HTMLElement, className: string, ms: number): void {
  node.classList.add(className);
  setTimeout(() => node.classList.remove(className), ms);
}

export function markJapanese(node: HTMLElement, text: string): void {
  if (JAPANESE_TEXT.test(text)) node.lang = "ja";
}

export function textElement<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = element(tag, className, text);
  if (text !== undefined) markJapanese(node, text);
  return node;
}
