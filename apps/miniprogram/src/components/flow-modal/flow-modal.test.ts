import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_CONFIRM_TEXT,
  DEFAULT_THEME_BG,
  DEFAULT_THEME_FG,
  THEME_MS,
  MIN_CONFIRM_DELAY_MS,
  cookieFlowStep,
  emptyFlowStepView,
  flowStepWarnings,
  normalizeFlowStep,
  planBgLayers,
  pruneBgLayers,
  rankFlowStep,
  type FlowBgLayer,
} from './flow-modal-steps'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf-8')

const stripHtml = (s: string) => s.replace(/<!--[\s\S]*?-->/g, ' ')
const stripTs = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')

const WXML = stripHtml(read('flow-modal.wxml'))
const TS = stripTs(read('flow-modal.ts'))
const STEPS = stripTs(read('flow-modal-steps.ts'))
const JSON_SRC = JSON.parse(read('flow-modal.json')) as Record<string, unknown>

const layer = (src: string, on: boolean, key = src): FlowBgLayer => ({ key, src, on })

/**
 * ⭐ flow-modal 的守门。
 *
 * ⚠️ 这些错全都**不报错**，只是画错 / 静默失效：
 *    · 主题过渡写成硬切 ⇒ 两步之间"啪"地换色
 *    · 确认按钮不等场景时长 ⇒ 图和按钮同时出现
 *    · 图区不是 canvas 场景 / 场景名拼错 ⇒ 图区空白或按钮立刻出现
 *    · 背景图用 background-image ⇒ 本地 assets 读不到，而且根本不能 transition
 */
describe('flow-modal 的步骤归一化', () => {
  it('⭐ 只给 title + scene：theme / confirm / 时长全有默认值', () => {
    const v = normalizeFlowStep({ title: '连战3天', scene: 'flame' }, 0)
    expect(v.key).toBe('step-1')
    expect(v.theme).toEqual({ bg: DEFAULT_THEME_BG, fg: DEFAULT_THEME_FG, image: '' })
    expect(v.confirmText).toBe(DEFAULT_CONFIRM_TEXT)
    expect(v.scene).toBe('flame')
    /** 时长由场景给，步骤不再写 animationMs */
    expect(v.durationMs).toBe(1060)
  })

  it('⭐ theme 三个别名都认（image / backgroundImage / background-image）', () => {
    const base = { title: 't', scene: 'flame' }
    expect(normalizeFlowStep({ ...base, theme: { image: '/bg.png' } }).theme.image).toBe('/bg.png')
    expect(normalizeFlowStep({ ...base, theme: { backgroundImage: '/bg2.png' } }).theme.image).toBe(
      '/bg2.png',
    )
    expect(
      normalizeFlowStep({ ...base, theme: { 'background-image': '/bg3.png' } }).theme.image,
    ).toBe('/bg3.png')
    expect(normalizeFlowStep({ ...base, theme: { bg: '  #ff00ff  ' } }).theme.bg).toBe('#ff00ff')
  })

  it('场景决定时长：flame 1060 / cookie 780 / 未知 0', () => {
    expect(normalizeFlowStep({ title: 't', scene: 'cookie' }).durationMs).toBe(780)
    expect(normalizeFlowStep({ title: 't', scene: 'nope' }).durationMs).toBe(0)
    expect(normalizeFlowStep({ title: 't' }).scene).toBe('')
  })

  it('emptyFlowStepView 与 normalize 同源（别在两处各写一份默认值）', () => {
    expect(emptyFlowStepView()).toEqual(normalizeFlowStep({}, 0))
  })
})

describe('cookieFlowStep —— 饼干到账的唯一步骤形状', () => {
  it('语音提测与生词复习共用同一套配色 / 场景 / 文案', () => {
    const step = cookieFlowStep(12)
    expect(step.key).toBe('cookie')
    expect(step.title).toBe('饼干+12')
    expect(step.theme).toEqual({ bg: '#59D4B5', fg: '#000000' })
    expect(step.scene).toBe('cookie')
    expect(step.content).toContain('补充能量')
  })
})

describe('rankFlowStep —— 排名提示的文案 / 主题 / 场景', () => {
  it('⭐ 普通过线：标题「位列第 N」；百分比复用 beatenPercentOf 的下取整', () => {
    expect(rankFlowStep(3, 20)).toEqual({
      key: 'rank',
      title: '位列第3',
      content: '厉害，你打败了85%的读友',
      theme: { bg: '#8A38F5', fg: '#FFF3D8' },
      scene: 'trophy',
    })
    /** 2 / 3 ⇒ 33%，与 👍 点评同一个口径（不四舍五入成 34%） */
    expect(rankFlowStep(1, 5)?.content).toBe('厉害，你打败了80%的读友')
    /** 多人下半区：报「打败了几个读友」 */
    expect(rankFlowStep(2, 3)?.content).toBe('不错啊，你打败了1个读友')
    /** 正好卡在中位（2 / 4）算靠前 */
    expect(rankFlowStep(2, 4)?.content).toBe('厉害，你打败了50%的读友')
  })

  it('⭐ 只有自己：你是第一个挑战者', () => {
    const step = rankFlowStep(1, 1)
    expect(step?.title).toBe('位列第1')
    expect(step?.content).toBe('你是第一个挑战者')
  })

  it('多人的最后一名：不写「超越 0%」，只鼓励', () => {
    const step = rankFlowStep(5, 5)
    expect(step?.title).toBe('位列第5')
    expect(step?.content).toBe('这次你垫底啦，建议重读！')
  })

  it('⭐ 名次 / 人数不可信 ⇒ null（不造这一步、不编 0%）', () => {
    for (const [rank, total] of [
      [0, 5],
      [6, 5],
      [1, 0],
      [1.5, 5],
      [null, 5],
      [undefined, undefined],
      ['', 5],
      [NaN, 5],
    ] as Array<[unknown, unknown]>) {
      expect(rankFlowStep(rank, total)).toBeNull()
    }
  })

  it('归一化后等 trophy 场景的 1.4s（原跑车 2.6s 场景已删除）', () => {
    const step = rankFlowStep(3, 20)
    expect(step).not.toBeNull()
    expect(normalizeFlowStep(step).durationMs).toBe(1400)
  })
})

describe('flow-modal 的必填项告警', () => {
  it('缺 title / 缺 scene / scene 拼错都点名到第几步', () => {
    const w = flowStepWarnings([
      { scene: 'flame' },
      { title: '只有标题' },
      { title: 'a', scene: 'nope' },
    ])
    expect(w.some((x) => x.includes('第 1 步') && x.includes('title'))).toBe(true)
    expect(w.some((x) => x.includes('第 2 步') && x.includes('scene'))).toBe(true)
    expect(w.some((x) => x.includes('第 3 步') && x.includes('不存在'))).toBe(true)
  })

  it('合法步骤不告警', () => {
    expect(flowStepWarnings([{ title: 'a', scene: 'flame' }, { title: 'b', scene: 'cookie' }])).toEqual(
      [],
    )
  })

  it('confirm.callback 写成函数 ⇒ 明确告警（WXML 数据层会把它丢掉）', () => {
    const w = flowStepWarnings([{ title: 'a', scene: 'flame', confirm: { callback: () => {} } }])
    expect(w.join('')).toContain('bind:confirm')
  })

  it('空 steps 也要说清楚', () => {
    expect(flowStepWarnings([])).toHaveLength(1)
    expect(flowStepWarnings(undefined)).toHaveLength(1)
  })
})

describe('flow-modal 的背景图过渡层', () => {
  it('⭐ 新图 ⇒ 追加一层 on:false（下一帧才点亮，才有淡入）', () => {
    const plan = planBgLayers([], '/a.png', 'bg1')
    expect(plan).toEqual({ layers: [{ key: 'bg1', src: '/a.png', on: false }], added: 'bg1' })
  })

  it('图没变 ⇒ 原样返回，不重放淡入', () => {
    const current = [layer('/a.png', true)]
    expect(planBgLayers(current, '/a.png', 'bg2')).toEqual({ layers: current, added: '' })
  })

  it('⭐ 新步骤没有背景图 ⇒ 旧层转成淡出（不能立刻删，删了就没有过渡）', () => {
    const plan = planBgLayers([layer('/a.png', true)], '', 'bg2')
    expect(plan.added).toBe('')
    expect(plan.layers).toEqual([layer('/a.png', false)])
  })

  it('连续换图时可叠到两层，过渡结束只留还在显示的', () => {
    let layers = planBgLayers([], '/a.png', 'bg1').layers
    layers = layers.map((l) => ({ ...l, on: true }))
    layers = planBgLayers(layers, '/b.png', 'bg2').layers
    expect(layers).toHaveLength(2)
    layers = layers.map((l) => (l.key === 'bg2' ? { ...l, on: true } : { ...l, on: false }))
    expect(pruneBgLayers(layers).map((l) => l.src)).toEqual(['/b.png'])
  })
})

describe('flow-modal 组件源码守门', () => {
  it('⭐ 主题过渡：底色/字色 420ms；背景图是各自的 <image> + opacity 过渡', () => {
    expect(STEPS).toContain('export const THEME_MS = 420')
    expect(WXML).toContain(`transition-[background-color,color] duration-[${THEME_MS}ms]`)
    expect(WXML).toContain(`transition-opacity duration-[${THEME_MS}ms]`)
    expect(WXML).toContain('background-color:{{current.theme.bg}}')
    expect(WXML).toContain('color:{{current.theme.fg}}')
    expect(WXML).toContain('wx:for="{{bgLayers}}"')
    expect(WXML).toContain('src="{{item.src}}"')
    expect(WXML).not.toContain('background-image:')
  })

  it('⭐ 图区几何上就停在标题上方：overflow-hidden + 底边抬 16rpx', () => {
    expect(WXML).toContain('overflow-hidden')
    expect(WXML).toContain('bottom-[50vh]')
    expect(WXML).toContain('w-[100vw]')
    expect(WXML).toContain('max-w-[50vh]')
    expect(WXML).toContain('max-h-[50vh]')
    expect(WXML).toContain('top-[50vh]')
  })

  it('⭐ flame 的小范围暖光：CSS blur 打散边缘，两层不同节奏闪烁；不再有整屏径向大圆盘', () => {
    const wxss = readFileSync(fileURLToPath(new URL('../../app.wxss', import.meta.url)), 'utf-8')
    expect(WXML).toContain('flame-ambient-a')
    expect(WXML).toContain('blur-[70rpx]')
    expect(WXML).toContain('blur-[50rpx]')
    expect(WXML).toContain('w-[88vw] h-[102vw]')
    expect(wxss).toContain('@keyframes fire-flicker-a')
    expect(wxss).toContain('.flame-ambient-a { animation:')
  })

  it('⭐ trophy / cookie / flame 走同一个 WebGL 3D 舞台；run/exit 跟着弹层', () => {
    expect(WXML).toContain(`<scene3d-stage wx:if="{{show && (current.scene === 'trophy' || current.scene === 'cookie' || current.scene === 'flame')}}" scene="{{current.scene}}" run="{{show}}" exit="{{exiting}}" start-anchor="{{stepStartedAt}}" />`)
    expect(WXML).toContain('<canvas-stage wx:elif="{{show}}" scene="{{current.scene}}" run="{{show}}" exit="{{exiting}}" start-anchor="{{stepStartedAt}}" />')
    expect(JSON_SRC.usingComponents).toMatchObject({
      'canvas-stage': '/components/canvas-stage/canvas-stage',
      'scene3d-stage': '/components/scene3d-stage/scene3d-stage',
    })
    expect(WXML).not.toContain('slot="picture"')
    expect(WXML).not.toContain('<image wx:if="{{current.picture')
  })

  it('⭐ 确认按钮：等 canvas 播完才淡入（最少 200ms），且不吃淡入前的点击', () => {
    expect(MIN_CONFIRM_DELAY_MS).toBe(200)
    expect(TS).toContain('Math.max(MIN_CONFIRM_DELAY_MS, view.durationMs)')
    expect(TS).toContain('view.durationMs')
    expect(TS).toContain('setData({ showConfirm: true })')
    expect(WXML).toContain('start-anchor="{{stepStartedAt}}"')
    expect(TS).not.toContain('onStageStarted')
    expect(TS).not.toContain('waitingStart')
    expect(TS).toContain('stepStartedAt')
    expect(TS).toContain('Date.now() - startedAt')
    expect(WXML).toContain("{{showConfirm ? 'opacity-100' : 'opacity-0 pointer-events-none'}}")
    expect(TS).toContain('if (!this.data.showConfirm || this.data.exiting) return')
  })

  it('⭐ 按钮用主题反色（fg 作底、bg 作字），不再写死 bg-page-on', () => {
    expect(WXML).toContain('style="background-color:{{current.theme.fg}};color:{{current.theme.bg}}"')
    expect(WXML).not.toContain('bg-page-on text-page')
  })

  it('⭐ confirm 回调走事件（函数过不了 WXML 数据层）', () => {
    expect(TS).toContain("this.triggerEvent('confirm'")
    expect(TS).toContain('key: this.data.current.key')
    expect(TS).toContain('last')
    expect(TS).not.toContain('callback(')
  })

  it('⭐⭐ 切步两段动画：先退场（exiting）再换步；最后一步也先退场再 done', () => {
    expect(TS).toContain('SCENE_EXIT_MS')
    expect(TS).toContain('this.setData({ showConfirm: false, exiting: true })')
    expect(TS).toContain('p.exitTimer = setTimeout')
    /** 退场期间按钮不吃点击，避免连点跳两步 */
    expect(TS).toContain('if (!this.data.showConfirm || this.data.exiting) return')
    expect(WXML).toContain('exit="{{exiting}}"')
    /** 最后一步也走 p.exitTimer：done 必须排在退场定时器之后 */
    expect(TS.indexOf("this.triggerEvent('done')")).toBeGreaterThan(TS.indexOf('p.exitTimer = setTimeout'))
  })

  it('切步 / 关闭时清定时器，并用代次让上一步的回调作废', () => {
    expect(TS).toContain('this.clearTimers()')
    expect(TS).toContain('pruneBgLayers')
    expect(TS).toContain('planBgLayers')
    expect(TS).toContain('stepSeq')
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
  })
})
