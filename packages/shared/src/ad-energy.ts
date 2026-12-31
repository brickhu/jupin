/**
 * ⭐ **激励视频错误码的分类**（prd §7.7）——
 *   正常波动：没有合适广告（1004，含微信未单列的频控 / 次数用尽）；
 *   故障：广告位审核 / 驳回 / 封禁 / 关闭、参数或单元无效、广告服务异常；
 *   其他：未知错误码（按故障上报，便于排查）。
 *
 * ⚠️ 文案不在这里（那是端侧 copy 的事）；这里只给「这是不是故障」这一判据，
 *    服务端落库 / 汇总与端侧上报共用同一套分类。
 */
export const AD_ERROR_CATEGORIES = ['no-fill', 'platform', 'config', 'service', 'unknown'] as const
export type AdErrorCategory = (typeof AD_ERROR_CATEGORIES)[number]

/** 上报的失败阶段：拉取（load）/ 调起（show）/ 播放（play）/ 到账（claim） */
export const AD_ERROR_STAGES = ['load', 'show', 'play', 'claim'] as const
export type AdErrorStage = (typeof AD_ERROR_STAGES)[number]

/** 不属于用户可正常遇到的业务波动、需要有人去看的错误类别 */
export const AD_FAULT_CATEGORIES: readonly AdErrorCategory[] = ['platform', 'config', 'service', 'unknown']

/**
 * 微信激励视频错误码 → 分类。
 *
 * 官方错误码表（RewardedVideoAd.onError）：
 *   1000 后端接口调用失败 · 1001 参数错误 · 1002 广告单元无效 · 1003 内部错误
 *   1004 无合适的广告 · 1005 广告组件审核中 · 1006 广告组件被驳回
 *   1007 广告组件被封禁 · 1008 广告单元已关闭
 */
export function adErrorCategory(errCode?: number): AdErrorCategory {
  switch (errCode) {
    case 1004:
      return 'no-fill'
    case 1005:
    case 1006:
    case 1007:
    case 1008:
      return 'platform'
    case 1001:
    case 1002:
      return 'config'
    case 1000:
    case 1003:
      return 'service'
    default:
      return 'unknown'
  }
}

export function isAdFault(errCode?: number): boolean {
  return AD_FAULT_CATEGORIES.includes(adErrorCategory(errCode))
}
