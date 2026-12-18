import * as l10n from "@vscode/l10n";

const HANDOFF_FACT_LOCALE = "en-US";

export function formatHandoffTokens(tokens: number): string {
  return tokens.toLocaleString(HANDOFF_FACT_LOCALE);
}

export function formatHandoffTime(at: number): string {
  return new Date(at).toLocaleTimeString(HANDOFF_FACT_LOCALE, { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function formatHandoffElapsed(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return total < 60 ? l10n.t("{0}s", total) : l10n.t("{0}m {1}s", Math.floor(total / 60), total % 60);
}
