import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { COPY } from '../../copy/zh-CN'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf-8')
const TS = read('./index.ts')
const WXML = read('./index.wxml')
const JSON_SRC = JSON.parse(read('./index.json')) as {
  usingComponents?: Record<string, string>
}

describe('最佳战绩 · 允许别人收听这条录音', () => {
  it('按当前参与记录取值、默认开启，不读账号级全局态', () => {
    expect(TS).toContain('showRecording: true,')
    expect(TS).toContain('showRecording: rec.showRecording !== false')
    expect(TS).not.toContain('userInfo?.showRecording')
    expect(TS).not.toContain('applyRecordingVisibility')
  })

  it('使用原生 switch（不是 checkbox），标签正确，无多余说明文字', () => {
    expect(WXML).toContain('<switch checked="{{showRecording}}" disabled="{{visibilitySaving}}" color="#F88800"')
    expect(WXML).toContain('bindchange="onShowRecordingChange"')
    expect(WXML).not.toContain('showRecordingHint')
    expect(WXML).not.toContain('ui-checkbox')
    expect(JSON_SRC.usingComponents?.['ui-checkbox']).toBeUndefined()
    expect(COPY.pages.personalBestIndex.showRecording).toBe('允许别人收听这条录音')
    expect('showRecordingHint' in COPY.pages.personalBestIndex).toBe(false)
  })

  it('保存单条开关：调用写接口，成功落定，失败回滚', () => {
    expect(TS).toContain('await setRecordingVisibility(this.articleId, next)')
    expect(TS).toContain('this.setData({ showRecording: prev })')
    expect(TS).toContain("this.data.visibilitySaving")
    expect(TS).toContain("e.detail?.value === true")
  })

  it('带语音分享回流不受这条开关影响：分享菜单不读 showRecording，也不拦截 withVoice', () => {
    expect(WXML).not.toContain('allow-voice')
    expect(TS).not.toContain('d.withVoice === true && !this.data.showRecording')
    expect(WXML).toContain('<best-share show="{{bestShare.visible}}" article-id="{{bestShare.articleId}}"')
  })

  it('本人点听优先用接口现成的录音地址，失效时组件按 submissionId 兜底', () => {
    expect(TS).toContain("audioSrc: rec.audio?.url ?? ''")
    expect(WXML).toContain('src="{{audioSrc}}" submissionId="{{submissionId}}"')
    expect(TS).not.toContain('recordingHidden')
  })
})
