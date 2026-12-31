import { and, asc, desc, eq, or, type SQL } from 'drizzle-orm'
import { dayKey, isValidDay } from '@jushuo/shared'

import { db } from '../db'
import { articles, playlistWeightBoosts } from '../db/schema'

/**
 * ⭐ **首页推荐权重加成**（运营配置）—— 配置存 `playlist_weight_boosts`，不写死在代码里。
 *
 * 不是单独的「置顶规则」：它直接加到候选的统一主排序权重上
 * （`weight = 参与人数 + 加成`），再由同一套排序决定先后。
 *
 * - `global`：全局权重加成（`day=''`）；把某句加到足够大，未刷到的用户默认流第一句就是它。
 * - `daily`：某一天（北京时间 `YYYY-MM-DD`）的权重加成，适合新年等节点；同日同句取较大值。
 *
 * 读写边界：
 * - 管理入口是 `GET/PUT/DELETE /api/admin/playlist-weights`（唯一写服务在本文件）；
 * - 推荐请求 `buildPlaylist` 每次调 `loadActiveWeightBoosts` 从库读当前生效配置；
 * - 不设进程内缓存，后台改完立刻对下一次推荐生效。
 *
 * ⚠️ 只对「没刷到过（无曝光）且没参与」的候选生效；刷到 / 参与后加成归零。
 * ⚠️ 只在默认推荐流生效；分类 / 关注范围等限定范围下不加成。
 */
export const PLAYLIST_WEIGHT_SCOPES = ['global', 'daily'] as const
export type PlaylistWeightScope = (typeof PLAYLIST_WEIGHT_SCOPES)[number]

/** 数据库里的原始行（`day=''` 表示 global） */
export interface PlaylistWeightRow {
  scope: PlaylistWeightScope
  day: string
  articleId: string
  boost: number
}

/** 管理接口 / jupin skill 看到的形状（global 的 date 为 null） */
export interface PlaylistWeightEntry {
  scope: PlaylistWeightScope
  date: string | null
  articleId: string
  boost: number
  createdAt: string
  updatedAt: string
}

export interface PlaylistWeightListFilter {
  scope?: PlaylistWeightScope
  date?: string
  articleId?: string
}

function toEntry(row: typeof playlistWeightBoosts.$inferSelect): PlaylistWeightEntry {
  return {
    scope: row.scope,
    date: row.day === '' ? null : row.day,
    articleId: row.articleId,
    boost: row.boost,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/**
 * 规范 `(scope, date)`：global 不接受 date；daily 必须是北京时间自然日 `YYYY-MM-DD`。
 * 写接口和 list 查询都走这一条规则，避免两处对日期的解释漂移。
 */
export function normalizePlaylistWeightDate(
  scope: PlaylistWeightScope,
  rawDate: string | null | undefined,
): { ok: true; day: string } | { ok: false; error: string } {
  if (scope === 'global') {
    if (String(rawDate ?? '').trim() !== '') {
      return { ok: false, error: 'global 配置不能带 date' }
    }
    return { ok: true, day: '' }
  }
  const day = String(rawDate ?? '').trim()
  if (!isValidDay(day)) {
    return { ok: false, error: 'daily 配置必须带合法的 date（YYYY-MM-DD，北京时间）' }
  }
  return { ok: true, day }
}

/** 某个时刻生效的权重加成（同日同句取较大值）—— 纯函数，输入来自数据库 */
export function activeWeightBoostsOf(at: Date, rows: readonly PlaylistWeightRow[]): Record<string, number> {
  const out: Record<string, number> = {}
  const today = dayKey(at)
  const add = (id: string, raw: number): void => {
    const key = String(id ?? '').trim()
    const n = Number(raw)
    if (!key || !Number.isFinite(n) || n <= 0) return
    out[key] = Math.max(out[key] ?? 0, n)
  }
  for (const row of rows) {
    if (row.scope === 'global' || (row.scope === 'daily' && row.day === today)) {
      add(row.articleId, row.boost)
    }
  }
  return out
}

/** 读取某个时刻生效的权重加成（global + 当天 daily；数据库是唯一来源） */
export async function loadActiveWeightBoosts(at: Date = new Date()): Promise<Record<string, number>> {
  const today = dayKey(at)
  const rows = await db
    .select({
      scope: playlistWeightBoosts.scope,
      day: playlistWeightBoosts.day,
      articleId: playlistWeightBoosts.articleId,
      boost: playlistWeightBoosts.boost,
    })
    .from(playlistWeightBoosts)
    .where(
      or(
        eq(playlistWeightBoosts.scope, 'global'),
        and(eq(playlistWeightBoosts.scope, 'daily'), eq(playlistWeightBoosts.day, today)),
      ),
    )
  return activeWeightBoostsOf(at, rows)
}

/** 管理查询：按 scope / date / articleId 过滤，全部可选 */
export async function listPlaylistWeights(filter: PlaylistWeightListFilter = {}): Promise<PlaylistWeightEntry[]> {
  const conds: SQL[] = []
  if (filter.scope) conds.push(eq(playlistWeightBoosts.scope, filter.scope))
  if (filter.date !== undefined) conds.push(eq(playlistWeightBoosts.day, filter.date))
  if (filter.articleId) conds.push(eq(playlistWeightBoosts.articleId, filter.articleId))
  const rows = await db
    .select()
    .from(playlistWeightBoosts)
    .where(conds.length > 0 ? and(...conds) : undefined)
    .orderBy(
      desc(playlistWeightBoosts.day),
      desc(playlistWeightBoosts.boost),
      asc(playlistWeightBoosts.articleId),
    )
  return rows.map(toEntry)
}

/**
 * 新增或修改一条配置（唯一键：scope + day + articleId）。
 * 返回 null 表示句子不存在；其余情况返回写入后的完整行。
 * ⚠️ 写入前必须确认句子存在，避免手滑把权重配到一个永远不会被推荐的 id 上。
 */
export async function upsertPlaylistWeight(input: {
  scope: PlaylistWeightScope
  day: string
  articleId: string
  boost: number
}): Promise<PlaylistWeightEntry | null> {
  const [article] = await db
    .select({ id: articles.id })
    .from(articles)
    .where(eq(articles.id, input.articleId))
    .limit(1)
  if (!article) return null

  const now = new Date()
  await db
    .insert(playlistWeightBoosts)
    .values({
      scope: input.scope,
      day: input.day,
      articleId: input.articleId,
      boost: input.boost,
      updatedAt: now,
    })
    .onDuplicateKeyUpdate({ set: { boost: input.boost, updatedAt: now } })
  const [row] = await db
    .select()
    .from(playlistWeightBoosts)
    .where(
      and(
        eq(playlistWeightBoosts.scope, input.scope),
        eq(playlistWeightBoosts.day, input.day),
        eq(playlistWeightBoosts.articleId, input.articleId),
      ),
    )
    .limit(1)
  if (!row) throw new Error('权重配置写入后没有读回：' + input.articleId)
  return toEntry(row)
}

/** 删除一条配置；返回是否真的删到了（false = 原本就不存在） */
export async function deletePlaylistWeight(input: {
  scope: PlaylistWeightScope
  day: string
  articleId: string
}): Promise<boolean> {
  const result = await db
    .delete(playlistWeightBoosts)
    .where(
      and(
        eq(playlistWeightBoosts.scope, input.scope),
        eq(playlistWeightBoosts.day, input.day),
        eq(playlistWeightBoosts.articleId, input.articleId),
      ),
    )
  const raw = result as unknown as { affectedRows?: number } | Array<{ affectedRows?: number }>
  const affected = Number((Array.isArray(raw) ? raw[0]?.affectedRows : raw?.affectedRows) ?? 0)
  return affected > 0
}

/** 这个候选能不能吃加成：刷到过 / 参与过 ⇒ 0（权重回到普通水平） */
export function effectiveWeightBoostOf(
  boost: number,
  candidate: { seen?: number; participated?: number },
): number {
  if ((candidate.seen ?? 0) !== 0 || (candidate.participated ?? 0) !== 0) return 0
  const n = Number(boost)
  return Number.isFinite(n) && n > 0 ? n : 0
}
