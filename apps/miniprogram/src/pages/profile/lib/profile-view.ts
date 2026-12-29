import { CEFR_LEVELS, formatScore } from '@jushuo/shared'
import type { ArticleLevel, ProfileLevelStat, ProfileWeekly } from '@jushuo/shared'

import { compactNumber } from '../../../lib/number-format'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 个人主页的数据 → 视图（纯函数）。
 *
 * ⚠️ 设计稿里的图是 302×146（390 宽画布）。小程序按 rpx 排版时一行算出的是
 *    574×292rpx（= 750 - 左右 48×2 - 卡片内边距 40×2），所以把参考线 / 点 / 线段的
 *    坐标都换算到这一组数；不用百分比魔法，也就不用知道设备宽度。
 */
export const WEEK_CHART_RPX = { w: 574, h: 292 } as const

const PLOT_L = 57
const PLOT_R = 567
const PLOT_TOP = 20
const PLOT_BOTTOM = 248
const X_LABEL_TOP = 260
const Y_LABEL_W = 44
const X_LABEL_W = 64

const WEEKDAY = [COPY.messages.common.day, COPY.messages.pages.profileLibProfileView.weekday, COPY.messages.pages.profileLibProfileView.weekday2, COPY.messages.pages.profileLibProfileView.weekday3, COPY.messages.pages.profileLibProfileView.weekday4, COPY.messages.pages.profileLibProfileView.weekday5, COPY.messages.pages.profileLibProfileView.weekday6] as const

export interface StyledChartItem {
  key: string
  style: string
}

export interface WeekXLabel extends StyledChartItem {
  text: string
  last: boolean
}

export interface WeekChartView {
  grids: StyledChartItem[]
  yLabels: (StyledChartItem & { text: string })[]
  segments: StyledChartItem[]
  rings: StyledChartItem[]
  dots: StyledChartItem[]
  xLabels: WeekXLabel[]
  ownerTotal: number
  viewerTotal: number | null
  hasViewer: boolean
}

/** 3 段等距刻度；≤90 用设计稿的 90/60/30/0，超过 90 则按 10 步进取一个「好看的最大值」 */
export function niceAxisMax(rawMax: number): number {
  if (!Number.isFinite(rawMax) || rawMax <= 90) return 90
  const step = Math.ceil(rawMax / 3 / 10) * 10
  return step * 3
}

const lineStyle = (left: number, top: number, length: number, angle: number, owner: boolean): string =>
  `left:${left.toFixed(2)}rpx;top:${top.toFixed(2)}rpx;width:${length.toFixed(2)}rpx;` +
  `height:4rpx;border-radius:var(--borderRadius-full);transform-origin:0 50%;transform:rotate(${angle.toFixed(2)}deg);` +
  (owner ? 'background:var(--colors-accent)' : 'background:var(--colors-primary-weak);opacity:var(--opacity-40)')

const dotStyle = (left: number, top: number, size: number, owner: boolean): string =>
  owner
    ? `left:${(left - size / 2).toFixed(2)}rpx;top:${(top - size / 2).toFixed(2)}rpx;width:${size}rpx;height:${size}rpx;border-radius:var(--borderRadius-full);box-sizing:border-box;background:var(--colors-accent);border:3rpx solid var(--colors-accent-on)`
    : `left:${(left - size / 2).toFixed(2)}rpx;top:${(top - size / 2).toFixed(2)}rpx;width:${size}rpx;height:${size}rpx;border-radius:var(--borderRadius-full);background:var(--colors-primary-weak);opacity:var(--opacity-40)`

export function buildWeekChart(weekly: ProfileWeekly): WeekChartView {
  const owner = weekly.owner
  const viewer = weekly.viewer
  const top = niceAxisMax(Math.max(0, ...owner, ...(viewer ?? [])))
  const xOf = (i: number) => PLOT_L + ((PLOT_R - PLOT_L) * i) / 6
  const yOf = (v: number) => PLOT_BOTTOM - (v / top) * (PLOT_BOTTOM - PLOT_TOP)

  const gridValues = [top, Math.round((top * 2) / 3), Math.round(top / 3), 0]
  const grids = gridValues.map((v, i) => ({
    key: 'g' + i,
    style:
      `left:${PLOT_L}rpx;top:${yOf(v).toFixed(2)}rpx;width:${PLOT_R - PLOT_L}rpx;height:2rpx;` +
      (v === 0 ? 'background:var(--colors-page-3)' : 'background:var(--colors-page-2)'),
  }))
  const yLabels = gridValues.map((v, i) => ({
    key: 'y' + i,
    text: String(v),
    style:
      `left:0;top:${(yOf(v) - 16).toFixed(2)}rpx;width:${Y_LABEL_W}rpx;text-align:right;` +
      'font-size:var(--fontSize-xxs);line-height:var(--lineHeight-tight);color:var(--colors-page-on);opacity:var(--opacity-60)',
  }))

  const visible = (values: number[] | null): values is number[] => Array.isArray(values) && values.length === 7
  const series: { values: number[]; owner: boolean }[] = []
  if (visible(viewer)) series.push({ values: viewer, owner: false })
  if (visible(owner)) series.push({ values: owner, owner: true })

  const segments: StyledChartItem[] = []
  for (const s of series) {
    for (let i = 0; i < 6; i++) {
      const dx = xOf(i + 1) - xOf(i)
      const dy = yOf(s.values[i + 1]!) - yOf(s.values[i]!)
      const len = Math.sqrt(dx * dx + dy * dy)
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI
      segments.push({
        key: (s.owner ? 'o' : 'v') + i,
        style: lineStyle(xOf(i), yOf(s.values[i]!) - 2, len, angle, s.owner),
      })
    }
  }

  const dots: StyledChartItem[] = []
  for (const s of series) {
    for (let i = 0; i < 7; i++) {
      dots.push({
        key: (s.owner ? 'o' : 'v') + i,
        style: dotStyle(xOf(i), yOf(s.values[i]!), s.owner ? 16 : 12, s.owner),
      })
    }
  }

  const rings: StyledChartItem[] = []
  if (visible(owner)) {
    rings.push({
      key: 'today',
      style:
        `left:${(xOf(6) - 18).toFixed(2)}rpx;top:${(yOf(owner[6]!) - 18).toFixed(2)}rpx;` +
        'width:36rpx;height:36rpx;border-radius:var(--borderRadius-full);box-sizing:border-box;' +
        'border:3rpx solid var(--colors-accent);opacity:var(--opacity-40)',
    })
  }

  const xLabels: WeekXLabel[] = weekly.days.map((day, i) => {
    const wd = new Date(day + 'T00:00:00Z').getUTCDay()
    const color = i === 6 ? 'var(--colors-accent-strong)' : 'var(--colors-primary-weak)'
    return {
      key: 'x' + i,
      text: WEEKDAY[wd] ?? '',
      last: i === 6,
      style:
        `left:${(xOf(i) - X_LABEL_W / 2).toFixed(2)}rpx;top:${X_LABEL_TOP}rpx;width:${X_LABEL_W}rpx;` +
        `text-align:center;font-size:var(--fontSize-xxs);line-height:var(--lineHeight-tight);color:${color};` +
        (i === 6 ? 'font-weight:600' : 'opacity:var(--opacity-70)'),
    }
  })

  return {
    grids,
    yLabels,
    segments,
    rings,
    dots,
    xLabels,
    ownerTotal: owner.reduce((a, b) => a + b, 0),
    viewerTotal: visible(viewer) ? viewer.reduce((a, b) => a + b, 0) : null,
    hasViewer: visible(viewer),
  }
}

/** 六档固定颜色（设计稿 2026-12-25 最终值；A1 开始变深） */
export const LEVEL_COLORS: Record<ArticleLevel, string> = {
  A1: '#F8AA4C',
  A2: '#F88800',
  B1: '#34C358',
  B2: '#21B99B',
  C1: '#CE5AF9',
  C2: '#9100C7',
}

/** 设计稿里最长的柱 102px → 204rpx；六档共用同一个 max 做比例尺 */
export const LEVEL_BAR_MAX_RPX = 204

export interface ProfileLevelRow {
  level: ArticleLevel
  count: number
  /** 0..204 rpx */
  barWidth: number
  barStyle: string
  rangeText: string
  hasData: boolean
}

export function buildLevelRows(stats: ProfileLevelStat[]): ProfileLevelRow[] {
  const byLevel = new Map(stats.map((s) => [s.level, s]))
  const maxCount = Math.max(0, ...stats.map((s) => s.count))
  return CEFR_LEVELS.map((level) => {
    const s = byLevel.get(level)
    const count = s?.count ?? 0
    const hasData = count > 0 && s?.minScore != null && s?.maxScore != null
    return {
      level,
      count,
      barWidth: count > 0 && maxCount > 0 ? Math.round((LEVEL_BAR_MAX_RPX * count) / maxCount) : 0,
      barStyle: 'width:' + (count > 0 && maxCount > 0 ? Math.round((LEVEL_BAR_MAX_RPX * count) / maxCount) : 0) + 'rpx;background:' + LEVEL_COLORS[level],
      rangeText: hasData ? formatScore(s.minScore as number) + ' - ' + formatScore(s.maxScore as number) : '—',
      hasData,
    }
  })
}

/** `9.9k` → `{ main:'9.9', suffix:'k' }`（设计稿里单位是小一号字） */
export function compactParts(value: number): { main: string; suffix: string } {
  const text = compactNumber(value)
  const m = /^([\d.]+)([kmb])$/.exec(text)
  return m ? { main: m[1] ?? text, suffix: m[2] ?? '' } : { main: text, suffix: '' }
}
