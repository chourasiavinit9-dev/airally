/**
 * 32-bit FNV-1a hash — microsecond-latency deterministic string key for cache lookups.
 * No dependency; avoids slow crypto.subtle for client-side cache keys.
 * @see http://www.isthe.com/chongo/tech/comp/fnv/
 */
export function fnv1a32(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Builds a compact, deterministic cache key from an arbitrary serialisable object.
 * Uses JSON.stringify ordering so the same data always produces the same key.
 */
export function makeCacheKey(namespace: string, data: unknown): string {
  const serialised = typeof data === 'string' ? data : JSON.stringify(data);
  return `${namespace}:${fnv1a32(serialised)}`;
}
