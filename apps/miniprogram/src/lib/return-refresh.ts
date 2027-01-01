/**
 * ⭐ **跨页变更的返回刷新脏标记**。
 *
 * 二级页只有在**真的改了跨页数据**时才 `markReturnRefresh(key)`；
 * 返回页在自己的 `onShow` 里 `takeReturnRefresh(key)`，只有脏了才发请求。
 * 普通返回（没改任何数据）不应触发 API 重拉。
 */
export type ReturnRefreshKey = 'notifications'

const dirty = new Set<ReturnRefreshKey>()

export function markReturnRefresh(key: ReturnRefreshKey): void {
  dirty.add(key)
}

export function takeReturnRefresh(key: ReturnRefreshKey): boolean {
  if (!dirty.has(key)) return false
  dirty.delete(key)
  return true
}
