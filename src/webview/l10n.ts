import * as l10n from "@vscode/l10n";
import { uiLanguageLocale } from "../ui-language";

export function configureWebviewL10n(bundle: Record<string, string> | undefined): void {
  l10n.config({ contents: bundle ?? {} });
}

export function loadingHistoryText(): string {
  return l10n.t("Loading history…");
}

export function uiLocale(): string {
  return uiLanguageLocale(typeof document === "undefined" ? "" : document.documentElement?.lang);
}

export function formatDateTime(ms: number | null): string {
  if (ms === null) return "?";
  return new Date(ms).toLocaleString(uiLocale(), { hour12: false });
}
