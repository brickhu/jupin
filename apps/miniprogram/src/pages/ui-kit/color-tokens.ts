/**
 * ⭐ ui-kit 的颜色 token 清单 —— `uno.config.mjs` 的 `theme.colors` 里所有变量名的镜像。
 *
 * ⚠️ 页面运行在 WXML 里，读不到 Node 侧的 uno.config；所以变量名必须是一份静态清单。
 *    `color-tokens.test.ts` 会把它和 uno.config 的 theme.colors 逐项比对（只比名称），
 *    漏一个 / 拼错一个都会红。
 * ⚠️ **不在这里存 hex**：色块用 `var(--colors-*)`，明暗主题自动切换，也避免出现
 *    「uno.config 改了色，ui-kit 还是旧值」的第二份真相。
 */
export interface ColorToken {
  /** token 路径（不含 --colors- 前缀），如 `primary-weak` / `page-on` */
  name: string
  /** 对应的 CSS 变量名 */
  cssVar: string
}

const token = (name: string): ColorToken => ({
  name,
  cssVar: '--colors-' + name,
})

export const COLOR_TOKENS: ColorToken[] = [
  // primary
  token('primary'),
  token('primary-weak'),
  token('primary-strong'),
  token('primary-on'),
  // surface
  token('surface'),
  token('surface-weak'),
  token('surface-strong'),
  token('surface-on'),
  // energy（单独一色，没有槽位）
  token('energy'),
  // accent
  token('accent'),
  token('accent-weak'),
  token('accent-strong'),
  token('accent-on'),
  // warning / error / success
  token('warning'),
  token('warning-on'),
  token('error'),
  token('error-on'),
  token('success'),
  token('success-on'),
  // page
  token('page'),
  token('page-on'),
]
