export function lastIndexAtOrBefore<T>(sorted: readonly T[], at: number, keyOf: (item: T) => number): number {
  let low = 0, high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (keyOf(sorted[middle]) <= at) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}
