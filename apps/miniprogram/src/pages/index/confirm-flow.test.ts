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
    /** 页面上的 flow-modal 必须常驻：canvas 的 wx:if 是内部摘画布，不是整层 */
    expect(PAGE_WXML).not.toMatch(/<flow-modal[^>]*wx:if/)
    expect(FLOW_WXML).toContain("show ? 'opacity-100 translate-y-0'")
    expect(FLOW_WXML).toContain("opacity-0 translate-y-full")
  })

  it('⭐ 饼干 / 连战两种奖励独立：饼干看 claimed，连战看今日首次', () => {
    expect(flow).toContain("scene: 'flame'")
    /** 饼干步骤是共享 helper（语音 / 生词复习同一份），在 flow-modal-steps.ts 里 */
    expect(flow).toContain('cookieFlowStep(res.claimed)')
    expect(FLOW_STEPS).toContain("scene: 'cookie'")
    expect(FLOW_STEPS).toContain("key: 'cookie'")
    expect(flow).toContain('const firstToday = !!streak && !this.data.streakDone')
    expect(flow).toContain('if (gotCookie) {')
    expect(flow).toContain('if (firstToday && streak) {')
    expect(flow).toContain('s.flowHadSteps = steps.length > 0')
    expect(flow).toContain('if (steps.length === 0) return Promise.resolve()')
    expect(flow).toContain('flowSteps')
    expect(flow).toContain('res.streak as ClaimCookiesResponse')
    /** 两步同时出现时：饼干在前、连战在后 */
    expect(flow.indexOf('cookieFlowStep(res.claimed)')).toBeLessThan(
      flow.indexOf("key: 'streak'"),
    )
  })

  it('⭐ 确认结果带服务端 rank / participantCount：排名步骤在饼干后、连战前，没饼干也出', () => {
    /** 两个数只来自确认响应里的服务端口径（getRank），端侧不自己算 */
    expect(flow).toContain('trophyFlowStep(res.rank, res.participantCount)')
    expect(flow).toContain('if (rankStep) steps.push(rankStep)')
    const cookie = flow.indexOf('cookieFlowStep(res.claimed)')
    const rank = flow.indexOf('trophyFlowStep(res.rank, res.participantCount)')
    const streak = flow.indexOf("key: 'streak'")
    expect(cookie).toBeGreaterThan(-1)
    expect(rank).toBeGreaterThan(cookie)
    expect(streak).toBeGreaterThan(rank)
    /** 没发饼干时也进入排名分支（排名不在 gotCookie 的 if 里） */
    expect(flow.slice(flow.indexOf('if (gotCookie) {')).indexOf('trophyFlowStep')).toBeGreaterThan(
      flow.slice(flow.indexOf('if (gotCookie) {')).indexOf('}'),
    )
  })

  it('⭐ 没弹任何步骤时才提示未破前高', () => {
    expect(PAGE).toContain('if (!gotCookie && !s.flowHadSteps)')
    expect(PAGE).toContain("this.toastThen('', '未破前高，继续加油！'")
  })

  it('⭐ 组件支持 1-N 步，最后一步才 done；无插槽（图区只有 canvas）', () => {
    expect(FLOW_TS).toContain("this.triggerEvent('done')")
    expect(FLOW_TS).toContain('index + 1 >= steps.length')
    expect(FLOW_STEPS).toContain('DEFAULT_CONFIRM_TEXT')
    expect(FLOW_STEPS).toContain("'我知道了'")
    expect(FLOW_WXML).toContain('{{current.confirmText}}')
    expect(FLOW_WXML).not.toContain('<slot')
    expect(FLOW_WXML).toContain('local:checked-outline')
    expect(FLOW_TS).toContain('getMenuButtonBoundingClientRect')
    expect(FLOW_WXML).toContain('top:{{headerTop > 0 ? headerTop : 80}}px')
    expect(FLOW_WXML).toContain('{{index + 1}} / {{total}}')
    expect(FLOW_WXML).toContain('w-[640rpx]')
    /**
     * ⭐ 图区在上半屏、底边贴中线；标题从 50vh 开始。
     *    canvas 是原生层：图区 z-[1]，标题 z-10、页眉 z-[320]、按钮 z-[310]。
     */
    expect(FLOW_WXML).toContain('bottom-[50vh]')
    expect(FLOW_WXML).toContain('w-[100vw]')
    expect(FLOW_WXML).toContain('max-w-[50vh]')
    expect(FLOW_WXML).toContain('top-[50vh]')
    expect(FLOW_WXML).toContain('mt-[64rpx]')
    expect(FLOW_WXML).toContain('z-10')
    expect(FLOW_WXML).toContain('z-[320]')
    expect(FLOW_WXML).toContain('z-[310]')
    expect(FLOW_WXML).toContain('mt-[32rpx]')
    expect(FLOW_WXML).toContain('var(--dock-h,104rpx)')
  })

  it('⭐ 图区只有 canvas 场景；音效/时长都在场景里，步骤不再写', () => {
    expect(FLOW_STEPS).toContain('scene: string')
    expect(FLOW_STEPS).not.toContain('FlowSoundCue')
    expect(FLOW_STEPS).not.toContain('picture')
    expect(FLOW_WXML).toContain('<canvas-stage')
    expect(FLOW_WXML).not.toContain('current.animation')
    expect(FLOW_TS).not.toContain('playSound')
    expect(flow).not.toContain('sounds:')
    expect(flow).not.toContain('animationMs:')
  })

  it('⭐ 每一步可带 theme；页面用主题色让 s1→s2 真的有过渡', () => {
    expect(PAGE).toContain("theme: { bg: '#4177C9', fg: '#ffffff' }")
    expect(FLOW_STEPS).toContain("theme: { bg: '#FFF189', fg: '#000000' }")
    expect(FLOW_STEPS).toContain("'饼干+' +")
    expect(PAGE).toContain("key: 'streak'")
    expect(FLOW_STEPS).toContain("key: 'cookie'")
    expect(FLOW_WXML).toContain('background-color:{{current.theme.bg}}')
    expect(FLOW_WXML).toContain('color:{{current.theme.fg}}')
  })

  it('⭐⭐ 页面只传 steps：每个图区就是一个 scene 名字', () => {
    expect(flow).toContain("scene: 'flame'")
    expect(FLOW_STEPS).toContain("scene: 'cookie'")
    expect(flow).not.toContain('flowKey')
    expect(flow).not.toContain('picture')
    expect(PAGE).not.toContain('onFlowChange')
    expect(PAGE_WXML).not.toContain('slot="picture"')
    expect(FLOW_WXML).toContain('scene="{{current.scene}}"')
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
