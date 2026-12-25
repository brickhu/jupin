/**
 * ⭐ 半屏弹窗的纯逻辑：窗口模式、抓手拖动、上滑展开与抓手条变形。
 *
 * 无 grabber 的 titlebar 窗口：fit-content 默认（85vh 上限）；fixed + height 固定高。
 * grabber 窗口：
 *   - fit-content：内容撑高，max-height=85vh，不允许上滑；
 *   - large：默认全屏可用高度（screenHeight - statusBarHeight）；
 *   - large + height：两段式，初始 height，上滑展开到 large 全高。
 * 沿用 WeUI 示例的 56px 阈值；抓手条固定 4px 高 / 2px 圆角，拖动反馈改为透明度。
 */
export type HalfScreenMode = 'fixed' | 'large' | 'fit-content'

export const HALF_SCREEN_MODES: readonly HalfScreenMode[] = ['fixed', 'large', 'fit-content']
export const FIT_CONTENT_MAX_HEIGHT = '85vh'
export const FALLBACK_FIXED_HEIGHT = '60vh'
export const FALLBACK_STATUS_BAR_HEIGHT = 20

/** 合法模式之外一律回退到 fit-content；大小写严格匹配，和 WXML 的条件分支一致。 */
export function normalizeMode(raw: unknown): HalfScreenMode {
  const value = String(raw ?? '').trim()
  return (HALF_SCREEN_MODES as readonly string[]).includes(value) ? (value as HalfScreenMode) : 'fit-content'
}

/**
 * 有效窗口模式：
 *   · 非 grabber（带 titlebar 的半屏）：默认 fit-content；显式 large 不成立，退回 fit-content。
 *   · grabber：只有 fit-content / large 两种；旧 fixed 值兼容成 large（height 仍决定两段式起点）。
 */
export function effectiveWindowMode(raw: unknown, grabber: unknown): HalfScreenMode {
  const mode = normalizeMode(raw)
  if (grabber === true) return mode === 'fit-content' ? 'fit-content' : 'large'
  return mode === 'large' ? 'fit-content' : mode
}

/** height 支持数字（px）或 CSS 长度字符串；空值/非法数字走 fallback。 */
export function normalizeHeight(raw: unknown, fallback: string = FALLBACK_FIXED_HEIGHT): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw + 'px'
  if (typeof raw === 'string' && raw.trim()) return raw.trim()
  return fallback
}

/** height 是否真的指定了（空串 / 0 / 非法 → false）。large + 有 height = 两段式展开。 */
export function hasStepHeight(raw: unknown): boolean {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0
  return typeof raw === 'string' && raw.trim().length > 0
}

export interface HalfScreenWindowMetrics {
  /** 状态栏高度（px），也是 large / 上滑到顶时的顶部安全区高度。 */
  statusBarHeight: number
  /** 屏幕高度（px）；拿不到时保留 0，style 会退用 top+bottom 定位。 */
  screenHeight: number
}

/**
 * 归一化 wx.getWindowInfo() 的结果。
 * ⚠️ 个别基础库没有 screenHeight，此时用 windowHeight + statusBarHeight 还原屏幕高度。
 */
export function normalizeWindowMetrics(input: {
  statusBarHeight?: unknown
  screenHeight?: unknown
  windowHeight?: unknown
} | null | undefined): HalfScreenWindowMetrics {
  const positive = (raw: unknown): number | null => {
    const n = Number(raw)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  const statusBarHeight = positive(input?.statusBarHeight) ?? FALLBACK_STATUS_BAR_HEIGHT
  const windowHeight = positive(input?.windowHeight)
  const screenHeight = positive(input?.screenHeight) ?? (windowHeight ? windowHeight + statusBarHeight : 0)
  return { statusBarHeight, screenHeight: Math.round(screenHeight) }
}

/** large / 上滑全屏的高度：屏幕高度减去手机状态条高；信息缺失时返回 0 让样式退用 top+bottom。 */
export function largeWindowHeight(metrics: HalfScreenWindowMetrics): number {
  const height = Math.round(metrics.screenHeight - metrics.statusBarHeight)
  return Number.isFinite(height) && height > 0 ? height : 0
}

export interface HalfScreenWindowStyleInput {
  mode: unknown
  height?: unknown
  expanded?: boolean
  metrics: HalfScreenWindowMetrics
}

/**
 * 窗口的内联尺寸样式。
 * fixed：外部 height 指定高，max-height 再兜一层顶部安全区；
 * large：默认「屏幕高度 - 状态条」；带 height 且未 expanded 时是两段式的第一段；
 * large expanded：铺到状态栏下方；fit-content：高度 auto + 85vh 上限（grabber 也不上滑）。
 */
export function windowStyleOf(input: HalfScreenWindowStyleInput): string {
  const mode = normalizeMode(input.mode)
  const top = Math.max(0, Math.round(input.metrics.statusBarHeight || 0))
  const fullHeight = largeWindowHeight(input.metrics)

  if (mode === 'large') {
    if (hasStepHeight(input.height) && input.expanded !== true) {
      return 'top:auto;height:' + normalizeHeight(input.height) + ';max-height:calc(100vh - ' + top + 'px);'
    }
    return fullHeight > 0
      ? 'top:auto;height:' + fullHeight + 'px;max-height:none;'
      : 'top:' + top + 'px;height:auto;max-height:none;'
  }

  if (mode === 'fixed') {
    return 'top:auto;height:' + normalizeHeight(input.height) + ';max-height:calc(100vh - ' + top + 'px);'
  }

  return 'top:auto;height:auto;max-height:' + FIT_CONTENT_MAX_HEIGHT + ';'
}

export const DRAG_CLOSE_PX = 56

/** 下拉位移只向下计算；向上或 NaN 一律当 0 处理。 */
export function clampDragOffset(delta: number): number {
  return Number.isFinite(delta) ? Math.max(0, delta) : 0
}

/** 松手时位移达到阈值才请求关闭。 */
export function shouldCloseOnDrag(offset: number): boolean {
  return offset >= DRAG_CLOSE_PX
}

/** 未展开且窗口处于可展开两段式（large + height）时，向上拖过 56px 切到展开态。 */
export function shouldExpandOnDrag(delta: number, canExpand: boolean, expanded: boolean): boolean {
  return canExpand && !expanded && delta <= -DRAG_CLOSE_PX
}

/** 已展开时，向下拖过 56px 收回 large+height 的基础高度（不直接关闭）。 */
export function shouldCollapseOnDrag(offset: number, expanded: boolean): boolean {
  return expanded && offset >= DRAG_CLOSE_PX
}

/**
 * 上滑跟手：不是整块 translateY（会让底边离屏），而是让 large 两段式窗口的高度跟手增长，
 * 底边仍贴底、顶边随手指走。返回的声明要放在 windowStyle 之后覆盖 height。
 */
export function dragGrowStyle(baseHeight: unknown, upDistance: number): string {
  const grow = Math.round(Math.max(0, Number.isFinite(upDistance) ? upDistance : 0) * 10) / 10
  if (grow <= 0) return ''
  return 'transition:none;height:calc(' + normalizeHeight(baseHeight) + ' + ' + grow + 'px);'
}

/**
 * 抓手条拖动反馈：不改高度 / 圆角，以 page-on 20% 为基线用 opacity 表达。
 * 向下拖（delta>0）加深到 40%，向上拖（delta<0）降到 0%；超过 56px 阈值后封顶。
 * 正好落在 10%–90% 整十档时走 `--opacity-*` token；拖动中间值保留实时算出的透明度。
 */
export function grabBarStyle(delta: number): string {
  const signed = Number.isFinite(delta) ? delta : 0
  const ratio = Math.max(-1, Math.min(1, signed / DRAG_CLOSE_PX))
  const opacity = Math.round((0.2 + 0.2 * ratio) * 100) / 100
  const percent = Math.round(opacity * 100)
  if (percent === 0) return 'opacity:0;'
  if (percent >= 10 && percent <= 90 && percent % 10 === 0) return 'opacity:var(--opacity-' + percent + ');'
  return 'opacity:' + opacity + ';'
}
