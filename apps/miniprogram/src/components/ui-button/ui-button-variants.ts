/**
 * ⭐ ui-button 的**纯逻辑** —— 属性取值解析 + 类名拼装。
 *
 * ⚠️ 为什么单独一个文件（而不是写在 ui-button.ts 里）：
 *    这一段原来内联在组件的 `sync()` 里，于是**测不到** —— 结果就踩了一个
 *    "新值被旧表吞掉"的坑（见下面 pickValue 的注释），表现是
 *    `glass` 画成实心、`primary/surface` 画成同一个颜色，而构建与 tsc 全不报。
 *    抽成纯函数之后，`ui-button-variants.test.ts` 能把它钉住。
 */

export type Variant = 'fill' | 'outline' | 'ghost' | 'glass'
export type BtnColor = 'default' | 'primary' | 'accent' | 'success' | 'warning' | 'error'
export type Size = 'sm' | 'md' | 'lg' | 'xl'
export type Roundness = 'sm' | 'md' | 'lg' | 'full'
export type IconPosition = 'start' | 'end'

/** 合法的新取值 */
export const VARIANTS: readonly Variant[] = ['fill', 'outline', 'ghost', 'glass']
/**
 * 按钮颜色以设计变量为准：`default`（--bg = page.2 / --fg = page.on）取代旧的 surface。
 * 没有 surface —— 它的浅色底和浅色字在按钮上不可读（2026-10 已从按钮去掉）。
 */
export const COLORS: readonly BtnColor[] = [
  'default', 'primary', 'accent', 'success', 'warning', 'error',
]
export const SIZES: readonly Size[] = ['sm', 'md', 'lg', 'xl']
export const ROUNDNESSES: readonly Roundness[] = ['sm', 'md', 'lg', 'full']

/**
 * 旧值 → 新值。**只放"旧写法里存在、新定义里没有"的那些**。
 * ⚠️ 不要把新值也放进来（`fill: 'fill'` 这种）—— 那会掩盖下面 pickValue 的顺序问题。
 */
export const LEGACY_VARIANT: Record<string, Variant> = {
  link: 'ghost', // link 已并入 ghost 的极简形
}
export const LEGACY_COLOR: Record<string, BtnColor> = {
  brand: 'primary',
  ok: 'success',
}
export const LEGACY_ROUNDNESS: Record<string, Roundness> = {
  none: 'sm',
  xs: 'sm',
  ghost: 'sm',
}

/**
 * ⚠️⚠️ 取值解析：**先当新值用**，只在它不认识时才查旧表翻译。
 *
 * 踩过的坑（真机截图抓到，构建 / tsc / lint 全不报）：把所有值都塞进旧表查，
 * 于是新值里不在旧表的那些（如 `glass`、`primary`）通通落到默认值 ——
 * 症状是"某几个颜色/某个形态怎么都不生效、其余正常"，极难定位。
 *
 * ⇒ 顺序必须是：**合法新值 → 旧值翻译 → 默认值**。
 */
export function pickValue<T extends string>(
  raw: unknown,
  valid: readonly T[],
  legacy: Record<string, T>,
  fallback: T,
): T {
  const v = String(raw ?? '').trim()
  if ((valid as readonly string[]).includes(v)) return v as T
  return legacy[v] ?? fallback
}

/**
 * 自定义尺寸 —— `size` 不只限于四个预设：也可以传 CSS 长度（104rpx / 52px）或纯数字（按 rpx）。
 * 例：<ui-button size="104rpx">；高度/命中区由 --ub-size 控制，字号走 ub-s-custom（lg 档）。
 * ⚠️ 只认数字/长度，不把任意字符串拼进 style，避免调用方传坏值。
 */
export function customSizeOf(raw: unknown): string | null {
  const v = String(raw ?? '').trim()
  if (!v || (SIZES as readonly string[]).includes(v)) return null
  if (/^\d+(?:\.\d+)?(?:rpx|px)$/.test(v)) return v
  if (/^\d+(?:\.\d+)?$/.test(v)) return v + 'rpx'
  return null
}

export interface ButtonAttrs {
  variant: unknown
  color: unknown
  size: unknown
  roundness: unknown
  iconPosition: unknown
  onlyIcon: boolean
  disabled: boolean
  loading: boolean
  /** 'full' 或数字（px） */
  width: unknown
}

/** 每个按钮颜色对应的两个 theme CSS 变量（值拼在 `--colors-` 后面）。 */
const COLOR_TOKENS: Record<BtnColor, { bg: string; fg: string }> = {
  default: { bg: 'page-2', fg: 'page-on' },
  primary: { bg: 'primary', fg: 'primary-on' },
  accent: { bg: 'accent', fg: 'accent-on' },
  success: { bg: 'success', fg: 'success-on' },
  warning: { bg: 'warning', fg: 'warning-on' },
  error: { bg: 'error', fg: 'error-on' },
}

/**
 * 拼出根节点的类名。
 *
 * ⚠️ 颜色不再是类：buttonStyle() 把 color 算成内联 --ub-bg / --ub-fg / --ub-outline；
 *    外部覆盖仍走 --btn-bg / --btn-fg（不同属性名，避免自引用）。
 */
/**
 * ⭐ 颜色直接算成内联变量，不再挂 ub-c-* / ub-fg-* 类：
 *   --ub-bg = 外部 --btn-bg，否则 theme 基色
 *   --ub-fg = 外部 --btn-fg，否则 theme 反色
 *   --ub-outline = outline 的边/字色：default 用 --ub-fg，其余用 --ub-bg
 * ⚠️ 外部覆盖必须用**另一个属性名**（--btn-*），否则会自引用成环。
 */
export function buttonStyle(a: Pick<ButtonAttrs, 'color'> & { size?: unknown }): string {
  const color = pickValue<BtnColor>(a.color, COLORS, LEGACY_COLOR, 'primary')
  const tokens = COLOR_TOKENS[color]
  const custom = customSizeOf(a.size)
  // default 的 page-2 底太浅，outline 的边和字直接用前景色 page.on。
  const outline = color === 'default' ? 'var(--ub-fg)' : 'var(--ub-bg)'
  return (
    '--ub-bg: var(--btn-bg, var(--colors-' + tokens.bg + ')); ' +
    '--ub-fg: var(--btn-fg, var(--colors-' + tokens.fg + ')); ' +
    '--ub-outline: ' + outline +
    (custom ? ';--ub-size:' + custom : '')
  )
}

export function buttonClasses(a: ButtonAttrs): string {
  const variant = pickValue<Variant>(a.variant, VARIANTS, LEGACY_VARIANT, 'fill')
  const color = pickValue<BtnColor>(a.color, COLORS, LEGACY_COLOR, 'primary')
  const customSize = customSizeOf(a.size) !== null
  const size = pickValue<Size>(a.size, SIZES, {}, 'md')
  const roundness = pickValue<Roundness>(a.roundness, ROUNDNESSES, LEGACY_ROUNDNESS, 'md')
  const iconPosition: IconPosition = a.iconPosition === 'end' ? 'end' : 'start'

  return [
    'ub', // 基础布局；颜色由 buttonStyle() 的内联变量给
    'ub-base', // 布局（flex / 居中 / 边框 / line-height）
    a.onlyIcon ? 'ub-square' : 'ub-tall', // 正方形 vs 内容宽 —— 二选一，绝不并存
    'ub-' + variant,
    'ub-s-' + (customSize ? 'custom' : size),
    'ub-r-' + roundness,
    a.disabled ? 'ub-disabled' : '',
    a.loading ? 'ub-loading' : '',
    a.width === 'full' ? 'ub-full' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** 图标与文字的间距 —— 直接用标准原子类（⚠️ 必须挑不需转义的类名，见 sync 的注释） */
export function iconGapClass(onlyIcon: boolean, iconPosition: unknown): string {
  if (onlyIcon) return 'mr-0 ml-0'
  return iconPosition === 'end' ? 'ml-1' : 'mr-1'
}
