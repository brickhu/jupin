import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { hitButtonAt, hudUnit, layoutActionButtons } from './ui-layout'
import type { FlashiesView } from './view'

/**
 * 把组件当真的跑一遍（不是只测纯函数）：用桩抓住 `Component({...})`，造实例 + 假时钟，
 * 走 show / translate / hide、fake touch 命中、clicked / failed / done 与 detached dispose。
 * 3D 舞台 / HUD / 播放器全部打桩，只验证状态机、事件与调用顺序。
 */

type AnyRecord = Record<string, any>
type Listener = { name: string; detail: any }

interface CapturedConfig {
  data: Record<string, any>
  methods: Record<string, (...args: any[]) => any>
  lifetimes: { created: () => void; attached: () => void; detached: () => void }
}

const WIN_W = 375
const WIN_H = 812
const SAFE_BOTTOM = 778 // → safeInset=34，与旧实拍点击点 (187.5, 713) 同一套

const hoisted = vi.hoisted(() => ({
  stageFactory: null as null | ((...args: any[]) => any),
  uiFactory: null as null | ((...args: any[]) => any),
  playSound: null as null | ((src: string) => void),
}))

vi.mock('./shared-stage', () => ({
  createSharedThreeStage: (...args: any[]) => hoisted.stageFactory!(...args),
}))
vi.mock('./ui', () => ({
  createHudUI: (...args: any[]) => hoisted.uiFactory!(...args),
}))
vi.mock('../../../../lib/audio/play', () => ({
  playSound: (src: string) => hoisted.playSound!(src),
}))

let cfg: CapturedConfig | null = null
let stages: AnyRecord[] = []
let uis: AnyRecord[] = []
let played: string[] = []

function makeFakeStage() {
  const stage: AnyRecord = {
    phase: 'enter',
    index: 0,
    scene: '',
    calls: [] as Array<[string, string?]>,
    renderCalls: 0,
    overlays: [] as any[],
    backdropCalls: [] as any[],
    _bd: { rgb: [0, 0, 0], alpha: 0, light: 0 },
    disposed: 0,
    show(view: FlashiesView) {
      stage.calls.push(['show', view.scene])
      stage.phase = 'enter'
      stage.index = 0
      stage.scene = view.scene
      return Date.now()
    },
    translate(view: FlashiesView) {
      stage.calls.push(['translate', view.scene])
      stage.phase = 'transit'
      stage.index += 1
      stage.scene = view.scene
      return Date.now()
    },
    settle(p: string, now?: number) {
      stage.calls.push(['settle', p])
      stage.phase = p
      return now == null ? Date.now() : now
    },
    hide() {
      stage.calls.push(['hide'])
      stage.phase = 'leave'
      return Date.now()
    },
    renderAt(_now?: number, overlay?: any) {
      stage.renderCalls += 1
      stage.overlays.push(overlay)
    },
    setBackdrop(rgb: number[], alpha: number, light: number) {
      const rgbCopy = Array.isArray(rgb) ? rgb.slice() : rgb
      stage._bd = { rgb: rgbCopy, alpha, light }
      stage.backdropCalls.push({ rgb: rgbCopy, alpha, light })
    },
    backdrop() {
      return { rgb: stage._bd.rgb, alpha: stage._bd.alpha, light: stage._bd.light, hasLight: false }
    },
    debug() {
      return { phase: stage.phase, index: stage.index, scene: stage.scene }
    },
    dispose() {
      stage.disposed += 1
    },
  }
  return stage
}

function makeFakeUi(w: number, h: number) {
  const ui: AnyRecord = {
    view: null as FlashiesView | null,
    buttons: [] as ReturnType<typeof layoutActionButtons>,
    busy: false,
    loadingKey: null as string | null,
    opacity: 1,
    disposed: 0,
    /** HUD 的 overlay { scene, camera }（真实 ui 返回；index 传给 stage.renderAt 第二参） */
    overlay: { scene: { hud: 'plane' }, camera: { hud: 'ortho' } },
    setView(v: FlashiesView) {
      ui.view = v
      ui.buttons = layoutActionButtons(v.actions, hudUnit(h), 34)
    },
    setBusy(b: boolean, k: string | null) {
      ui.busy = !!b
      ui.loadingKey = k == null ? null : String(k)
    },
    setOpacity(o: number) {
      ui.opacity = o
    },
    hitAction(px: number, py: number) {
      return hitButtonAt(ui.buttons, px, py, w, h, ui.busy)
    },
    hit(px: number, py: number) {
      return !!ui.hitAction(px, py)
    },
    tick() {},
    render() {},
    hudState() {
      return {
        busy: ui.busy,
        loadingKey: ui.loadingKey,
        opacity: ui.opacity,
        view: ui.view
          ? { cursor: ui.view.cursor, title: ui.view.title, desc: ui.view.desc, scene: ui.view.scene, actions: ui.view.actions.map((a: FlashiesView['actions'][number]) => a.key) }
          : null,
        buttons: ui.buttons.map((b: AnyRecord) => ({ ...b, disabled: ui.busy, loading: ui.busy && ui.loadingKey === b.key })),
      }
    },
    dispose() {
      ui.disposed += 1
    },
  }
  return ui
}

type QueryPlan = (selector: string, call: number) => any

let getContextCalls: Array<{ type: string; opts: any }> = []

function fakeCanvasNode(getContext?: (type: string, opts?: any) => any) {
  return {
    getContext: (type: string, opts?: any) => {
      getContextCalls.push({ type, opts })
      if (getContext) return getContext(type, opts)
      /** 默认模拟 alpha 画布（真机 getContext('webgl', {alpha:true}) 成功）：_glAlpha=true → WebGL 输出真实 alpha */
      return type === 'webgl' ? { getContextAttributes: () => ({ alpha: true }) } : {}
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    width: 0,
    height: 0,
    style: {},
  }
}

/**
 * @param plan 模拟真机挂载时机：返回节点 / null（重试）/ undefined（selectorQuery 回调丢失）
 */
function makeInstance(plan?: QueryPlan): { inst: AnyRecord; events: Listener[] } {
  const c = cfg as CapturedConfig
  const data: Record<string, any> = JSON.parse(JSON.stringify(c.data))
  const events: Listener[] = []
  const inst: AnyRecord = { data, is: 'flashies-three' }
  const queryCounts: Record<string, number> = {}
  inst.setData = (patch: Record<string, any>, cb?: () => void) => {
    Object.assign(data, patch)
    if (typeof cb === 'function') cb()
  }
  inst.triggerEvent = (name: string, detail?: any) => {
    events.push({ name, detail })
  }
  inst.createSelectorQuery = () => ({
    select(selector: string) {
      return {
        fields() {
          return {
            exec(cb: (res: any[]) => void) {
              const call = (queryCounts[selector] = (queryCounts[selector] || 0) + 1)
              const node = plan ? plan(selector, call) : fakeCanvasNode()
              if (node === undefined) return // 模拟 selectorQuery 回调永远不回来
              cb([{ node, size: { width: 375, height: 812 } }])
            },
          }
        },
      }
    },
  })
  for (const [name, fn] of Object.entries(c.methods)) inst[name] = fn.bind(inst)
  c.lifetimes.created.call(inst)
  c.lifetimes.attached.call(inst)
  return { inst, events }
}

function advance(ms: number) {
  vi.advanceTimersByTime(ms)
}

function buttonPoint(inst: AnyRecord, key: string) {
  const state = inst._ui.hudState()
  const b = state.buttons.find((x: AnyRecord) => x.key === key)
  if (!b) throw new Error('按钮不存在：' + key + '（有 ' + state.buttons.map((x: AnyRecord) => x.key).join(',') + '）')
  return { clientX: inst._width / 2 + b.x, clientY: inst._height / 2 - b.y }
}

function tap(inst: AnyRecord, key: string) {
  inst.onCanvasTouch({ touches: [buttonPoint(inst, key)] })
}

function named(events: Listener[], name: string) {
  return events.filter((e) => e.name === name)
}

beforeAll(async () => {
  ;(globalThis as AnyRecord).Component = (c: CapturedConfig) => {
    cfg = c
  }
  ;(globalThis as AnyRecord).wx = {
    getWindowInfo: () => ({
      windowWidth: WIN_W,
      windowHeight: WIN_H,
      pixelRatio: 2,
      safeArea: { bottom: SAFE_BOTTOM },
    }),
    pageScrollTo: () => {},
  }
  await import('./index')
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.setSystemTime(1_000_000)
  stages = []
  uis = []
  played = []
  getContextCalls = []
  hoisted.stageFactory = () => {
    const s = makeFakeStage()
    stages.push(s)
    return s
  }
  hoisted.uiFactory = (w: number, h: number) => {
    const u = makeFakeUi(w, h)
    uis.push(u)
    return u
  }
  hoisted.playSound = (src: string) => {
    played.push(src)
  }
})

afterEach(() => {
  vi.useRealTimers()
})

const SINGLE: FlashiesView = {
  cursor: '第 1 步 · 饼干到账',
  title: '饼干+3',
  desc: '饼干可以补充能量及连战天数',
  scene: 'cookie',
  theme: { bg: '#59D4B5', fg: '#000000' },
  actions: [{ key: 'next', label: '继续' }],
  tip: '确认信息后继续',
  cursorPlacement: 'left',
}

describe('flashies-three 命令式流程（组件实例 + 假时钟）', () => {
  it('单步 show → hold → 点击（clicked + 立刻 disabled/loading + 锁重复）→ hide → done，并释放舞台/HUD', () => {
    const { inst, events } = makeInstance()
    expect(typeof inst.show).toBe('function')
    expect(typeof inst.translate).toBe('function')
    expect(typeof inst.hide).toBe('function')

    expect(inst.show(SINGLE)).toBe(true)
    expect(inst.data.open).toBe(true)
    expect(stages).toHaveLength(1)
    expect(uis).toHaveLength(1)
    expect(stages[0]!.calls).toEqual([['show', 'cookie']])

    // enter 中：cookie 的 220ms cue 还没到点
    advance(96)
    expect(inst.debugState().phase).toBe('enter')
    expect(played).toEqual([])
    advance(160)
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3'])
    advance(400)
    expect(inst.debugState().phase).toBe('hold')
    expect(inst._ui.hudState().view.cursor).toBe('第 1 步 · 饼干到账')
    expect(inst._ui.hudState().view.actions).toEqual(['next'])
    expect(inst.data.cursor).toBe('第 1 步 · 饼干到账')

    // 点在按钮外：不触发 clicked、不锁
    inst.onCanvasTouch({ touches: [{ clientX: 5, clientY: 5 }] })
    expect(inst.debugState().busy).toBe(false)
    expect(named(events, 'clicked')).toHaveLength(0)

    // 点击：立刻 loading + disabled，且只收到一次 clicked {actionKey}
    tap(inst, 'next')
    expect(named(events, 'clicked').map((e) => e.detail)).toEqual([{ actionKey: 'next' }])
    expect(inst.debugState().busy).toBe(true)
    expect(inst.debugState().loadingKey).toBe('next')
    expect(inst.data.busy).toBe(true)
    expect(inst._ui.hudState().busy).toBe(true)
    expect(inst._ui.hudState().buttons[0]).toMatchObject({ key: 'next', disabled: true, loading: true })

    // 锁住重复点击：真实点第二次 / 直接走旧坐标 / UI 命中都无效
    const p = buttonPoint(inst, 'next')
    inst.onCanvasTouch({ touches: [p] })
    inst.onCanvasTouch({ touches: [{ clientX: 187.5, clientY: 713 }] })
    expect(inst._ui.hitAction(p.clientX, p.clientY)).toBeNull()
    expect(named(events, 'clicked')).toHaveLength(1)
    expect(stages[0]!.calls.filter((c: any[]) => c[0] === 'translate')).toHaveLength(0)

    // await-command：父级不调 translate/hide 就一直是 hold + loading，不自动切走
    advance(1500)
    expect(inst.debugState().phase).toBe('hold')
    expect(inst.debugState().busy).toBe(true)
    expect(inst.debugState().cursor).toBe('第 1 步 · 饼干到账')

    // 单步：点击后直接 hide
    expect(inst.hide()).toBe(true)
    expect(inst.debugState().phase).toBe('leave')
    advance(200)
    expect(named(events, 'done')).toHaveLength(0)
    advance(300)
    expect(named(events, 'done')).toHaveLength(1)
    expect(named(events, 'done')[0]!.detail).toBeUndefined()
    expect(inst.debugState().open).toBe(false)
    expect(inst.data.open).toBe(false)
    expect(inst.debugState().phase).toBe('idle')
    expect(stages[0]!.disposed).toBe(1)
    expect(uis[0]!.disposed).toBe(1)

    // 时钟停掉：dispose 后不再渲染
    const renders = stages[0]!.renderCalls
    advance(300)
    expect(stages[0]!.renderCalls).toBe(renders)
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3', '/subpackages/flashies/assets/collapse.mp3']) // 离场统一播一次收紧音 / 不重复
  })

  it('A → B translate：await 父级命令 → transit → B 的 hold；cursor 原样换成 B，clicked 各自 actionKey', () => {
    const { inst, events } = makeInstance()
    const a: FlashiesView = {
      ...SINGLE,
      cursor: '第 1 步',
      title: 'A',
      actions: [{ key: 'next', label: '下一步' }],
    }
    const b: FlashiesView = {
      cursor: '第 2 步 · 排名',
      title: '位列第 3',
      desc: '厉害，你打败了 85% 的读友',
      scene: 'trophy',
      theme: { bg: '#8A38F5', fg: '#FFF3D8' },
      actions: [{ key: 'finish', label: '完成' }],
      tip: '',
      cursorPlacement: 'center',
    }
    inst.show(a)
    advance(700)
    expect(inst.debugState().phase).toBe('hold')
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3'])

    tap(inst, 'next')
    expect(inst.debugState().busy).toBe(true)
    advance(800)
    expect(inst.debugState().phase).toBe('hold') // 没被自动换步
    expect(inst.debugState().cursor).toBe('第 1 步')
    expect(stages[0]!.calls.filter((c: any[]) => c[0] === 'translate')).toHaveLength(0)

    expect(inst.translate(b)).toBe(true)
    expect(inst.debugState().phase).toBe('transit')
    expect(stages[0]!.calls.filter((c: any[]) => c[0] === 'translate')).toEqual([['translate', 'trophy']])
    expect(inst.debugState().busy).toBe(false) // 父级已命令，loading 解锁
    expect(inst._ui.hudState().busy).toBe(false)
    // B 的 scene 是 trophy：0ms cue 在 transit 开始立刻响，且只响一次
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3', '/subpackages/flashies/assets/trophy.mp3'])

    advance(400)
    // transit 360ms 到点 → 新一屏 ui-in（仍显示 B 的 cursor / 标题）
    expect(inst.debugState().phase).toBe('ui-in')
    expect(inst.debugState().cursor).toBe('第 2 步 · 排名')
    advance(220)
    expect(inst.debugState().phase).toBe('hold')
    expect(inst.data.cursor).toBe('第 2 步 · 排名')
    expect(inst._ui.hudState().view.cursor).toBe('第 2 步 · 排名')
    expect(inst._ui.hudState().view.scene).toBe('trophy')
    expect(inst._ui.hudState().buttons.map((x: AnyRecord) => x.key)).toEqual(['finish'])
    expect(inst.debugState().stage.scene).toBe('trophy')

    tap(inst, 'finish')
    expect(named(events, 'clicked').map((e) => e.detail)).toEqual([{ actionKey: 'next' }, { actionKey: 'finish' }])
    expect(inst.debugState().busy).toBe(true)
    expect(inst.hide()).toBe(true)
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
    expect(inst.debugState().open).toBe(false)
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3', '/subpackages/flashies/assets/trophy.mp3', '/subpackages/flashies/assets/collapse.mp3']) // 入场音没重播；最后一次 hide 播统一收起音
  })

  it('多 actions：按各自命中区触发对应 actionKey；busy 时全部锁住', () => {
    const { inst, events } = makeInstance()
    inst.show({
      cursor: '第 1 步',
      title: '多按钮',
      scene: 'flame',
      actions: [
        { key: 'skip', label: '跳过' },
        { key: 'next', label: '下一步' },
      ],
    })
    advance(700)
    expect(played).toEqual(['/subpackages/flashies/assets/match.mp3']) // flame 0ms cue
    expect(inst._ui.hudState().buttons.map((x: AnyRecord) => x.key)).toEqual(['skip', 'next'])
    const pSkip = buttonPoint(inst, 'skip')
    const pNext = buttonPoint(inst, 'next')
    expect(pSkip.clientX).toBeLessThan(pNext.clientX)
    // 点左侧「跳过」→ actionKey=skip
    inst.onCanvasTouch({ touches: [pSkip] })
    expect(named(events, 'clicked').map((e) => e.detail)).toEqual([{ actionKey: 'skip' }])
    expect(inst.debugState().loadingKey).toBe('skip')
    expect(inst._ui.hudState().buttons.find((x: AnyRecord) => x.key === 'skip')).toMatchObject({ disabled: true, loading: true })
    expect(inst._ui.hudState().buttons.find((x: AnyRecord) => x.key === 'next')).toMatchObject({ disabled: true, loading: false })
    // 另一个按钮此刻也点不动
    inst.onCanvasTouch({ touches: [pNext] })
    expect(named(events, 'clicked')).toHaveLength(1)
    inst.hide()
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
  })

  it('缺 cursor / 未知 scene / 未显示时 translate → failed {stage,error}；已打开流程收到坏 view 也必须关 overlay（不卡 busy）', () => {
    const { inst, events } = makeInstance()
    expect(inst.show({ title: '没 cursor', scene: 'cookie' })).toBe(false)
    expect(named(events, 'failed')).toEqual([
      { name: 'failed', detail: { stage: 'show', error: expect.stringContaining('cursor 必填') } },
    ])
    expect(inst.debugState().open).toBe(false)
    expect(stages).toHaveLength(0)

    expect(inst.show({ cursor: '第 1 步', scene: 'unicorn' })).toBe(false)
    expect(named(events, 'failed')[1]).toEqual({
      name: 'failed',
      detail: { stage: 'scene', error: expect.stringContaining('unicorn') },
    })
    expect(stages).toHaveLength(0)

    expect(inst.translate({ cursor: '第 2 步' })).toBe(false)
    expect(named(events, 'failed')[2]).toMatchObject({ detail: { stage: 'translate' } })

    // 正常流程中传坏 view：报 failed 并**立刻关 overlay**（否则 hold+busy 永远没人解锁 = 挂死）
    inst.show(SINGLE)
    advance(700)
    tap(inst, 'next')
    expect(inst.debugState().phase).toBe('hold')
    expect(inst.debugState().busy).toBe(true)
    expect(inst.translate({ title: '没 cursor' })).toBe(false)
    expect(named(events, 'failed')[3]).toEqual({
      name: 'failed',
      detail: { stage: 'translate', error: expect.stringContaining('cursor 必填') },
    })
    expect(inst.debugState().phase).toBe('idle')
    expect(inst.debugState().open).toBe(false)
    expect(inst.data.open).toBe(false)
    expect(stages[0]!.disposed).toBe(1)
    expect(inst.debugState().lastError).toMatchObject({ stage: 'translate' })
    expect(stages[0]!.calls.filter((c: any[]) => c[0] === 'translate')).toHaveLength(0)

    inst.hide()
    advance(500)
    expect(named(events, 'done')).toHaveLength(0)
  })

  it('show 在显示中再次调用：先关掉旧流程再重新入场（不会复用旧 canvas/旧 clock）', () => {
    const { inst, events } = makeInstance()
    inst.show(SINGLE)
    advance(700)
    expect(inst.debugState().phase).toBe('hold')
    const firstStage = stages[0]!
    expect(inst.show({ ...SINGLE, cursor: '第 2 步 · 新流程', scene: 'trophy' })).toBe(true)
    expect(inst.debugState().open).toBe(false) // 先关
    expect(firstStage.disposed).toBe(1)
    expect(inst.debugState().phase).toBe('idle')
    advance(31) // 下一拍重新入场
    expect(inst.debugState().open).toBe(true)
    expect(inst.debugState().phase).toBe('enter')
    expect(stages).toHaveLength(2)
    expect(stages[1]!.calls[0]).toEqual(['show', 'trophy'])
    advance(700)
    expect(inst.debugState().phase).toBe('hold')
    expect(inst.debugState().cursor).toBe('第 2 步 · 新流程')
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3', '/subpackages/flashies/assets/trophy.mp3'])
    inst.hide()
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
  })

  it('窗口销毁：detached 释放舞台与 HUD、停掉时钟并 emit interrupt；之后不再渲染', () => {
    const { inst, events } = makeInstance()
    inst.show({ ...SINGLE, scene: 'flame' })
    advance(700)
    expect(inst.debugState().phase).toBe('hold')
    expect(played).toEqual(['/subpackages/flashies/assets/match.mp3'])
    const renders = stages[0]!.renderCalls

    cfg!.lifetimes.detached.call(inst)
    expect(stages[0]!.disposed).toBe(1)
    expect(uis[0]!.disposed).toBe(1)
    expect(named(events, 'interrupt')).toHaveLength(1)
    expect(inst.debugState().open).toBe(false)
    advance(500)
    expect(stages[0]!.renderCalls).toBe(renders)
    expect(named(events, 'done')).toHaveLength(0)
  })

  it('hide 在 enter 中调用：等入场/转场走完再离场（不硬跳相机），最终仍 done', () => {
    const { inst, events } = makeInstance()
    inst.show(SINGLE)
    advance(100)
    expect(inst.debugState().phase).toBe('enter')
    expect(inst.hide()).toBe(true)
    expect(inst.debugState().phase).toBe('enter') // 不立刻 leave
    advance(300) // enter 结束 → ui-in
    expect(inst.debugState().phase).toBe('ui-in')
    advance(300) // ui-in 结束 → hold → drain pending hide → leave
    expect(inst.debugState().phase).toBe('leave')
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
    expect(stages[0]!.disposed).toBe(1)
  })

  it('transit 途中再次 translate：排队到下一次 hold 再走下一段（不丢命令，B 的停在 UI 上只闪一帧）', () => {
    const { inst, events } = makeInstance()
    inst.show({ ...SINGLE, cursor: '第 1 步', actions: [{ key: 'next', label: '继续' }] })
    advance(700)
    tap(inst, 'next')
    const b: FlashiesView = { ...SINGLE, cursor: '第 2 步', title: 'B', scene: 'trophy', actions: [{ key: 'next', label: '继续' }] }
    const c: FlashiesView = { ...SINGLE, cursor: '第 3 步', title: 'C', scene: 'flame', actions: [{ key: 'done', label: '完成' }] }
    expect(inst.translate(b)).toBe(true)
    advance(100)
    expect(inst.debugState().phase).toBe('transit')
    expect(inst.translate(c)).toBe(true) // 排队，不打断当前 transit
    expect(inst.debugState().phase).toBe('transit')
    expect(stages[0]!.calls.filter((x: any[]) => x[0] === 'translate')).toHaveLength(1)
    advance(300) // transit(B) 结束 → ui-in(B)
    expect(inst.debugState().phase).toBe('ui-in')
    expect(inst.debugState().cursor).toBe('第 2 步')
    advance(250) // ui-in(B) 结束 → hold → drain pending → transit(C)
    expect(inst.debugState().phase).toBe('transit')
    expect(stages[0]!.calls.filter((x: any[]) => x[0] === 'translate')).toEqual([
      ['translate', 'trophy'],
      ['translate', 'flame'],
    ])
    advance(400) // transit(C) 结束 → ui-in(C)
    expect(inst.debugState().phase).toBe('ui-in')
    expect(inst.debugState().cursor).toBe('第 3 步')
    expect(inst.debugState().scene).toBe('flame')
    advance(250)
    expect(inst.debugState().phase).toBe('hold')
    expect(inst._ui.hudState().view.cursor).toBe('第 3 步')
    // 三个 scene 的 0ms/220ms cue 各响一次（cookie 220ms 在首屏 hold 前响；trophy/flame 转场起点响）
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3', '/subpackages/flashies/assets/trophy.mp3', '/subpackages/flashies/assets/match.mp3'])
    expect(inst.translate({ title: '没 cursor' })).toBe(false)
    /** 坏 translate 会直接收口关 overlay（不留在 hold+busy），所以之后没有 done 事件 */
    expect(named(events, 'failed')).toHaveLength(1)
    expect(inst.debugState().open).toBe(false)
    expect(inst.data.open).toBe(false)
  })

  it('挂载失败：stage 抛错 → failed { stage:"mount", error }，组件关掉不残留 open', () => {
    hoisted.stageFactory = () => {
      throw new Error('webgl boom')
    }
    const { inst, events } = makeInstance()
    expect(inst.show(SINGLE)).toBe(true)
    const failed = named(events, 'failed')
    expect(failed).toHaveLength(1)
    expect(failed[0]!.detail).toMatchObject({ stage: 'mount' })
    expect(String(failed[0]!.detail.error)).toContain('webgl boom')
    expect(inst.debugState().open).toBe(false)
    expect(inst.data.open).toBe(false)
    expect(inst._ui).toBeNull()
    advance(500)
    expect(named(events, 'done')).toHaveLength(0)
  })
  it('挂载失败：HUD 初始化抛错（离屏画布 / 纹理失败）→ failed mount + 关闭 overlay + stage dispose', () => {
    hoisted.uiFactory = () => { throw new Error('offscreen boom') }
    const { inst, events } = makeInstance()
    expect(inst.show(SINGLE)).toBe(true)
    const failed = named(events, 'failed')
    expect(failed).toHaveLength(1)
    expect(failed[0]!.detail).toMatchObject({ stage: 'mount' })
    expect(String(failed[0]!.detail.error)).toContain('HUD 初始化失败')
    expect(String(failed[0]!.detail.error)).toContain('offscreen boom')
    expect(inst.debugState().open).toBe(false)
    expect(inst.data.open).toBe(false)
    expect(inst.debugState().phase).toBe('idle')
    expect(inst._ui).toBeNull()
    expect(stages[0]!.disposed).toBe(1)
    expect(inst.debugState().lastError).toMatchObject({ stage: 'mount' })
    advance(500)
    expect(named(events, 'done')).toHaveLength(0)
  })

  it('HUD 与 3D 共用同一台 renderer：stage.renderAt 每帧收到 ui.overlay（不是第二个 canvas）', () => {
    const { inst } = makeInstance()
    inst.show(SINGLE)
    advance(700)
    expect(inst.debugState().phase).toBe('hold')
    const stage = stages[0]!
    const ui = uis[0]!
    expect(ui.overlay).toBeTruthy()
    expect(stage.overlays.length).toBeGreaterThan(0)
    expect(stage.overlays[stage.overlays.length - 1]).toBe(ui.overlay)
    /** 挂载时只查询 #f3c 一个 canvas（不再有 #f3ui 的 selectorQuery） */
    expect(stage.overlays.every((o: any) => o === ui.overlay)).toBe(true)
  })

  it('挂载重试：WebGL 上下文偶发 null → 不立刻关，重试拿到后正常进 hold', () => {
    let glTries = 0
    const { inst, events } = makeInstance((sel) =>
      sel.startsWith('#f3c')
        ? fakeCanvasNode((type) => (type === 'webgl' ? (++glTries <= 2 ? null : {}) : {}))
        : fakeCanvasNode(),
    )
    expect(inst.show(SINGLE)).toBe(true)
    advance(300) // 2 次重试 ≈ 240ms
    expect(named(events, 'failed')).toHaveLength(0)
    expect(inst._stage).not.toBeNull()
    advance(700)
    expect(inst.debugState().phase).toBe('hold')
    expect(glTries).toBe(3)
    expect(named(events, 'failed')).toHaveLength(0)
    inst.hide()
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
  })

  it('挂载失败：WebGL 上下文一直 null → 重试耗尽 failed mount + 关闭 overlay（未创建 HUD）', () => {
    const { inst, events } = makeInstance((sel) =>
      sel.startsWith('#f3c') ? fakeCanvasNode((type) => (type === 'webgl' ? null : {})) : fakeCanvasNode(),
    )
    inst.show(SINGLE)
    advance(3400)
    const failed = named(events, 'failed')
    expect(failed).toHaveLength(1)
    expect(failed[0]!.detail).toMatchObject({ stage: 'mount' })
    expect(String(failed[0]!.detail.error)).toContain('WebGL 上下文')
    expect(inst.debugState().open).toBe(false)
    expect(inst.data.open).toBe(false)
    expect(inst._ui).toBeNull()
    /** UI 在 stage 成功后才建；stage 永远起不来 ⇒ 没有 HUD 可 dispose */
    expect(uis).toHaveLength(0)
  })

  it('挂载看门狗：selectorQuery 回调永远不回来 → 8s 后 failed mount 超时 + 关闭 overlay', () => {
    const { inst, events } = makeInstance(() => undefined)
    inst.show(SINGLE)
    expect(inst.data.open).toBe(true)
    advance(7000)
    expect(named(events, 'failed')).toHaveLength(0) // 还没到 8s 看门狗
    advance(1200)
    const failed = named(events, 'failed')
    expect(failed).toHaveLength(1)
    expect(failed[0]!.detail).toMatchObject({ stage: 'mount' })
    expect(String(failed[0]!.detail.error)).toContain('挂载超时')
    expect(String(failed[0]!.detail.error)).toContain('stage=none')
    expect(inst.debugState().open).toBe(false)
    expect(inst.data.open).toBe(false)
    expect(inst.debugState().phase).toBe('idle')
  })

  it('渲染连续异常（3 次）→ failed mount + 关闭 overlay（不带着黑 canvas 挂住）', () => {
    hoisted.stageFactory = () => {
      const s = makeFakeStage()
      s.renderAt = () => { throw new Error('render boom') }
      stages.push(s)
      return s
    }
    const { inst, events } = makeInstance()
    inst.show(SINGLE)
    advance(120)
    const failed = named(events, 'failed')
    expect(failed).toHaveLength(1)
    expect(failed[0]!.detail).toMatchObject({ stage: 'mount' })
    expect(String(failed[0]!.detail.error)).toContain('3D 渲染异常')
    expect(String(failed[0]!.detail.error)).toContain('render boom')
    expect(inst.debugState().open).toBe(false)
    expect(inst.data.open).toBe(false)
    expect(stages[0]!.disposed).toBe(1)
    advance(300)
    expect(named(events, 'failed')).toHaveLength(1)
    expect(named(events, 'done')).toHaveLength(0)
  })

  it('WebGL 背景层：theme 底色 + alpha 淡入淡出 + bglight 由 stage.setBackdrop 传入（同一 canvas，先于 3D）', () => {
    const { inst, events } = makeInstance()
    inst.show(SINGLE)
    /** getContext 必须显式要 alpha + premultipliedAlpha（真机默认 getContext('webgl') 是不透明黑底） */
    expect(getContextCalls.some((c) => c.type === 'webgl' && c.opts && c.opts.alpha === true && c.opts.premultipliedAlpha === true)).toBe(true)
    const stage = stages[0]!
    /** 挂载时先给 alpha 0 的底色（不黑）；enter 淡入到主题色 */
    expect(stage.backdropCalls[0]).toMatchObject({ rgb: [89, 212, 181], alpha: 0, light: 0 })
    advance(190)
    const mid = stage.backdropCalls[stage.backdropCalls.length - 1]
    expect(mid.rgb).toEqual([89, 212, 181])
    expect(mid.alpha).toBeGreaterThan(0)
    expect(mid.alpha).toBeLessThan(1)
    expect(mid.light).toBeCloseTo(mid.alpha, 5)
    advance(600)
    expect(inst.debugState().phase).toBe('hold')
    const hold1 = stage.backdropCalls[stage.backdropCalls.length - 1]
    expect(hold1.rgb).toEqual([89, 212, 181])
    expect(hold1.alpha).toBe(1)
    expect(hold1.light).toBe(1)
    expect(inst.data.viewOpacity).toBe(1)
    expect(inst.debugState().backdrop).toMatchObject({ rgb: [89, 212, 181], alpha: 1, light: 1 })

    // 第 2 屏 trophy（#8A38F5 = [138,56,245]）：transit 用两屏底色中间色（alpha 1），hold2 = 目标色
    tap(inst, 'next')
    inst.translate({ ...SINGLE, cursor: '第 2 步', title: 'B', scene: 'trophy', theme: { bg: '#8A38F5', fg: '#FFF3D8' }, actions: [{ key: 'next', label: '继续' }] })
    advance(180)
    const tm = stage.backdropCalls[stage.backdropCalls.length - 1]
    expect(tm.alpha).toBe(1)
    expect(tm.rgb[1]).toBeLessThan(212) // green 降低
    expect(tm.rgb[2]).toBeGreaterThan(181) // blue 升高
    advance(500)
    expect(inst.debugState().phase).toBe('hold')
    const hold2 = stage.backdropCalls[stage.backdropCalls.length - 1]
    expect(hold2.rgb).toEqual([138, 56, 245])
    expect(hold2.alpha).toBe(1)
    expect(hold2.light).toBe(1)

    // 离场：底色 alpha / bglight 一起 1→0
    inst.hide()
    advance(120)
    const lv = stage.backdropCalls[stage.backdropCalls.length - 1]
    expect(lv.alpha).toBeGreaterThan(0)
    expect(lv.alpha).toBeLessThan(1)
    expect(lv.light).toBeCloseTo(lv.alpha, 5)
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
  })

  it('alpha 画布不可用（getContextAttributes().alpha=false）→ 降级：backdrop 不透明 + viewOpacity 跟随底色 alpha 淡入淡出', () => {
    let node: any = null
    const { inst, events } = makeInstance(() => {
      if (!node) node = fakeCanvasNode((type) => (type === 'webgl' ? { getContextAttributes: () => ({ alpha: false }) } : {}))
      return node
    })
    inst.show(SINGLE)
    const stage = stages[0]!
    /** 降级：backdrop 始终不透明 alpha=1（否则会在黑底上变暗），淡入淡出交给外层 view opacity */
    expect(stage.backdropCalls[0]).toMatchObject({ alpha: 1, light: 0 })
    advance(190)
    const last = stage.backdropCalls[stage.backdropCalls.length - 1]
    expect(last.alpha).toBe(1)
    expect(last.light).toBeGreaterThan(0)
    expect(last.light).toBeLessThan(1)
    expect(inst.data.viewOpacity).toBeGreaterThan(0)
    expect(inst.data.viewOpacity).toBeLessThan(1)
    advance(600)
    expect(inst.debugState().phase).toBe('hold')
    expect(inst.data.viewOpacity).toBe(1)
    expect(stage.backdropCalls[stage.backdropCalls.length - 1].alpha).toBe(1)
    inst.hide()
    advance(120)
    expect(inst.data.viewOpacity).toBeGreaterThan(0)
    expect(inst.data.viewOpacity).toBeLessThan(1)
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
  })
})
