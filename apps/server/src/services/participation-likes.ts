import { and, count, eq } from 'drizzle-orm'

import { db } from '../db'
import { participationLikes, participations } from '../db/schema'
import { confirmedParticipation } from './participation-filter'
import { dispatchNotification } from './notifications'

/**
 * ⭐⭐ **参与点赞**（2026-12-18 用户定）—— 赞的是**参与记录**（一人一句一行），
 * 不是某一次 submission。
 *
 * ⚠️ 一个人对同一条参与记录最多赞一次（复合主键 `(participation_id, user_id)`）；
 *    PUT / DELETE 都**幂等**（重复赞 / 取消没赞过的都算成功），端侧可以乐观更新。
 * ⚠️ 只允许给**已确认的参与**（`bestSubmissionId` 非空，`confirmedParticipation`）点赞——
 *    待确认的参与还没上榜，不该有点赞入口；也防止往不存在的 participationId 攒脏行。
 * ⚠️ 点赞的人可以是这条参与记录的主人（自己也能给自己点）—— 用户没有限制这一条。
 * ⚠️ 点赞会给参与记录的主人发一条站内通知（prd §7.13，类型配置在 shared 的通知目录）；
 *    点赞行与通知同一个事务写，通知用唯一键幂等去重，自己赞自己不通知（见 services/notifications.ts）。
 */

/** 我在这句点过赞的参与记录 id（给排行榜卡片标「已赞」用） */
export async function listMyParticipationLikes(userId: number, articleId: string): Promise<string[]> {
  const rows = await db
    .select({ participationId: participationLikes.participationId })
    .from(participationLikes)
    .innerJoin(participations, eq(participations.id, participationLikes.participationId))
    .where(
      and(
        eq(participationLikes.userId, userId),
        eq(participations.articleId, articleId),
        confirmedParticipation,
      ),
    )
  return rows.map((r) => r.participationId)
}

/**
 * 赞 / 取消赞。返回这次请求之后的权威 `likeCount`（端侧以它为准）。
 * @returns null = 这条参与记录不存在 / 还没上榜（路由回 404）
 */
export async function setParticipationLike(
  userId: number,
  participationId: string,
  liked: boolean,
): Promise<{ liked: boolean; likeCount: number } | null> {
  const [row] = await db
    .select({ id: participations.id, userId: participations.userId, articleId: participations.articleId })
    .from(participations)
    .where(and(eq(participations.id, participationId), confirmedParticipation))
    .limit(1)
  if (!row) return null

  return db.transaction(async (tx) => {
    if (liked) {
      /** 幂等：重复 PUT 不会多出一行，也不改点赞时间（它是同一个开关，不是流水） */
      await tx.insert(participationLikes).ignore().values({ participationId, userId })
      /** ⭐ 站内通知：`like` 的受众 = 参与记录主人；幂等 / 排除自己 / 文案去向全由目录决定 */
      await dispatchNotification({
        kind: 'like',
        actorId: userId,
        recipientIds: [row.userId],
        articleId: row.articleId,
        participationId,
        tx,
      })
    } else {
      await tx
        .delete(participationLikes)
        .where(
          and(
            eq(participationLikes.participationId, participationId),
            eq(participationLikes.userId, userId),
          ),
        )
    }

    const [total] = await tx
      .select({ n: count() })
      .from(participationLikes)
      .where(eq(participationLikes.participationId, participationId))
    return { liked, likeCount: Number(total?.n ?? 0) }
  })
}
