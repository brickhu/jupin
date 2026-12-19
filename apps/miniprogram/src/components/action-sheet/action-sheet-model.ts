/**
 * ⭐ ActionSheet 的菜单数据：界面只认归一化后的行，避免模板里散落类型兜底。
 *
 * 对外菜单形状：{ key?, label, desc?, warn?, disabled?, openType? }。
 * openType 只支持 'share'：该项要渲染成原生 <button open-type="share">（普通菜单项仍是 view）。
 * key 缺省时用原始数组下标（字符串），保证 wx:key 始终有稳定值；没有 label 的项直接忽略。
 */
export interface ActionSheetMenuItem {
  key?: string | number
  label: string
  desc?: string
  /** 负向操作：文字走 error 色（对应 WeUI action sheet 的 warn 样式）。 */
  warn?: boolean
  disabled?: boolean
  /** 'share' ⇒ 原生分享按钮行；只能是 'share'，其他值忽略。 */
  openType?: 'share'
}

export interface ActionSheetRow {
  key: string
  label: string
  desc: string
  warn: boolean
  disabled: boolean
  openType: 'share' | ''
}

export function normalizeMenus(raw: unknown): ActionSheetRow[] {
  if (!Array.isArray(raw)) return []
  const rows: ActionSheetRow[] = []
  raw.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return
    const item = entry as Record<string, unknown>
    const label = typeof item.label === 'string' ? item.label : ''
    if (!label) return
    const keyRaw = item.key
    const key =
      typeof keyRaw === 'string' && keyRaw !== ''
        ? keyRaw
        : typeof keyRaw === 'number' && Number.isFinite(keyRaw)
          ? String(keyRaw)
          : String(index)
    rows.push({
      key,
      label,
      desc: typeof item.desc === 'string' ? item.desc : '',
      warn: item.warn === true,
      disabled: item.disabled === true,
      openType: item.openType === 'share' ? 'share' : '',
    })
  })
  return rows
}
