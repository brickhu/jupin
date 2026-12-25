import { z } from '@hono/zod-openapi'
import type {
  PointsLeaderboardResponse,
  PointsLeaderboardRow,
  SiteLeaderboardUser,
} from '@jushuo/shared'

import { okEnvelope } from './schemas'

/**
 * ⭐ **全站排行榜（用户积分榜）的 OpenAPI schema**（services/site-rankings.ts 的响应）。
 *
 * ⚠️ 与 shared 的 TS 类型做双向 Equal 比对（见文件末尾）—— 两边任一侧改歪都会 tsc 报错。
 */

const SiteLeaderboardUserSchema = z
  .object({
    rank: z.number().int().min(1),
    userId: z.number().int(),
    nickname: z.string(),
    avatarUrl: z.string().nullable(),
  })
  .openapi('SiteLeaderboardUser')

export const PointsLeaderboardRowSchema = SiteLeaderboardUserSchema.extend({
  /** 该榜时间窗内获得的积分（总榜 = 全部时间累计） */
  points: z.number().int().nonnegative(),
}).openapi('PointsLeaderboardRow')

export const PointsLeaderboardResponseSchema = okEnvelope(
  z
    .object({
      items: z.array(PointsLeaderboardRowSchema),
      total: z.number().int().nonnegative(),
    })
    .openapi('PointsLeaderboardResponse'),
)

type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

type _SiteLeaderboardUserParity = Equal<z.infer<typeof SiteLeaderboardUserSchema>, SiteLeaderboardUser>
type _PointsRowParity = Equal<z.infer<typeof PointsLeaderboardRowSchema>, PointsLeaderboardRow>
type _PointsResponseParity = Equal<
  z.infer<typeof PointsLeaderboardResponseSchema>['data'],
  PointsLeaderboardResponse
>

const _parityChecks: [_SiteLeaderboardUserParity, _PointsRowParity, _PointsResponseParity] = [
  true,
  true,
  true,
]
void _parityChecks
