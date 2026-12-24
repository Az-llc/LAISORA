import * as l10n from "@vscode/l10n";
import { DISPLAY_NAME_MAX, displayNameLength, normalizeDisplayName } from "../display-name";
import { CLOSE_GLYPH } from "./close-button";
import { buttonElement, element, labellingElement, setTitleAndAriaLabel, switchTrack } from "./element";

let rowSerial = 0;

export function sectionParts(title: string, headingId: string, className = "settings-section"): { wrap: HTMLElement; heading: HTMLHeadingElement; card: HTMLDivElement } {
  const wrap = element("section", className);
  const heading = labellingElement(wrap, "h2", "settings-section-title", title, headingId);
  const card = element("div", "settings-card");
  return { wrap, heading, card };
}

export function section(root: HTMLElement, title: string): HTMLElement {
  const { wrap, heading, card } = sectionParts(title, `settings-section-${++rowSerial}`);
  wrap.append(heading, card);
  root.appendChild(wrap);
  return card;
}

export function row(card: HTMLElement, label: string, description: string, control: HTMLElement, focusTarget?: () => HTMLElement | undefined): HTMLElement {
  const serial = ++rowSerial;
  const line = element("div", "settings-row");
  const text = element("div", "settings-row-text");
  const name = labellingElement(control, "label", "settings-row-label", label, `settings-label-${serial}`);
  if (focusTarget) name.addEventListener("click", () => focusTarget()?.focus());
  else name.htmlFor = control.id;
  const desc = element("div", "settings-row-description", description);
  desc.id = `settings-description-${serial}`;
  text.append(name, desc);
  control.setAttribute("aria-describedby", desc.id);
  const holder = element("div", "settings-row-control");
  holder.appendChild(control);
  line.append(text, holder);
  card.appendChild(line);
  return text;
}

export function rowNote(text: HTMLElement, className: string, note: string): HTMLElement {
  const el = element("div", className, note);
  el.id = `settings-note-${++rowSerial}`;
  text.appendChild(el);
  return el;
}

export function capNameInput(input: HTMLInputElement, notice: HTMLElement): void {
  const raw = input.value.replace(/[\r\n]+/g, " ");
  const entered = displayNameLength(raw);
  notice.textContent = entered > DISPLAY_NAME_MAX ? l10n.t("{0} characters were entered, so the first {1} are used.", entered, DISPLAY_NAME_MAX) : "";
  if (entered > DISPLAY_NAME_MAX) input.value = normalizeDisplayName(raw);
  else if (raw !== input.value) input.value = raw;
}

export function settingsButton(className: string, text: string, id: string, disabled = true): HTMLButtonElement {
  const button = buttonElement(className, text);
  button.id = id;
  button.disabled = disabled;
  return button;
}

export type ChipFocus = { id: string; control: "earlier" | "remove" } | "choice" | null;

export function focusAfterRemove(list: readonly string[], index: number): ChipFocus {
  const next = list[index + 1] ?? list[index - 1];
  return next === undefined ? "choice" : { id: next, control: "remove" };
}

export function chipButton(glyph: string, label: string, disabled: boolean): HTMLButtonElement {
  const button = setTitleAndAriaLabel(buttonElement("settings-segment", glyph), label);
  button.disabled = disabled;
  return button;
}

export function chipRemoveButton(label: string, disabled: boolean): HTMLButtonElement {
  return chipButton(CLOSE_GLYPH, l10n.t("Remove {0}", label), disabled);
}

export function focusIfUnheld(target: HTMLElement | undefined): void {
  const held = document.activeElement !== null && document.activeElement !== document.body;
  if (target && !held && !(target as HTMLButtonElement).disabled && !target.closest("[hidden]")) target.focus();
}

export function switchButton(id: string): HTMLButtonElement {
  const button = switchTrack(buttonElement(""));
  button.id = id;
  button.setAttribute("role", "switch");
  button.disabled = true;
  return button;
}

export function renderSwitch(button: HTMLButtonElement, checked: boolean, disabled: boolean): void {
  button.setAttribute("aria-checked", String(checked));
  button.disabled = disabled;
}

export function select<V extends string>(options: Array<[V, string]>): HTMLSelectElement {
  const el = element("select", "settings-select");
  const unknown = element("option", "settings-option-unknown", "");
  unknown.value = "";
  unknown.disabled = true;
  el.appendChild(unknown);
  for (const [value, text] of options) {
    const option = element("option", "", text);
    option.value = value;
    el.appendChild(option);
  }
  el.value = "";
  el.disabled = true;
  return el;
}
