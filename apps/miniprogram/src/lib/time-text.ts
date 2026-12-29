/**
 * ⭐ 相对时间文案（「9天前」）—— 榜单/列表共用。
 *
 * ⚠️ 只做**粗略展示**：按客户端当前时间与服务端 ISO 时间算差值，不做时区换算，
 *    也不精确到"昨天/前天"那种自然语言 —— 这个字段的用途是"有多新鲜"，不是准确时间。
 * ⚠️ 出过两次重复实现（首页的榜单抽屉与收藏页各写一份），所以提到这里。
 */
import { COPY } from '../copy/zh-CN'
export function relTimeText(iso?: string | null): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return ''
  const diff = Date.now() - t
  const min = Math.floor(diff / 60000)
  if (min < 1) return COPY.messages.common.justNow
  if (min < 60) return min + COPY.messages.lib.timeText.relTimeText
  const hr = Math.floor(min / 60)
  if (hr < 24) return hr + COPY.messages.lib.timeText.relTimeText2
  const day = Math.floor(hr / 24)
  if (day < 30) return day + COPY.messages.lib.timeText.relTimeText3
  const mon = Math.floor(day / 30)
  if (mon < 12) return mon + COPY.messages.lib.timeText.relTimeText4
  return Math.floor(mon / 12) + COPY.messages.lib.timeText.relTimeText5
}
