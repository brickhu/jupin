/**
 * 资料表单的纯规则 —— 昵称 / 《声纹授权协议》 / 年龄日期 / 是否有改动。
 *
 * ⚠️ 这里不碰 wx、不碰页面 data：校验口径能被单测钉住，
 *    WXML 只负责把结果显示成 label 红色 / 按钮 disabled。
 */

/** 昵称上限（按 Unicode 字符数，不按 UTF-16 码元） */
export const NICKNAME_MAX_CHARS = 10
/** 年龄（= 由出生日期折算出的周岁）合法范围 */
export const AGE_MIN = 6
export const AGE_MAX = 120

export type NicknameIssue = 'empty' | 'too-long' | ''

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
type DateParts = [number, number, number]

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function parseDate(raw: string): DateParts | null {
  const m = DATE_RE.exec(String(raw ?? '').trim())
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null
  return [year, month, day]
}

function formatDate(year: number, month: number, day: number): string {
  return String(year).padStart(4, '0') + '-' + pad2(month) + '-' + pad2(day)
}

/** 今天的本地日期 `YYYY-MM-DD`（picker 的 mode=date 用的格式） */
export function localDateString(date: Date = new Date()): string {
  return formatDate(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

/** 昵称实际字数：先 trim，再按 Unicode 字符计数（emoji 不算两个） */
export function nicknameLength(raw: string): number {
  return Array.from(String(raw ?? '').trim()).length
}

export function nicknameIssue(raw: string): NicknameIssue {
  const len = nicknameLength(raw)
  if (len === 0) return 'empty'
  if (len > NICKNAME_MAX_CHARS) return 'too-long'
  return ''
}

/**
 * label 是否标红。
 * ⚠️ 初始空白不红（用户还没碰过），但超长一出现就红；空着离开过也红。
 */
export function nicknameErrorVisible(raw: string, touched: boolean): boolean {
  const issue = nicknameIssue(raw)
  return issue === 'too-long' || (issue === 'empty' && touched === true)
}

/** 6–120 之外的已填年龄不合法；空（未填）合法 */
export function ageInvalid(age: number | null): boolean {
  return age !== null && (!Number.isInteger(age) || age < AGE_MIN || age > AGE_MAX)
}

/** 确认按钮能不能点：昵称有效 + 已勾选《声纹授权协议》 + 年龄合法（选填） */
export function canSubmitProfile(input: {
  nickname: string
  agreed: boolean
  age: number | null
}): boolean {
  return nicknameIssue(input.nickname) === '' && input.agreed === true && !ageInvalid(input.age)
}

/** 资料快照（只含会被保存的可编辑值；头像另用 avatarPath 是否新选判断） */
export interface ProfileFormSnapshot {
  nickname: string
  genderIndex: number
  age: number | null
  bio: string
}

/**
 * 修改资料页的「有没有改动」。
 * ⚠️ 比较的是**提交后的有效值**（昵称 / 简介 trim，年龄按整数），
 *    所以只加空格、选回同岁日期、未改任何项都不会点亮保存按钮。
 * ⚠️ avatarChanged 由表单的 avatarPath 是否为本次新选决定；showBio=false 时简介不参与。
 */
export function profileFormDirty(
  initial: ProfileFormSnapshot,
  current: ProfileFormSnapshot,
  options: { avatarChanged: boolean; compareBio: boolean },
): boolean {
  if (options.avatarChanged) return true
  if (initial.nickname.trim() !== current.nickname.trim()) return true
  if (initial.genderIndex !== current.genderIndex) return true
  if (initial.age !== current.age) return true
  if (options.compareBio && initial.bio.trim() !== current.bio.trim()) return true
  return false
}

/** 由出生日期（YYYY-MM-DD）折算周岁；非法 / 未来日期返回 null */
export function ageFromBirthDate(birthDate: string, today: string): number | null {
  const b = parseDate(birthDate)
  const t = parseDate(today)
  if (!b || !t) return null
  const birth = Date.UTC(b[0], b[1] - 1, b[2])
  const now = Date.UTC(t[0], t[1] - 1, t[2])
  if (birth > now) return null
  let age = t[0] - b[0]
  if (t[1] < b[1] || (t[1] === b[1] && t[2] < b[2])) age -= 1
  return age >= 0 ? age : null
}

/** 给定年龄对应的可选中出生日期（同日；闰日退回当月最后一天） */
export function birthDateForAge(age: number, today: string): string {
  const t = parseDate(today)
  if (!t || !Number.isInteger(age) || age < 0) return ''
  const year = t[0] - age
  const day = Math.min(t[2], daysInMonth(year, t[1]))
  return formatDate(year, t[1], day)
}

/** 日期选择器的可选范围：6–120 周岁 */
export function birthDateBounds(today: string): { start: string; end: string } {
  return {
    start: birthDateForAge(AGE_MAX, today),
    end: birthDateForAge(AGE_MIN, today),
  }
}
