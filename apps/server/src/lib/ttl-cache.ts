/**
 * ⭐ 有上限的 TTL Map（进程内短期缓存用）。
 *
 * 只适合可重新计算的小数据（例如“词典确认查不到”的短期负缓存），不是持久化存储。
 * 到期的 key 不会被后台清理：读取时惰性淘汰，写入前也会清过期；达到上限后淘汰最旧的条目，
 * 防止随机词形把内存撑爆。
 */
export class TtlCache<K, V> {
  private readonly store = new Map<K, { value: V; expiresAt: number }>()

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
  ) {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw new Error('ttlMs 必须为正数')
    if (!Number.isInteger(maxEntries) || maxEntries <= 0) throw new Error('maxEntries 必须为正整数')
  }

  get(key: K, now: number = Date.now()): V | undefined {
    const item = this.store.get(key)
    if (!item) return undefined
    if (item.expiresAt <= now) {
      this.store.delete(key)
      return undefined
    }
    return item.value
  }

  set(key: K, value: V, now: number = Date.now()): void {
    this.store.delete(key)
    this.prune(now)
    while (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next()
      if (oldest.done) break
      this.store.delete(oldest.value)
    }
    this.store.set(key, { value, expiresAt: now + this.ttlMs })
  }

  delete(key: K): void {
    this.store.delete(key)
  }

  clear(): void {
    this.store.clear()
  }

  get size(): number {
    return this.store.size
  }

  private prune(now: number): void {
    for (const [key, item] of this.store) {
      if (item.expiresAt <= now) this.store.delete(key)
    }
  }
}
