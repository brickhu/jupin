/**
 * ⭐⭐ **"从二级列表挑一句、回首页定位"的交接**（用户 2026-12-07）。
 *
 * 为什么不用 EventChannel：子页 `emit('pick')` 之后立刻 `navigateBack()`，
 * 两个动作谁先到不确定 —— 实测首页有时收不到，于是"回来还停在旧句子"。
 * ⇒ 用**落盘**做交接：子页写、首页 `onShow` 同步读一次并清掉，顺序完全确定。
 *
 * ⚠️ 只存一个 id（一次只可能挑一句）；读完即删，避免下次进首页误定位。
 */
const KEY = 'jushuo.pendingLocate'

/** 子页调用：告诉首页"回来后定位到这一句" */
export function markPendingLocate(articleId: string): void {
  const id = String(articleId || '').trim()
  if (!id) return
  try {
    wx.setStorageSync(KEY, id)
  } catch {
    /* 写不进去就当没挑（首页会停在原地） */
  }
}

/** 首页 `onShow` 调用：取出并清掉待定位的 id（没有则返回空串） */
export function takePendingLocate(): string {
  let id = ''
  try {
    id = String(wx.getStorageSync(KEY) || '')
    if (id) wx.removeStorageSync(KEY)
  } catch {
    id = ''
  }
  return id
}
