/**
 * ⭐ **口音与标准音回退** —— 一处定义，服务端与端侧共用。
 *
 * 口径（2026-12 用户定，见 prd §8.2）：
 *   老句库**不重生成**，它们只有一条"通用音"；新内容才有英/美两条。
 *   所以任何一端取音频都必须按 **所选口音 → 另一种口音 → 通用音** 回退，
 *   三样都没有才隐藏播放入口（绝不渲染一个点了 404 的按钮）。
 *
 * ⚠️ 为什么放在 shared：端侧（列表卡片 / 朗读页 / 时间轴）和服务端（卡片接口）都要做同一个回退，
 *    两边各写一份必然漂 —— 而漂了的症状是"列表有声音、详情没声音"这种最难查的不一致。
 */

export const ACCENTS = ['us', 'uk'] as const
export type Accent = (typeof ACCENTS)[number]

/** 给人看的名字（设置页、详情页标注"正在播哪种口音"） */
export const ACCENT_LABEL: Record<Accent, string> = { us: '美音', uk: '英音' }

/** 默认口音：中国学习者多数练美音 */
export const DEFAULT_ACCENT: Accent = 'us'

/** 收口：认不出就给 null（调用方用 DEFAULT_ACCENT 兜底，别在这里偷偷给默认值） */
export function normalizeAccent(v: unknown): Accent | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase()
  return (ACCENTS as readonly string[]).includes(s) ? (s as Accent) : null
}

/** 另一种口音（回退用） */
export function otherAccent(a: Accent): Accent {
  return a === 'us' ? 'uk' : 'us'
}

/**
 * 三种可选音源。`generic` = 老句库那条 `standard_audio`（没有口音概念）。
 * ⚠️ 用 `undefined` 表示"后端没给这个字段"，`null` 表示"明确没有" ——
 *    两者在**选择结果**上等价（都没有就不选它），但日志/排查时能分开。
 */
export interface AudioChoices<T> {
  us?: T | null
  uk?: T | null
  generic?: T | null
}

export interface AudioChoice<T> {
  audio: T | null
  /** 实际选中的来源；null = 三样都没有 */
  from: Accent | 'generic' | null
  /** 选中的是不是用户首选口音（false = 走了回退，UI 可以如实标注） */
  preferred: boolean
}

/**
 * 按「首选口音 → 另一种口音 → 通用音」取一条。
 *
 * @param pref 用户首选（不合法时按 DEFAULT_ACCENT）
 */
export function pickAudio<T>(
  choices: AudioChoices<T> | null | undefined,
  pref: Accent | null | undefined,
): AudioChoice<T> {
  const first = normalizeAccent(pref) ?? DEFAULT_ACCENT
  const order: Array<Accent | 'generic'> = [first, otherAccent(first), 'generic']
  for (const key of order) {
    const v = choices?.[key]
    if (v !== null && v !== undefined) {
      return { audio: v, from: key, preferred: key === first }
    }
  }
  return { audio: null, from: null, preferred: false }
}
