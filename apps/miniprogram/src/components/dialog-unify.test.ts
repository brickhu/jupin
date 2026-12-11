import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const DIR = new URL('./', import.meta.url)
const read = (p: string) => readFileSync(new URL(p, DIR), 'utf-8')
/** ⚠️ 组件改成纯原子类后可能没有 wxss（如 recorder）；按空文件处理，避免读文件直接 ENOENT */
const readIfExists = (p: string) => (existsSync(new URL(p, DIR)) ? read(p) : '')

/**
 * ⭐⭐ 守的是**录音流程的浮层不各写一份外框**（plan B92，用户 2026-10-16：
 *    「新封装了 ui-dialog 组件，你把录音的几个弹窗都统一用 ui-dialog 来封装」）。
 *
 * ⚠️⚠️ 为什么值得机器盯着：这四段（遮罩 + 居中 + 出入场动画 + 卡片外框）**各写了一份**，
 *    而它们的写法几乎一模一样 —— 修一处（比如动画时长、遮罩浓度、点遮罩是否关闭）
 *    忘三处，屏幕上就是"四个弹窗手感不一样"，而且**不报错**。
 *
 * ⚠️ 判据是"**外框不在自己家里**"：各自的 wxss 里不许再有 .xx-layer / .xx-mask / .xx-card，
 *    wxml 里必须出现 `<ui-dialog`。
 */
const PANELS = [
  { name: '出分面板', dir: 'score-panel', prefix: 'sp' },
  { name: '录音面板', dir: 'recorder', prefix: 'rc' },
] as const

describe('录音流程的浮层统一走 ui-dialog', () => {
  for (const p of PANELS) {
    it(`⭐⭐ ${p.name}：外框交给 ui-dialog，自己不再写 layer/mask/card`, () => {
      const wxml = read(p.dir + '/' + p.dir + '.wxml')
      const wxss = readIfExists(p.dir + '/' + p.dir + '.wxss')
      /**
       * ⚠️ 录音面板 2026-11-30 起和用户面板共用 `bottom-sheet`；其余浮层仍是 ui-dialog。
       *    共同点不变：**外框只能来自共享组件**，不许自己写 layer/mask/card。
       */
      expect(
        wxml.includes('<ui-dialog') || wxml.includes('<bottom-sheet'),
        '没有用共享的弹窗容器（ui-dialog / bottom-sheet）包外框',
      ).toBe(true)
      for (const cls of ['layer', 'mask', 'card']) {
        expect(wxss.includes('.' + p.prefix + '-' + cls), `又自己写了一份 .${p.prefix}-${cls}`).toBe(false)
      }
      /** ⚠️ 也不许自己写遮罩与出入场（那是 ui-dialog 的活） */
      expect(wxss.includes('rgba(0, 0, 0, 0.45)'), '自己又画了一遍遮罩').toBe(false)
      expect(wxss.includes('transition: opacity'), '自己又写了一遍出入场过渡').toBe(false)
    })
  }

  /**
   * ⭐ **简单提示走微信原生弹窗**（用户 2026-12-04 定）。
   *
   * ⚠️ 口径变了，别照旧：**告知类**提示（"录音不在了""提交失败"这种，用户只需回一句"知道了"）
   *    用 `wx.showModal` —— 它自带遮罩、层级、无障碍和系统的"知道了"，
   *    而且在任何页面栈位置都不会被自绘层盖住。
   *    `ui-dialog` 只留给**真的要长得不一样**的面板（出分卡、录音面板这类）。
   * ⚠️ 但那条底线不变：**谁都不许自己再写一份外框**（.pf-layer / .pf-mask / .pf-card）。
   */
  it('⭐⭐ 流程的「本地提示」用微信原生弹窗，且不自己画外框', () => {
    const wxml = read('participate-flow/participate-flow.wxml')
    const wxss = read('participate-flow/participate-flow.wxss')
    const ts = read('participate-flow/participate-flow.ts')
    /** 提示用原生弹窗 */
    expect(/showNotice\([\s\S]{0,200}wx\.showModal/.test(ts), '本地提示没走 wx.showModal').toBe(true)
    /** 也不许为了一个"知道了"再包一层 ui-dialog */
    expect(wxml.includes('<ui-dialog'), '提示又包回自绘弹窗了').toBe(false)
    for (const cls of ['pf-layer', 'pf-mask', 'pf-card']) {
      expect(wxss.includes('.' + cls), '又自己写了一份 .' + cls).toBe(false)
    }
  })
})
