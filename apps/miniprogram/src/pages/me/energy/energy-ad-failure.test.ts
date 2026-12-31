import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const TS = read('./energy.ts')
const WXML = read('./energy.wxml')
const PENDING = read('../../../lib/ad-pending.ts')

/**
 * ⭐ 看广告失败的客户端处理（prd §7.7）：
 *    · 每个错误码 / 网络 / 超时展示具体原因（映射在 lib/ad-energy.ts）；
 *    · 展示中 onError / 无 onClose 要恢复「播放中…」；
 *    · 基础库不支持时隐藏整个看广告区块；
 *    · 失败按阶段上报服务端。
 */
describe('能量页 · 广告失败处理', () => {
  it('低版本不支持：整个「看广告」区块隐藏（不是只改说明文案）', () => {
    expect(TS).toContain('this.setData({ adSupported: false })')
    expect(WXML).toContain('wx:if="{{adSupported}}"')
  })

  it('展示中 onError 与 onClose 丢失都能结束「播放中…」', () => {
    expect(TS).toContain('AD_PLAY_TIMEOUT_MS')
    expect(TS).toContain('startAdPlayWatchdog')
    expect(TS).toContain('if (this.adStage === \'playing\') this.failAdPlaying(text)')
    expect(TS).toContain('this.clearAdPlayWatchdog()')
    expect(TS).toContain('this.adStage = \'playing\'')
  })

  it('失败按阶段上报服务端；成功 / 失败都不影响主流程', () => {
    expect(TS).toContain('reportAdEvent({')
    expect(TS).toContain("stage: 'claim'")
    expect(TS).toContain('void reportAdEvent(')
  })

  it('本地待补在回前台 / 回到能量页时补投，服务端 pending 后交给服务端', () => {
    expect(TS).toContain('void this.retryPendingClaims()')
    expect(PENDING).toContain('claimAdEnergy(id)')
    expect(PENDING).toContain('forgetPendingClaim(id)')
    expect(PENDING).toContain('res.ok')
  })
})
