/**
 * ⭐⭐ **麦克风权限：进入录音态之前先问清楚**（用户 2026-12-07）。
 *
 * 之前的行为是：用户点录音 → 状态先切到 `recording` → 打开录音面板 → 这时才去开麦，
 * 权限被拒才弹提示 ⇒ 用户已经"进入录音"了，又被打回来。
 *
 * 正确顺序（与录音管线无关，纯粹是先决条件检查）：
 *
 * ```
 * browsing 下点录音
 *   → 已授权        ⇒ 直接进 recording
 *   → 还没问过      ⇒ wx.authorize 弹系统授权框；同意就进，拒绝就留在 browsing 并引导去设置
 *   → 明确拒绝过    ⇒ 留在 browsing，弹「去设置」的引导
 * ```
 *
 * ⚠️ 本模块只做"权限"这一件事，不开麦、不录音（那是 `lib/audio/mic-recorder.ts` 的职责）。
 */

type AuthSetting = Record<string, boolean | undefined>

/** 读当前授权状态（异步接口，老基础库也只有这一个）：true/false/undefined 三态 */
function micAuthState(): Promise<'granted' | 'denied' | 'unasked'> {
  return new Promise((resolve) => {
    try {
      wx.getSetting({
        success: (res) => {
          const v = (res.authSetting || {})['scope.record']
          resolve(v === true ? 'granted' : v === false ? 'denied' : 'unasked')
        },
        fail: () => resolve('unasked'),
      })
    } catch {
      resolve('unasked')
    }
  })
}

/** 同步形态不可用时用异步的再问一次（只在需要时调用） */
function getSettingAsync(): Promise<AuthSetting> {
  return new Promise((resolve) => {
    try {
      wx.getSetting({
        success: (res) => resolve((res.authSetting || {}) as AuthSetting),
        fail: () => resolve({}),
      })
    } catch {
      resolve({})
    }
  })
}

function authorizeMic(): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      wx.authorize({
        scope: 'scope.record',
        success: () => resolve(true),
        fail: () => resolve(false),
      })
    } catch {
      resolve(false)
    }
  })
}

/** 明确拒绝过：只能在设置里改 —— 弹一次引导，用户点了才跳系统设置 */
function guideToSetting(): void {
  try {
    wx.showModal({
      title: '需要麦克风权限',
      content: '朗读要有声音才能评分。请在设置里打开「麦克风」后重试。',
      confirmText: '去设置',
      cancelText: '算了',
      success: (res) => {
        if (!res.confirm) return
        try {
          wx.openSetting({})
        } catch {
          /* 打不开设置页就算了，用户下次自己处理 */
        }
      },
    })
  } catch {
    /* 弹窗都失败就不打扰 */
  }
}

/**
 * ⭐ **进录音态之前调用**：返回 true 才允许把状态切到 `recording`。
 * ⚠️ 会**在 browsing 态**弹系统的麦克风授权框 / 引导弹窗，绝不会先切状态再问。
 */
export async function ensureMicPermission(): Promise<boolean> {
  let state = await micAuthState()
  if (state === 'granted') return true
  if (state === 'denied') {
    /** 再确认一次（可能刚才在设置里刚打开） */
    const again = await micAuthState()
    if (again === 'granted') return true
    guideToSetting()
    return false
  }
  /** 还没问过 ⇒ 弹系统授权框 */
  const ok = await authorizeMic()
  if (ok) return true
  /** 刚被拒绝；如果之前就被标成 false，走"去设置"引导 */
  if ((await micAuthState()) !== 'granted') guideToSetting()
  return false
}
