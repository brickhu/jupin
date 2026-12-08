/**
 * ⭐ **逐词时间戳 + 响度包络**（`articles.timing`）的唯一读写入口。
 *
 * 存放：`articles.timing` 这一列（JSON）。为什么不是对象存储：
 *   实测云端 `put` 成功、`get` 读回 **0 字节** —— 这份数据喂着"逐词高亮"和
 *   "底部渐变光的跟拍"，拿不到就退化成估算/不动，而且没有任何报错。
 *   放列里没有第二个存放点，也不会受对象存储/多实例影响。
 *
 * ⚠️ 老内容库可能还留着 `content/audio/<id>.json`（本机读盘那条路），
 *    读取时保留兜底：**列优先，文件次之**。
 *
 * ⚠️⚠️ **两块数据是两个来源，别当成一件事**：
 *   · `items`（逐词时间戳）来自 TTS 的对齐数据，只有**合成那一刻**才有 ——
 *     所以由管理台生成完音频后 POST 进来（`routes/admin.ts` 的 `/articles/{id}/timing`）；
 *   · `levels`（响度包络）是**音频自己的属性**，任何时候都能从 mp3 重算 ——
 *     所以由服务端在**收到音频时**算（`services/audio-envelope.ts`），
 *     并在管理台只送 items 时**保留**已经算好的那份。
 *   这两条一旦绑死（"没有 items 就没有 levels"），管理台新增的句子就会两头都缺 ——
 *   用户 2026-12-08 报的「新句子没有声音响度的节奏」就是这个。
 */
import { eq } from 'drizzle-orm'

import { db } from '../db'
import { articles } from '../db/schema'

export interface ArticleTiming {
  items: { startMs: number; endMs: number }[]
  frameMs?: number
  levels?: number[]
}

/** 只留合法的包络（帧长 > 0、至少一格、每格 0–1）；不合法就是 undefined */
function envelopeOf(frameMsRaw: unknown, levelsRaw: unknown): { frameMs: number; levels: number[] } | undefined {
  const frameMs = Number(frameMsRaw)
  const levels = Array.isArray(levelsRaw)
    ? levelsRaw.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v >= 0 && v <= 1)
    : []
  return levels.length > 0 && Number.isFinite(frameMs) && frameMs > 0 ? { frameMs, levels } : undefined
}

/**
 * 校验 + 规范化：丢掉非法条目、清理非法包络。
 *
 * ⚠️ 两块**至少有一块**就不是 null —— 只有 items（老数据 / 还没算包络）、
 *    只有 levels（对齐数据缺失，但音频在）都算"有 timing"。
 */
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
    /**
     * ⚠️⚠️ **零长度的词要留下**（`endMs === startMs`），只丢"倒过来"的坏条目。
     *
     *    引擎的对齐偶尔给一个零长度段（实测 fish 的 `are 2.000→2.000`）。
     *    逐词高亮只用 `startMs`，零长度完全无害；但一旦在这里丢掉它，
     *    `items.length` 就与 `plainWordsOf(text)` 对不上 ⇒ 客户端**整句退回等分估算**
     *    —— 表现就是"这句子高亮还是跟不上"，而且没有任何报错。
     */
    .filter((it) => Number.isFinite(it.startMs) && Number.isFinite(it.endMs) && it.endMs >= it.startMs)

  const envelope = envelopeOf(o.frameMs, o.levels)
  if (items.length === 0 && !envelope) return null
  return envelope ? { items, ...envelope } : { items }
}

/** 读：列优先（那一行就在手边，详情接口本来已经查了文章） */
export function timingOf(column: unknown): ArticleTiming | null {
  return normalizeTiming(column)
}

/** 这一行当前的 timing（写之前要先拿它做合并） */
async function readTiming(articleId: string): Promise<ArticleTiming | null> {
  const [row] = await db
    .select({ timing: articles.timing })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1)
  return normalizeTiming(row?.timing)
}

/**
 * 写：`articles.timing`（唯一写入方）—— 以 items 为主。
 *
 * ⚠️ 只送来 items（管理台生成完音频只带对齐数据）时**保留已有的包络**：
 *    包络是音频的属性、已经由上面那条路算好了，不能被这次写入抹掉。
 */
export async function saveArticleTiming(articleId: string, raw: unknown): Promise<ArticleTiming | null> {
  const incoming = normalizeTiming(raw)
  if (!incoming) return null
  const prev = await readTiming(articleId)
  const next: ArticleTiming =
    incoming.levels?.length || !prev?.levels?.length
      ? incoming
      : { ...incoming, frameMs: prev.frameMs, levels: prev.levels }
  await db.update(articles).set({ timing: next }).where(eq(articles.id, articleId))
  return next
}

/**
 * 写：只更新响度包络（音频到了 / 回填时用），**保留 items**。
 *
 * @returns 写进去的那份 timing；包络不合法（空音频）就是 null
 */
export async function saveArticleEnvelope(
  articleId: string,
  envelope: { frameMs: number; levels: number[] },
): Promise<ArticleTiming | null> {
  const clean = envelopeOf(envelope.frameMs, envelope.levels)
  if (!clean) return null
  const prev = await readTiming(articleId)
  const next: ArticleTiming = { items: prev?.items ?? [], ...clean }
  await db.update(articles).set({ timing: next }).where(eq(articles.id, articleId))
  return next
}
