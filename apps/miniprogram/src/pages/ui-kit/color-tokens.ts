/**
 * ⭐ ui-kit 的颜色 token 清单 —— `uno.config.mjs` 的 `theme.colors` 里所有语义 token 的
 * **日间 / 夜间两份值**。
 *
 * ⚠️ 页面运行在 WXML 里，读不到 Node 侧的 uno.config；所以这里必须是一份静态清单。
 *    `color-tokens.test.ts` 会把它和 uno.config 的 `rawTheme.colors` 逐项比对
 *    （名称 + light + dark），漏一个 / 改一个 hex 都会红。
 * ⚠️ 没有 dark 覆盖的 token（warning / error / success / energy / score 等）夜间沿用浅色值 ——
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
  // primary
  token('primary', '#2B142C', '#2C1A2D'),
  token('primary-weak', '#352436', '#1C121C'),
  token('primary-strong', '#1D0D1D', '#3B203C'),
  token('primary-on', '#FFFFFF', '#F7F3F7'),
  // surface
  token('surface', '#F6F6F6', '#1D161D'),
  token('surface-weak', '#FEFEFE', '#141014'),
  token('surface-strong', '#E2E2E2', '#2C202C'),
  token('surface-on', '#290E2A', '#EFEBEF'),
  // energy（单独一色，没有槽位，也没有 dark 覆盖）
  token('energy', '#8b5cf6', '#8b5cf6'),
  // accent
  token('accent', '#EF7203', '#F57D14'),
  token('accent-weak', '#FFAE66', '#AE5C13'),
  token('accent-strong', '#FF8D28', '#FB8D2D'),
  token('accent-on', '#FFFFFF', '#221911'),
  // warning / error / success（都没有 dark 覆盖）
  token('warning', '#FBCA58', '#FBCA58'),
  token('warning-on', '#FFFFFF', '#FFFFFF'),
  token('error', '#FF4C4C', '#FF4C4C'),
  token('error-on', '#FFFFFF', '#FFFFFF'),
  token('success', '#21B99B', '#21B99B'),
  token('success-on', '#FFFFFF', '#FFFFFF'),
  // page
  token('page', '#FEFEFF', '#171217'),
  token('page-on', '#171217', '#FEFEFF'),
  // score（统一分值；没有 dark 覆盖）
  token('score-bad', '#FF4C4C', '#FF4C4C'),
  token('score-low', '#FBCA58', '#FBCA58'),
  token('score-normal', '#0A7178', '#0A7178'),
  token('score-high', '#13a200', '#13a200'),
  // assessment（统一测评色：地道 / 精准 / 流利；没有 dark 覆盖）
  token('assessment-accent', '#8A38F5', '#8A38F5'),
  token('assessment-fluency', '#EF7203', '#EF7203'),
  token('assessment-accuracy', '#21B99B', '#21B99B'),
]
