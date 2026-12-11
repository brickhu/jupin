/**
 * ⭐ 能量环的 data URI —— 用 **base64 SVG 图片**画，不用 conic-gradient：
 *    WeChat 的 WebView 对 conic-gradient / mask 的支持不稳定（真机实测画不出来）。
 *    SVG 的 stroke-dasharray 按百分比截断，<image> 渲染，兼容性最好。
 *
 * ⚠️ 只处理 ASCII（我们的 SVG 里全是 ASCII），所以这里用极简 base64，
 *    不依赖 btoa / wx.arrayBufferToBase64。
 */
function b64(input: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let out = ''
  for (let i = 0; i < input.length; i += 3) {
    const c1 = input.charCodeAt(i)
    const c2 = input.charCodeAt(i + 1)
    const c3 = input.charCodeAt(i + 2)
    const n = (c1 << 16) | ((Number.isNaN(c2) ? 0 : c2) << 8) | (Number.isNaN(c3) ? 0 : c3)
    out += chars.charAt((n >> 18) & 63) + chars.charAt((n >> 12) & 63)
    out += Number.isNaN(c2) ? '=' : chars.charAt((n >> 6) & 63)
    out += Number.isNaN(c3) ? '=' : chars.charAt(n & 63)
  }
  return out
}

/**
 * @param pct        0–100
 * @param color      进度弧的颜色
 * @param size       viewBox 边长（默认 72；显示尺寸由 WXSS 决定）
 * @param trackColor 底环颜色（**不再做透明度**，用户 2026-12-08：直接用主题文字色）
 * @param strokeRatio 环宽占画布边长的比例（缺省 0.085 = 能量环那档厚度）。
 *   ⭐ 分数卡那四个环（设计稿 40px 里 5px 宽 ⇒ 0.125）显式传 0.125。
 */
export function ringDataUri(
  pct: number,
  color = '#2b142c',
  size = 72,
  trackColor = color,
  strokeRatio = 0.085,
): string {
  const p = Math.max(0, Math.min(100, Math.round(pct)))
  /**
   * 环宽按画布比例给：比例取 **0.085**（用户 2026-12-08：能量环厚度适当减小）。
   * ⚠️ 下限 6：显示尺寸 20px 时 6 单位只剩 1.7px，再细就几乎看不见。
   */
  const stroke = Math.max(6, Math.round(size * strokeRatio))
  const r = size / 2 - stroke
  const c = 2 * Math.PI * r
  const dash = (p / 100) * c
  /**
   * ⚠️⚠️ **0% 时不要画进度弧**（用户 2026-12-08：能量环 0% 时还有一个深色小蓝点）：
   *    `stroke-linecap="round"` + `dasharray="0 <周长>"` 仍会画出一个**圆头端点** ⇒ 一个点。
   *    所以 0% 只留下底环，进度弧整条不出现。
   */
  const progress =
    p > 0
      ? '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="' + stroke + '" ' +
        'stroke-linecap="round" stroke-dasharray="' + dash.toFixed(2) + ' ' + c.toFixed(2) + '" ' +
        'transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>'
      : ''
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
    '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + trackColor + '" stroke-width="' + stroke + '"/>' +
    progress +
    '</svg>'
  return 'data:image/svg+xml;base64,' + b64(svg)
}
