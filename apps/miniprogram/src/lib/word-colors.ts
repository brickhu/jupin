import { alignWordScores, plainWordsOf } from '@jushuo/shared'

import { scoreLevelOf } from './score-colors'

/**
 * ⭐ **给逐词上色** —— 结果弹窗与评测详情页**共用这一份**（2026-10 抽出来）。
 *
 * ⚠️ 抽出来的理由不是"少写几行"：两处画的是**同一份分数**，
 *    颜色判据一旦各写一遍就会漂移（一处改了阈值、另一处没改），
 *    而用户会在弹窗和详情页上看到**同一个词两种颜色** ✗
 *
 * 判据在 @jushuo/shared 的 `wordLevel`（与挑战列表同一处）；
 * 对齐在 `alignWordScores` —— 引擎词表可能多一个插入词或漏一个词，
 * 按下标硬套会让从错位处往后**每个词的颜色都是别人的**。
 */
export interface ColoredWord {
  /** 稳定的 key（同一个词可能出现多次，不能用 text 当 key） */
  i: number
  text: string
  /** score 四档的 key：'text-score-high' / 'low' / 'bad' / ''（空 = normal，不标记） */
  cls: string
  /**
   * ⭐ 这个词的音标（⭐ 可选 ✓ —— 由调用方补进来，见 reading.ts 的说明 ✓）
   *
   * ⚠️ 为什么放在这里而不是 `renderWordColors` 里算 ✗：
   *    那个函数的入参只有**评分结果**（⭐ word/score/dp ✓），拿不到正文的音标 ✓
   *    ⚠️ 而正文的 `words[i].ipa` 与这里的下标**一一对应** ✓（⭐ 同一个切词规则 ✓）
   *    ⇒ ⭐ 所以由调用方合并最省事、也最不容易错 ✓
   */
  ipa?: string
}

/**
 * ⭐ 把 `renderWordColors` 产出的 class 翻成 sentence-item 的 variant。
 * ⚠️ 两处（player confirm / 最佳战绩）共用这一个映射，避免颜色语义漂移。
 */
export function wordVariantOf(cls: string): 'plain' | 'normal' | 'red' | 'yellow' | 'green' {
  // 评分正常（60–84）= normal：要画 page-on 点状下划线
  if (cls === 'text-score-normal') return 'normal'
  // 没有评分 / 对不上 / 旧数据 = plain：不画下划线（不能冒充“正常得分”）
  if (!cls) return 'plain'
  // score token（新）与旧语义类都认：老数据 / 外部可能还传 success/warning/error
  if (cls === 'text-score-high' || cls === 'text-success') return 'green'
  if (cls === 'text-score-low' || cls === 'text-warning') return 'yellow'
  if (cls === 'text-score-bad' || cls === 'text-error') return 'red'
  return 'plain'
}

export function renderWordColors(
  text: string,
  scored: { word?: string; score: number; dp?: string }[],
): ColoredWord[] {
  const plain = plainWordsOf(text)
  const align = alignWordScores(text, scored.map((w) => w.word ?? ''))
  return plain.map((t, i) => {
    const at = align[i]
    const w = at === null || at === undefined ? undefined : scored[at]
    // ⚠️ 对不上（插入 / 漏读，或老成绩没有逐词）→ 不上色，不猜
    // ⚠️ 正常词也继承 currentColor（不是固定墨色）：卡片换成主题底之后，
    //    固定墨色在深色主题上会看不见 —— 颜色一律跟着 currentColor 走。
    const lvl = w ? scoreLevelOf(w.score) : ''
    /**
     * 颜色语义：high=绿，normal=无色，low=黄，bad=红。
     * 颜色全部来自 uno.config 的 theme.colors.score（score.bad/low/high），现在只用于点状下划线；
     * ok 不上色，继承 currentColor（就是 score.normal 的 page-on）。
     * ⚠️ 红不是“分数低一点”，而是“基本没读对”；黄才是“部分音错”。
     */
    if (!lvl) return { i, text: t, cls: '' }
    // 60–84（normal）也有下划线：用 page-on 的 currentColor，不是绿/黄/红
    if (lvl === 'normal') return { i, text: t, cls: 'text-score-normal' }
    if (lvl === 'high') return { i, text: t, cls: 'text-score-high' }
    if (lvl === 'low') return { i, text: t, cls: 'text-score-low' }
    return { i, text: t, cls: 'text-score-bad' }
  })
}
