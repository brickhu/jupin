/**
 * ⭐ 二级页完成动作后回上一页的 toast 交接。
 *
 * 为什么不让二级页自己弹：`navigateBack` 会立刻切页，先弹的 toast 会被吞掉；
 * 参考 `pending-locate.ts` 的做法，落盘一条消息，上一页 `onShow` 同步取走并清理，
 * 顺序确定、不会重复弹。
 */
const KEY = 'jushuo.pendingToast'

export function markPendingToast(title: string): void {
  const text = String(title || '').trim()
  if (!text) return
  try {
    wx.setStorageSync(KEY, text)
  } catch {
    /* 写不进去就少一个提示，不影响动作结果 */
  }
}

export function takePendingToast(): string {
  let text = ''
  try {
    text = String(wx.getStorageSync(KEY) || '')
    if (text) wx.removeStorageSync(KEY)
  } catch {
    text = ''
  }
  return text
}
