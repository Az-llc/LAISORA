import * as l10n from "@vscode/l10n";
import { closeGlyphButton } from "./close-button";
import { buttonElement, element, setTitleAndAriaLabel, togglePressed } from "./element";
import { closeOnEscape } from "./popup";

export interface InspectorDialog {
  readonly root: HTMLElement;
  readonly pop: HTMLElement;
  readonly head: HTMLElement;
  readonly line: HTMLElement;
  readonly actions: HTMLElement;
  readonly max: HTMLButtonElement;
  readonly close: HTMLButtonElement;
}

export function inspectorDialog(rootClass: string, labelId: string, onClose: () => void): InspectorDialog {
  const root = element("section", rootClass);
  root.hidden = true;
  const scrim = element("div", "wi-scrim");
  scrim.addEventListener("click", onClose);
  const pop = element("div", "wi-pop");
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-modal", "true");
  pop.setAttribute("aria-labelledby", labelId);
  closeOnEscape(pop, onClose);
  const head = element("header", "wi-head");
  const line = element("div", "wi-head-line");
  const actions = element("div", "wi-actions");
  const max = buttonElement("wi-act wi-max");
  setTitleAndAriaLabel(max, l10n.t("Maximize / restore"));
  max.append(element("span", "wi-max-icon"));
  max.addEventListener("click", () => togglePressed(pop, "max", max, !pop.classList.contains("max")));
  const close = buttonElement("wi-act wi-close");
  close.setAttribute("aria-keyshortcuts", "Escape");
  closeGlyphButton(close, l10n.t("Close (Esc)"));
  close.addEventListener("click", onClose);
  actions.append(max, close);
  line.append(actions);
  head.append(line);
  pop.append(head);
  root.append(scrim, pop);
  return { root, pop, head, line, actions, max, close };
}
