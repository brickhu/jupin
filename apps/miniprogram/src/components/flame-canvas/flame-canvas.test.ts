import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { canvasSceneOf } from './scenes'
import {
  HIGHLIGHT_D,
  INNER_D,
  OUTER_D,
  SETTLED_T,
  entranceScales,
  parsePath,
} from './flame-canvas-draw'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(DIR + p, 'utf-8')
const stripHtml = (s: string) => s.replace(/<!--[\s\S]*?-->/g, ' ')
const stripTs = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')

const TS = stripTs(read('flame-canvas.ts'))
const WXML = stripHtml(read('flame-canvas.wxml'))
const DRAW = stripTs(read('flame-canvas-draw.ts'))

const KIT_DIR = fileURLToPath(new URL('../../pages/ui-kit/', import.meta.url))
const KIT_WXML = stripHtml(readFileSync(KIT_DIR + 'ui-kit.wxml', 'utf-8'))
const KIT_TS = stripTs(readFileSync(KIT_DIR + 'ui-kit.ts', 'utf-8'))
const KIT_JSON = JSON.parse(readFileSync(KIT_DIR + 'ui-kit.json', 'utf-8')) as {
  usingComponents: Record<string, string>
}

/**
 * ⭐ Canvas 火焰的守门。
 *
 * ⚠️ 这些错不会报错，只会「不动 / 变糊 / 后台烧 CPU / 空白画布」：
 *    · canvas 不是 type="2d" ⇒ 拿不到节点、也没有 requestAnimationFrame
 *    · 没乘 dpr ⇒ 高分屏整块糊
 *    · run=false 不停循环 ⇒ 弹层关了还在烧
 *    · ui-kit 没注册 / slot 没分支 ⇒ 按钮点了只出现普通火焰（静默看不出问题）
 */
describe('canvas 火焰的路径解析', () => {
  it('⭐ fire.svg 拆出来的三张：外层 1 个子路径、内芯 3 个、高光 1 个', () => {
    expect(parsePath(OUTER_D)).toHaveLength(1)
    expect(parsePath(INNER_D)).toHaveLength(3)
    expect(parsePath(HIGHLIGHT_D)).toHaveLength(1)
  })

  it('采样点落在 24×24 画布内（画布之外会被裁掉）', () => {
    for (const d of [OUTER_D, INNER_D, HIGHLIGHT_D]) {
      for (const sub of parsePath(d)) {
        for (const [x, y] of sub.pts) {
          expect(x).toBeGreaterThanOrEqual(-0.5)
          expect(x).toBeLessThanOrEqual(24.5)
          expect(y).toBeGreaterThanOrEqual(-0.5)
          expect(y).toBeLessThanOrEqual(24.5)
        }
      }
    }
  })

  it('内芯主体面积明显小于外层（「小火焰」才成立）', () => {
    const outer = parsePath(OUTER_D)[0]?.area ?? 0
    const innerCore = parsePath(INNER_D)[0]?.area ?? 0
    expect(innerCore).toBeGreaterThan(0)
    expect(innerCore).toBeLessThan(outer * 0.6)
  })
})

describe('Canvas 场景注册表', () => {
  it('⭐ flame 场景自带绘制 / 音效 / 时长（一段代码）', () => {
    const scene = canvasSceneOf('flame')
    expect(scene).toBeTruthy()
    expect(scene?.durationMs).toBe(1060)
    expect(scene?.sounds).toEqual([{ at: 0, src: '/assets/match.wav' }])
    expect(typeof scene?.draw).toBe('function')
    expect(canvasSceneOf('nope')).toBeUndefined()
    expect(canvasSceneOf('')).toBeUndefined()
  })
})

describe('canvas 火焰的入场时序', () => {
  it('t=0 两层都还没亮', () => {
    expect(entranceScales(0)).toEqual({ inner: 0, outer: 0 })
  })

  it('⭐ 先小火焰后大火焰：0.15s 只有内芯，0.4s 外层才起来', () => {
    const early = entranceScales(0.15)
    expect(early.inner).toBeGreaterThan(0.5)
    expect(early.outer).toBe(0)
    expect(entranceScales(0.4).outer).toBeGreaterThan(0.9)
  })

  it('落定后两层都是 1（之后靠摆动场活着）', () => {
    const s = entranceScales(SETTLED_T)
    expect(s.inner).toBeCloseTo(1, 5)
    expect(s.outer).toBeCloseTo(1, 5)
  })
})

describe('canvas 组件源码守门', () => {
  it('⭐ 必须 type="2d"，按 dpr 放大，rAF 起停跟着 run', () => {
    expect(WXML).toContain('type="2d"')
    expect(TS).toContain('fields({ node: true, size: true })')
    expect(TS).toContain('pixelRatio')
    expect(TS).toContain('canvas.width = Math.round')
    expect(TS).toContain('requestAnimationFrame')
    expect(TS).toContain('cancelAnimationFrame')
    expect(TS).toContain('if (this.data.run) this.start()')
    expect(TS).toContain('this.drawSettled()')
    /** 场景 = 一段代码：组件只按场景名取 draw/sounds/duration，不自己写死动画与音效 */
    expect(TS).toContain('canvasSceneOf(this.data.scene)')
    expect(TS).toContain('p.scene?.draw')
    expect(TS).toContain('playSound(cue.src)')
    expect(TS).toContain("scene: { type: String")
    /** virtualHost 下组件节点树不完整，节点查询可能拿不到 canvas（踩过：画布空白） */
    expect(TS).not.toContain('virtualHost')
    /** 原生 canvas 首帧可能还没挂上：nextTick + 退避重试 + 失败要显示出来 */
    expect(TS).toContain('wx.nextTick')
    expect(TS).toContain('p.tries < 4')
    expect(TS).toContain("err: 'canvas 节点获取失败'")
    expect(WXML).toContain('wx:if="{{!err}}"')
    /** 同页可能有两个 canvas（弹层 + 静态预览）：id 必须按实例分 */
    expect(WXML).toContain('id="fc-{{uid}}"')
    expect(TS).toContain("'#fc-' + uid")
    expect(TS).toContain("uid: 'fc' + ++uidSeq")
    /** 100vw 光场：画布比图区大，火焰按 flameBox 画在正中，光晕才不会被图区边缘裁掉 */
    expect(TS).toContain('flameBox')
    expect(TS).toContain('bleed')
    expect(WXML).toContain('100vw')
    expect(WXML).toContain('fc-box-')
  })

  it('⭐ 绘制逻辑是纯函数（可在浏览器里逐帧验收，不碰小程序 API）', () => {
    expect(DRAW).toContain('export function drawFlame')
    expect(DRAW).toContain('export function parsePath')
    expect(DRAW).not.toContain('wx.')
    expect(DRAW).not.toContain('Component(')
  })
})

describe('ui-kit 里的 Canvas A/B 入口', () => {
  it('⭐ 已注册、有按钮、slot 按 key 切到 canvas 版', () => {
    expect(KIT_JSON.usingComponents['flame-canvas']).toBe('/components/flame-canvas/flame-canvas')
    expect(KIT_WXML).toContain('data-case="canvas"')
    expect(KIT_WXML).toContain(`wx:elif="{{flowKey === 'streak-canvas'}}"`)
    expect(KIT_TS).toContain("key: 'streak-canvas'")
    expect(KIT_TS).toContain("picture: { type: 'canvas', scene: 'flame' }")
    expect(KIT_TS).toContain("case 'canvas'")
    /** 不进弹层的静态预览：用来区分「canvas 本身坏了」和「弹层里不显示」 */
    expect(KIT_WXML).toContain('<flame-canvas run="{{false}}" bleed="{{false}}" />')
  })
})
