export function deleteMissing<K>(collection: Set<K> | Map<K, unknown>, keep: ReadonlySet<K>): boolean {
  let changed = false;
  for (const key of [...collection.keys()]) {
    if (keep.has(key)) continue;
    collection.delete(key);
    changed = true;
  }
  return changed;
}
