import { AD_UNIT_ID } from '../config'
import { adErrorText } from '../pages/me/lib/ad-energy'
import { COPY } from '../copy/zh-CN'

/**
 * ⭐ **播一条激励视频**（一次性 Promise 包装）—— 能量用完时弹窗里的「看广告」用它。
 *
 * ⚠️⚠️ 广告对象是**原生单例**（官方：`createRewardedVideoAd` 返回同一个实例、仅当前页有效），
 *    所以这里只建一次；每次播放**临时挂**一对 close/error，结束后立刻摘掉。
 *    不摘的话，来回看几次会挂上 N 份回调 —— 一次广告被回调 N 次，
 *    每次都用新的 requestId ⇒ 服务端幂等挡不住，一次广告发 N 份。
 *
 * ⚠️ 判定"看完了"只有一条：`onClose` 的 `res.isEnded === true`（官方红线，不许放宽）。
 * ⚠️ 拉不到 / 播失败**不抛**：返回一个结果，让调用方决定文案。
 */
export interface RewardedAdResult {
  /** 广告链路本身走通了吗（false = 没拉起来） */
  ok: boolean
  /** 用户是否**完整看完**（只有 true 才该发奖） */
  ended: boolean
  /** 失败时给用户的一句话 */
  errorText?: string
}

let videoAd: WechatMiniprogram.RewardedVideoAd | null = null

function ensureAd(): WechatMiniprogram.RewardedVideoAd | null {
  if (videoAd) return videoAd
  if (typeof wx.createRewardedVideoAd !== 'function') return null
  videoAd = wx.createRewardedVideoAd({ adUnitId: AD_UNIT_ID })
  return videoAd
}

export function showRewardedAd(): Promise<RewardedAdResult> {
  return new Promise<RewardedAdResult>((resolve) => {
    const ad = ensureAd()
    if (!ad) {
      resolve({ ok: false, ended: false, errorText: COPY.messages.lib.rewardedAd.showRewardedAdErrorText })
      return
    }

    let settled = false
    const finish = (r: RewardedAdResult): void => {
      if (settled) return
      settled = true
      try {
        ad.offClose(onClose)
        ad.offError(onError)
      } catch {
        /* 摘不掉也不影响结果 */
      }
      resolve(r)
    }
    const onClose = (res?: { isEnded?: boolean }): void => {
      finish({ ok: true, ended: res?.isEnded === true })
    }
    const onError = (err?: { errCode?: number }): void => {
      finish({ ok: false, ended: false, errorText: adErrorText(err?.errCode) })
    }

    ad.onClose(onClose)
    ad.onError(onError)
    ad.show().catch(() => {
      /** 首次通常要 load 一次再 show —— 这是官方推荐的兜底顺序 */
      ad.load()
        .then(() => ad.show())
        .catch(() => finish({ ok: false, ended: false, errorText: COPY.messages.common.adLoadFailed }))
    })
  })
}
