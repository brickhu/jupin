import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const PAGE = readFileSync(DIR + 'index.ts', 'utf-8')
const PAGE_WXML = readFileSync(DIR + 'index.wxml', 'utf-8') as string
const PAGE_JSON = readFileSync(DIR + 'index.json', 'utf-8')
const FLOW_TS = readFileSync(DIR + '../../components/flow-modal/flow-modal.ts', 'utf-8')
const FLOW_WXML = readFileSync(DIR + '../../components/flow-modal/flow-modal.wxml', 'utf-8')
const CONTROLLER = readFileSync(DIR + 'player-controller.ts', 'utf-8')

const flow = PAGE.slice(PAGE.indexOf('  showConfirmFlow(res: ClaimCookiesResponse)'), PAGE.indexOf('  onFlowDone('))

describe('确认结果的全屏串行弹窗', () => {
  it('⭐ 页面注册并使用 flow-modal', () => {
    expect(PAGE_JSON).toContain('"flow-modal"')
    expect(PAGE_WXML).toContain('<flow-modal')
    expect(PAGE_WXML).toContain('bind:done="onFlowDone"')
    expect(PAGE_WXML).toContain('bind:interrupt="onFlowInterrupt"')
  })

  it('⭐ 连战有变化才加 fire 步骤；饼干步骤始终有', () => {
    expect(flow).toContain("'local:fire'")
    expect(flow).toContain("'local:cookie'")
    expect(flow).toContain('if (streakChanged)')
    expect(flow).toContain('flowSteps')
  })

  it('⭐ 组件支持 1-N 步，最后一步才 done；带默认 slot', () => {
    expect(FLOW_TS).toContain("this.triggerEvent('done')")
    expect(FLOW_TS).toContain('next >= steps.length')
    expect(FLOW_WXML).toContain('{{current.button || \'我知道了\'}}')
    expect(FLOW_WXML).toContain('<slot />')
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
