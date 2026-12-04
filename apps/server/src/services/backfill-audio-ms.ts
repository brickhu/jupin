/**
 * ⭐ **回填标准音时长**（`articles.standard_audio_ms_us/uk`）。
 *
 * ## 为什么需要
 *
 * 这一列是**派生值**：入库时如果没量过（老内容、或那条写入路径没带上），
 * 卡片下发的 `audio.durationMs` 就是 `null` ⇒ 客户端**逐词高亮**没有时长可用
 * ⇒ 只能等播放器报出 duration 才建得出落点表 ⇒ 表现为「播到一半才开始高亮」。
 *
 * ⚠️ 从**对象存储**读音频（不是 `content/`）：`content/` 是遗留目录，
 *    而这个函数要能在任何环境跑（本机 / dev / prod）。
 *
 * 调用方：`scripts/backfill-audio-ms.ts`（命令行）与启动时的 `BACKFILL_AUDIO_MS`。
 */
import { eq, sql } from 'drizzle-orm'

import { db } from '../db'
import { articles } from '../db/schema'
import { getStorage } from '../storage'
import { mp3DurationMs } from './mp3-duration'
import { audioKeyOf } from './standard-audio'

export interface BackfillResult {
  total: number
  ok: number
  missing: number
  unparsable: number
}

export async function backfillAudioMs(opts: { force?: boolean } = {}): Promise<BackfillResult> {
  const force = opts.force === true
  /** ⚠️ 只处理"有标准音但那列还空着"的行 —— 没标准音的本来就该空 */
  const rows = await db
    .select({ id: articles.id, standardAudio: articles.standardAudioUs, ms: articles.standardAudioMsUs })
    .from(articles)
    .where(
      force
        ? sql`${articles.standardAudioUs} is not null`
        : sql`${articles.standardAudioUs} is not null AND (${articles.standardAudioMsUs} IS NULL OR ${articles.standardAudioMsUs} = 0)`,
    )

  const storage = getStorage()
  const out: BackfillResult = { total: rows.length, ok: 0, missing: 0, unparsable: 0 }

  for (const row of rows) {
    const key = row.standardAudio ?? audioKeyOf(row.id)
    let bytes: Uint8Array
    try {
      bytes = await storage.get(key)
    } catch {
      /** ⚠️ 音频不在存储里 —— 这是**数据问题**，明确报出来 */
      console.warn(`[backfill] 存储里没有 ${key}（${row.id}）`)
      out.missing++
      continue
    }
    const ms = mp3DurationMs(Buffer.from(bytes))
    if (ms === null) {
      console.warn(`[backfill] 解析不出时长 ${row.id}`)
      out.unparsable++
      continue
    }
    await db.update(articles).set({ standardAudioMsUs: ms }).where(eq(articles.id, row.id))
    out.ok++
  }

  console.log(
    `[backfill] 完成：共 ${out.total} · 成功 ${out.ok} · 存储里没有 ${out.missing} · 解析不出 ${out.unparsable}`,
  )
  return out
}
