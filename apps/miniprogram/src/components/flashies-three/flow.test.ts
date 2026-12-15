import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { hitButtonAt, hudUnit, layoutActionButtons } from './ui-layout'
import type { FlashiesView } from './view'

/**
 * 把组件当真的跑一遍（不是只测纯函数）：用桩抓住 `Component({...})`，造实例 + 假时钟，
 * 走 show / translate / hide、fake touch 命中、clicked / failed / done、旧 steps adapter 与 detached dispose。
 * 3D 舞台 / HUD / 播放器全部打桩，只验证状态机、事件与调用顺序。
 */

type AnyRecord = Record<string, any>
type Listener = { name: string; detail: any }

interface CapturedConfig {
  data: Record<string, any>
  methods: Record<string, (...args: any[]) => any>
  lifetimes: { created: () => void; attached: () => void; detached: () => void }
  observers: Record<string, (...args: any[]) => void>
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
  createThreeUI: (...args: any[]) => hoisted.uiFactory!(...args),
}))
vi.mock('../../lib/audio/play', () => ({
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
    renderAt() {
      stage.renderCalls += 1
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

function makeInstance(): { inst: AnyRecord; events: Listener[] } {
  const c = cfg as CapturedConfig
  const data: Record<string, any> = JSON.parse(JSON.stringify(c.data))
  const events: Listener[] = []
  const inst: AnyRecord = { data, is: 'flashies-three' }
  inst.setData = (patch: Record<string, any>, cb?: () => void) => {
    Object.assign(data, patch)
    if (typeof cb === 'function') cb()
  }
  inst.triggerEvent = (name: string, detail?: any) => {
    events.push({ name, detail })
  }
  inst.createSelectorQuery = () => ({
    select() {
      return {
        fields() {
          return {
            exec(cb: (res: any[]) => void) {
              cb([
                {
                  node: {
                    getContext: () => ({}),
                    addEventListener: () => {},
                    removeEventListener: () => {},
                    width: 0,
                    height: 0,
                    style: {},
                  },
                },
              ])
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
  hoisted.stageFactory = () => {
    const s = makeFakeStage()
    stages.push(s)
    return s
  }
  hoisted.uiFactory = (_c: any, _g: any, w: number, h: number) => {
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
    expect(played).toEqual(['/assets/cookie-land.wav'])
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
    expect(played).toEqual(['/assets/cookie-land.wav']) // 离场不再响 / 不重复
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
    expect(played).toEqual(['/assets/cookie-land.wav'])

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
    expect(played).toEqual(['/assets/cookie-land.wav', '/assets/trophy.wav'])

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
    expect(played).toEqual(['/assets/cookie-land.wav', '/assets/trophy.wav']) // match/trophy 没重播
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
    expect(played).toEqual(['/assets/match.wav']) // flame 0ms cue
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

  it('缺 cursor / 未知 scene / 未显示时 translate → failed {stage,error}，不打开也不破坏当前流程', () => {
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

    // 正常流程中传坏 view：报 failed，当前 hold+busy 保持不变（等父级重新给对 view 或 hide）
    inst.show(SINGLE)
    advance(700)
    tap(inst, 'next')
    expect(inst.translate({ title: '没 cursor' })).toBe(false)
    expect(named(events, 'failed')[3]).toEqual({
      name: 'failed',
      detail: { stage: 'translate', error: expect.stringContaining('cursor 必填') },
    })
    expect(inst.debugState().phase).toBe('hold')
    expect(inst.debugState().busy).toBe(true)
    expect(inst.debugState().cursor).toBe(SINGLE.cursor)
    expect(stages[0]!.calls.filter((c: any[]) => c[0] === 'translate')).toHaveLength(0)

    inst.hide()
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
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
    expect(played).toEqual(['/assets/cookie-land.wav', '/assets/trophy.wav'])
    inst.hide()
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
  })

  it('旧 steps adapter：show+steps 自动三步（confirm / done 照旧），cursor 仍是 ✓ i / total', () => {
    const { inst, events } = makeInstance()
    inst.data.steps = [
      { key: 'cookie', title: '饼干+3', content: '饼干可以补充能量', theme: { bg: '#59D4B5', fg: '#000000' }, scene: 'cookie' },
      { key: 'rank', title: '位列第3', content: '厉害，你打败了85%的读友', theme: { bg: '#8A38F5', fg: '#FFF3D8' }, scene: 'trophy' },
      { key: 'streak', title: '连战3天', content: '连续战斗，继续保持', theme: { bg: '#4177C9', fg: '#ffffff' }, scene: 'flame' },
    ]
    inst.data.show = true
    cfg!.observers['show, steps']!.call(inst, true)
    expect(inst.debugState().phase).toBe('enter')
    expect(inst.debugState().legacy).toBe(true)
    advance(700)
    expect(inst.debugState().phase).toBe('hold')
    expect(inst._ui.hudState().view.cursor).toBe('✓ 1 / 3')
    expect(inst._ui.hudState().buttons.map((x: AnyRecord) => x.key)).toEqual(['cookie'])

    tap(inst, 'cookie')
    // 旧 adapter：emit confirm 后组件自己立刻切下一步，不 emit clicked
    expect(named(events, 'confirm')).toEqual([{ name: 'confirm', detail: { key: 'cookie', index: 0, last: false } }])
    expect(named(events, 'clicked')).toHaveLength(0)
    expect(inst.debugState().phase).toBe('transit')
    advance(700)
    expect(inst.debugState().phase).toBe('hold')
    expect(inst._ui.hudState().view.cursor).toBe('✓ 2 / 3')
    expect(played).toEqual(['/assets/cookie-land.wav', '/assets/trophy.wav'])

    tap(inst, 'rank')
    expect(named(events, 'confirm')[1]).toEqual({ name: 'confirm', detail: { key: 'rank', index: 1, last: false } })
    advance(700)
    expect(inst._ui.hudState().view.cursor).toBe('✓ 3 / 3')
    expect(played).toEqual(['/assets/cookie-land.wav', '/assets/trophy.wav', '/assets/match.wav'])

    tap(inst, 'streak')
    expect(named(events, 'confirm')[2]).toEqual({ name: 'confirm', detail: { key: 'streak', index: 2, last: true } })
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
    expect(inst.debugState().open).toBe(false)
    expect(stages[0]!.disposed).toBe(1)
    expect(uis[0]!.disposed).toBe(1)

    // 页面收到 done 后按旧方式把 show 置 false → observer 不再报错
    inst.data.show = false
    cfg!.observers['show, steps']!.call(inst, false)
    expect(inst.debugState().open).toBe(false)
    // 空 steps：旧行为静默不启动
    inst.data.steps = []
    cfg!.observers['show, steps']!.call(inst, true)
    expect(inst.debugState().phase).toBe('idle')
  })

  it('窗口销毁：detached 释放舞台与 HUD、停掉时钟并 emit interrupt；之后不再渲染', () => {
    const { inst, events } = makeInstance()
    inst.show({ ...SINGLE, scene: 'flame' })
    advance(700)
    expect(inst.debugState().phase).toBe('hold')
    expect(played).toEqual(['/assets/match.wav'])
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
    expect(played).toEqual(['/assets/cookie-land.wav', '/assets/trophy.wav', '/assets/match.wav'])
    expect(inst.translate({ title: '没 cursor' })).toBe(false)
    inst.hide()
    advance(500)
    expect(named(events, 'done')).toHaveLength(1)
    expect(named(events, 'failed')).toHaveLength(1)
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
})
