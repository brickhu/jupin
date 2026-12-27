import { and, count, eq } from 'drizzle-orm'

import { db } from '../db'
import { userFollows, users } from '../db/schema'
import { dispatchNotification } from './notifications'

/**
 * ⭐ **关注关系**（prd §7.10，2026-12-25 定）—— 单向关注，不是好友。
 *
 * ⚠️ 同一对 (follower, followee) 只有一行（复合主键），所以 `follow` / `unfollow`
 *    都幂等；不能关注自己、只能关注 normal 账号，由 `setFollow` 判断。
 * ⚠️ 除关系行外只有一件事：**新关注**给被关注者一条站内通知（prd §7.13；类型在 shared 目录，
 *    幂等去重，取消后再关注也不重复发）。取关不撤回已发的通知；不发积分 / 饼干。
 * ⚠️ 关注同时是「朗读动态」的订阅关系 —— 对方第一次读完新句子时由 article-views 给粉丝发通知。
 */
export interface FollowCounts {
  /** 这个人关注了多少人 */
  followingCount: number
  /** 多少人关注了这个人 */
  followerCount: number
}

export async function readFollowCounts(userId: number): Promise<FollowCounts> {
  const [following, followers] = await Promise.all([
    db.select({ n: count() }).from(userFollows).where(eq(userFollows.followerId, userId)),
    db.select({ n: count() }).from(userFollows).where(eq(userFollows.followeeId, userId)),
  ])
  return {
    followingCount: Number(following[0]?.n ?? 0),
    followerCount: Number(followers[0]?.n ?? 0),
  }
}

/** 看的人有没有关注这个主页主人。本人 / 匿名一律 false（不能关注自己，也没有观众）。 */
export async function readIsFollowing(viewerId: number, ownerId: number): Promise<boolean> {
  if (viewerId <= 0 || viewerId === ownerId) return false
  const [row] = await db
    .select({ followerId: userFollows.followerId })
    .from(userFollows)
    .where(and(eq(userFollows.followerId, viewerId), eq(userFollows.followeeId, ownerId)))
    .limit(1)
  return !!row
}

export type SetFollowResult =
  | { kind: 'ok'; following: boolean; followerCount: number }
  | { kind: 'self' }
  | { kind: 'not_found' }

/**
 * 关注 / 取关（幂等）。返回写后的 `followerCount`（权威值，端侧直接覆盖）。
 * ⚠️ 目标被禁 / 不存在 → not_found；不能关注自己 → self。
 */
export async function setFollow(
  followerId: number,
  followeeId: number,
  following: boolean,
): Promise<SetFollowResult> {
  if (followerId === followeeId) return { kind: 'self' }

  const [target] = await db
    .select({ status: users.status })
    .from(users)
    .where(eq(users.id, followeeId))
    .limit(1)
  if (!target || target.status !== 'normal') return { kind: 'not_found' }

  if (following) {
    await db.transaction(async (tx) => {
      await tx.insert(userFollows).ignore().values({ followerId, followeeId })
      /** ⭐ 站内通知：`follow` 的受众 = 被关注者（幂等；唯一键 (recipient, 'follow', actor, '')） */
      await dispatchNotification({
        kind: 'follow',
        actorId: followerId,
        recipientIds: [followeeId],
        tx,
      })
    })
  } else {
    await db
      .delete(userFollows)
      .where(and(eq(userFollows.followerId, followerId), eq(userFollows.followeeId, followeeId)))
  }

  const [row] = await db
    .select({ n: count() })
    .from(userFollows)
    .where(eq(userFollows.followeeId, followeeId))
  return { kind: 'ok', following, followerCount: Number(row?.n ?? 0) }
}
