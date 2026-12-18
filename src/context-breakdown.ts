import { isObjectRecord } from "./object-record";
import { isNonNegativeNumber } from "./number-guards";
import type { ContextBreakdownRow } from "./protocol";

export function contextBreakdownRows(categories: unknown): ContextBreakdownRow[] {
  if (!Array.isArray(categories)) return [];
  return categories.flatMap((category): ContextBreakdownRow[] =>
    isObjectRecord(category) && category.kind === "used" && typeof category.name === "string" && category.name !== "" &&
    isNonNegativeNumber(category.tokens)
      ? [{ name: category.name, tokens: category.tokens }]
      : []);
}

export function contextUsageTitle(line: string, rows: readonly ContextBreakdownRow[] | undefined, formatTokens: (tokens: number) => string): string {
  if (!rows || rows.length === 0) return line;
  return [line, ...rows.map(row => `${row.name}: ${formatTokens(row.tokens)}`)].join("\n");
}
