/**
 * ⭐ **待补发广告能量的本地队列**（看完广告但发奖请求没送达 / 服务不可用）。
 *
 * ⚠️ 必须住在**主包**（`lib/`）：`app.ts` 的 onShow 也要用它来补投；
 *    而 `pages/me/*` 是分包 —— 主包引用分包模块会直接报
 *    「module 'pages/me/lib/ad-energy.js' is not defined」。
 *
 * ⚠️ 每笔用原来的 requestId 重试（服务端幂等）；存储坏了绝不抛，
 *    不能让本地存储把能量页 / 启动流程拖垮。
 */

/** 存在本地的那串 requestId —— ⚠️ 用数组：极端情况下可能积压不止一笔 */
const PENDING_KEY = 'ad_energy_pending'

/**
 * 最多记几笔。
 * ⚠️ 有上限是**为了让坏数据不会永久占着存储**：真积压到 5 笔，
 *    说明网络或服务端出了大事，那时更该让人看见（而不是无限往本地塞）。
 */
const PENDING_MAX = 5

/**
 * 读出待补发的 requestId。
 *
 * ⚠️ **绝不抛**：这是本地存储，可能是老版本写的、可能被手工改坏
 *    （同一个键在开发者工具里是被测试账号共享的）。
 *    读坏了就当"没有待补"，绝不能让它把能量页整个拦下。
 */
export function readPendingClaims(): string[] {
  try {
    const raw: unknown = wx.getStorageSync(PENDING_KEY)
    if (!raw) return []
    const arr: unknown = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw
    if (!Array.isArray(arr)) return []
    return arr.filter((v): v is string => typeof v === 'string' && v.length > 0).slice(0, PENDING_MAX)
  } catch {
    return []
  }
}

/** 记下一笔"看完了但没发到账"的 requestId（重复记不会变成两条） */
export function rememberPendingClaim(requestId: string): void {
  if (!requestId) return
  const next = readPendingClaims().filter((id) => id !== requestId)
  next.push(requestId)
  try {
    wx.setStorageSync(PENDING_KEY, next.slice(-PENDING_MAX))
  } catch {
    /* 存储满了 / 被禁用：记不下就算了 —— 发奖这条主路不该被它拖垮 */
  }
}

/** 补发成功后抹掉这一笔 */
export function forgetPendingClaim(requestId: string): void {
  try {
    wx.setStorageSync(
      PENDING_KEY,
      readPendingClaims().filter((id) => id !== requestId),
    )
  } catch {
    /* 同上：抹不掉最多下次再补一次，而补发是幂等的（同一个 requestId） */
  }
}
