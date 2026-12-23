/**
 * ⭐ **金句复述 · 录音态随机隐藏词**（用户 2026-12-23 定）。
 *
 * 录音时不再把整句原文全摆出来：随机挑一部分词块，只把其中**字母 / 数字**的透明度设为 0%
 * （位置、宽度照常占位）。**词内标点保持显示**（you're / it's 的撇号 `'` / `’`、连字符 `-` 等），
 * 外侧标点、单词下划线（按单词为单位、整词一条）、连读弧都保留 —— 它们是复述的提示，不是漏画。
 *
 * 口径：
 *   · 隐藏数量 `n = min(10, max(1, round(词数 × 30%)))`（按「词」计，标点不算词）；
 *     0 个词没有可隐藏的 → 0（min 1 只在有词时成立）。
 *   · 所有词等概率、无放回、纯随机：允许相邻、首尾、虚词被抽中。
 *   · 每次进入 recording（含重录）重新抽；同一次录音期间不变；离开 recording 即恢复全文。
 *
 * ⚠️ 纯端侧展示，不落库、不走接口、不影响评分；掩码与 `words` / `parts` 下标一一对齐。
 */
export const RECITE_HIDE_RATIO = 0.3
export const RECITE_HIDE_MIN = 1
export const RECITE_HIDE_MAX = 10

/** 一句 `wordCount` 个词的句子要隐藏几个词（0 个词 → 0） */
export function reciteHideCount(wordCount: number): number {
  const n = Math.max(0, Math.floor(Number(wordCount) || 0))
  if (n === 0) return 0
  /** 用整数运算做 round（×3 / 10），避开 0.3 的浮点表示误差 */
  const target = Math.round((n * 3) / 10)
  return Math.min(n, Math.max(Math.min(RECITE_HIDE_MIN, n), Math.min(RECITE_HIDE_MAX, target)))
}

/**
 * 抽一组隐藏掩码：`true` = 该词块进入复述隐藏（只隐藏字母 / 数字并盖圆点，词内标点仍显示）。
 * 等概率无放回抽样（逐个位置按「剩余名额 / 剩余词数」决定，不借助洗牌）。
 * `rng` 可注入（测试用；缺省 Math.random）。
 */
export function pickReciteMask(wordCount: number, rng: () => number = Math.random): boolean[] {
  const n = Math.max(0, Math.floor(Number(wordCount) || 0))
  const mask: boolean[] = []
  for (let i = 0; i < n; i++) mask.push(false)
  let need = reciteHideCount(n)
  let left = n
  for (let i = 0; i < n && need > 0; i++) {
    /** 名额 >= 剩余词数 ⇒ 必中（也挡住 rng 取到 1 的边界） */
    const hit = need >= left || rng() * left < need
    if (hit) {
      mask[i] = true
      need -= 1
    }
    left -= 1
  }
  return mask
}
