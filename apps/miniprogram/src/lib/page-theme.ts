/**
 * ⭐ 全局页面配色（与 UnoCSS 的 page-1 / page-on 同一档色值）。
 *
 * ⚠️ 为什么还要这个文件：导航栏的能量环是 **canvas** 画的，canvas 不认 `var(--colors-page-on)`；
 *    而文字色又必须走同一份主题。这里按系统深浅色给出一对**具体色值**，
 *    只用于需要具体色值的 JS 侧（导航环 / 少量内联样式）；CSS 仍用 `var(--colors-*)`。
 */
export interface PageColors {
  bg: string
  fg: string
}

export function pageColors(): PageColors {
  let dark = false
  try {
    dark = wx.getSystemInfoSync().theme === 'dark'
  } catch {
    /* 拿不到就按浅色 */
  }
  return dark
    ? { bg: '#000000', fg: '#EEEEEE' }
    : { bg: '#FFFFFF', fg: '#111111' }
}
