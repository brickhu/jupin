/**
 * ⭐ **关注的人跟读者**（prd §7.1c，2026-12-27 定；2027-01-01 精简）——
 *    句屏「飞等N人参与」点名的数据源。
 *
 * 只是 `user_follows × participations × users` 的一个**观看者相关读模型**：
 *   · 谁：观看者关注的人（`user_follows.follower_id = viewerId`）；单向关注，不是好友；
 *   · 哪句：该句**已确认**的 participation（`best_submission_id IS NOT NULL`）；
 *   · 排序：最近**一次参与**（`participations.lastAt`）在前；按 `article_id` 一批查，不逐句查；
 *   · 输出：每句最多 `FOLLOWEE_READERS_MAX`（1）个昵称（同名去重，空昵称跳过），按请求的 ids 零值补齐。
 *
 * ⚠️ 这是**全时段**的展示信息；它不参与推荐排序（排序里用的是 `playlist.ts` 的 30 天窗口特征）。
 * ⚠️ 不走公开 `/api/stats/*`：那是"对所有人都一样"的统计；这里是"我关注的人"，
 *    只走鉴权的 `/api/user/followee-readers`，不向匿名 / 其他用户暴露。
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm'

import type { FolloweeReadersItem } from '@jushuo/shared'

import { db } from '../db'
import { participations, userFollows, users } from '../db/schema'
import { confirmedParticipation } from './participation-filter'

/** 文案只点名最后参与的一位（其余人数并入「等 N 人参与」的总人数） */
export const FOLLOWEE_READERS_MAX = 1

export async function followeeReadersOf(
  articleIds: string[],
  viewerId: number,
): Promise<FolloweeReadersItem[]> {
  const ids = [...new Set(articleIds.filter((id) => !!id))]
  if (ids.length === 0) return []

  const namesByArticle = new Map<string, string[]>()
  if (Number.isFinite(viewerId) && viewerId > 0) {
    /**
     * 一次 JOIN 查完这一批：`user_follows`（PK 前导 follower_id 命中当前观看者）
     * → `participations`（确认参与）→ `users`（昵称）。
     * ORDER BY 让每个 article 内最后一次参与排在前面；JS 只收第一位。
     */
    const rows = await db
      .select({
        articleId: participations.articleId,
        userId: participations.userId,
        nickname: users.nickname,
      })
      .from(participations)
      .innerJoin(
        userFollows,
        and(
          eq(userFollows.followeeId, participations.userId),
          eq(userFollows.followerId, viewerId),
        ),
      )
      .innerJoin(users, eq(users.id, participations.userId))
      .where(and(inArray(participations.articleId, ids), confirmedParticipation))
      .orderBy(asc(participations.articleId), desc(participations.lastAt), asc(participations.userId))

    const picked = new Set<string>()
    for (const row of rows) {
      /** 每句只认排序第一的那位关注者；昵称缺失时不改用更早的人，退回 N人跟读 */
      if (picked.has(row.articleId)) continue
      picked.add(row.articleId)
      const name = (row.nickname ?? '').trim()
      if (!name) continue
      namesByArticle.set(row.articleId, [name].slice(0, FOLLOWEE_READERS_MAX))
    }
  }

  return ids.map((articleId) => ({
    articleId,
    followeeNames: namesByArticle.get(articleId) ?? [],
  }))
}
