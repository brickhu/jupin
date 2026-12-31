import { claimAdEnergy } from './api/client'
import { forgetPendingClaim, readPendingClaims } from '../pages/me/lib/ad-energy'

/**
 * ⭐ **投递本地待补的广告发奖请求**（看完广告但当时请求没送达 / 服务不可用）。
 *
 * 每笔都用原来的 requestId（服务端幂等）；服务端一旦受理并返回 ok（含 pending：
 * 服务端已记下待补、稍后自动发并通知）就把本地这笔摘掉 —— 之后由服务端负责到底。
 *
 * ⚠️ 只在有本地待补时发请求；普通启动 / 前台切回没有网络开销。
 */
export interface PendingAdClaimsResult {
  /** 这次真正补到账的能量（百分比） */
  gained: number
  /** 服务端返回的最新能量余额；null = 没拿到 */
  energy: number | null
  /** 还剩几笔本地待补（下次再试） */
  remaining: number
}

export async function retryPendingAdClaims(): Promise<PendingAdClaimsResult> {
  const ids = readPendingClaims()
  let gained = 0
  let energy: number | null = null
  if (ids.length > 0) {
    for (const id of ids) {
      try {
        const res = await claimAdEnergy(id)
        if (res.ok) {
          forgetPendingClaim(id)
          gained += res.energyGained
          if (typeof res.energy === 'number') energy = res.energy
        }
      } catch {
        /* 还是没送达 / 服务不可用：留着，下次再试（服务端若已记待补会自行补发并通知） */
      }
    }
  }
  return { gained, energy, remaining: readPendingClaims().length }
}
