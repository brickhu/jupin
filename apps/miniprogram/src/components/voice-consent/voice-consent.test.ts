import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { COPY } from '../../copy/zh-CN'

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf-8')
const WXML = read('./voice-consent.wxml')
const TS = read('./voice-consent.ts')
const JSON_SRC = JSON.parse(read('./voice-consent.json')) as {
  usingComponents?: Record<string, string>
  styleIsolation?: string
}

describe('首次录音前录音采集授权半屏', () => {
  it('使用独立半屏和统一勾选控件，组件注册完整', () => {
    expect(JSON_SRC.usingComponents).toMatchObject({
      'half-screen-dialog': '/components/half-screen-dialog/half-screen-dialog',
      'ui-checkbox': '/components/ui-checkbox/ui-checkbox',
    })
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
    expect(WXML).toContain('<half-screen-dialog show="{{show}}" title="{{copy.title}}" bind:close="onDialogClose">')
  })

  it('默认不勾选；未勾选时 onAgree 不抛同意事件', () => {
    expect(TS).toContain('agreed: false,')
    expect(WXML).toContain('<ui-checkbox checked="{{agreed}}" bind:change="onCheck" />')
    expect(TS).toContain('if (!this.data.agreed) return')
    expect(TS).not.toContain('agreed: true,')
  })

  it('展示收集 / 用途 / 说明三项摘要，能打开完整协议', () => {
    expect(WXML).toContain('{{copy.point1}}')
    expect(WXML).toContain('{{copy.point2}}')
    expect(WXML).toContain('{{copy.point3}}')
    expect(WXML).toContain('<navigator url="{{agreementUrl}}"')
    expect(TS).toContain('agreementUrl: ROUTES.voiceAgreement.url')
    expect(COPY.components.voiceConsent.title).toBe('录音采集协议')
    expect(COPY.components.voiceConsent.agree).toBe('同意并开始录音')
    expect(COPY.components.voiceConsent.decline).toBe('暂不同意')
    expect(COPY.components.voiceConsent.point3).toContain('不采集')
    expect(COPY.components.voiceConsent.point3).toContain('不提取声纹')
  })

  it('点同意 / 暂不同意都只抛事件，不在组件里录音或记同意', () => {
    expect(TS).toContain("this.triggerEvent('agree')")
    expect(TS).toContain("this.triggerEvent('decline')")
    expect(TS).not.toContain('markVoiceConsent')
    expect(TS).not.toContain('RecorderManager')
    expect(TS).not.toContain('startRecord')
  })
})
