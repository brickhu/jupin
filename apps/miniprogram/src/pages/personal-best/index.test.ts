import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf-8')
const TS = read('./index.ts')
const WXML = read('./index.wxml')
const JSON_SRC = JSON.parse(read('./index.json')) as {
  usingComponents?: Record<string, string>
}

describe('最佳战绩 · 展示我的录音开关', () => {
  it('默认开启、从全局用户态取值；页面每次显示时对齐，保存中不覆盖', () => {
    expect(TS).toContain('showRecording: true,')
    expect(TS).toContain('showRecording: me.getState().userInfo?.showRecording !== false')
    expect(TS).toContain("if (this.data.visibilitySaving) return")
    expect(WXML).toContain('{{copy.showRecordingHint}}')
  })

  it('开关调用写接口，服务端成功后才更新全局态；失败回滚', () => {
    expect(TS).toContain('setRecordingVisibility(next)')
    expect(TS).toContain('me.applyRecordingVisibility(res.showRecording)')
    expect(TS.indexOf('await setRecordingVisibility(next)')).toBeLessThan(
      TS.indexOf('me.applyRecordingVisibility(res.showRecording)'),
    )
    expect(TS).toContain('this.setData({ showRecording: prev })')
    expect(JSON_SRC.usingComponents?.['ui-checkbox']).toBe('/components/ui-checkbox/ui-checkbox')
  })

  it('表单展示 uk-checkbox，说明写了默认开启和关闭后的效果', () => {
    expect(WXML).toContain('<ui-checkbox checked="{{showRecording}}" disabled="{{visibilitySaving}}" bind:change="onShowRecordingChange" />')
    expect(WXML).toContain('{{copy.showRecording}}')
  })

  it('关闭展示时，分享菜单不提供带语音项，并在 pick 处再次拦截', () => {
    expect(WXML).toContain('allow-voice="{{showRecording}}"')
    expect(TS).toContain('if (d.withVoice === true && !this.data.showRecording) return')
  })
})
