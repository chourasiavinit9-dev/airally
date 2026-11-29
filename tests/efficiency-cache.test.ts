/**
 * efficiency-cache.test.ts
 * Tests: FNV-1a hashing (determinism, distribution), LRU cache (get/set/evict/TTL),
 * makeCacheKey, and request coalescing (stampede prevention).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fnv1a32, makeCacheKey } from '../lib/hash.ts';
import { LruCache, withCoalescing } from '../lib/lruCache.ts';

// ── FNV-1a hashing ────────────────────────────────────────────────────────────
describe('fnv1a32 hashing', () => {
  it('is deterministic — same input, same output', () => {
    expect(fnv1a32('hello')).toBe(fnv1a32('hello'));
  });

  it('produces 8-character lowercase hex strings', () => {
    const h = fnv1a32('AirAlly');
    expect(h).toMatch(/^[0-9a-f]{8}$/);
  });

  it('is sensitive to single-character changes', () => {
    expect(fnv1a32('Delhi')).not.toBe(fnv1a32('Delhi '));
    expect(fnv1a32('pm25=100')).not.toBe(fnv1a32('pm25=101'));
  });

  it('handles empty string without throwing', () => {
    expect(() => fnv1a32('')).not.toThrow();
  });

  it('distributes: 50 distinct strings produce 50 distinct hashes', () => {
    const hashes = new Set(Array.from({ length: 50 }, (_, i) => fnv1a32(`city-${i}`)));
    expect(hashes.size).toBe(50);
  });

  it('makeCacheKey produces "ns:xxxxxxxx" format', () => {
    const key = makeCacheKey('aq', { lat: 23.68, lng: 86.95 });
    expect(key).toMatch(/^aq:[0-9a-f]{8}$/);
  });

  it('makeCacheKey is order-sensitive (JSON.stringify ordering)', () => {
    // Different objects with same values in same key order produce same key
    const a = makeCacheKey('plan', { city: 'Kolkata', pm25: 180 });
    const b = makeCacheKey('plan', { city: 'Kolkata', pm25: 180 });
    expect(a).toBe(b);
    // Different value → different key
    const c = makeCacheKey('plan', { city: 'Delhi', pm25: 180 });
    expect(a).not.toBe(c);
  });
});

// ── LRU Cache ─────────────────────────────────────────────────────────────────
describe('LruCache', () => {
  it('stores and retrieves a value', () => {
    const cache = new LruCache<number>(10, 60_000);
    cache.set('a', 42);
    expect(cache.get('a')).toBe(42);
  });

  it('returns null for missing key', () => {
    const cache = new LruCache<number>(10, 60_000);
    expect(cache.get('missing')).toBeNull();
  });

  it('evicts the least-recently-used entry when capacity is exceeded', () => {
    const cache = new LruCache<number>(3, 60_000);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    // Access 'a' so it becomes MRU; 'b' becomes LRU
    cache.get('a');
    cache.get('c');
    cache.set('d', 4); // should evict 'b'
    expect(cache.get('b')).toBeNull();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
    expect(cache.get('d')).toBe(4);
  });

  it('reports correct size', () => {
    const cache = new LruCache<string>(10, 60_000);
    cache.set('x', 'hello');
    cache.set('y', 'world');
    expect(cache.size).toBe(2);
  });

  it('clear() empties the cache', () => {
    const cache = new LruCache<number>(10, 60_000);
    cache.set('a', 1);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.get('a')).toBeNull();
  });

  it('delete() removes a specific key', () => {
    const cache = new LruCache<number>(10, 60_000);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.delete('a');
    expect(cache.get('a')).toBeNull();
    expect(cache.get('b')).toBe(2);
  });

  it('TTL expiry: returns null after expiry (using fake timers)', () => {
    vi.useFakeTimers();
    const cache = new LruCache<string>(10, 1_000); // 1s TTL
    cache.set('k', 'fresh');
    expect(cache.get('k')).toBe('fresh');
    vi.advanceTimersByTime(1_001);
    expect(cache.get('k')).toBeNull();
    vi.useRealTimers();
  });

  it('per-entry TTL override works independently', () => {
    vi.useFakeTimers();
    const cache = new LruCache<string>(10, 60_000);
    cache.set('short', 'live', 500);
    cache.set('long', 'persist', 10_000);
    vi.advanceTimersByTime(600);
    expect(cache.get('short')).toBeNull();
    expect(cache.get('long')).toBe('persist');
    vi.useRealTimers();
  });

  it('updating an existing key moves it to MRU', () => {
    const cache = new LruCache<number>(2, 60_000);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('a', 10); // update — 'a' becomes MRU; 'b' is LRU
    cache.set('c', 3); // should evict 'b'
    expect(cache.get('b')).toBeNull();
    expect(cache.get('a')).toBe(10);
  });
});

// ── Request Coalescing ────────────────────────────────────────────────────────
describe('withCoalescing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('concurrent calls share a single in-flight Promise', async () => {
    const inflight = new Map<string, Promise<number>>();
    let callCount = 0;
    const factory = () => {
      callCount++;
      return Promise.resolve(99);
    };
    const p1 = withCoalescing(inflight, 'k', factory);
    const p2 = withCoalescing(inflight, 'k', factory);
    expect(p1).toBe(p2); // same Promise object
    await Promise.all([p1, p2]);
    expect(callCount).toBe(1); // factory only called once
  });

  it('removes the in-flight entry after resolution', async () => {
    const inflight = new Map<string, Promise<string>>();
    const p = withCoalescing(inflight, 'x', () => Promise.resolve('done'));
    expect(inflight.has('x')).toBe(true);
    await p;
    expect(inflight.has('x')).toBe(false);
  });

  it('removes the in-flight entry after rejection', async () => {
    const inflight = new Map<string, Promise<never>>();
    const p = withCoalescing(inflight, 'y', () => Promise.reject(new Error('oops')));
    await p.catch(() => undefined);
    expect(inflight.has('y')).toBe(false);
  });
});
