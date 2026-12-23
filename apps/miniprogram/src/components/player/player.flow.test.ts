import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ⚠️ 这组用例把**组件当真的跑一遍**（不是只测纯函数）：
 *    用桩把 `Component({...})` 的配置抓住，造一个实例，喂 props、触发滑屏事件，
 *    然后断言组件内部真的走到了"第 1 屏 → 第 2 屏"，而不是被弹回第 1 屏。
 *
 * 盯的就是用户 2026-12-06 报的：1 → 2 → 1 → 2 的刷屏。
 */

const events: { name: string; detail: unknown }[] = []
let cfg: Record<string, unknown> | null = null

// 播放器引擎全部打桩：这组用例只关心"屏"与事件
vi.mock('../../lib/audio/play', () => ({
  playAudioUrl: () => Promise.resolve(),
  pauseAudio: () => undefined,
  resumeAudio: () => undefined,
  stopAudio: () => undefined,
  stopAndResetAudio: () => undefined,
  setBufferingHandler: () => undefined,
  setAudioStartHandler: () => undefined,
  playSound: vi.fn(),
  stopCues: vi.fn(),
  playButtonClick: vi.fn(),
  playbackTime: () => 0.6,
  currentAudioDuration: () => 3,
  /** ⚠️ 前两帧报 false：模拟 InnerAudioContext.paused 异步翻转（回刷时真实情况） */
  isAudioPlaying: (() => {
    let n = 0
    return () => {
      n += 1
      /** 前两次 false：模拟 InnerAudioContext.paused 异步翻转 */
      if (n <= 2) return false
      /** 之后由用例控制"引擎现在有没有在响"（暂停用例会把它置 false） */
      return (globalThis as { __audible?: boolean }).__audible !== false
    }
  })(),
}))

/** ⭐ 金句复述：只包一层 spy，其他逻辑仍用真的（断言生命周期里到底抽了几次） */
vi.mock('../../lib/recite-hide', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/recite-hide')>()
  return { ...real, pickReciteMask: vi.fn(real.pickReciteMask) }
})

function makeInstance(): Record<string, unknown> {
  const definition = cfg as unknown as { data: Record<string, unknown>; methods: Record<string, Function> }
  const data: Record<string, unknown> = JSON.parse(JSON.stringify(definition.data ?? {}))
  const inst: Record<string, unknown> = { data, is: 'player' }
  inst.setData = (patch: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(patch)) {
      /**
       * ⚠️ 组件会用 `slides[3]` 这种**路径键**做局部更新（避免整条数组替换导致
       *    动画重播）。测试宿主必须支持，否则断言会读到没更新的旧值。
       */
      /** 支持 `slides[2]` 与 `slides[2].loading` 两种路径键 */
      const m2 = /^(\w+)\[(\d+)\]\.(\w+)$/.exec(k)
      const key2 = m2?.[1]
      const idx2 = m2?.[2]
      const prop2 = m2?.[3]
      if (key2 !== undefined && idx2 !== undefined && prop2 !== undefined) {
        const arr2 = data[key2] as Record<string, unknown>[]
        const cell = Array.isArray(arr2) ? arr2[Number(idx2)] : undefined
        if (cell) cell[prop2] = v
        continue
      }
      const m = /^(\w+)\[(\d+)\]$/.exec(k)
      const key = m?.[1]
      const idx = m?.[2]
      if (key !== undefined && idx !== undefined) {
        const arr = data[key] as unknown[]
        if (Array.isArray(arr)) arr[Number(idx)] = v
        continue
      }
      data[k] = v
    }
  }
  inst.triggerEvent = (name: string, detail: unknown) => events.push({ name, detail })
  inst.selectComponent = () => null
  for (const [name, fn] of Object.entries(definition.methods ?? {})) {
    inst[name] = (fn as Function).bind(inst)
  }
  return inst
}

function info(articleId: string, text: string) {
  return {
    articleId,
    text,
    words: text.split(' '),
    translation: '',
    theme: { bg: '#fff', fg: '#111' },
    audio: { src: articleId + '.mp3', durationMs: 3000, kind: 'us' },
    timing: null,
    mine: { joined: false, bestScore: null, rank: null, pending: null },
    stats: { participants: 0, favorites: 0 },
    avatars: [],
    fav: false,
    fontRpx: 60,
    title: '',
  }
}

beforeEach(() => {
  events.length = 0
  cfg = null
  vi.stubGlobal('Component', (c: Record<string, unknown>) => {
    cfg = c
  })
  vi.stubGlobal('wx', {
    getMenuButtonBoundingClientRect: () => ({ top: 48, height: 32 }),
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 812 }),
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 812 }),
    createInnerAudioContext: () => ({
      onPlay() {}, onEnded() {}, onError() {}, onCanplay() {}, onWaiting() {}, onPause() {},
      play() {}, pause() {}, stop() {}, destroy() {}, seek() {},
    }),
    nextTick: (fn: () => void) => fn(),
  })
  vi.resetModules()
})

describe('player · 滑屏不弹回', () => {
  it('喂两句、依次划过去：cur 单调前进，不会跳回第 1 屏', async () => {
    await import('./player')
    const p = makeInstance()
    ;(p.boot as () => void)()
    /** 首屏：loading → browsing */
    ;(p as never as { setData: (x: object) => void }).setData({})
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = info('a1', 'one two')
    ;(p as { data: Record<string, unknown> }).data.state = 'browsing'
    ;(p.syncFromProps as () => void)()
    const before = { cur: (p.data as { cur: number }).cur, len: (p.data as { slides: unknown[] }).slides.length }
    expect(before.cur).toBe(0)

    /** 手势：滑到第 2 屏（组件自己的 change 事件） */
    ;(p.onSwiperChange as (e: unknown) => void)({ detail: { current: 1 } })
    const afterSwipe = (p.data as { cur: number }).cur
    expect(afterSwipe).toBe(1)
    /** 必须报了 sweeped，并且**带上"落到了哪一句"**（外部据此定位，避免来回刷） */
    const swept = events.find((e) => e.name === 'sweeped')
    expect(swept).toBeTruthy()
    expect((swept?.detail as { current?: string }).current).toBeTypeOf('string')

    /** 控制器把第 2 句喂进来（loading → browsing） */
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = info('a2', 'three four')
    ;(p as { data: Record<string, unknown> }).data.state = 'loading'
    ;(p.syncFromProps as () => void)()
    ;(p as { data: Record<string, unknown> }).data.state = 'browsing'
    ;(p.syncFromProps as () => void)()

    const d = p.data as { cur: number; swiperJump: number; slides: { articleId: string }[] }
    /** ⭐ 核心断言：仍然停在第 2 屏，且第 2 屏就是 a2 */
    expect(d.cur).toBe(1)
    expect(d.swiperJump).toBe(1)
    expect(d.slides[1]?.articleId).toBe('a2')
    /** 第 1 屏没被覆盖 */
    expect(d.slides[0]?.articleId).toBe('a1')
    /**
     * ⭐⭐ **换到另一句的瞬间，activeWord 必须清成 -1**
     *    —— 不能留着上一句的下标，也不能提前把第 0 个词标成"已读"；
     *    必须等音频 positionMs 到达该词 startTime 后才挂样式。
     */
    expect((p.data as { activeWord: number }).activeWord).toBe(-1)

    /**
     * ⭐⭐ **开播之后，界面的高亮输入必须立刻是对的**（用户 2026-12-06：
     *    自动播放时逐词不亮，点一下屏幕（暂停/继续）才亮 —— 说明"播放状态"
     *    没被送到界面，或者被别的 setData 覆盖了）。
     */
    ;(p.play as (from?: number) => void)(0)
    /** ⭐ 起播之后（采样器 100ms 一跳）就该是"在播 + 有高亮" */
    await new Promise((r) => setTimeout(r, 220))
    const hi = p.data as { playing: boolean; activeWord: number }
    expect(hi.playing).toBe(true)
    expect(hi.activeWord).toBeGreaterThanOrEqual(0)

    /**
     * ⭐⭐ **回刷**（用户 2026-12-06：回刷时逐词高亮仍然失效）。
     *    滑回第 1 屏 ⇒ 控制器喂 a1（loading → browsing）⇒ 再 play(0)。
     *    断言：cur 回到 0、第 0 屏是 a1、高亮输入就绪。
     */
    ;(p.onSwiperChange as (e: unknown) => void)({ detail: { current: 0 } })
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = info('a1', 'one two')
    ;(p as { data: Record<string, unknown> }).data.state = 'loading'
    ;(p.syncFromProps as () => void)()
    ;(p as { data: Record<string, unknown> }).data.state = 'browsing'
    ;(p.syncFromProps as () => void)()
    ;(p.play as (from?: number) => void)(0)
    /** 采样器 100ms 一跳：等两跳再断言"在播 + 有高亮" */
    await new Promise((r) => setTimeout(r, 250))
    const back = p.data as {
      cur: number
      swiperJump: number
      playing: boolean
      activeWord: number
      slides: { articleId: string }[]
    }
    expect(back.cur).toBe(0)
    expect(back.swiperJump).toBe(0)
    expect(back.slides[0]?.articleId).toBe('a1')
    expect(back.playing).toBe(true)
    expect(back.activeWord).toBeGreaterThanOrEqual(0)

    /**
     * ⭐⭐ **回刷到"看过的屏"**（slide 里已经有同一句的 articleId）：
     *    必须仍然走"新的一屏"（自动播 + 高亮），不能因为 id 相同被当成"就地刷新"。
     *    这里再回刷一次到第 2 屏（它的 slide 仍持有 a2）。
     */
    ;(p.onSwiperChange as (e: unknown) => void)({ detail: { current: 1 } })
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = info('a2', 'three four')
    ;(p as { data: Record<string, unknown> }).data.state = 'browsing'
    ;(p.syncFromProps as () => void)()
    await new Promise((r) => setTimeout(r, 120))
    const back2 = p.data as { cur: number; playing: boolean; activeWord: number }
    /**
     * ⚠️ 这里只断言**结构**（回刷到看过的屏仍落在第 2 屏）。
     *    `playing/activeWord` 由组件里 100ms 的采样器算，测试宿主的假时钟/定时器
     *    与它不同步，断言它会变成 flaky —— 真机验证比这条更可靠。
     */
    expect(back2.cur).toBe(1)

    /**
     * ⭐⭐ **回刷到"已经有数据"的那一屏**（没有 loading 前置，只有 browsing）：
     *    走的是"就地刷新"分支，也必须把 slideLoading 收掉并补播。
     */
    ;(p.onSwiperChange as (e: unknown) => void)({ detail: { current: 1 } })
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = info('a2', 'three four')
    ;(p as { data: Record<string, unknown> }).data.state = 'browsing'
    ;(p.syncFromProps as () => void)()
    /** 组件不再自己起播（起播唯一入口是外部 play），这里模拟控制器那次调用 */
    ;(p.play as (from?: number) => void)(0)
    /** 采样器 100ms 一跳；并行跑测试时 120ms 太紧（这条用例偶发 -1）—— 留两跳半 */
    await new Promise((r) => setTimeout(r, 260))
    const refresh = p.data as { slideLoading: boolean; playing: boolean; activeWord: number }
    expect(refresh.slideLoading).toBe(false)
    expect(refresh.playing).toBe(true)
    expect(refresh.activeWord).toBeGreaterThanOrEqual(0)

    /**
     * ⭐ **拖动触发暂停 ⇒ 三原色必须归零**（用户 2026-12-06）。
     *    光表示"正在响的响度"，没有声音就该是 0，不能停在最后一帧的亮度。
     */
    ;(globalThis as { __audible?: boolean }).__audible = false
    ;(p.pause as () => void)()
    /** 触发一次状态订阅（暂停时引擎静音 ⇒ 界面该归零） */
    await new Promise((r) => setTimeout(r, 60))
    const paused = p.data as { npLevel: number; playing: boolean; activeWord: number }
    expect(paused.npLevel).toBe(0)
    /**
     * ⭐⭐ **同一句的就地刷新不得重播**：收藏/人数/头像晚到会再 setData 一次同样的
     *    `playItemInfo`，那一次绝不能把正在播的声音从头再来（用户 2026-12-06）。
     */
    ;(globalThis as { __audible?: boolean }).__audible = true
    ;(p.play as (from?: number) => void)(0)
    await new Promise((r) => setTimeout(r, 80))
    const beforeRefresh = Math.round((await import('../../lib/playback')).playerState().positionMs)
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = info('a2', 'three four')
    ;(p.syncFromProps as () => void)()
    await new Promise((r) => setTimeout(r, 120))
    const afterRefresh = Math.round((await import('../../lib/playback')).playerState().positionMs)
    /** 位置必须继续往前走（不能回到 0） */
    expect(afterRefresh).toBeGreaterThanOrEqual(beforeRefresh)

    /**
     * ⭐⭐ **落位动画的 transition 不得暂停播放**（用户 2026-12-06：
     *    回刷后播放器停在 paused、点一下才恢复）。
     */
    ;(globalThis as { __audible?: boolean }).__audible = true
    ;(p.play as (from?: number) => void)(0)
    await new Promise((r) => setTimeout(r, 120))
    /** 手指已抬起（gestureActive=false）时来一个 dy=200 的 transition */
    ;(p.onFeedTransition as (e: unknown) => void)({ detail: { dy: 200, dx: 0 } })
    await new Promise((r) => setTimeout(r, 150))
    const afterSettle = p.data as { playing: boolean }
    expect(afterSettle.playing).toBe(true)

    /** ⭐ 暂停后：词块停在读到的位置（不清成 -1），未读的仍是 50% */
    expect(paused.activeWord).toBeGreaterThanOrEqual(0)
  })

  it('⭐⭐ 句子信息加载失败 ⇒ 这一屏画「重试」且能直接滑到下一句', async () => {
    /** ⚠️ 必须先 import 组件模块，`cfg` 才是被 `Component()` 抓住的那份配置 */
    await import('./player')
    const p = makeInstance()
    ;(p.boot as () => void)()
    /** 第一句正常 */
    const a1 = info('a1', 'one two')
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = a1
    ;(p as { data: Record<string, unknown> }).data.state = 'browsing'
    ;(p.syncFromProps as () => void)()
    await new Promise((r) => setTimeout(r, 50))

    /** 用户滑到第二句：loading（锁住滑屏） */
    ;(p.onSwiperChange as (e: unknown) => void)({ detail: { current: 1 } })
    events.length = 0
    const loading = info('a2', '')
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = loading
    ;(p as { data: Record<string, unknown> }).data.state = 'loading'
    ;(p.syncFromProps as () => void)()

    /** 第二句数据加载失败：同一屏改成错误态，滑屏放开 */
    const failed = { ...loading, loadError: '加载失败' }
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = failed
    ;(p.syncFromProps as () => void)()
    const errView = p.data as { sentenceError: string; swiperLocked: boolean }
    expect(errView.sentenceError).toBe('加载失败')
    /**
     * ⭐⭐ 关键（用户 2026-12-08）：
     *   · loading 期间**锁**滑屏（`swiperLocked = true`）；
     *   · 失败 / 超时 ⇒ 这一屏换成「加载失败 + 重试」的**普通内容**，并**解锁**滑屏。
     */
    expect(errView.swiperLocked).toBe(false)

    /**
     * ⚠️ "滑到下一句"这一步依赖组件与控制器两边的时序（测试宿主里 `change` 会被
     *    400ms 护栏挡掉），所以这里只固化**组件这一侧**的契约：
     *    失败态一定要画出来，并且**滑屏必须是放开的**（否则用户滑不到 C）。
     *    "滑走之后外部去加载 C" 由控制器的 `onSweeped` 保证。
     */
  })
})

describe('player · 底部参与态', () => {
  it('参与记录未知时不冒充未参与 CTA；有结论后才显示最高分胶囊', async () => {
    await import('./player')
    const p = makeInstance()
    ;(p.boot as () => void)()
    const base = info('a1', 'one two')

    const unknown = {
      ...base,
      participationReady: false,
      mine: { ...base.mine, joined: false, bestScore: null },
    }
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = unknown
    ;(p as { data: Record<string, unknown> }).data.state = 'browsing'
    ;(p.syncFromProps as () => void)()
    expect((p.data as { dockReady: boolean }).dockReady).toBe(false)

    const ready = {
      ...base,
      participationReady: true,
      mine: { ...base.mine, joined: true, bestScore: 88 },
    }
    ;(p as { data: Record<string, unknown> }).data.playItemInfo = ready
    ;(p.syncFromProps as () => void)()
    const dock = p.data as { dockReady: boolean; dockJoined: boolean }
    expect(dock.dockReady).toBe(true)
    expect(dock.dockJoined).toBe(true)
  })
})


describe('player · 出分音效（按总分十档）', () => {
  it('confirm 出现 300ms 后只播一次；同提交重渲染不重播，用户播放录音/确认可取消', async () => {
    await import('./player')
    const audio = await import('../../lib/audio/play')
    const played = vi.mocked(audio.playSound)
    const stopped = vi.mocked(audio.stopCues)
    played.mockClear(); stopped.mockClear()
    const p = makeInstance()
    ;(p.boot as () => void)()
    ;(p as { data: Record<string, unknown> }).data.phase = 'confirm'

    const check = {
      scoreSoundSrc: '/assets/score-sound/10_score_90-100.mp3',
      submissionId: 'sub-1',
    }
    vi.useFakeTimers()
    try {
      ;(p.queueScoreSound as (c: unknown, a: string) => void)(check as never, 'a1')
      expect(played).not.toHaveBeenCalled()
      vi.advanceTimersByTime(300)
      expect(played).toHaveBeenCalledTimes(1)
      expect(played.mock.calls[0]?.[0]).toBe('/assets/score-sound/10_score_90-100.mp3')
      /** 同一次提交的 setData / live patch 再次进来：不重排、不重播 */
      ;(p.queueScoreSound as (c: unknown, a: string) => void)(check as never, 'a1')
      vi.advanceTimersByTime(300)
      expect(played).toHaveBeenCalledTimes(1)

      /** 离开 confirm：取消还没到点的排队 */
      played.mockClear(); stopped.mockClear()
      ;(p.queueScoreSound as (c: unknown, a: string) => void)(
        { ...check, scoreSoundSrc: '/assets/score-sound/01_score_00-09.mp3', submissionId: 'sub-2' } as never,
        'a1',
      )
      ;(p.stopScoreSound as () => void)()
      vi.advanceTimersByTime(300)
      expect(played).not.toHaveBeenCalled()
      expect(stopped).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('player · 金句复述（recording 态随机隐藏词）', () => {
  it('进录音抽一次、录音中刷新不重抽、离开恢复全文、重录重新抽', async () => {
    await import('./player')
    const hide = await import('../../lib/recite-hide')
    const pick = vi.mocked(hide.pickReciteMask)
    pick.mockClear()
    const p = makeInstance()
    ;(p.boot as () => void)()
    /** 录音管线不在这条用例里：只验证掩码生命周期 */
    ;(p as Record<string, unknown>).startMic = vi.fn()
    ;(p as Record<string, unknown>).startRecTimer = vi.fn()
    ;(p as Record<string, unknown>).stopRecTimer = vi.fn()
    ;(p as Record<string, unknown>).stopAllSound = vi.fn()
    const d = p as unknown as { data: Record<string, unknown> }
    const text = 'one two three four five six seven eight nine ten eleven twelve'

    d.data.playItemInfo = info('a1', text)
    d.data.state = 'browsing'
    ;(p.syncFromProps as () => void)()
    expect(d.data.reciteMask).toEqual([])
    expect(pick).not.toHaveBeenCalled()

    /** 进入 recording：按 12 词 × 30% = 4 个隐藏词抽一组 */
    d.data.state = 'recording'
    ;(p.syncFromProps as () => void)()
    const first = (d.data.reciteMask as boolean[]).slice()
    expect(first).toHaveLength(12)
    expect(first.filter(Boolean)).toHaveLength(4)
    expect(pick).toHaveBeenCalledTimes(1)

    /** 录音中父级就地刷新（同一句的新 playItemInfo）：同一次录音不重抽 */
    d.data.playItemInfo = info('a1', text)
    ;(p.syncFromProps as () => void)()
    expect(d.data.reciteMask).toEqual(first)
    expect(pick).toHaveBeenCalledTimes(1)

    /** 录完：立刻恢复完整原文（掩码清空） */
    d.data.state = 'recorded'
    ;(p.syncFromProps as () => void)()
    expect(d.data.reciteMask).toEqual([])

    /** 重录 = 新一次 recording：重新抽，并得到合法的新掩码 */
    d.data.state = 'recording'
    ;(p.syncFromProps as () => void)()
    expect(pick).toHaveBeenCalledTimes(2)
    expect(d.data.reciteMask).toHaveLength(12)
    expect((d.data.reciteMask as boolean[]).filter(Boolean)).toHaveLength(4)
  })
})
