import { z } from '@hono/zod-openapi'
import type {
  AverageLeaderboardResponse,
  AverageLeaderboardRow,
  CookieLeaderboardResponse,
  CookieLeaderboardRow,
  SiteLeaderboardUser,
  StreakLeaderboardResponse,
  StreakLeaderboardRow,
} from '@jushuo/shared'

import { okEnvelope } from './schemas'

/**
 * ⭐ **全站排行榜的 OpenAPI schema**（services/site-rankings.ts 的响应）。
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

export const StreakLeaderboardRowSchema = SiteLeaderboardUserSchema.extend({
  streakDays: z.number().int().nonnegative(),
}).openapi('StreakLeaderboardRow')

export const AverageLeaderboardRowSchema = SiteLeaderboardUserSchema.extend({
  averageScore: z.number().min(0).max(100),
  sentenceCount: z.number().int().nonnegative(),
}).openapi('AverageLeaderboardRow')

export const CookieLeaderboardRowSchema = SiteLeaderboardUserSchema.extend({
  cookies: z.number().int().nonnegative(),
}).openapi('CookieLeaderboardRow')

export const StreakLeaderboardResponseSchema = okEnvelope(
  z
    .object({
      items: z.array(StreakLeaderboardRowSchema),
      total: z.number().int().nonnegative(),
    })
    .openapi('StreakLeaderboardResponse'),
)

export const AverageLeaderboardResponseSchema = okEnvelope(
  z
    .object({
      items: z.array(AverageLeaderboardRowSchema),
      total: z.number().int().nonnegative(),
    })
    .openapi('AverageLeaderboardResponse'),
)

export const CookieLeaderboardResponseSchema = okEnvelope(
  z
    .object({
      items: z.array(CookieLeaderboardRowSchema),
      total: z.number().int().nonnegative(),
    })
    .openapi('CookieLeaderboardResponse'),
)

type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

type _SiteLeaderboardUserParity = Equal<z.infer<typeof SiteLeaderboardUserSchema>, SiteLeaderboardUser>
type _StreakRowParity = Equal<z.infer<typeof StreakLeaderboardRowSchema>, StreakLeaderboardRow>
type _AverageRowParity = Equal<z.infer<typeof AverageLeaderboardRowSchema>, AverageLeaderboardRow>
type _CookieRowParity = Equal<z.infer<typeof CookieLeaderboardRowSchema>, CookieLeaderboardRow>
type _StreakResponseParity = Equal<
  z.infer<typeof StreakLeaderboardResponseSchema>['data'],
  StreakLeaderboardResponse
>
type _AverageResponseParity = Equal<
  z.infer<typeof AverageLeaderboardResponseSchema>['data'],
  AverageLeaderboardResponse
>
type _CookieResponseParity = Equal<
  z.infer<typeof CookieLeaderboardResponseSchema>['data'],
  CookieLeaderboardResponse
>

const _parityChecks: [
  _SiteLeaderboardUserParity,
  _StreakRowParity,
  _AverageRowParity,
  _CookieRowParity,
  _StreakResponseParity,
  _AverageResponseParity,
  _CookieResponseParity,
] = [true, true, true, true, true, true, true]
void _parityChecks
