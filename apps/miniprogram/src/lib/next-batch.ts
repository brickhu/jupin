/**
 * ⭐⭐ **下一批句子的本地缓存**（用户 2026-12-06 定）。
 *
 * 目的：把"打开首页要等一个网络 RTT"变成"先用上次退出前备好的那批秒开"。
 *
 * 存什么：下一批（**还没展示过的**）卡片 + 拿到它时的 seed/cursor + 时间。
 * 为什么只存"下一批"而不是整条队列：
 *   之前的队列快照会把**展示过的**旧句子铺在队首，落点被顶到第 6 句
 *   （用户实测"全库 19 句只刷到 15"）。只存"下一批"就没有这个副作用 ——
 *   打开时落点仍然是第 0 条，只是它已经是本机缓存好的。
 *
 * ⚠️ TTL 2 小时：太久以前的批次，推荐理由（未读/热度）已经变了。
 * ⚠️ 体积：10 条卡片 ≈ 6KB，storage 完全放得下。
 */
import type { ArticleCard } from '@jushuo/shared'

/** ⚠️ v1 → v2：旧的「下一批」可能是半页（1–9 条），接上首屏后会少一大截 */
const KEY = 'jushuo.nextbatch.v2'
const TTL_MS = 2 * 60 * 60 * 1000

export interface NextBatch {
  cards: ArticleCard[]
  seed: string
  cursor: string
  at: number
}

export function saveNextBatch(q: { cards: ArticleCard[]; seed: string; cursor: string }): void {
  if (q.cards.length === 0) return
  try {
    const payload: NextBatch = { cards: q.cards.slice(0, 10), seed: q.seed, cursor: q.cursor, at: Date.now() }
    wx.setStorageSync(KEY, payload)
  } catch {
    /* 存不下不影响使用 */
  }
}

export function loadNextBatch(): NextBatch | null {
  try {
    const raw = wx.getStorageSync(KEY) as NextBatch | string | undefined
    if (!raw) return null
    const q = typeof raw === 'string' ? (JSON.parse(raw) as NextBatch) : raw
    if (!q || !Array.isArray(q.cards) || q.cards.length < 5) return null
    if (!q.at || Date.now() - q.at > TTL_MS) return null
    return q
  } catch {
    return null
  }
}

export function clearNextBatch(): void {
  try {
    wx.removeStorageSync(KEY)
  } catch {
    /* ignore */
  }
}
