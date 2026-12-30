/**
 * ⭐ 我的跟读横向 swiper 的**滑动窗口** —— 只保留当前卡附近的记录。
 *
 * 用户刷到几百条时不能把所有卡片一直留在内存里：
 * 超过上限就围绕当前下标裁到固定大小；被裁掉的更早记录由页面在滑到窗口头部时按 offset 重新取回。
 */

/** 触发裁剪的窗口上限 */
export const PARTICIPATION_WINDOW_MAX = 80
/** 裁剪后保留的卡片数 */
export const PARTICIPATION_WINDOW_KEEP = 60
/** 保留当前卡之前的卡片数（其余空间留给前方） */
export const PARTICIPATION_WINDOW_BEFORE = 20

export interface ParticipationWindowSlice<T> {
  rows: T[]
  /** 新的当前下标（已减去被裁掉的头部） */
  current: number
  /** 从头部裁掉的条数（绝对 offset 要跟着增加） */
  dropFront: number
  /** 从尾部裁掉的条数 */
  dropTail: number
}

/** 超过上限时围绕 current 裁到 KEEP 条；未超过时原样返回 */
export function trimParticipationWindow<T>(rows: readonly T[], current: number): ParticipationWindowSlice<T> {
  const list = Array.isArray(rows) ? rows : []
  const at = Math.max(0, Math.min(list.length - 1, Math.floor(Number(current) || 0)))
  if (list.length <= PARTICIPATION_WINDOW_MAX) {
    return { rows: list.slice(), current: at, dropFront: 0, dropTail: 0 }
  }
  let start = Math.max(0, at - PARTICIPATION_WINDOW_BEFORE)
  start = Math.min(start, list.length - PARTICIPATION_WINDOW_KEEP)
  const end = start + PARTICIPATION_WINDOW_KEEP
  return {
    rows: list.slice(start, end),
    current: at - start,
    dropFront: start,
    dropTail: list.length - end,
  }
}
