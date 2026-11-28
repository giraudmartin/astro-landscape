/**
 * Bound a Map by insertion order (touch = delete+set moves to newest).
 * Used for decoded tile / sample caches so long sessions cannot grow without cap.
 */
export function cacheSetBounded<K, V>(
  cache: Map<K, V>,
  key: K,
  value: V,
  limit: number,
): void {
  if (limit <= 0) {
    cache.clear()
    return
  }
  if (cache.has(key)) cache.delete(key)
  cache.set(key, value)
  while (cache.size > limit) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}
