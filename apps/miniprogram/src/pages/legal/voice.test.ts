import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { COPY } from '../../copy/zh-CN'
import { ROUTES } from '../../lib/app-routes'
import { VOICE_CONSENT_DATE, VOICE_CONSENT_VERSION } from '../../lib/voice-consent'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf-8')
const APP = JSON.parse(read('../../app.json')) as {
  subpackages?: { root: string; pages: string[] }[]
}

describe('录音采集协议独立页', () => {
  const TS = read('./voice.ts')
  const WXML = read('./voice.wxml')
  const JSON_SRC = JSON.parse(read('./voice.json')) as { navigationBarTitleText?: string }
  const legal = COPY.pages.legalVoice

  it('是独立的公开分包页面，路由常量和页面声明一致', () => {
    expect(ROUTES.voiceAgreement).toEqual({
      url: '/pages/legal/voice',
      route: 'pages/legal/voice',
    })
    expect(APP.subpackages).toContainEqual({ root: 'pages/legal', pages: ['voice'] })
    expect(JSON_SRC.navigationBarTitleText).toBe('录音采集协议')
    expect(legal.title).toBe('录音采集协议')
  })

  it('页面展示版本号与九个章节', () => {
    expect(TS).toContain('copy: COPY.pages.legalVoice')
    expect(TS).toContain('version: VOICE_CONSENT_DATE')
    expect(TS).toContain('title: LEGAL.s1Title')
    expect(TS).toContain('title: LEGAL.s9Title')
    expect(TS).not.toContain('VOICE_CONSENT_VERSION =')
    expect(WXML).toContain('{{copy.updatedLabel}}{{version}}')
    expect(WXML).toContain('{{copy.effectiveLabel}}{{version}}')
    expect(WXML).toContain('wx:for="{{sections}}"')
  })

  it('协议覆盖收集目的 / 方式 / 存储 / 第三方 / 权利 / 撤回', () => {
    const all = Object.values(legal).join('\n')
    expect(all).toContain('收集')
    expect(all).toContain('用途')
    expect(all).toContain('麦克风')
    expect(all).toContain('评分')
    expect(all).toContain('保存')
    expect(all).toContain('科大讯飞')
    expect(all).toContain('阿里云')
    expect(all).toContain('撤回')
    expect(all).toContain('删除')
    expect(all).toContain('未满十四周岁')
    expect(all).toContain('监护人')
    expect(all).toContain('成都如晤科技有限公司')
    expect(all).toContain('不采集、不提取声纹')
    expect(all).toContain('允许别人收听这条录音')
    expect(all).toContain('不受这个开关影响')
    expect(all).toContain('关闭后')
    expect(all).toContain('brickhu@126.com')
  })

  it('保留更新与生效日期展示，版本号与本地同意模块同源', () => {
    expect(VOICE_CONSENT_DATE).toBe('2026-12-31')
    expect(VOICE_CONSENT_VERSION).toBe('2026-12-31.4')
    expect(TS).toContain('VOICE_CONSENT_DATE')
    expect(TS).toContain("from '../../lib/voice-consent'")
    expect(legal.updatedLabel).toBe('更新日期：')
    expect(legal.effectiveLabel).toBe('生效日期：')
  })
})
