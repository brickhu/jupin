import { ENERGY_DAILY_FLOOR } from './constants/index'

/**
 * ⭐ **无限能量包**的纯函数 —— 日期算术与展示口径（规格：prd §7.7）。
 *
 * ⚠️⚠️ 它是**时间窗口**，不是"把能量加满"：生效期内服务端不扣能量、不写流水，
 *    到期后回到余额制。所以判据只有一条 —— `energy_infinite_until > now`。
 *
 * ⚠️ 单位是**固定天数**（单日 1 / 单月 30 / 全年 365）。
 *    刻意不按自然月：1 月 31 日买「单月」时，按自然月会落到 2 月 28/29 日，
 *    而"买了 30 天"是用户能自己核对的口径。
 */
export const ENERGY_PASS_DAY_MS = 86_400_000

/** 把 ISO 串 / Date / null 统一成毫秒；解析不出来 = null（不是 0，别把坏值当"已过期"以外的东西） */
function timeOf(value: string | Date | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isFinite(t) ? t : null
}

/**
 * ⭐ 无限能量现在生效吗。
 *
 * ⚠️ **严格大于** `now`：截止时间那一刻就结束（"截止 12 月 7 日"指的是到 7 日这一刻为止）。
 * ⚠️ 解析不出来的值按**没生效**处理 —— 宁可退回余额制，也不能让一条坏数据把能量变成无限。
 */
export function isEnergyPassActive(
  until: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  const t = timeOf(until)
  return t !== null && t > now.getTime()
}

/**
 * ⭐ 买一档之后的新截止时间。
 *
 * ⚠️⚠️ **叠加不是覆盖**：当前还在生效时，从**现有截止日**往后加；
 *    已经过期（或没买过）时，从 `now` 开始算。
 *    覆盖会让"提前续费"变成亏钱 —— 用户本来还剩 20 天，买一档 30 天后只剩 30 天。
 *
 * @param days 生效天数（1 / 30 / 365）；非正数会被夹成 0（不改动）
 */
export function energyPassEndAt(
  current: string | Date | null | undefined,
  days: number,
  now: Date = new Date(),
): Date {
  const n = Number.isFinite(days) ? Math.max(0, Math.floor(days)) : 0
  const cur = timeOf(current)
  const base = cur !== null && cur > now.getTime() ? cur : now.getTime()
  return new Date(base + n * ENERGY_PASS_DAY_MS)
}

const pad2 = (n: number): string => (n < 10 ? '0' + n : String(n))

/**
 * ⭐ 「截止2026年12月07日」—— 服务端与端侧共用同一句，免得两处格式不一样。
 *
 * ⚠️ 按**本机时区**取年月日（小程序里就是用户手机时区）。国内用户没有歧义；
 *    海外用户看到的是自己的本地日期，与"还剩多少天"仍然自洽。
 * ⚠️ 解析不出来返回空串（调用方据此不显示这一行）。
 */
export function energyPassEndText(until: string | Date | null | undefined): string {
  const t = timeOf(until)
  if (t === null) return ''
  const d = new Date(t)
  return '截止' + d.getFullYear() + '年' + pad2(d.getMonth() + 1) + '月' + pad2(d.getDate()) + '日'
}

/**
 * ⭐ 无限能量激活 flash 的 desc：`2026年12月20日11:45失效`。
 *
 * ⚠️ 与 energyPassEndText 同一时区口径（本机时区），但**必须带时分** ——
 *    flash 说的是一次购买的结果，用户会拿它和能量页的「截止…」对一下。
 * ⚠️ 解析不出来返回空串（flash 侧仍显示标题，不编一个假日期）。
 */
export function energyPassExpireText(until: string | Date | null | undefined): string {
  const t = timeOf(until)
  if (t === null) return ''
  const d = new Date(t)
  return (
    d.getFullYear() + '年' + pad2(d.getMonth() + 1) + '月' + pad2(d.getDate()) + '日' +
    pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + '失效'
  )
}

/**
 * ⭐ 「♾️无限能量将于N天N小时后失效」—— 能量页余额下方的倒计时文案（用户 2026-12-18）。
 *
 * ⚠️ 小时**向上取整**后再拆成「N天N小时」：刚买 1 天包显示「1天0小时」而不是「0天23小时」；
 *    剩不到 1 小时显示「0天1小时」；已过期 / 解析不出来返回空串（调用方据此不渲染这一行）。
 * ⚠️ 与 energyPassEndText / energyPassExpireText 不同：这是**相对当前时刻**的剩余量，
 *    调用方必须传入 `now`（页面在每次 load 时取一次；不自己跑定时器）。
 */
export function energyPassRemainingText(
  until: string | Date | null | undefined,
  now: Date = new Date(),
): string {
  const t = timeOf(until)
  if (t === null) return ''
  const left = t - now.getTime()
  if (left <= 0) return ''
  const totalHours = Math.ceil(left / 3_600_000)
  const days = Math.floor(totalHours / 24)
  const hours = totalHours % 24
  return '♾️无限能量将于' + days + '天' + hours + '小时后失效'
}

export interface EnergyDisplay {
  /** 是否处于无限能量生效期 */
  infinite: boolean
  /** 主文案：生效期是 ♾️，否则是「80%」 */
  text: string
  /** 生效期的副文案「截止2026年12月07日」；非生效期是空串 */
  endText: string
}

/**
 * ⭐ 能量该显示成什么 —— 能量页、用户面板、个人主页共用同一套口径。
 *
 * ⚠️ 生效期内**不显示百分比**（用户 2026-12 定）：百分比回答的是"还能读几次"，
 *    而无限期内那个问题不成立，显示 80% 只会让人以为快用完了。
 */
export function energyDisplay(
  energy: number,
  until: string | Date | null | undefined,
  now: Date = new Date(),
): EnergyDisplay {
  if (isEnergyPassActive(until, now)) {
    return { infinite: true, text: '♾️', endText: energyPassEndText(until) }
  }
  const n = Number.isFinite(energy)
    ? Math.max(0, Math.min(ENERGY_DAILY_FLOOR, Math.round(energy)))
    : 0
  return { infinite: false, text: n + '%', endText: '' }
}
