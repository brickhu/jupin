import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_ANIM_MS,
  DEFAULT_ANIMATION,
  DEFAULT_CONFIRM_TEXT,
  DEFAULT_THEME_BG,
  DEFAULT_THEME_FG,
  THEME_MS,
  emptyFlowStepView,
  flowStepWarnings,
  normalizeFlowStep,
  normalizePicture,
  planBgLayers,
  pruneBgLayers,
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

/** ui-kit 的演示入口 —— 组件效果的主验收页 */
const KIT_DIR = fileURLToPath(new URL('../../pages/ui-kit/', import.meta.url))
const KIT_WXML = stripHtml(readFileSync(KIT_DIR + 'ui-kit.wxml', 'utf-8'))
const KIT_TS = stripTs(readFileSync(KIT_DIR + 'ui-kit.ts', 'utf-8'))
const KIT_JSON = JSON.parse(readFileSync(KIT_DIR + 'ui-kit.json', 'utf-8')) as {
  usingComponents: Record<string, string>
}

const layer = (src: string, on: boolean, key = src): FlowBgLayer => ({ key, src, on })

/**
 * ⭐ flow-modal 的守门。
 *
 * ⚠️ 这些错全都**不报错**，只是画错 / 静默失效：
 *    · 主题过渡写成硬切 ⇒ 两步之间"啪"地换色
 *    · 确认按钮不等图区动画 ⇒ 图和按钮同时出现（用户 2026-12-13 明确要"图先、按钮后"）
 *    · 背景图用 background-image ⇒ 本地 assets 读不到，而且根本不能 transition
 *    · 少了 multipleSlots ⇒ `picture` 槽位静默不渲染
 *    · confirm.callback 当函数传 ⇒ 过 WXML 数据层被序列化掉，永远不执行
 *    · picture 槽只有一份 WXML ⇒ 不按 key 切换就会每步都显示同一张图
 */
describe('flow-modal 的步骤归一化', () => {
  it('⭐ 只给 title 也能跑：picture 默认是插槽，动画默认 flow-pop / 420ms', () => {
    const v = normalizeFlowStep({ title: '连战3天' }, 0)
    expect(v.key).toBe('step-1')
    expect(v.theme).toEqual({ bg: DEFAULT_THEME_BG, fg: DEFAULT_THEME_FG, image: '' })
    expect(v.confirmText).toBe(DEFAULT_CONFIRM_TEXT)
    expect(v.animation).toBe(DEFAULT_ANIMATION)
    expect(v.animationMs).toBe(DEFAULT_ANIM_MS)
    /** 没传 picture ⇒ 图区让页面填（slot） */
    expect(v.picture.type).toBe('slot')
  })

  it('⭐ theme 三个别名都认（image / backgroundImage / background-image）', () => {
    const base = { title: 't' }
    expect(normalizeFlowStep({ ...base, theme: { image: '/bg.png' } }).theme.image).toBe('/bg.png')
    expect(normalizeFlowStep({ ...base, theme: { backgroundImage: '/bg2.png' } }).theme.image).toBe(
      '/bg2.png',
    )
    expect(
      normalizeFlowStep({ ...base, theme: { 'background-image': '/bg3.png' } }).theme.image,
    ).toBe('/bg3.png')
    expect(normalizeFlowStep({ ...base, theme: { bg: '  #ff00ff  ' } }).theme.bg).toBe('#ff00ff')
  })

  it('⭐ picture 的三种形态：没传 = slot，字符串 / 对象 = image / icon', () => {
    expect(normalizePicture(undefined)).toMatchObject({ type: 'slot', src: '' })
    expect(normalizePicture({})).toMatchObject({ type: 'slot' })
    expect(normalizePicture('/a.png')).toMatchObject({ type: 'image', src: '/a.png' })
    expect(normalizePicture({ icon: 'local:fire', color: '#f00' })).toMatchObject({
      type: 'icon',
      icon: 'local:fire',
      color: '#f00',
    })
    expect(normalizePicture({ type: 'slot' })).toMatchObject({ type: 'slot', src: '' })
    expect(normalizePicture({ src: '/a.gif', mode: 'aspectFill' }).mode).toBe('aspectFill')
  })

  it('⭐ 动画在**步骤**上：默认 flow-pop；none = 不播也不等；animationMs 钳在 0–10000', () => {
    expect(normalizeFlowStep({ title: 't' }).animation).toBe(DEFAULT_ANIMATION)
    expect(normalizeFlowStep({ title: 't', animation: 'none' })).toMatchObject({
      animation: '',
      animationMs: 0,
    })
    expect(normalizeFlowStep({ title: 't', animationMs: -5 }).animationMs).toBe(0)
    expect(normalizeFlowStep({ title: 't', animationMs: 99999 }).animationMs).toBe(10000)
    expect(normalizeFlowStep({ title: 't', animationMs: 1200 }).animationMs).toBe(1200)
    expect(
      normalizeFlowStep({ title: 't', animationMs: '1200' as unknown as number }).animationMs,
    ).toBe(DEFAULT_ANIM_MS)
    expect(normalizeFlowStep({ title: 't', animation: 'animate-flame-ignite' }).animation).toBe(
      'animate-flame-ignite',
    )
  })

  it('emptyFlowStepView 与 normalize 同源（别在两处各写一份默认值）', () => {
    expect(emptyFlowStepView()).toEqual(normalizeFlowStep({}, 0))
  })
})

describe('flow-modal 的必填项告警（缺了不会报错，只会画不出来）', () => {
  it('缺 title 点名到第几步；**没传 picture 不告警**（走页面插槽）', () => {
    const w = flowStepWarnings([{ picture: '/a.png' }, { title: '只有标题' }])
    expect(w.some((x) => x.includes('第 1 步') && x.includes('title'))).toBe(true)
    expect(w.some((x) => x.includes('第 2 步') && x.includes('picture'))).toBe(false)
    expect(w).toHaveLength(1)
  })

  it('传了 picture 但内容不完整才告警', () => {
    expect(flowStepWarnings([{ title: 'a', picture: { type: 'image' } }]).join('')).toContain('src')
    expect(flowStepWarnings([{ title: 'a', picture: { type: 'icon' } }]).join('')).toContain(
      'icon 名',
    )
  })

  it('⭐ 自定义 animation 没配 animationMs ⇒ 告警（按钮会提前淡入）', () => {
    const w = flowStepWarnings([{ title: 'a', animation: 'animate-flame-ignite' }])
    expect(w.join('')).toContain('animationMs')
    expect(
      flowStepWarnings([{ title: 'b', animation: 'animate-flame-ignite', animationMs: 1600 }]),
    ).toEqual([])
  })

  it('⭐ confirm.callback 写成函数 ⇒ 明确告警（WXML 数据层会把它丢掉）', () => {
    const w = flowStepWarnings([{ title: 'a', confirm: { callback: () => {} } }])
    expect(w.join('')).toContain('bind:confirm')
  })

  it('空 steps 也要说清楚', () => {
    expect(flowStepWarnings([])).toHaveLength(1)
    expect(flowStepWarnings(undefined)).toHaveLength(1)
  })

  it('音效没写 src ⇒ 点名（否则那一声静默不响）', () => {
    expect(flowStepWarnings([{ title: 'a', sounds: [{ at: 240 }] }]).join('')).toContain('src')
  })
})

describe('flow-modal 的 canvas 场景', () => {
  it('⭐ 只写 scene：动画关掉、时长取场景、音效交给场景（步骤不再写）', () => {
    const v = normalizeFlowStep({ title: 't', picture: { type: 'canvas', scene: 'flame' } })
    expect(v.picture.type).toBe('canvas')
    expect(v.picture.scene).toBe('flame')
    expect(v.animation).toBe('')
    expect(v.animationMs).toBe(1060)
    expect(v.cues).toEqual([])
  })

  it('步骤写 animationMs 可以覆盖场景时长（ui-kit 的「慢一点」用）', () => {
    expect(
      normalizeFlowStep({ title: 't', picture: { type: 'canvas', scene: 'flame' }, animationMs: 2000 })
        .animationMs,
    ).toBe(2000)
  })

  it('⭐ 场景名拼错 / 步骤上又写 sounds ⇒ 都要告警（一个不显示、一个不响）', () => {
    const unknown = flowStepWarnings([{ title: 'a', picture: { type: 'canvas', scene: 'nope' } }])
    expect(unknown.join('')).toContain('scene 不存在')
    const dup = flowStepWarnings([
      { title: 'a', picture: { type: 'canvas', scene: 'flame' }, sounds: [{ src: '/a.wav' }] },
    ])
    expect(dup.join('')).toContain('音效写在场景里')
  })
})

describe('flow-modal 的音效卡点', () => {
  it('⭐ sound = 第 0ms 的一声；sounds 按 at 排序、负数/非数字钳到 0', () => {
    const v = normalizeFlowStep({
      title: 't',
      sound: '/a.wav',
      sounds: [
        { at: 240, src: '/b.wav' },
        { at: -5, src: '/c.wav' },
        { src: '/d.wav' },
      ],
    })
    expect(v.cues.map((c) => [c.at, c.src])).toEqual([
      [0, '/a.wav'],
      [0, '/c.wav'],
      [0, '/d.wav'],
      [240, '/b.wav'],
    ])
  })

  it('没配音效 ⇒ 空列表（不是 undefined，组件不用判空）', () => {
    expect(normalizeFlowStep({ title: 't' }).cues).toEqual([])
  })

  it('缺 src 的 cue 直接丢掉，不制造一个空音效', () => {
    expect(normalizeFlowStep({ title: 't', sounds: [{ at: 100 }] }).cues).toEqual([])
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

  it('⭐ 确认按钮：图区动画（或页面自己的动画）播完才淡入，且不吃淡入前的点击', () => {
    expect(TS).toContain('view.animationMs')
    expect(TS).toContain('setData({ showConfirm: true })')
    expect(WXML).toContain("{{showConfirm ? 'opacity-100' : 'opacity-0 pointer-events-none'}}")
    expect(TS).toContain('if (!this.data.showConfirm) return')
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

  it('⭐⭐ 图区默认是插槽：picture 没配 / type=slot 都落到 <slot name="picture">', () => {
    expect(TS).toContain('multipleSlots: true')
    expect(WXML).toContain('name="picture"')
    expect(WXML).toContain('wx:else')
    expect(WXML).toContain('<slot />')
    /** virtualHost + 具名插槽在部分基础库上有兼容限制 —— 这个组件不需要它 */
    expect(TS).not.toContain('virtualHost')
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
  })

  it('步骤切换会重启动画 / 清定时器 / 摘掉淡出的背景层', () => {
    expect(TS).toContain('this.clearTimers()')
    expect(TS).toContain('pruneBgLayers')
    expect(TS).toContain('planBgLayers')
  })

  it('⭐ 音效按 at 卡点播；切步 / 关闭时把没响的 cue 定时器全清掉', () => {
    expect(TS).toContain('for (const cue of view.cues)')
    expect(TS).toContain('playSound(cue.src)')
    expect(TS).toContain('cueTimers')
    expect(TS).toContain('p.cueTimers = []')
    /** 切步 / 关闭后，上一步的回调和没响的 cue 都要作废 */
    expect(TS).toContain('stepSeq')
  })
})

describe('ui-kit 的 flow-modal 效果测试入口', () => {
  it('⭐ 组件已注册；三个按钮分别演示 两步 / 按钮慢 / 单步', () => {
    expect(KIT_JSON.usingComponents['flow-modal']).toBe('/components/flow-modal/flow-modal')
    expect(KIT_WXML).toContain('<flow-modal')
    for (const c of ['two', 'slow', 'one']) {
      expect(KIT_WXML, c).toContain(`data-case="${c}"`)
    }
    expect(KIT_TS).toContain('function flowCase(')
    expect(KIT_TS).toContain('animationMs: 2000')
  })

  it('⭐ 演示页也走 picture 插槽，并按 flowKey 切图（一份 WXML 服务多步）', () => {
    expect(KIT_WXML).toContain('slot="picture"')
    expect(KIT_WXML).toContain("{{flowKey === 'streak'}}")
    expect(KIT_WXML).toContain('bind:change="onFlowChange"')
    expect(KIT_TS).toContain('flowKey')
    expect(KIT_TS).toContain('onFlowDone')
    expect(KIT_TS).toContain('flowShow: false')
  })
})
