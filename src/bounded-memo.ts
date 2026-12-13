export function setBounded<K, V>(memo: Map<K, V>, limit: number, key: K, value: V): void {
  if (memo.size >= limit) memo.clear();
  memo.set(key, value);
}
