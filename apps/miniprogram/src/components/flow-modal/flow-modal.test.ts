import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_CONFIRM_TEXT,
  DEFAULT_PICTURE_ANIMATION,
  DEFAULT_THEME_BG,
  DEFAULT_THEME_FG,
  PICTURE_ANIM_MS,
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

const layer = (src: string, on: boolean, key = src): FlowBgLayer => ({ key, src, on })

/**
 * ⭐ flow-modal 的守门。
 *
 * ⚠️ 这些错全都**不报错**，只是画错 / 静默失效：
 *    · 主题过渡写成硬切 ⇒ 两步之间"啪"地换色
 *    · 确认按钮不等图片动画 ⇒ 图和按钮同时出现（用户 2026-12-13 明确要"图先、按钮后"）
 *    · 背景图用 background-image ⇒ 本地 assets 读不到，而且根本不能 transition
 *    · 少了 multipleSlots ⇒ `picture` 槽位静默不渲染
 *    · confirm.callback 当函数传 ⇒ 过 WXML 数据层被序列化掉，永远不执行
 */
describe('flow-modal 的步骤归一化', () => {
  it('⭐ 只给 title + picture 也能跑：key / theme / confirm / animation 全有默认值', () => {
    const v = normalizeFlowStep({ title: '连战3天', picture: '/assets/fire.svg' }, 0)
    expect(v.key).toBe('step-1')
    expect(v.theme).toEqual({ bg: DEFAULT_THEME_BG, fg: DEFAULT_THEME_FG, image: '' })
    expect(v.confirmText).toBe(DEFAULT_CONFIRM_TEXT)
    expect(v.picture.type).toBe('image')
    expect(v.picture.src).toBe('/assets/fire.svg')
    expect(v.picture.mode).toBe('aspectFit')
    expect(v.picture.animation).toBe(DEFAULT_PICTURE_ANIMATION)
    expect(v.picture.animationMs).toBe(PICTURE_ANIM_MS)
  })

  it('⭐ theme 三个别名都认（image / backgroundImage / background-image）', () => {
    const base = { title: 't', picture: 'a.png' }
    expect(normalizeFlowStep({ ...base, theme: { image: '/bg.png' } }).theme.image).toBe('/bg.png')
    expect(normalizeFlowStep({ ...base, theme: { backgroundImage: '/bg2.png' } }).theme.image).toBe(
      '/bg2.png',
    )
    expect(
      normalizeFlowStep({ ...base, theme: { 'background-image': '/bg3.png' } }).theme.image,
    ).toBe('/bg3.png')
    expect(normalizeFlowStep({ ...base, theme: { bg: '  #ff00ff  ' } }).theme.bg).toBe('#ff00ff')
  })

  it('⭐ picture 的三种形态：image / icon / slot', () => {
    expect(normalizePicture('/a.png')).toMatchObject({ type: 'image', src: '/a.png' })
    expect(normalizePicture({ icon: 'local:fire', color: '#f00' })).toMatchObject({
      type: 'icon',
      icon: 'local:fire',
      color: '#f00',
    })
    expect(normalizePicture({ type: 'slot' })).toMatchObject({ type: 'slot', src: '' })
    expect(normalizePicture({ src: '/a.gif', mode: 'aspectFill' }).mode).toBe('aspectFill')
  })

  it('⭐ 动画：默认 flow-pop；none = 不播也不等；animationMs 钳在 0–10000', () => {
    expect(normalizePicture({ src: '/a.png' }).animation).toBe(DEFAULT_PICTURE_ANIMATION)
    expect(normalizePicture({ src: '/a.png', animation: 'none' })).toMatchObject({
      animation: '',
      animationMs: 0,
    })
    expect(normalizePicture({ src: '/a.png', animationMs: -5 }).animationMs).toBe(0)
    expect(normalizePicture({ src: '/a.png', animationMs: 99999 }).animationMs).toBe(10000)
    expect(normalizePicture({ src: '/a.png', animationMs: 1200 }).animationMs).toBe(1200)
    /** 字符串不是数字：落回默认，不要 NaN */
    expect(normalizePicture({ src: '/a.png', animationMs: '1200' as unknown as number }).animationMs).toBe(
      PICTURE_ANIM_MS,
    )
  })

  it('emptyFlowStepView 与 normalize 同源（别在两处各写一份默认值）', () => {
    expect(emptyFlowStepView()).toEqual(normalizeFlowStep({}, 0))
  })
})

describe('flow-modal 的必填项告警（缺了不会报错，只会画不出来）', () => {
  it('缺 title / 缺 picture 都点名到第几步', () => {
    const w = flowStepWarnings([{ picture: '/a.png' }, { title: '只有标题' }])
    expect(w.some((x) => x.includes('第 1 步') && x.includes('title'))).toBe(true)
    expect(w.some((x) => x.includes('第 2 步') && x.includes('picture'))).toBe(true)
  })

  it('合法步骤不告警；slot 也算有 picture', () => {
    expect(
      flowStepWarnings([
        { title: 'a', picture: '/a.png' },
        { title: 'b', picture: { icon: 'local:fire' } },
        { title: 'c', picture: { type: 'slot' } },
      ]),
    ).toEqual([])
  })

  it('⭐ confirm.callback 写成函数 ⇒ 明确告警（WXML 数据层会把它丢掉）', () => {
    const w = flowStepWarnings([{ title: 'a', picture: '/a.png', confirm: { callback: () => {} } }])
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

  it('⭐ 确认按钮：图片动画播完才淡入，且不吃淡入前的点击', () => {
    expect(TS).toContain('view.picture.animationMs')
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

  it('⭐ 三个槽位 / 常驻 / 主题过渡时清理定时器', () => {
    expect(TS).toContain('multipleSlots: true')
    expect(WXML).toContain('name="picture"')
    expect(WXML).toContain('<slot />')
    expect(TS).toContain('this.clearTimers()')
    expect(TS).toContain('pruneBgLayers')
    expect(JSON_SRC.styleIsolation).toBe('apply-shared')
  })

  it('慢动画也能等到：animationMs 一路传到 setTimeout，而不是写死 420', () => {
    expect(TS).toContain('view.picture.animationMs')
    expect(TS).toContain('p.confirmTimer = setTimeout(')
    expect(STEPS).toContain('MAX_ANIM_MS')
  })
})
