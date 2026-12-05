/**
 * ⭐⭐ **统一缓存回收**（用户 2026-12-05 定）。
 *
 * 口径：
 *   · **句子与音频尽量留在本地** —— 少打服务端请求（一次滑回去不该再下一次）；
 *   · **但不能无限长** —— 每条缓存都带一个上限，超了就按 LRU 丢最久没用的。
 *
 * 为什么要有这一层：之前每个缓存各写各的上限（音频 30 条、词典 300 词、详情无上限…），
 * 于是"加一个新缓存"就等于"再加一处没人管的无限增长"。
 * ⇒ 所有缓存都用这个 `LruCache`：**上限 + 淘汰规则只有一份**。
 *
 * ⚠️ 它是**内存**缓存（会话级）；落盘的那些（词典 / 队列快照）由 `sweep.ts` 统一清理。
 */
export interface LruOptions {
  /** 最多几条 */
  max: number
  /** 多久没用就丢掉（毫秒）；不传 = 不过期 */
  ttlMs?: number
}

interface Node<V> {
  v: V
  at: number
}

export class LruCache<K, V> {
  private readonly map = new Map<K, Node<V>>()
  private readonly max: number
  private readonly ttlMs: number

  constructor(opts: LruOptions) {
    this.max = Math.max(1, Math.floor(opts.max))
    this.ttlMs = opts.ttlMs && opts.ttlMs > 0 ? opts.ttlMs : 0
  }

  /** 命中会刷新"最近使用"，所以 Map 的插入顺序就等于 LRU 顺序 */
  get(k: K): V | undefined {
    const hit = this.map.get(k)
    if (!hit) return undefined
    if (this.expired(hit)) {
      this.map.delete(k)
      return undefined
    }
    this.map.delete(k)
    hit.at = Date.now()
    this.map.set(k, hit)
    return hit.v
  }

  has(k: K): boolean {
    return this.get(k) !== undefined
  }

  set(k: K, v: V): void {
    this.map.delete(k)
    this.map.set(k, { v, at: Date.now() })
    this.evict()
  }

  delete(k: K): void {
    this.map.delete(k)
  }

  clear(): void {
    this.map.clear()
  }

  get size(): number {
    return this.map.size
  }

  /** 按 LRU 顺序丢掉超出上限 / 过期的 */
  evict(): number {
    let dropped = 0
    if (this.ttlMs > 0) {
      for (const [k, node] of Array.from(this.map)) {
        if (this.expired(node)) {
          this.map.delete(k)
          dropped++
        }
      }
    }
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value
      if (oldest === undefined) break
      this.map.delete(oldest)
      dropped++
    }
    return dropped
  }

  /** 调试/测试用：当前所有键（按 LRU 顺序，最旧在前） */
  keys(): K[] {
    return Array.from(this.map.keys())
  }

  private expired(node: Node<V>): boolean {
    return this.ttlMs > 0 && Date.now() - node.at > this.ttlMs
  }
}
