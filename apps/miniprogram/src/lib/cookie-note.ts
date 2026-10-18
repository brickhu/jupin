import { pointsToConquer } from '@jushuo/shared'

/**
 * ⭐⭐ **出分面板上「这一把的饼干」那一小句**（prd §7.3 / §7.6）。
 *
 * 三条口径（顺序就是优先级）：
 *   ① 拿到饼干 ⇒ **只显示**「，🍪 + N」；
 *   ② 没拿到（earned === 0）⇒ **不显示「0 🍪」**，改说「，再高 N 分就能攻克」——
 *      同一件事，但它是**邀请**不是判决（目标梯度效应）；
 *   ③ `cookies` 缺失（`-1` = 服务端没给这个字段）⇒ **整块不渲染**：
 *      没有这个字段时连"再高多少"都算不出来（缺 `passLine`），不编一个数。
 *
 * ⚠️ 差多少分**只能走 shared 的 `pointsToConquer()`**：分数带一位小数，判据是
 *    `score > passLine` ⇒ 要跨过的是 `passLine + 0.1`，且**向上取整**。
 *    （例：34.8 / 线 85 ⇒ 51；说 50 会让人练了也过不了线。）
 *
 * ⚠️ 写成纯函数是为了能被单测钉住（措辞与取整都是产品口径），不掺任何页面状态。
 */
export function cookieNoteOf(cookies: number, score: number, passLine: number): string {
  /** ① 缺失 = 整块不渲染（-1 是调用方约定的"没给"） */
  if (!(cookies >= 0)) return ''
  if (cookies > 0) return '，🍪 + ' + cookies
  /** ② 没有攻克线 ⇒ 算不出"再高多少"，宁可不写也不编 */
  if (!(passLine >= 0)) return ''
  const n = pointsToConquer(score, passLine)
  return n > 0 ? '，再高 ' + n + ' 分就能攻克' : ''
}
