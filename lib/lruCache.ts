/**
 * Generic in-memory LRU (Least-Recently-Used) cache with TTL support.
 *
 * Uses a doubly-linked list + Map for O(1) get / set / evict.
 * Designed to back AI-plan and air-quality calls so identical inputs cost 0 ms.
 */

interface LruLink<V> {
  prev: LruNode<V> | LruLink<V> | null;
  next: LruNode<V> | LruLink<V> | null;
}

interface LruNode<V> extends LruLink<V> {
  key: string;
  value: V;
  expiresAt: number;
}

function isLruNode<V>(link: LruLink<V> | null): link is LruNode<V> {
  return link !== null && 'key' in link && 'value' in link;
}

/** Bounded O(1) doubly-linked-list LRU cache with per-entry TTL expiration. */
export class LruCache<V> {
  private readonly map = new Map<string, LruNode<V>>();
  private readonly capacity: number;
  private readonly defaultTtlMs: number;
  /** Sentinel head (most-recently used) and tail (least-recently used). */
  private readonly head: LruLink<V>;
  private readonly tail: LruLink<V>;

  constructor(capacity: number, defaultTtlMs: number) {
    this.capacity = capacity;
    this.defaultTtlMs = defaultTtlMs;
    this.head = { prev: null, next: null };
    this.tail = { prev: null, next: null };
    this.head.next = this.tail;
    this.tail.prev = this.head;
  }

  get(key: string): V | null {
    const node = this.map.get(key);
    if (!node) return null;
    if (Date.now() > node.expiresAt) {
      this.remove(node);
      return null;
    }
    this.moveToFront(node);
    return node.value;
  }

  set(key: string, value: V, ttlMs?: number): void {
    const existing = this.map.get(key);
    if (existing) {
      existing.value = value;
      existing.expiresAt = Date.now() + (ttlMs ?? this.defaultTtlMs);
      this.moveToFront(existing);
      return;
    }
    const node: LruNode<V> = {
      key,
      value,
      expiresAt: Date.now() + (ttlMs ?? this.defaultTtlMs),
      prev: null,
      next: null,
    };
    this.map.set(key, node);
    this.insertFront(node);
    if (this.map.size > this.capacity) {
      const lru = this.tail.prev;
      if (isLruNode(lru)) this.remove(lru);
    }
  }

  has(key: string): boolean {
    return this.get(key) !== null;
  }

  delete(key: string): void {
    const node = this.map.get(key);
    if (node) this.remove(node);
  }

  clear(): void {
    this.map.clear();
    this.head.next = this.tail;
    this.tail.prev = this.head;
  }

  get size(): number {
    return this.map.size;
  }

  private insertFront(node: LruNode<V>): void {
    const first = this.head.next;
    node.prev = this.head;
    node.next = first;
    if (first) first.prev = node;
    this.head.next = node;
  }

  private remove(node: LruNode<V>): void {
    const prev = node.prev;
    const next = node.next;
    if (prev) prev.next = next;
    if (next) next.prev = prev;
    this.map.delete(node.key);
  }

  private moveToFront(node: LruNode<V>): void {
    this.remove(node);
    this.map.set(node.key, node); // re-add after remove deleted it
    this.insertFront(node);
  }
}

/**
 * Request coalescing — prevents cache stampede on concurrent identical requests.
 * Wraps any async factory; concurrent callers share one in-flight Promise.
 */
export function withCoalescing<T>(
  inflight: Map<string, Promise<T>>,
  key: string,
  factory: () => Promise<T>,
): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing;
  const promise = factory().finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}
