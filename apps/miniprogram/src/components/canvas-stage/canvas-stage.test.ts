import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { SETTLED_T } from './math'
import { canvasSceneOf } from './scenes'
import { HIGHLIGHT_D, INNER_D, OUTER_D, entranceScales, parsePath } from './flame-draw'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(DIR + p, 'utf-8')
const stripHtml = (s: string) => s.replace(/<!--[\s\S]*?-->/g, ' ')
const stripTs = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')

const TS = stripTs(read('canvas-stage.ts'))
const WXML = stripHtml(read('canvas-stage.wxml'))
const FLAME_DRAW = stripTs(read('flame-draw.ts'))
const COOKIE_DRAW = stripTs(read('cookie-draw.ts'))
const SCENES = stripTs(read('scenes.ts'))
const FLOW_WXML = stripHtml(read('../flow-modal/flow-modal.wxml'))
const FLOW_JSON = JSON.parse(read('../flow-modal/flow-modal.json')) as {
  usingComponents: Record<string, string>
}

const KIT_DIR = fileURLToPath(new URL('../../pages/ui-kit/', import.meta.url))
const KIT_WXML = stripHtml(readFileSync(KIT_DIR + 'ui-kit.wxml', 'utf-8'))
const KIT_TS = stripTs(readFileSync(KIT_DIR + 'ui-kit.ts', 'utf-8'))
const KIT_JSON = JSON.parse(readFileSync(KIT_DIR + 'ui-kit.json', 'utf-8')) as {
  usingComponents: Record<string, string>
}

/**
 * ⭐ Canvas 舞台的守门。
 *
 * ⚠️ 这些错不会报错，只会「不动 / 变糊 / 后台烧 CPU / 空白画布」：
 *    · canvas 不是 type="2d" ⇒ 拿不到节点、也没有 requestAnimationFrame
 *    · 没乘 dpr ⇒ 高分屏整块糊
 *    · run=false 不停循环 ⇒ 弹层关了还在烧
 *    · 场景没注册 / flow-modal 没注册组件 ⇒ 图区空白
 */
describe('火焰路径解析', () => {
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
})

describe('Canvas 场景注册表', () => {
  it('⭐ flame：绘制 / 火柴声 / 1060ms 一段代码', () => {
    const scene = canvasSceneOf('flame')
    expect(scene?.durationMs).toBe(1060)
    expect(scene?.sounds).toEqual([{ at: 0, src: '/assets/match.wav' }])
    expect(typeof scene?.draw).toBe('function')
  })

  it('⭐ cookie：绘制 / 220ms 的到账木琴双音 / 780ms', () => {
    const scene = canvasSceneOf('cookie')
    expect(scene?.durationMs).toBe(780)
    expect(scene?.sounds).toEqual([{ at: 220, src: '/assets/cookie-land.wav' }])
    expect(typeof scene?.draw).toBe('function')
  })

  it('⭐ trophy：1.4s 放大 / 0.7s 静态落定 / 0ms 的奖杯出现音效', () => {
    const scene = canvasSceneOf('trophy')
    expect(scene?.durationMs).toBe(1400)
    expect(scene?.settledMs).toBe(700)
    expect(scene?.sounds).toEqual([{ at: 0, src: '/assets/trophy.wav' }])
    expect(typeof scene?.draw).toBe('function')
    /** 跑车 scene 已删除，不再在注册表里 */
    expect(canvasSceneOf('rank')).toBeUndefined()
  })

  it('⭐ 饼干到账音 + 奖杯出现声真实存在，且都进了提示音预热名单', () => {
    const play = read('../../lib/audio/play.ts')
    for (const wav of ['cookie-land.wav', 'trophy.wav']) {
      expect(existsSync(fileURLToPath(new URL('../../assets/' + wav, import.meta.url)))).toBe(true)
      expect(play).toContain(`'/assets/${wav}'`)
    }
    expect(play).toContain("'/assets/trophy.wav': 0.55")
    expect(play).toContain("'/assets/trophy.wav',")
  })

  it('空名 / 拼错 ⇒ undefined（调用方负责告警）', () => {
    expect(canvasSceneOf('nope')).toBeUndefined()
    expect(canvasSceneOf('')).toBeUndefined()
  })

  it('饼干 / 火焰绘制都是纯函数（不碰 wx.*）', () => {
    for (const code of [FLAME_DRAW, COOKIE_DRAW]) {
      expect(code).toContain('export function draw')
      expect(code).not.toContain('wx.')
      expect(code).not.toContain('Component(')
    }
    expect(SCENES).toContain("flame: FLAME")
    expect(SCENES).toContain("cookie: COOKIE")
    /** 颜色直接取 SVG 平色，不做渐变（用户 2026-12-13：「直接用 svg 的单色」） */
    expect(FLAME_DRAW).not.toContain('createLinearGradient')
    expect(COOKIE_DRAW).not.toContain('createRadialGradient')
    expect(FLAME_DRAW).toContain("'#FF8F1F'")
    expect(FLAME_DRAW).toContain("'#FFB636'")
    expect(COOKIE_DRAW).toContain("'#D19B61'")
    expect(COOKIE_DRAW).toContain("'#332A23'")
  })
})

describe('主体尺寸', () => {
  it('⭐ 火焰 / 饼干都约占图区 120%（用户要求从 60% 加倍），居中', () => {
    /** 火焰：24 单位画布 × 1.26 ⇒ 可见高度 ≈ 120% */
    const ys = (parsePath(OUTER_D)[0]?.pts ?? []).map((pt) => pt[1])
    const height = Math.max(...ys) - Math.min(...ys)
    expect((height / 24) * 1.26).toBeGreaterThan(1.16)
    expect((height / 24) * 1.26).toBeLessThan(1.24)
    expect(FLAME_DRAW).toContain('* 1.26')
    /** 饼干：直径 2R 占 120% */
    expect(COOKIE_DRAW).toContain('* 1.2) / (2 * R)')
  })
})

describe('火焰入场时序', () => {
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

describe('canvas-stage 源码守门', () => {
  it('⭐ 必须 type="2d"，按 dpr 放大，rAF 起停跟着 run', () => {
    expect(WXML).toContain('type="2d"')
    expect(TS).toContain('fields({ node: true, size: true })')
    expect(TS).toContain('pixelRatio')
    expect(TS).toContain('canvas.width = Math.round')
    expect(TS).toContain('requestAnimationFrame')
    expect(TS).toContain('cancelAnimationFrame')
    expect(TS).toContain('if (this.data.run && p.scene) this.start()')
    expect(TS).toContain('this.drawSettled()')
    /** 静态预览用场景自己的落定时刻（trophy=0.7s），不再被全局 SETTLED_T 卡在动画中段 */
    expect(TS).toContain('p.scene?.settledMs')
    expect(TS).toContain('SETTLED_T * 1000')
  })

  it('⭐ 场景 = 一段代码：组件只按 scene 取 draw/sounds，切场景从头播', () => {
    expect(TS).toContain('canvasSceneOf(name)')
    expect(TS).toContain('p.scene?.draw')
    expect(TS).toContain('playSound(cue.src)')
    expect(TS).toContain('startAnchor')
    expect(TS).not.toContain("triggerEvent('started'")
    expect(TS).toContain("scene: { type: String")
    expect(TS).toContain('scene() {')
    expect(TS).toContain('this.restart()')
  })

  it('⭐ 两段动画：退场淡出/缩小，到 SCENE_EXIT_MS 才换场景', () => {
    expect(SCENES).toContain('SCENE_EXIT_MS = 240')
    expect(TS).toContain('SCENE_EXIT_MS')
    expect(TS).toContain('exit: { type: Boolean')
    expect(TS).toContain('p.scene?.draw(p.ctx, p.w, p.h, t, p.bodyBox, 1 - ep)')
    expect(TS).toContain('p.ctx.clearRect(0, 0, p.w, p.h)')
    expect(TS).toContain('p.ctx.scale(s, s)')
    /** 场景自己不再清屏/整体 alpha：舞台负责清屏并传入 fade */
    expect(COOKIE_DRAW).not.toContain('clearRect')
    expect(FLAME_DRAW).not.toContain('clearRect')
    expect(COOKIE_DRAW).toContain('fade')
    expect(FLAME_DRAW).toContain('fade')
  })

  it('⭐ 首帧看门狗：rAF 在场景切换后不回调时，重新拉起一帧且不重播提示音', () => {
    expect(TS).toContain('frameWatchdog')
    expect(TS).toContain('lastFrameAt = Date.now()')
    expect(TS).toContain('this.start(false)')
    expect(TS).toContain('if (replayCues) p.played = []')
  })

  it('⭐ 原生 canvas 的坑：不要 virtualHost、nextTick + 重试、失败显示文字', () => {
    expect(TS).not.toContain('virtualHost')
    expect(TS).toContain('wx.nextTick')
    expect(TS).toContain('p.tries < 4')
    expect(TS).toContain("err: 'canvas 节点获取失败'")
    expect(WXML).toContain('wx:if="{{!err}}"')
    /** 同页可能有两个 canvas（弹层 + 静态预览）：id 必须按实例分 */
    expect(WXML).toContain('id="cs-{{uid}}"')
    expect(WXML).toContain('cs-box-')
    expect(TS).toContain("'#cs-' + uid")
  })

  it('⭐ 画布铺满父容器；主体按相对比例、绘制原点在画布中心', () => {
    expect(TS).toContain('bodyBox')
    expect(TS).toContain('bodyRatio')
    expect(TS).toContain('Math.min(info.width, info.height) * ratio')
    expect(TS).not.toContain('cs-body')
    expect(WXML).toContain('w-full h-full')
    /** 绘制原点：火焰/饼干都从 w/2, h/2 出发 */
    expect(COOKIE_DRAW).toContain('const cx = w / 2')
    expect(COOKIE_DRAW).toContain('const cy = h / 2')
    expect(FLAME_DRAW).toContain('const ox = w / 2')
    expect(FLAME_DRAW).toContain('const oy = h / 2')
    /** flow-modal 决定正方形：100vw × 100vw，cap 50vh，底边贴中线 */
    expect(FLOW_WXML).toContain('w-[100vw]')
    expect(FLOW_WXML).toContain('max-w-[50vh]')
    expect(FLOW_WXML).toContain('max-h-[50vh]')
    expect(FLOW_WXML).toContain('bottom-[50vh]')
    expect(FLOW_WXML).toContain('overflow-hidden')
  })
})

describe('flow-modal 只认 canvas 场景', () => {
  it('⭐ 图区按 step 分流：trophy / cookie / flame 走 WebGL 舞台，canvas-stage 备用', () => {
    expect(FLOW_JSON.usingComponents['canvas-stage']).toBe('/components/canvas-stage/canvas-stage')
    expect(FLOW_JSON.usingComponents['scene3d-stage']).toBe('/components/scene3d-stage/scene3d-stage')
    expect(FLOW_WXML).toContain(`<scene3d-stage wx:if="{{show && (current.scene === 'trophy' || current.scene === 'cookie' || current.scene === 'flame')}}" scene="{{current.scene}}" run="{{show}}" exit="{{exiting}}" start-anchor="{{stepStartedAt}}" />`)
    expect(FLOW_WXML).toContain('<canvas-stage wx:elif="{{show}}" scene="{{current.scene}}" run="{{show}}" exit="{{exiting}}" start-anchor="{{stepStartedAt}}" />')
    expect(FLOW_WXML).not.toContain('slot="picture"')
    expect(FLOW_WXML).not.toContain('<ui-icon wx:elif')
  })
})

describe('ui-kit 里的 Canvas 入口', () => {
  it('⭐ 静态预览 + 场景演示（两步 / 火焰 / 饼干 / 奖杯排名）', () => {
    expect(KIT_JSON.usingComponents['canvas-stage']).toBe('/components/canvas-stage/canvas-stage')
    expect(KIT_WXML).toContain('<canvas-stage run="{{false}}" bleed="{{false}}" body-ratio="{{1}}" scene="flame" />')
    for (const c of ['two', 'flame', 'cookie']) {
      expect(KIT_WXML, c).toContain(`data-case="${c}"`)
    }
    for (const c of ['trophyBeat', 'trophyFirst', 'trophyBehind', 'trophyLast', 'cookieTrophy']) {
      expect(KIT_WXML, c).toContain(`data-case="${c}"`)
      expect(KIT_TS, c).toContain(`case '${c}':`)
    }
    for (const c of ['rankBeat', 'rankFirst', 'rankLast', 'cookieRank']) {
      expect(KIT_WXML, c).not.toContain(`data-case="${c}"`)
    }
    expect(KIT_WXML).not.toContain('scene="rank"')
    /** trophy 静态预览已切到 WebGL 3D 舞台；不要再走 2D canvas-stage 的旧奖杯 */
    expect(KIT_JSON.usingComponents['scene3d-stage']).toBe('/components/scene3d-stage/scene3d-stage')
    expect(KIT_WXML).toContain('<scene3d-stage run="{{false}}" bleed="{{false}}" scene="trophy" />')
    expect(KIT_WXML).not.toContain('<canvas-stage run="{{false}}" bleed="{{false}}" scene="trophy"')
    expect(KIT_TS).toContain('rankSteps(3, 20)')
    expect(KIT_TS).toContain('rankSteps(1, 1)')
    expect(KIT_TS).toContain('rankSteps(5, 5)')
    expect(KIT_TS).toContain('rankSteps(15, 20)')
    expect(KIT_TS).toContain('rankFlowStep(rank, participantCount)')
    expect(KIT_TS).toContain('trophyBg: TROPHY_BG')
    expect(KIT_TS).not.toContain('trophyFlowStep')
    expect(KIT_TS).not.toContain('RANK_BG')
    /** 弹层打开时摘掉展示页的静态预览 canvas：原生 canvas 会浮在弹层按钮上 */
    expect(KIT_WXML).toContain('wx:if="{{!flowShow}}"')
    expect(KIT_TS).toContain("scene: 'flame'")
    expect(KIT_TS).toContain("scene: 'cookie'")
  })
})
