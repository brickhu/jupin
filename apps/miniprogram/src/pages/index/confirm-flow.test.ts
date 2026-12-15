import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const PAGE = readFileSync(DIR + 'index.ts', 'utf-8')
const PAGE_WXML = readFileSync(DIR + 'index.wxml', 'utf-8') as string
const PAGE_JSON = readFileSync(DIR + 'index.json', 'utf-8')
const FLOW_TS = readFileSync(DIR + '../../components/flashies/flashies.ts', 'utf-8')
const FLOW_WXML = readFileSync(DIR + '../../components/flashies/flashies.wxml', 'utf-8')
const FLOW_STEPS = readFileSync(DIR + '../../components/flashies/flashies-steps.ts', 'utf-8')
const CONTROLLER = readFileSync(DIR + 'player-controller.ts', 'utf-8')

const flow = PAGE.slice(PAGE.indexOf('  showConfirmFlow(res: ClaimCookiesResponse)'), PAGE.indexOf('  onFlashiesDone('))

describe('确认结果的全屏 XR 串行闪屏', () => {
  it('⭐ 页面注册并使用 flashies；隐藏时必须 wx:if 卸载，避免全屏层拦截点击', () => {
    expect(PAGE_JSON).toContain('"flashies"')
    expect(PAGE_WXML).toContain('<flashies')
    expect(PAGE_WXML).toContain('bind:done="onFlashiesDone"')
    expect(PAGE_WXML).toContain('bind:interrupt="onFlashiesInterrupt"')
    expect(PAGE_WXML).toMatch(/<flashies[^>]*wx:if="\{\{flashiesShow\}\}"/)
  })

  it('⭐ 饼干 / 连战两种奖励独立：饼干看 claimed，连战看今日首次', () => {
    expect(flow).toContain("scene: 'flame'")
    expect(flow).toContain('cookieFlowStep(res.claimed)')
    expect(FLOW_STEPS).toContain("scene: 'cookie'")
    expect(FLOW_STEPS).toContain("key: 'cookie'")
    expect(flow).toContain('const firstToday = !!streak && !this.data.streakDone')
    expect(flow).toContain('if (gotCookie) {')
    expect(flow).toContain('if (firstToday && streak) {')
    expect(flow).toContain('s.flowHadSteps = steps.length > 0')
    expect(flow).toContain('if (steps.length === 0) return Promise.resolve()')
    expect(flow).toContain('flashiesSteps')
    expect(flow).toContain('res.streak as ClaimCookiesResponse')
    expect(flow.indexOf('cookieFlowStep(res.claimed)')).toBeLessThan(flow.indexOf("key: 'streak'"))
  })

  it('⭐ 排名在饼干后、连战前，没饼干也出', () => {
    expect(flow).toContain('rankFlowStep(res.rank, res.participantCount)')
    expect(flow).toContain('if (rankStep) steps.push(rankStep)')
    const cookie = flow.indexOf('cookieFlowStep(res.claimed)')
    const rank = flow.indexOf('rankFlowStep(res.rank, res.participantCount)')
    const streak = flow.indexOf("key: 'streak'")
    expect(rank).toBeGreaterThan(cookie)
    expect(streak).toBeGreaterThan(rank)
    expect(flow.slice(flow.indexOf('if (gotCookie) {')).indexOf('rankFlowStep')).toBeGreaterThan(
      flow.slice(flow.indexOf('if (gotCookie) {')).indexOf('}'),
    )
  })

  it('⭐ 没弹任何步骤时才提示未破前高', () => {
    expect(PAGE).toContain('if (!gotCookie && !s.flowHadSteps)')
    expect(PAGE).toContain("this.toastThen('', '未破前高，继续加油！'")
  })

  it('⭐ flashies 支持 1-N 步，最后一步才 done，全 XR 不叠 HTML', () => {
    expect(FLOW_TS).toContain("this.triggerEvent('done')")
    expect(FLOW_TS).toContain('index + 1 >= steps.length')
    expect(FLOW_STEPS).toContain('DEFAULT_CONFIRM_TEXT')
    expect(FLOW_STEPS).toContain("'我知道了'")
    expect(FLOW_WXML).toContain('{{confirmText}}')
    expect(FLOW_WXML).not.toContain('<slot')
    expect(FLOW_WXML).toContain('xr-scene')
    expect(FLOW_WXML).not.toContain('<view')
    expect(FLOW_WXML).toContain('flashies-step')
    expect(FLOW_WXML).toContain('stepLabel')
    expect(FLOW_WXML).toContain('{{stepLabel}}')
  })

  it('⭐ 旧 Three / Canvas 场景机制从业务页移除，步骤仍是同一份主题/场景', () => {
    expect(FLOW_STEPS).toContain('scene: string')
    expect(FLOW_STEPS).not.toContain('FlowSoundCue')
    expect(flow).not.toContain('sounds:')
    expect(flow).not.toContain('animationMs:')
    expect(PAGE).not.toContain('scene3d-stage')
    expect(FLOW_STEPS).toContain("theme: { bg: COOKIE_BG, fg: COOKIE_FG }")
    expect(FLOW_STEPS).toContain("'饼干+' +")
    expect(flow).toContain("theme: { bg: '#4177C9', fg: '#ffffff' }")
    expect(FLOW_STEPS).toContain("key: 'cookie'")
    expect(PAGE).toContain("key: 'streak'")
    expect(flow).not.toContain('flowKey')
    expect(flow).not.toContain('picture')
    expect(PAGE).not.toContain('onFlowChange')
    expect(PAGE_WXML).not.toContain('slot="picture"')
  })

  it('⭐ 中断也要收口：直接落账 + resolve', () => {
    expect(FLOW_TS).toContain("triggerEvent('interrupt')")
    expect(PAGE).toContain('onFlashiesInterrupt')
    expect(PAGE).toContain('finishConfirmFlow(true)')
    expect(PAGE).toContain('pendingConfirm')
    expect(PAGE).toContain('confirmApplied')
  })

  it('⭐ 控制器先等全屏流程，再切 browsing / 落数据', () => {
    const show = CONTROLLER.indexOf('await host.showConfirmFlow')
    const browse = CONTROLLER.indexOf("playerState: 'browsing'", show)
    const apply = CONTROLLER.indexOf('host.applyConfirmResult', browse)
    expect(show).toBeGreaterThan(-1)
    expect(browse).toBeGreaterThan(show)
    expect(apply).toBeGreaterThan(browse)
    expect(CONTROLLER).not.toContain('host.openBestPage?.(articleId, cookieToast)')
  })
})
