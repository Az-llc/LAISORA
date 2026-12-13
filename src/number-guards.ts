export function toNumberOrNaN(value: unknown): number {
  return typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
}

export function isNonNegativeNumber(value: unknown): value is number {
  return Number.isFinite(value) && (value as number) >= 0;
}

export function isNonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

export function isRetainedResponseCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 2;
}
