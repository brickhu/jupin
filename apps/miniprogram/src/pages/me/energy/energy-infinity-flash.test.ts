import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * ⭐ 无限能量到账 flash 接到能量页的守门：
 *   · 页面真的注册了分包组件 + placeholder + preloadRule（否则真机首帧拿不到实例）；
 *   · 到账后（waitPassArrival 返回新截止时间）才 show「无限能量激活」；
 *   · 视图来自共享的 infiniteEnergyFlashStep（文案 / 配色 / scene 只有一份）；
 *   · 单屏的 clicked → hide → done；onHide / onUnload 也要收口。
 */
const DIR = fileURLToPath(new URL('./', import.meta.url))
const TS = readFileSync(DIR + 'energy.ts', 'utf-8')
const WXML = readFileSync(DIR + 'energy.wxml', 'utf-8')
const JSON_ = JSON.parse(readFileSync(DIR + 'energy.json', 'utf-8')) as {
  usingComponents?: Record<string, string>
  componentPlaceholder?: Record<string, string>
}

describe('能量页 · 无限能量激活 flash', () => {
  it('注册 flashies-three + placeholder；app.json 进 energy 就预下载分包', () => {
    expect(JSON_.usingComponents?.['flashies-three']).toBe('/subpackages/flashies/components/flashies-three/index')
    expect(JSON_.componentPlaceholder?.['flashies-three']).toBe('view')
    const app = JSON.parse(readFileSync(DIR + '../../../app.json', 'utf-8')) as {
      preloadRule?: Record<string, { packages?: string[] }>
    }
    expect(app.preloadRule?.['pages/me/energy/energy']?.packages).toContain('subpackages/flashies')
  })

  it('WXML 常驻挂载 #flashies-flow，clicked / failed / done / interrupt 四个事件都接住', () => {
    const at = WXML.indexOf('<flashies-three id="flashies-flow"')
    expect(at).toBeGreaterThan(-1)
    const tag = WXML.slice(at, WXML.indexOf('/>', at) + 2)
    for (const h of ['bind:clicked="onFlashiesClicked"', 'bind:failed="onFlashiesFailed"', 'bind:done="onFlashiesDone"', 'bind:interrupt="onFlashiesInterrupt"']) {
      expect(tag).toContain(h)
    }
  })

  it('到账后 show：waitPassArrival 返回新截止时间；视图来自 infiniteEnergyFlashStep', () => {
    expect(TS).toContain('this.showInfiniteFlash(passUntil)')
    expect(TS).toContain('infiniteEnergyFlashStep(until)')
    expect(TS).toContain("scene: step.scene")
    expect(TS).toContain('cursor: COPY.messages.common.step1')
    expect(TS).toContain('waitForFlashies(this, { alive: () => this.flashiesOpen })')
    // 文案 / 配色来自同一份 flashies-steps：标题「无限能量激活」、bg #502C8E
    const steps = readFileSync(new URL('../../../lib/flashies-steps.ts', import.meta.url), 'utf-8')
    expect(steps).toContain('title: COPY.messages.lib.flashiesSteps.infiniteEnergyFlashStepTitle')
    expect(steps).toContain("INFINITE_ENERGY_BG = '#502C8E'")
    // 到账前不能提前 show（避免余额还是旧值时闪屏）
    const arr = TS.indexOf('passUntil = await waitPassArrival')
    const show = TS.indexOf('this.showInfiniteFlash(passUntil)')
    expect(arr).toBeGreaterThan(-1)
    expect(show).toBeGreaterThan(arr)
  })

  it('单屏 clicked 只认 infinity 并 hide；onHide / onUnload 都收口', () => {
    expect(TS).toContain("if (key && key !== 'infinity') return")
    expect(TS).toContain('flow.hide()')
    expect(TS).toContain('onHide() {')
    expect(TS).toContain('if (this.flashiesOpen) this.onFlashiesInterrupt()')
    expect(TS).toContain('this.flashiesOpen = false')
  })

  it('无限能量生效期内：余额大字 100%（不是 ♾️）、右侧圆环满 + ∞ 图标；补给区块整块隐藏', () => {
    expect(TS).toContain("const balanceText = display.infinite ? '100%' : display.text")
    expect(TS).toContain('energyText: animate ? this.data.energyText : balanceText')
    // 右侧圆环：生效期画满（ringDataUri(100)）+ 圆心无限图标（原有）
    expect(TS).toContain('ringDataUri(display.infinite ? 100 : energy.energy')
    expect(WXML).toContain('name="{{infinite ? \'mdi:infinity\' : \'mdi:lightning-bolt\'}}"')
    // 补给区块（看广告 + 吃饼干）整块 wx:if="{{!infinite}}"
    const at = WXML.indexOf('── ② 补给')
    const tagStart = WXML.indexOf('<view class="card', at)
    const tagEnd = WXML.indexOf('>', tagStart)
    expect(WXML.slice(tagStart, tagEnd)).toContain('wx:if="{{!infinite}}"')
    const block = WXML.slice(tagStart, WXML.indexOf('── ③', tagStart))
    expect(block).not.toContain('生效中')
    expect(block).not.toContain('无限能量生效中')
  })

  it('生效期余额下方显示「♾️无限能量将于N天N小时后失效」（相对当前时刻），下方文案更新', () => {
    expect(TS).toContain("energyRemainText: display.infinite ? energyPassRemainingText(energy.energyInfiniteUntil) : ''")
    expect(WXML).toContain('wx:if="{{infinite}}">{{energyRemainText}}</text>')
    // 购买区的「当前生效中 · 截止…」仍用 energyEndText（绝对日期）
    expect(WXML).toContain('{{copy.activePrefix}} {{energyEndText}}')
    expect(WXML).toContain('{{copy.infiniteEnergyNoDeduct}}')
    expect(WXML).not.toContain('截止前提交口语测评不消耗能量')
  })
})
