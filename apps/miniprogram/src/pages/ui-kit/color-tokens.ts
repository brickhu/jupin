/**
 * ⭐ ui-kit 的颜色 token 清单 —— `uno.config.mjs` 的 `theme.colors` 里所有语义 token 的
 * **日间 / 夜间两份值**。
 *
 * ⚠️ 页面运行在 WXML 里，读不到 Node 侧的 uno.config；所以这里必须是一份静态清单。
 *    `color-tokens.test.ts` 会把它和 uno.config 的 `rawTheme.colors` 逐项比对
 *    （名称 + light + dark），漏一个 / 改一个 hex 都会红。
 * ⚠️ 没有 dark 值的 token（如 accent / warning / error / success / score 等部分档位）夜间沿用浅色值 ——
 *    这就是 `preflights` 里 dark 那组的实际行为。
 * ⚠️ 值可以是 hex，也可以是 `var(--colors-*)`；后者没有 `-rgb` 通道，
 *    不能用 `text-xxx/50` 这类 alpha 修饰符（当前 rawTheme 全是 hex）。
 */
export interface ColorToken {
  /** token 路径（不含 --colors- 前缀），如 `primary-weak` / `page-on` */
  name: string
  /** 对应的 CSS 变量名 */
  cssVar: string
  /** 日间（浅色）值：hex 或 var(--colors-*) */
  light: string
  /** 夜间（深色）值；没有 dark 覆盖时与 light 相同 */
  dark: string
}

const token = (name: string, light: string, dark: string): ColorToken => ({
  name,
  cssVar: '--colors-' + name,
  light,
  dark,
})

export const COLOR_TOKENS: ColorToken[] = [
  // page（设计变量 Page/1、2、3、on）
  token('page-1', '#FFFFFF', '#111111'),
  token('page-2', '#EEEEEE', '#222222'),
  token('page-3', '#DDDDDD', '#333333'),
  token('page-on', '#111111', '#EEEEEE'),
  // primary
  token('primary', '#3B3127', '#BFB0A0'),
  token('primary-weak', '#56504A', '#A69C92'),
  token('primary-strong', '#28231D', '#DECFBF'),
  token('primary-on', '#FAF3EC', '#1F1C19'),
  // accent
  token('accent', '#F88800', '#F88800'),
  token('accent-weak', '#FA9D2C', '#E37C00'),
  token('accent-strong', '#E37C00', '#FA9D2C'),
  token('accent-on', '#FDF1E3', '#FDF1E3'),
  // warning
  token('warning', '#F8DB00', '#F8DB00'),
  token('warning-weak', '#FFE62F', '#E6CB00'),
  token('warning-strong', '#E6CB00', '#FFE62F'),
  token('warning-on', '#1C1900', '#1C1900'),
  // error
  token('error', '#F83E00', '#F83E00'),
  token('error-weak', '#FB5F2A', '#DD3801'),
  token('error-strong', '#DD3801', '#FB5F2A'),
  token('error-on', '#F9E0D7', '#F9E0D7'),
  // success
  token('success', '#1CD54A', '#1CD54A'),
  token('success-weak', '#56E278', '#34C358'),
  token('success-strong', '#34C358', '#56E278'),
  token('success-on', '#D7FAE0', '#D7FAE0'),
  // score
  token('score-bad', '#FF4C4C', '#FF4C4C'),
  token('score-low', '#FBCA58', '#FBCA58'),
  token('score-normal', '#0A7178', '#0A7178'),
  token('score-high', '#13A200', '#13A200'),
  // score 0–90 十档色阶（逐词色块；每 10 分一档，90 为最高档）
  token('score-0', '#E40400', '#E40400'),
  token('score-10', '#F44431', '#F44431'),
  token('score-20', '#F17941', '#F17941'),
  token('score-30', '#F3985F', '#F3985F'),
  token('score-40', '#F0C368', '#F0C368'),
  token('score-50', '#DADCC5', '#DADCC5'),
  token('score-60', '#D6FA83', '#D6FA83'),
  token('score-70', '#A2FA3F', '#A2FA3F'),
  token('score-80', '#75F72B', '#75F72B'),
  token('score-90', '#34CF00', '#34CF00'),
  // assessment
  token('assessment-accent', '#8A38F5', '#8A38F5'),
  token('assessment-fluency', '#EF7203', '#EF7203'),
  token('assessment-accuracy', '#21B99B', '#21B99B'),
  // energy（新设计变量表没有它；保留现有的能量环紫色）
  token('energy', '#8b5cf6', '#8b5cf6'),
]
