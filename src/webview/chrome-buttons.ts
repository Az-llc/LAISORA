import * as l10n from "@vscode/l10n";
import { setTitleAndAriaLabel } from "./element";

export const EXPORT_GLYPH = "↧";
export const HANDOFF_GLYPH = "⇉";

export function exportConversationLabel(): string {
  return l10n.t("Export conversation to Markdown");
}

export function handoffMenuLabel(): string {
  return l10n.t("Hand off to a new conversation");
}

export function paintComposerAction(button: HTMLButtonElement, action: "send" | "stop"): void {
  if (action === "send") {
    button.textContent = "➤";
    button.className = "icon";
    button.title = l10n.t("Send (Enter)");
    button.setAttribute("aria-label", l10n.t("Send"));
    return;
  }
  button.textContent = "◼";
  button.className = "icon stop";
  setTitleAndAriaLabel(button, l10n.t("Stop"));
}
