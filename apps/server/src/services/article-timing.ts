/**
 * ⭐ **逐词时间戳 + 响度包络**（`audio.timing`）的唯一读写入口。
 *
 * 存放：`articles.timing` 这一列（JSON）。为什么不是对象存储：
 *   实测云端 `put` 成功、`get` 读回 **0 字节** —— 这份数据喂着"逐词高亮"和
 *   "底部渐变光的跟拍"，拿不到就退化成估算/不动，而且没有任何报错。
 *   放列里没有第二个存放点，也不会受对象存储/多实例影响。
 *
 * ⚠️ 老内容库可能还留着 `content/audio/<id>.json`（本机读盘那条路），
 *    读取时保留兜底：**列优先，文件次之**。
 */
import { eq } from 'drizzle-orm'

import { db } from '../db'
import { articles } from '../db/schema'

export interface ArticleTiming {
  items: { startMs: number; endMs: number }[]
  frameMs?: number
  levels?: number[]
}

/** 校验 + 规范化：丢掉非法条目；没有 levels 就只留 items */
export function normalizeTiming(raw: unknown): ArticleTiming | null {
  /**
   * ⚠️⚠️ **MySQL 的 JSON 列经驱动回来可能是字符串**（取决于驱动/兼容模式）。
   *    不先 parse 的话 `raw.items` 永远是 undefined ⇒ 一律返回 null，
   *    而本地因为 `content/audio/<id>.json` 兜底还在，**看不出这个问题**
   *    （云端没有那份文件，于是 `audio.timing` 恒为 null —— 用户真机上的症状）。
   */
  let value: unknown = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  const o = (value ?? {}) as { items?: unknown; frameMs?: unknown; levels?: unknown }
  const itemsRaw = Array.isArray(o.items) ? o.items : []
  const items = itemsRaw
    .map((it) => {
      const x = it as { startMs?: unknown; endMs?: unknown }
      return { startMs: Number(x.startMs), endMs: Number(x.endMs) }
    })
    .filter((it) => Number.isFinite(it.startMs) && Number.isFinite(it.endMs) && it.endMs > it.startMs)
  if (items.length === 0) return null

  const frameMs = Number(o.frameMs)
  const levels = Array.isArray(o.levels)
    ? o.levels.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v >= 0 && v <= 1)
    : []
  return levels.length > 0 && Number.isFinite(frameMs) && frameMs > 0 ? { items, frameMs, levels } : { items }
}

/** 读：列优先（那一行就在手边，详情接口本来已经查了文章） */
export function timingOf(column: unknown): ArticleTiming | null {
  return normalizeTiming(column)
}

/** 写：`articles.timing`（唯一写入方） */
export async function saveArticleTiming(articleId: string, raw: unknown): Promise<ArticleTiming | null> {
  const timing = normalizeTiming(raw)
  if (!timing) return null
  await db.update(articles).set({ timing }).where(eq(articles.id, articleId))
  return timing
}
