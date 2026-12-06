const JAPANESE_TEXT = /[぀-ヿ㐀-鿿]/;

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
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
