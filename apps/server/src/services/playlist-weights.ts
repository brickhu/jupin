import { dayKey } from '@jushuo/shared'

/**
 * ⭐ **首页推荐权重加成**（运营配置）—— 唯一来源。
 *
 * 不是单独的「置顶规则」：它直接加到候选的统一主排序权重上
 * （`weight = 参与人数 + 加成`），再由同一套排序决定先后。
 *
 * - `global`：全局权重加成；把某句加到足够大，未刷到的用户默认流第一句就是它。
 * - `daily`：某一天（北京时间 `YYYY-MM-DD`）的权重加成，适合新年等节点；同日同句取较大值。
 *
 * ⚠️ 只对「没刷到过（无曝光）且没参与」的候选生效；刷到 / 参与后加成归零。
 * ⚠️ 只在默认推荐流生效；分类 / 关注范围等限定范围下不加成。
 */
export interface PlaylistWeightConfig {
  global: Readonly<Record<string, number>>
  daily: Readonly<Record<string, Readonly<Record<string, number>>>>
}

export const PLAYLIST_WEIGHT_BOOSTS: PlaylistWeightConfig = {
  /** 当前全局最高推荐权重：未刷到的用户打开默认推荐流时第一句就是它 */
  global: { '60748a1fa8a9fcc1': 1_000_000 },
  /** 例：`'2027-01-01': { '<articleId>': 2_000_000 }`（按北京时间自然日，数值越大越靠前） */
  daily: {},
}

/** 某个时刻生效的权重加成（同日同句取较大值） */
export function activeWeightBoostsOf(
  at: Date,
  config: PlaylistWeightConfig = PLAYLIST_WEIGHT_BOOSTS,
): Record<string, number> {
  const out: Record<string, number> = {}
  const add = (id: string, raw: number): void => {
    const key = String(id ?? '').trim()
    const n = Number(raw)
    if (!key || !Number.isFinite(n) || n <= 0) return
    out[key] = Math.max(out[key] ?? 0, n)
  }
  for (const [id, boost] of Object.entries(config.global ?? {})) add(id, Number(boost))
  for (const [id, boost] of Object.entries(config.daily?.[dayKey(at)] ?? {})) add(id, Number(boost))
  return out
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
