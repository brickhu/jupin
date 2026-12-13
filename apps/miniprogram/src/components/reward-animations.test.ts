import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(DIR + p, 'utf-8')
const stripHtml = (s: string) => s.replace(/<!--[\s\S]*?-->/g, ' ')

const UNO_SRC = read('../../uno.config.mjs')
const FLAME_TS = read('flame-ignite/flame-ignite.ts')
const COOKIE_TS = read('cookie-burst/cookie-burst.ts')
const FLAME_WXML = stripHtml(read('flame-ignite/flame-ignite.wxml'))
const COOKIE_WXML = stripHtml(read('cookie-burst/cookie-burst.wxml'))
const FLOW_WXML = stripHtml(read('flow-modal/flow-modal.wxml'))
const SCENES_SRC = read('flame-canvas/scenes.ts')
const INDEX_WXML = stripHtml(read('../pages/index/index.wxml'))
const INDEX_TS = read('../pages/index/index.ts')
const INDEX_JSON = JSON.parse(read('../pages/index/index.json')) as {
  usingComponents: Record<string, string>
}
const KIT_WXML = stripHtml(read('../pages/ui-kit/ui-kit.wxml'))
const KIT_TS = read('../pages/ui-kit/ui-kit.ts')
const KIT_JSON = JSON.parse(read('../pages/ui-kit/ui-kit.json')) as {
  usingComponents: Record<string, string>
}

/** 动画类 → keyframes 名（两边必须成对存在，单独写一边不报错、只是不动） */
const ANIMS: Array<[string, string]> = [
  ['animate-flame-core-ignite', 'flame-core-ignite'],
  ['animate-flame-core-wobble', 'flame-core-wobble'],
  ['animate-flame-ignite', 'flame-ignite'],
  ['animate-flame-flicker', 'flame-flicker'],
  ['animate-spark-rise', 'spark-rise'],
  ['animate-glow-pulse', 'glow-pulse'],
  ['animate-shockwave', 'shockwave'],
  ['animate-flash-pop', 'flash-pop'],
  ['animate-cookie-pop', 'cookie-pop'],
  ['animate-cookie-bob', 'cookie-bob'],
  ['animate-crumb-fly', 'crumb-fly'],
]

/**
 * 从 uno.config.mjs 的源码里抠出每段 keyframes。
 * ⚠️ 不 import 那个 .mjs：它没有类型声明，vitest 能跑但 tsc 会红。
 */
const KEYFRAMES = new Map<string, string>()
for (const m of UNO_SRC.matchAll(/@keyframes ([a-z-]+)\{([^']*)\}/g)) {
  KEYFRAMES.set(m[1] as string, m[2] as string)
}

/**
 * ⭐ 奖励动画（连战火焰 / 饼干到账）的守门。
 *
 * ⚠️ 这些错都不会报错，只会「不动」或「画歪」：
 *    · 只写了 animate-* 却没写 rule / keyframes ⇒ 完全静止
 *    · 步骤没关掉 flow-pop，插槽组件又自己播一遍 ⇒ 两层缩放打架
 *    · 按钮的 animationMs 比入场短 ⇒ 图还没点燃按钮就出现了
 *    · 页面忘了注册组件 ⇒ 那块直接不渲染（不报错）
 */
describe('奖励动画的 keyframes / 规则', () => {
  it('⭐ 每段动画都有 keyframes，且都有对应的 animate-* 规则', () => {
    for (const [cls, kf] of ANIMS) {
      expect(KEYFRAMES.has(kf), kf).toBe(true)
      expect(UNO_SRC, cls).toContain(`/^${cls}$/`)
    }
  })

  it('⭐⭐ keyframes 里不许用 rpx（百分比才跟元素自身大小走，且不赌 WXSS 单位换算）', () => {
    for (const [name, body] of KEYFRAMES) {
      expect(body, name).not.toContain('rpx')
    }
  })

  it('组件 WXML 里用到的每个 animate-* 都有规则（漏一个就是静止）', () => {
    for (const [name, code] of [
      ['flame-ignite', FLAME_WXML],
      ['cookie-burst', COOKIE_WXML],
    ] as const) {
      const used = new Set([...code.matchAll(/\banimate-[a-z-]+/g)].map((m) => m[0]))
      expect(used.size, name).toBeGreaterThan(0)
      for (const cls of used) expect(UNO_SRC, `${name} → ${cls}`).toContain(`/^${cls}$/`)
    }
  })
})

describe('两个奖励动画组件', () => {
  it('⭐ 都基于现有图形：火焰用 fire.svg 拆出的两张，饼干仍是 cookie.svg', () => {
    expect(FLAME_WXML).toContain('/assets/fire-outer.svg')
    expect(FLAME_WXML).toContain('/assets/fire-inner.svg')
    expect(COOKIE_WXML).toContain('/assets/cookie.svg')
  })

  it('⭐⭐ 火焰两层：内芯先亮、外层再爆开；两张图叠在同一画布上', () => {
    /** fire.svg 拆成 fire-outer + fire-inner；outer 先画（在下），inner 后画（在上） */
    const outer = FLAME_WXML.indexOf('fire-outer.svg')
    const inner = FLAME_WXML.indexOf('fire-inner.svg')
    expect(outer).toBeGreaterThan(-1)
    expect(inner).toBeGreaterThan(outer)
    expect(FLAME_WXML).toContain('animate-flame-core-ignite')
    expect(FLAME_WXML).toContain('animate-flame-core-wobble')
    expect(FLAME_WXML).toContain('animate-flame-ignite')
    /** 外层与冲击波/白闪同一时刻（300ms）；内芯 0ms 先亮 */
    expect(FLAME_WXML).toContain('animation-delay:300ms')
  })

  it('⭐ 火焰：点燃（一次性）+ 跳动（无限）+ 火星 + 冲击波 + 白闪', () => {
    expect(FLAME_WXML).toContain('animate-flame-ignite')
    expect(FLAME_WXML).toContain('animate-flame-flicker')
    expect(FLAME_WXML).toContain('animate-spark-rise')
    expect(FLAME_WXML).toContain('animate-shockwave')
    expect(FLAME_WXML).toContain('animate-flash-pop')
    expect(FLAME_WXML).toMatch(/animation-delay:\d+ms/)
  })

  it('⭐ 饼干：弹出 + 六向碎屑（同一段 keyframe 靠父级 rotate 复用）', () => {
    expect(COOKIE_WXML).toContain('animate-cookie-pop')
    expect(COOKIE_WXML).toContain('animate-cookie-bob')
    expect(COOKIE_WXML).toContain('animate-crumb-fly')
    for (const deg of [0, 60, 120, 180, 240, 300]) {
      expect(COOKIE_WXML, `rotate-${deg}`).toContain(`rotate-${deg}`)
    }
  })

  it('⭐ 业务页用 Canvas 火焰 + CSS 饼干；ui-kit 三种都注册（漏注册 = 图区空白）', () => {
    expect(INDEX_JSON.usingComponents['flame-canvas']).toBe('/components/flame-canvas/flame-canvas')
    expect(INDEX_JSON.usingComponents['cookie-burst']).toBe('/components/cookie-burst/cookie-burst')
    expect(INDEX_JSON.usingComponents['flame-ignite']).toBeUndefined()
    for (const [name, comp] of [
      ['flame-ignite', '/components/flame-ignite/flame-ignite'],
      ['flame-canvas', '/components/flame-canvas/flame-canvas'],
      ['cookie-burst', '/components/cookie-burst/cookie-burst'],
    ] as const) {
      expect(KIT_JSON.usingComponents[name]).toBe(comp)
    }
  })

  it('⭐⭐ 组件常驻 ⇒ 必须能被"重播"：run 由父级给，on 控制动画类挂不挂上', () => {
    for (const [name, ts, code] of [
      ['flame-ignite', FLAME_TS, FLAME_WXML],
      ['cookie-burst', COOKIE_TS, COOKIE_WXML],
    ] as const) {
      expect(ts, name).toContain('run: { type: Boolean')
      expect(ts, name).toContain('on: false')
      /** 一次性元素静态时要藏起来，否则关掉动画会露出一个静止的冲击波/碎屑 */
      expect(code, name).toContain('opacity-0')
      expect(code, name).toMatch(/\{\{on \? 'animate-/)
    }
  })

  it('⭐ 图区尺寸四处一致：flow-modal / 两个页面的 slot / 两个组件的根节点', () => {
    /** 尺寸只在 WXML 里写死；改一处没改其余 ⇒ 组件比图区大（压住标题）或小（留一圈空白） */
    const size = 'w-[320rpx] h-[320rpx]'
    for (const [name, code] of [
      ['flow-modal', FLOW_WXML],
      ['首页 slot', INDEX_WXML],
      ['ui-kit slot', KIT_WXML],
      ['flame-ignite', FLAME_WXML],
      ['cookie-burst', COOKIE_WXML],
    ] as const) {
      expect(code, name).toContain(size)
    }
  })
})

describe('奖励动画接进 flow-modal 的时序', () => {
  it('⭐⭐ 图区时长：Canvas 场景自带 1060ms，CSS 饼干步骤写 780ms', () => {
    /** 连战：步骤只写 scene，时长由场景给（flow-modal 从 scenes.ts 取） */
    expect(INDEX_TS).toContain("picture: { type: 'canvas', scene: 'flame' }")
    expect(SCENES_SRC).toContain('durationMs: 1060')
    /** ui-kit 的 CSS 对比步骤仍然自己写 animation:none + 1060 */
    expect(KIT_TS).toContain("animation: 'none'")
    expect(KIT_TS).toContain('animationMs: 1060')
    /** 饼干两页都是 CSS，按钮等 780ms */
    expect(INDEX_TS).toContain('animationMs: 780')
    expect(KIT_TS).toContain('animationMs: 780')
    /** 'none' 必须真的「立即显示」，否则外层那 280ms 的 scale 会和组件入场打架 */
    expect(FLOW_WXML).toContain('enter || !current.animation')
  })

  it('⭐⭐ 音效：连战的火柴声在 canvas 场景里；饼干两页都是 220ms 的叮', () => {
    expect(SCENES_SRC).toContain("src: '/assets/match.wav'")
    for (const [name, code] of [
      ['首页', INDEX_TS],
      ['ui-kit', KIT_TS],
    ] as const) {
      expect(code, name).toContain('at: 220')
    }
  })

  it('⭐ match.wav 真实存在，且播放器预热名单里有它（漏了第一次会晚半拍）', () => {
    const file = fileURLToPath(new URL('../assets/match.wav', import.meta.url))
    expect(existsSync(file)).toBe(true)
    const play = read('../lib/audio/play.ts')
    expect(play).toContain("'/assets/match.wav'")
    expect(play).toContain("'/assets/beep.wav', '/assets/ding.wav', '/assets/match.wav'")
  })

  it('⭐ 业务页：streak 用 Canvas、cookie 用 CSS；ui-kit 三种都能切', () => {
    expect(INDEX_WXML).toContain(`<flame-canvas wx:if="{{flowKey === 'streak'}}" run=`)
    expect(INDEX_WXML).toContain('<cookie-burst wx:else run=')
    expect(KIT_WXML).toContain(`<flame-ignite wx:if="{{flowKey === 'streak'}}" run=`)
    expect(KIT_WXML).toContain(`<flame-canvas wx:elif="{{flowKey === 'streak-canvas'}}" run=`)
    expect(KIT_WXML).toContain('<cookie-burst wx:else run=')
    /** run 必须接各自的"流程在展示"开关，否则第一次打开时动画已经播完了 */
    expect(INDEX_WXML).toContain('run="{{flowVisible}}"')
    expect(KIT_WXML).toContain('run="{{flowShow}}"')
  })
})
