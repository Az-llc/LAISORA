export function trackSettled<K>(map: Map<K, Promise<void>>, key: K, result: Promise<unknown>): void {
  const settled = result.then(() => undefined, () => undefined);
  map.set(key, settled);
  void settled.then(() => {
    if (map.get(key) === settled) map.delete(key);
  });
}
