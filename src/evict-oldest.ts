export function capOldest<T>(items: T[], max: number): { items: T[]; dropped: number } {
  const dropped = Math.max(0, items.length - max);
  return { items: dropped > 0 ? items.slice(dropped) : items, dropped };
}

export function evictOldestOver<K, V>(collection: Map<K, V>, max: number, onEvict?: (key: K, value: V) => void): void;
export function evictOldestOver<K>(collection: Set<K>, max: number, onEvict?: (key: K) => void): void;
export function evictOldestOver<K, V>(collection: Map<K, V> | Set<K>, max: number, onEvict?: (key: K, value: V) => void): void {
  while (collection.size > max) {
    const oldest = collection.keys().next();
    if (oldest.done) return;
    const value = (collection instanceof Map ? collection.get(oldest.value) : oldest.value) as V;
    collection.delete(oldest.value);
    onEvict?.(oldest.value, value);
  }
}

export function setNewest<K, V>(map: Map<K, V>, key: K, value: V, max: number, onEvict?: (key: K, value: V) => void): void {
  map.delete(key);
  map.set(key, value);
  evictOldestOver(map, max, onEvict);
}
