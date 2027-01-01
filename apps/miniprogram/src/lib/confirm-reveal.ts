/**
 * ⭐ confirm（战绩确认页）的入场时间轴（毫秒）。
 *
 * 顺序：逐词底色 → 底部分数（分值条 + 总分滚轮同时起跑）；footer 的确认按钮和分数**同时出现**
 * （同一时刻淡入，不等分值条 / 总分动画跑完）。
 * ⚠️ 时间轴是「进入 confirm」起的绝对偏移；页面只把两个数放进 data，
 *    WXML 用 `animation-delay` / 组件的 `revealDelay` 消费，不靠一连串 setTimeout 接力。
 *
 * ⚠️ 下面几个数必须与实现中的时长一致（有单测锁住）：
 *    · 词动画：`sentence-item.wxml` 的 transition-delay（index × 60ms）与 240ms 底色 transition；
 *    · 分数动画：三条分值条与总分滚轮都在 revealDelay + 180ms 起跑，总分滚 900ms
 *      （score-bar 挂载后 60ms 写 width + delay 120ms；总分 90ms 写目标 + transition-delay 90ms）。
 */
export const WORD_STAGGER_MS = 60
export const WORD_FILL_MS = 240
/** 最后一个词结束 → 分数面板开始淡入 */
export const CONFIRM_SCORE_GAP_MS = 80
/** 分值条 / 总分滚轮相对 revealDelay 的统一起跑时间（60+120 = 90+90 = 180） */
export const SCORE_LEAD_MS = 180
/** 总分滚轮 900ms */
export const SCORE_ROLL_MS = 900
/** 分值条 760ms（与 footer 的时序无关，保留给测试对表） */
export const SCORE_BAR_MS = 760

export interface ConfirmRevealTimeline {
  /** 进入 confirm 后，分数面板（连同上面的 👍 行）淡入的时刻 */
  scoreMs: number
  /** 进入 confirm 后，footer 的确认按钮淡入的时刻 */
  footerMs: number
}

export function confirmRevealTimeline(wordCount: number): ConfirmRevealTimeline {
  const n = Math.max(0, Math.floor(Number(wordCount) || 0))
  const wordEndMs = n > 0 ? (n - 1) * WORD_STAGGER_MS + WORD_FILL_MS : 0
  const scoreMs = wordEndMs + CONFIRM_SCORE_GAP_MS
  return {
    scoreMs,
    /** footer 与底部分数同一刻出现（用户 2026-12-17：底部按钮和分值动画同步出现） */
    footerMs: scoreMs,
  }
}
