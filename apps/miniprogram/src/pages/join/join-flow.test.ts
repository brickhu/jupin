import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const TS = readFileSync(DIR + 'join.ts', 'utf8')
const WXML = readFileSync(DIR + 'join.wxml', 'utf8')

describe('加入页的提交结果', () => {
  it('失败统一 toast「加入失败」；成功优先返回原首页，不能无条件 reLaunch 抹掉首页现场', () => {
    expect(TS).toContain("wx.showToast({ title: COPY.messages.pages.join.onFailedTitle, icon: 'none' })")
    expect(TS).toContain("wx.showToast({ title: COPY.messages.pages.join.failTitle, icon: 'none' })")
    expect(TS).toContain(
      "wx.showToast({ title: COPY.messages.pages.join.successTitle, icon: 'none', duration: 2500 })",
    )
    expect(TS).toContain("joinSuccessReturnMode(getCurrentPages()) === 'back'")
    expect(TS).toMatch(/wx\.navigateBack\(\{\s*delta: 1,\s*success: announce,\s*fail: backHome,/)
    expect(TS).not.toMatch(/onSaved\(\) \{\s*wx\.reLaunch\(/)
    expect(TS).toMatch(/wx\.reLaunch\(\{\s*url: HOME_PAGE,/)
    expect(TS).toContain('onBusyChange')
    expect(TS).toContain('onFailed')
    expect(TS).toContain('onSaved')
  })

  it('页面布局：两侧 px-6、顶部 pt-10、底部给固定文案留空间；表单事件全部绑定', () => {
    for (const needle of [
      'px-6 pb-[calc(160rpx_+_env(safe-area-inset-bottom))]',
      'pt-10',
      'register-mode="{{true}}"',
      'submit-label="{{copy.confirmJoin}}"',
      'bind:busychange="onBusyChange"',
      'bind:saved="onSaved"',
      'bind:failed="onFailed"',
    ]) {
      expect(WXML).toContain(needle)
    }
  })
})
