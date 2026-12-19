import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const TS = read(DIR + 'ui-kit.ts')
const FLASHIES = read(DIR + '../../subpackages/flashies/components/flashies-three/index.ts')

/**
 * ⚠️ 回归：`wx.pageScrollTo({ scrollTop: 0 })` 曾放在 flashies-three 的通用 show() 里，
 *    只为解决「ui-kit 打开按钮在页面底部 → 全屏 canvas 打开后整屏空白」。
 *    但真实业务页（首页 / 生词复习）会因此被滚回顶部（用户反馈的"回首页"）。
 * ⇒ scroll 归零只属于 ui-kit 演示页：放在 onOpenFlashies，show 之前；
 *    组件通用 show() 里不许再出现 pageScrollTo。
 */
describe('ui-kit 底部打开 flashies 的 scroll 归零（不放进组件通用 show）', () => {
  it('⭐ scroll 归零只在 ui-kit.onOpenFlashies（show 之前），flashies-three 通用 show 不滚动页面', () => {
    expect(FLASHIES).not.toContain('wx.pageScrollTo(')
    expect(TS).toContain('wx.pageScrollTo')
    const open = TS.slice(TS.indexOf('onOpenFlashies()'), TS.indexOf('onFlashiesClicked('))
    expect(open).toContain('wx.pageScrollTo')
    expect(open.indexOf('wx.pageScrollTo')).toBeLessThan(open.indexOf('flow.show('))
  })

  it('⭐ ui-kit 演示仍用命令式三屏（show → clicked 里 translate / hide → done），不传 show/steps', () => {
    expect(TS).toContain("selectComponent('#flashies-demo')")
    expect(TS).toContain("waitForFlashies(this, { selector: '#flashies-demo' })")
    expect(TS).toContain('flow.show(')
    expect(TS).toContain('flow.translate(next)')
    expect(TS).toContain('flow.hide()')
    const wxml = read(DIR + 'ui-kit.wxml')
    expect(wxml).toContain('<flashies-three id="flashies-demo"')
    expect(wxml).not.toMatch(/<flashies-three[^>]*\bsteps=/)
    expect(wxml).not.toMatch(/<flashies-three[^>]*\bshow=/)
    /** 分包异步化：组件在 subpackages/flashies，页面 JSON 配占位 view */
    const json = read(DIR + 'ui-kit.json')
    expect(json).toContain('"/subpackages/flashies/components/flashies-three/index"')
    expect(json).toMatch(/"flashies-three"\s*:\s*"view"/)
  })

  it('⭐ flashies failed：render 只记日志；致命失败复位演示状态 + 用户可见 toast（不静默）', () => {
    const failed = TS.slice(TS.indexOf('onFlashiesFailed('), TS.indexOf('onFlashiesDone('))
    expect(failed).toContain("if (d.stage === 'render') return")
    expect(failed).toContain("wx.showToast({ title: '闪屏加载失败', icon: 'none' })")
    expect(failed).toContain('this.flashiesViews = []')
    expect(failed).toContain('this.flashiesIndex = 0')
  })

  it('half-screen-dialog 的新窗口模式、抓手与 titlebar 插槽都从 ui-kit 暴露', () => {
    const wxml = read(DIR + 'ui-kit.wxml')
    const json = JSON.parse(read(DIR + 'ui-kit.json')) as { usingComponents: Record<string, string> }
    expect(json.usingComponents['half-screen-dialog']).toBe('/components/half-screen-dialog/half-screen-dialog')
    for (const mode of ['fit-content', 'fixed', 'grabber-fit', 'grabber-large', 'grabber-step', 'titlebar']) {
      expect(wxml).toContain(`data-mode="${mode}"`)
    }
    expect(wxml).toContain('mode="{{halfMode}}" height="{{halfHeight}}"')
    expect(wxml).toContain('grabber="{{halfGrabber}}"')
    expect(wxml).not.toContain('expandable=')
    expect(wxml).not.toContain('expand-height=')
    expect(wxml).toContain('slot="titlebar"')
    expect(wxml).toContain('slot="content"')
    expect(wxml).toContain('slot="footer"')
    expect(wxml).not.toContain('slot="actions"')
    expect(wxml).not.toContain('slot="footer-extra"')
    expect(wxml).not.toContain('data-variant=')
    expect(wxml).toContain('bind:close="onHalfScreenClose"')
    expect(TS).toContain('this.setData({ halfShow: false })')
    const largeCase = TS.slice(TS.indexOf("case 'grabber-large':"), TS.indexOf("case 'grabber-step':"))
    expect(largeCase).toContain('grabber: true')
    expect(largeCase).toContain('customTitlebar: true')
    const stepCase = TS.slice(TS.indexOf("case 'grabber-step':"), TS.indexOf("case 'titlebar':"))
    expect(stepCase).toContain("mode: 'large'")
    expect(stepCase).toContain("height: '44vh'")
    expect(wxml).toContain('{{halfTitlebarText}}')
  })

  it('action-sheet 的三种演示与事件桥都从 ui-kit 暴露', () => {
    const wxml = read(DIR + 'ui-kit.wxml')
    const json = JSON.parse(read(DIR + 'ui-kit.json')) as { usingComponents: Record<string, string> }
    expect(json.usingComponents['action-sheet']).toBe('/components/action-sheet/action-sheet')
    for (const key of ['standard', 'no-title', 'menu-only']) {
      expect(wxml).toContain(`data-case="${key}"`)
    }
    expect(wxml).toContain('<action-sheet show="{{actionShow}}" title="{{actionTitle}}" menus="{{actionMenus}}"')
    expect(wxml).toContain('show-cancel="{{actionShowCancel}}"')
    expect(wxml).toContain('bind:select="onActionSheetSelect"')
    expect(wxml).toContain('bind:close="onActionSheetClose"')
    expect(TS).toContain("this.setData({ actionShow: false })")
    const standardStart = TS.indexOf("case 'standard':")
    const standard = TS.slice(standardStart, TS.indexOf('Page({', standardStart))
    expect(standard).toContain('warn: true')
    expect(standard).toContain('desc:')
    expect(standard).toContain('showCancel: true')
    const noTitle = TS.slice(TS.indexOf("case 'no-title':"), TS.indexOf("case 'menu-only':"))
    expect(noTitle).toContain("title: ''")
    expect(noTitle).toContain('showCancel: true')
    const menuOnly = TS.slice(TS.indexOf("case 'menu-only':"), TS.indexOf("case 'standard':"))
    expect(menuOnly).toContain('disabled: true')
    expect(menuOnly).toContain('showCancel: false')
  })
})
