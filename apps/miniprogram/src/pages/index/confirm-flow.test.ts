import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const PAGE = readFileSync(DIR + 'index.ts', 'utf-8')
const PAGE_WXML = readFileSync(DIR + 'index.wxml', 'utf-8') as string
const PAGE_JSON = readFileSync(DIR + 'index.json', 'utf-8')
const FLOW_TS = readFileSync(DIR + '../../components/flow-modal/flow-modal.ts', 'utf-8')
const FLOW_WXML = readFileSync(DIR + '../../components/flow-modal/flow-modal.wxml', 'utf-8')
const FLOW_STEPS = readFileSync(DIR + '../../components/flow-modal/flow-modal-steps.ts', 'utf-8')
const CONTROLLER = readFileSync(DIR + 'player-controller.ts', 'utf-8')

const flow = PAGE.slice(PAGE.indexOf('  showConfirmFlow(res: ClaimCookiesResponse)'), PAGE.indexOf('  onFlowDone('))

describe('确认结果的全屏串行弹窗', () => {
  it('⭐ 页面注册并使用 flow-modal；组件常驻，不能 wx:if', () => {
    expect(PAGE_JSON).toContain('"flow-modal"')
    expect(PAGE_WXML).toContain('<flow-modal')
    expect(PAGE_WXML).toContain('bind:done="onFlowDone"')
    expect(PAGE_WXML).toContain('bind:interrupt="onFlowInterrupt"')
    expect(FLOW_WXML).not.toContain('wx:if="{{show}}"')
    expect(FLOW_WXML).toContain("show ? 'opacity-100 translate-y-0'")
    expect(FLOW_WXML).toContain("opacity-0 translate-y-full")
  })

  it('⭐ 有饼干才进全屏流程；未破前高直接 resolve', () => {
    expect(PAGE_WXML).toContain('<flame-ignite')
    expect(PAGE_WXML).toContain('<cookie-burst')
    expect(flow).toContain("key: 'cookie'")
    expect(flow).toContain('if (!gotCookie) return Promise.resolve()')
    expect(flow).toContain('if (streakChanged && streak)')
    expect(flow).toContain('flowSteps')
    expect(flow).toContain('res.streak as ClaimCookiesResponse')
  })

  it('⭐ 未破前高回 browsing 后只弹 toast', () => {
    expect(PAGE).toContain("this.toastThen('', '未破前高，继续加油！'")
  })

  it('⭐ 组件支持 1-N 步，最后一步才 done；带默认 slot', () => {
    expect(FLOW_TS).toContain("this.triggerEvent('done')")
    expect(FLOW_TS).toContain('index + 1 >= steps.length')
    expect(FLOW_STEPS).toContain('DEFAULT_CONFIRM_TEXT')
    expect(FLOW_STEPS).toContain("'我知道了'")
    expect(FLOW_WXML).toContain('{{current.confirmText}}')
    expect(FLOW_WXML).toContain('<slot />')
    expect(FLOW_WXML).toContain('local:checked-outline')
    expect(FLOW_TS).toContain('getMenuButtonBoundingClientRect')
    expect(FLOW_WXML).toContain('top:{{headerTop > 0 ? headerTop : 80}}px')
    expect(FLOW_WXML).toContain('{{index + 1}} / {{total}}')
    expect(FLOW_WXML).toContain('w-[640rpx]')
    expect(FLOW_WXML).toContain('w-[320rpx]')
    expect(FLOW_WXML).toContain('mt-[128rpx]')
    expect(FLOW_WXML).toContain('mt-[32rpx]')
    expect(FLOW_WXML).toContain('var(--dock-h,104rpx)')
  })

  it('⭐ 每一步可配音效；内容区有 flow-pop 进场动画', () => {
    expect(FLOW_STEPS).toContain('sound?: string')
    expect(FLOW_STEPS).toContain('sounds?: FlowSoundCue[]')
    expect(FLOW_TS).toContain('playSound')
    expect(FLOW_TS).toContain('showStep')
    expect(FLOW_STEPS).toContain('DEFAULT_ANIMATION')
    expect(FLOW_STEPS).toContain("'animate-flow-pop'")
    expect(FLOW_WXML).toContain('current.animation')
    expect(FLOW_WXML).toContain('opacity-0 scale-50')
    /** 音效卡在动画的两个节点上：0ms 小火焰、240ms 大火焰爆开；饼干是 220ms */
    expect(PAGE).toContain("src: '/assets/beep.wav'")
    expect(PAGE).toContain("src: '/assets/whoosh.wav'")
    expect(PAGE).toContain("src: '/assets/ding.wav'")
    expect(PAGE).toContain('at: 240')
    expect(PAGE).toContain('at: 220')
  })

  it('⭐ 每一步可带 theme；页面用主题色让 s1→s2 真的有过渡', () => {
    expect(PAGE).toContain("theme: { bg: 'var(--colors-primary)', fg: 'var(--colors-primary-on)' }")
    expect(PAGE).toContain("key: 'streak'")
    expect(PAGE).toContain("key: 'cookie'")
    expect(FLOW_WXML).toContain('background-color:{{current.theme.bg}}')
    expect(FLOW_WXML).toContain('color:{{current.theme.fg}}')
  })

  it('⭐⭐ 连战那步走 picture 插槽：火焰在页面里，按 flowKey 切换', () => {
    expect(PAGE_WXML).toContain('slot="picture"')
    expect(PAGE_WXML).toContain('bind:change="onFlowChange"')
    expect(PAGE).toContain('flowKey')
    expect(PAGE).toContain('onFlowChange')
    /** 插槽那步不再传 picture —— 传了就永远画 data 图，插槽废掉 */
    expect(flow).not.toContain("picture: { src: '/assets/fire.svg' }")
    /** 图区动画由插槽里的组件负责：外层必须关掉，按钮等组件入场播完 */
    expect(flow).toContain("animation: 'none'")
    expect(flow).toContain('animationMs: 1000')
    expect(flow).toContain('animationMs: 780')
  })

  it('⭐ 中断也要收口：直接落账 + resolve', () => {
    expect(FLOW_TS).toContain("triggerEvent('interrupt')")
    expect(PAGE).toContain('onFlowInterrupt')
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
