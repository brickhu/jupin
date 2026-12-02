/**
 * ⭐⭐ **出分面板上「这一把的饼干」那一小句**。
 *
 * 只有两条口径：
 *   · 拿到饼干 ⇒ `，🍪 + N`
 *   · 没拿到   ⇒ 整块不渲染（**屏幕上永远不出现「0 🍪」**）
 *
 * ⚠️ 没有「85 分攻克线」这个概念了（用户 2026-12-02 定）——
 *    不再有"再高 N 分就能攻克"这种话。
 */
export function cookieNoteOf(earned: number): string {
  if (!(earned > 0)) return ''
  return '，🍪 + ' + earned
}
