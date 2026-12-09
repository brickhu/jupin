/**
 * ⭐ **保存图片到相册**（分享战绩卡用，prd §7.11a）。
 *
 * ⚠️ 相册权限有两道：
 *    · 没问过 ⇒ `wx.authorize` 弹系统框；
 *    · 问过且拒绝 ⇒ **不会再弹**，只能引导去设置。把这两种当成一种，
 *      用户会看到"保存失败"而不知道怎么办。
 * ⚠️ 这里只负责"能保存就保存"，失败抛人话由调用方 toast。
 */

function getSetting(): Promise<WechatMiniprogram.GetSettingSuccessCallbackResult> {
  return new Promise((resolve, reject) => {
    wx.getSetting({ success: resolve, fail: (e) => reject(new Error(e?.errMsg || '读不到授权状态')) })
  })
}

function authorize(): Promise<void> {
  return new Promise((resolve, reject) => {
    wx.authorize({
      scope: 'scope.writePhotosAlbum',
      success: () => resolve(),
      fail: () => reject(new Error('没有相册权限')),
    })
  })
}

/** 申请（或确认）相册写入权限；用户拒绝时给一次「去设置」 */
export async function ensureAlbumPermission(): Promise<boolean> {
  const setting = await getSetting()
  const state = setting.authSetting['scope.writePhotosAlbum']
  if (state === true) return true
  if (state === false) {
    const res = await new Promise<{ confirm: boolean }>((resolve) => {
      wx.showModal({
        title: '需要相册权限',
        content: '保存战绩卡需要访问相册。去设置里打开「保存到相册」后再试。',
        confirmText: '去设置',
        cancelText: '取消',
        success: (r) => resolve({ confirm: r.confirm === true }),
        fail: () => resolve({ confirm: false }),
      })
    })
    if (!res.confirm) return false
    await new Promise<void>((resolve) => {
      wx.openSetting({ complete: () => resolve() })
    })
    const again = await getSetting()
    return again.authSetting['scope.writePhotosAlbum'] === true
  }
  try {
    await authorize()
    return true
  } catch {
    return false
  }
}

/** 把本地临时图片存进相册（权限已由 {@link ensureAlbumPermission} 处理好） */
export function saveImageToPhotosAlbum(filePath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    wx.saveImageToPhotosAlbum({
      filePath,
      success: () => resolve(),
      fail: (e) => reject(new Error(e?.errMsg || '保存失败')),
    })
  })
}
