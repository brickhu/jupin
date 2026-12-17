import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const TS = readFileSync(DIR + 'join.ts', 'utf8')
const WXML = readFileSync(DIR + 'join.wxml', 'utf8')

describe('加入页的提交结果', () => {
  it('失败统一 toast「加入失败」；成功 reLaunch 回首页并 toast 指定文案', () => {
    expect(TS).toContain("wx.showToast({ title: '加入失败', icon: 'none' })")
    expect(TS).toContain("wx.showToast({ title: '恭喜你成为句拼的一员', icon: 'none', duration: 2500 })")
    expect(TS).toMatch(/wx\.reLaunch\(\{\s*url: HOME_PAGE,\s*success:/)
    expect(TS).toContain('onBusyChange')
    expect(TS).toContain('onFailed')
    expect(TS).toContain('onSaved')
  })

  it('页面布局：两侧 px-lg、顶部 pt-2xl、底部给固定文案留空间；表单事件全部绑定', () => {
    for (const needle of [
      'px-lg pb-[calc(160rpx_+_env(safe-area-inset-bottom))]',
      'pt-2xl',
      'register-mode="{{true}}"',
      'submit-label="确认加入"',
      'bind:busychange="onBusyChange"',
      'bind:saved="onSaved"',
      'bind:failed="onFailed"',
    ]) {
      expect(WXML).toContain(needle)
    }
  })
})
