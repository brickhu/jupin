import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const PAGE = readFileSync(fileURLToPath(new URL('./index.ts', import.meta.url)), 'utf-8')

/**
 * ⭐ 打卡提醒订阅授权入口：每天第一次点成绩确认面板的「确认 / 更新战绩」按钮
 *    （`statechange` kind='confirm'）→ 先请求 `wx.requestSubscribeMessage`，结束后照常确认。
 */
describe('首页 · 成绩确认按钮上的订阅授权', () => {
  it('confirm 分支先调 requestCheckinSubscribe，再 confirmCheck（不在别的入口问）', () => {
    const confirmBlock = PAGE.slice(
      PAGE.indexOf("if (d.kind === 'confirm')"),
      PAGE.indexOf("if (d.kind === 'board')"),
    )
    expect(confirmBlock).toContain('this.cancelWordSpeak()')
    expect(confirmBlock).toContain('const subscription = requestCheckinSubscribe()')
    expect(confirmBlock).toContain('void subscription.then(() => {')
    expect(confirmBlock).toContain('this.data.scratch.controller?.confirmCheck()')
    expect(confirmBlock.indexOf('requestCheckinSubscribe')).toBeLessThan(
      confirmBlock.indexOf('this.cancelWordSpeak()'),
    )
    expect(confirmBlock.indexOf('requestCheckinSubscribe')).toBeLessThan(
      confirmBlock.indexOf('confirmCheck()'),
    )
    expect(PAGE).toContain("import { requestCheckinSubscribe } from '../../lib/checkin-subscribe'")
    expect(PAGE.match(/requestCheckinSubscribe\(\)/g)?.length).toBe(1)
  })
})
