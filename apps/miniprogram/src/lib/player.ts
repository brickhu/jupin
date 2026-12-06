/**
 * ⭐⭐⭐ **全局播放器** —— 全站唯一的声音状态源（用户 2026-12-05 定）。
 *
 * ## 为什么要有这一层
 *
 * 之前是"页面各管一段"：`playingId` / `paused` / `activeWord` / `loadingId` /
 * `suspendReason` 五个字段分散在首页的 data 与 scratch 里，浮层、二级页、录音流程
 * 各自调一套 pause/stop，于是同一件事（"这一句现在播到哪"）有四五份判断，
 * 每个新场景都要再补一条规则 —— 补出来的就是"跳页词块全实""暂停变停止"这类 bug。
 *
 * ## 心智模型（用户原话）
 *
 *   小程序 = 一个播放器；
 *   句子浏览 = 这个播放器的**歌词展示**（`wordIndex` 就是"唱到哪个字"）；
 *   二级页 / 子面板 = 共享同一个播放器的调用方。
 *
 * ## 状态机（只有这四个状态，别再加）
 *
 *   idle ──load()──▶ loading ──▶ playing ⇄ paused
 *                               └──▶ buffering ──▶ playing
 *   任意状态 ──stop()──▶ idle
 *
 * · `paused` 与 `idle` 的区别是**位置还在**：暂停保留 `positionMs`，
 *   停止清零 —— 歌词视图据此决定"保留灰白"还是"全部回实"。
 * · **恢复只有一个入口**：`resumeByUser()`（用户点句子空白处）。
 *   切页 / 浮层 / 切后台 / 滑动过阈值都只会**暂停**，**一律不自动续播**（用户 2026-12-05 定）。
 */

import { trackComplete, trackPlay } from './behaviors'
import {
  currentAudioDuration,
  isAudioPlaying,
  pauseAudio,
  playbackTime,
  playAudioUrl,
  resumeAudio,
  stopAudio,
} from './audio/play'

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error'

export interface Track {
  articleId: string
  /** 本地可播地址（`ensureLocalAudio` 的结果） */
  src: string
  /** 逐词时间戳（毫秒）；没有就用等分估算 */
  starts: number[] | null
  /** 词数 */
  words: number
  /** 总时长（毫秒） */
  durationMs: number
  /** 逐词高亮里的响度包络（可空） */
  levels: number[]
  frameMs: number
}

export interface PlayerState {
  status: PlayerStatus
  articleId: string
  /** 播放位置（毫秒）—— 暂停时停在这里 */
  positionMs: number
  /**
   * 歌词"唱到第几个词"：
   *   -1 = 还没开始，`words` = 已经是"全部唱完/没开始"的哨兵
   */
  wordIndex: number
  /** 这一句的词数（视图判据需要） */
  words: number
  /**
   * ⭐ **音频加载/播放失败时的人话原因**（`error` 状态下才有值）。
   * ⚠️ 失败必须在**界面上**有状态，不能只写 console：用户听到的是"没声音"，
   *    而 console 他看不到。这是 `status === 'error'` 存在的唯一理由。
   */
  error: string
  /**
   * ⭐ **当前这一帧的响度（0..1）** —— 由包络（`track.levels`）按播放位置反查。
   * ⚠️ 为什么放在播放器里：位置只有它知道；页面自己起一个 40ms 定时器去读，
   *    一旦 `scratch.timing` 里没有这条（换屏/缓存命中路径不同）就永远读不到，
   *    表现就是"光不跟声音动"（用户 2026-12-05 真机反馈）。
   */
  level: number
  /** ⭐ 这一句有没有响度包络（没有就只能用呼吸动画，别画成一条静止的暗光） */
  hasEnvelope: boolean
}

const IDLE: PlayerState = {
  status: 'idle',
  articleId: '',
  positionMs: 0,
  wordIndex: -1,
  words: 0,
  error: '',
  level: 0,
  hasEnvelope: false,
}

let state: PlayerState = { ...IDLE }
let track: Track | null = null
let ticker: ReturnType<typeof setInterval> | null = null
/**
 * ⭐ **起播宽限**：`play()`/`resume()` 之后这段时间内**不做"外部停住"判定**。
 *    InnerAudioContext 的 paused 是异步翻的，立刻判会把正常起播当成交互中断。
 */
const GRACE_MS = 600
let lastSoundStartAt = 0
const listeners = new Set<(s: PlayerState) => void>()

function emit(patch: Partial<PlayerState>): void {
  const next = { ...state, ...patch }
  if (
    next.status === state.status &&
    next.articleId === state.articleId &&
    next.positionMs === state.positionMs &&
    next.wordIndex === state.wordIndex &&
    next.words === state.words &&
    next.error === state.error &&
    /**
     * ⭐ 响度单独判断：**变化够大就要 emit**（原来把条件写进"全部相等"那一串里，
     *    逻辑正好反了 —— 只有"level 变了 ≥0.02 且其它都没变"时才 return，
     *    于是真机上响度从头到尾没再更新，光只抖了第一下）。其余字段没变、level 也没大变化才不发。
     */
    Math.abs(next.level - state.level) < 0.02
  ) {
    return
  }
  state = next
  for (const fn of listeners) {
    try {
      fn(state)
    } catch {
      /* 单个订阅者出错不该影响别人 */
    }
  }
}

/**
 * ⭐⭐ **任何打断 = 暂停；恢复一律由用户手动触发**（用户 2026-12-05 / 12-06 定）。
 *
 * 覆盖三类打断（**全部只在 App 级注册一次**，页面不用各写一份、也不会漏）：
 *   ① **切后台**：`onAppHide`（回前台 `onAppShow` **刻意不注册**，不自动续播）；
 *   ② **系统音频打断**：`onAudioInterruptionBegin` —— 来电、闹钟、别的 App 抢音频、
 *      系统弹窗等。⚠️ `onAudioInterruptionEnd` 也**不建议自动续播**：
 *      用户那一刻的注意力已经不在句子上，突然出声更吓人；
 *   ③ 页面内弹层 / 跳页：由调用方显式 `pause()`（见 overlay-pause / 页面 onHide）。
 *
 * ⚠️ 这些事件是 **App 级**的，和页面无关 —— 所以放在播放器里。
 * ⚠️ 只在**第一次订阅**时注册（订阅 = 有人在用播放器），
 *    这样单测 import 这个模块时不会去碰 `wx`。
 * ⚠️ 恢复的入口只有一个：用户点句子空白处（`togglePlay`）。
 */
let appLifecycleBound = false
function bindAppLifecycle(): void {
  if (appLifecycleBound) return
  appLifecycleBound = true
  try {
    if (typeof wx.onAppHide === 'function') wx.onAppHide(() => pause('auto'))
  } catch {
    /* 老基础库没有这个 API：退化成"页面自己调"，不影响主流程 */
  }
  try {
    /**
     * ⭐⭐ **回到前台要"接上"播放器**（用户 2026-12-06：切回来逐词不跟随）。
     *
     * 场景：切后台时定时器会被挂起或直接清掉；回来后墙钟与 ticker 都可能已经脱节
     * ⇒ 声音还在放、词块却不动。这里**只做重挂与校时**，**不续播**（音频若已暂停就保持暂停）。
     */
    if (typeof wx.onAppShow === 'function') {
      wx.onAppShow(() => {
        if (state.status !== 'playing') return
        if (!isAudioPlaying()) {
          /** 后台期间被系统停掉了：状态转暂停，等用户点（不自动续播） */
          pause('auto')
          return
        }
        /** 定时器还活着 ⇒ 只校时；被清掉了 ⇒ 重挂 */
        resetClock(Math.round(playbackTime() * 1000))
        if (ticker === null) startTicker()
      })
    }
  } catch {
    /* 老基础库没有这个 API */
  }
  try {
    /**
     * ⚠️ 用 `onAudioInterruptionBegin`（没有内层 `wx.` 前缀那个老 API 也兼容不了：
     *    它们在基础库 2.x 起才有，取不到就跳过 —— 退化成"切后台那条"兜住大部分场景）。
     */
    const onBegin = (wx as unknown as { onAudioInterruptionBegin?: (cb: () => void) => void })
      .onAudioInterruptionBegin
    if (typeof onBegin === 'function') onBegin(() => pause('auto'))
  } catch {
    /* 拿不到就跳过 */
  }
}

/**
 * ⭐⭐ **回到前台后的"接上"**（用户 2026-12-06：切回来声音还在放、逐词不动）。
 *
 * 由 **App 级 `onShow`** 调用（`app.ts`）—— 不依赖播放器自己有没有注册成功：
 *   · 状态是 playing 但音频已经不在响 ⇒ 转暂停（不自动续播）；
 *   · 还在响 ⇒ 用真实音频位置校时，并把被后台清掉的 ticker 重新挂上。
 * ⚠️ 只校时/重挂，**绝不**主动开始播放。
 */
export function resyncAfterForeground(): void {
  if (state.status !== 'playing') return
  if (!isAudioPlaying()) {
    pause('auto')
    return
  }
  resetClock(Math.round(playbackTime() * 1000))
  if (ticker === null) startTicker()
}

/** 订阅播放器状态；返回取消订阅的函数 */
export function subscribePlayer(fn: (s: PlayerState) => void): () => void {
  bindAppLifecycle()
  listeners.add(fn)
  fn(state)
  return () => listeners.delete(fn)
}

export function playerState(): PlayerState {
  return state
}

function stopTicker(): void {
  if (ticker !== null) {
    clearInterval(ticker)
    ticker = null
  }
}

/**
 * 每 100ms 从播放器读一次位置 ⇒ 算"唱到第几个词"。
 *
 * ⚠️ 时钟只有 `InnerAudioContext.currentTime` 一个来源（`playbackTime()`）：
 *    另一条 `onTimeUpdate` 事件在真机上**只来一次**，依赖它会让歌词停在开头。
 * ⚠️ 暂停时不推进 —— 位置冻结，"唱到哪"就停在哪。
 */
/**
 * ⭐⭐ **位置时钟**（用户 2026-12-05：真机上光只抖一下就不动了）。
 *
 * ⚠️ 部分机型 `InnerAudioContext.currentTime` 会在起播后**停住不再增长**
 *    （同 `onTimeUpdate` 只来一次那个老问题）。位置一停 ⇒ 逐词高亮与响度包络全冻住，
 *    而声音其实一直在放。
 * ⇒ 用"**墙钟兜底**"：只要这一次读到的 `currentTime` 没有比上次更大，
 *    就按经过的毫秒自己往前走；一旦读到真实的更大值，立刻以真实值为准。
 */
let clockMs = 0
let clockAudioMs = -1
let clockAt = 0

function resetClock(fromMs = 0): void {
  clockMs = Math.max(0, Math.round(fromMs))
  clockAudioMs = -1
  clockAt = Date.now()
}

/** 当前播放位置（毫秒）—— 真实值优先，读不到就按墙钟推进 */
function currentMs(): number {
  const now = Date.now()
  const raw = Math.round(playbackTime() * 1000)
  if (raw > clockAudioMs) {
    clockAudioMs = raw
    clockMs = raw
  } else if (clockAt > 0) {
    clockMs += now - clockAt
  }
  clockAt = now
  return clockMs
}

/**
 * ⭐⭐ **冻结位置时钟**（用户 2026-12-06：切屏回来越点继续、逐词不动了）。
 *
 * ⚠️⚠️ 墙钟兜底把 `clockAt` 记成"上一次读位置的时间"。暂停期间 ticker 停了、
 *    `clockAt` 却还是旧的 —— 再恢复时第一帧会算出
 *    `clockMs += now - clockAt` = **暂停了多久就往前跳多久**：
 *    位置直接冲到句尾 ⇒ 逐词高亮再也跟不上（看起来就是"跟随失效"）。
 * ⇒ 暂停时必须把时钟**冻住**（`clockAt = 0` 表示"别再按墙钟推进"）。
 */
function freezeClock(): void {
  clockMs = currentMs()
  clockAt = 0
  clockAudioMs = -1
}

function startTicker(): void {
  stopTicker()
  ticker = setInterval(() => {
    if (!track || state.status !== 'playing') return
    /**
     * ⭐⭐ **音频被系统/外部暂停时，播放器状态也要跟着停**（用户 2026-12-06）。
     *
     * 场景：来电、别的 App 抢音频、iOS 音频会话被打断、锁屏 —— 这些情况下
     * `InnerAudioContext` 会**自己停住**（`paused === true`），但我们这边毫无通知，
     * 墙钟照走 ⇒ 界面继续"播"，其实是静音空转（高亮和光都跑在声音前面）。
     * ⇒ 每一帧先问一句"它还在出声吗"，不在就转成 `paused`（**不自动恢复**）。
     * ⚠️⚠️ **必须越过"起播宽限"再判**（`GRACE_MS`）：
     *    刚 `play()` / 从暂停 `resume` 的那几百毫秒里，`InnerAudioContext.paused`
     *    仍然是 true（异步生效）—— 那时判会把**正常起播误杀**，
     *    症状就是"点继续播放后高亮不动了"（ticker 被这一次误判停掉）。
     */
    if (state.positionMs > 0 && Date.now() - lastSoundStartAt > GRACE_MS && !isAudioPlaying()) {
      stopTicker()
      emit({ status: 'paused' })
      lastPauseReason = 'auto'
      return
    }
    const ms = currentMs()
    /** ⚠️ 只在"真的往回跳"时才挡（暂停后原地不动不该丢高亮；墙钟是单调的，这里几乎不会命中） */
    if (ms + 1 < state.positionMs) return
    let idx = state.wordIndex
    const n = track.words
    /** 有逐词时间戳就用它；条数对不上（老时间戳文件）⇒ 等分估 */
    if (track.starts && track.starts.length === n) {
      idx = -1
      for (let i = 0; i < n; i++) if (ms >= (track.starts[i] ?? 0)) idx = i
    } else if (track.durationMs > 0) {
      idx = Math.min(n - 1, Math.floor((ms / track.durationMs) * n))
    }
    /** ⭐ 响度：按当前帧反查包络（没有包络就是 0，页面会退回呼吸动画） */
    let level = 0
    if (track.frameMs > 0 && track.levels.length > 0) {
      const fi = Math.min(track.levels.length - 1, Math.max(0, Math.floor(ms / track.frameMs)))
      level = Math.max(0, Math.min(1, Number(track.levels[fi]) || 0))
    }
    const done = track.durationMs > 0 && ms >= track.durationMs - 60
    emit({ positionMs: ms, wordIndex: done ? n : idx, level })
    if (done) {
      /** ⭐ 播到结尾 = 完播（完播率的分子）。只有自然播完才算，手动停不算 */
      trackComplete(track.articleId)
      stop()
    }
  }, 50)
}

/**
 * ⭐ **装载并播放一句**（换曲目）。
 * ⚠️ 换曲目 = `idle` 之后重新开始，位置清零（与"暂停"是两回事）。
 */
export async function playTrack(t: Track, opts: { positionMs?: number } = {}): Promise<void> {
  stopTicker()
  stopAudio()
  track = t
  const from = Math.max(0, Math.round(opts.positionMs ?? 0))
  emit({ status: 'loading', articleId: t.articleId, positionMs: from, wordIndex: -1, words: t.words, error: '' })
  try {
    await playAudioUrl(
      t.src,
      '标准音',
      () => stop(),
      from > 0 ? { startMs: from, endMs: t.durationMs > 0 ? t.durationMs : from + 600_000 } : undefined,
    )
  } catch (err) {
    /**
     * ⭐⭐ **失败 = 一个正式状态**（用户 2026-12-05 问：「加载失败考虑了没有」）。
     *
     * ⚠️ 以前失败只 throw 给页面，页面在"自动播"那条路上**只写了 console.warn** ——
     *    用户看到的就是"打开没声音，也没有任何提示"。
     * ⇒ 现在进 `error` 状态：界面据此画「原声加载失败 · 重试」，
     *    **曲目保留**（`track` 不清），重试不必重新取音。
     */
    stopTicker()
    stopAudio()
    const msg = (err as Error)?.message || '音频加载失败'
    emit({ status: 'error', error: msg })
    return
  }
  if (!track || track.articleId !== t.articleId) return
  /**
   * ⚠️ 墙钟要**从真正出声那一刻**起算：取音/缓冲可能花几百毫秒，
   *    提前起算会把位置算快（高亮与光都跑在声音前面）。
   */
  resetClock(from)
  lastSoundStartAt = Date.now()
  emit({ status: 'playing', positionMs: from, hasEnvelope: t.frameMs > 0 && t.levels.length > 0 })
  startTicker()
  /** ⭐ 真的出声了才计播放量（`onPlay` 的 resolve 就是"出声"本身） */
  trackPlay(t.articleId)
}

/**
 * ⭐ **暂停**（保留播放位置）—— 用户点空白、浮层打开、切页、切后台、滑动过阈值都走这里。
 *
 * ⚠️ 播放器**没有任何自动恢复入口**：继续播放只能由用户点句子空白处（`resumeByUser`）。
 *    「暂停」与「停止」的区别仍然只有位置：暂停保留 `positionMs`，停止清零。
 */
export function pause(reason: 'user' | 'auto' | 'gesture' = 'user'): void {
  /**
   * ⚠️⚠️ **先无条件停音频**（用户 2026-12-06：切后台后声音还在响）。
   *
   * 原来的第一行是 `if (state.status !== 'playing') return` ——
   * 只要状态不是 playing（`loading` / `buffering` / 已经被别处 pause 过但音频还在响），
   * 这里就**直接返回，`pauseAudio()` 一次都没调**。而音频是独立于状态的：
   * 状态推断错一次，声音就会一直放着。
   * ⇒ 现在：音频**永远**停；只有"确实在播"时才需要改状态 / 发事件。
   */
  const wasAudible = state.status === 'playing' || state.status === 'buffering'
  pauseAudio()
  stopTicker()
  if (!wasAudible) {
    lastPauseReason = reason
    return
  }
  /** ⚠️ 先冻时钟再落状态：位置停在"暂停那一刻"，恢复时从这里继续 */
  freezeClock()
  emit({ status: 'paused', positionMs: clockMs })
  /**
   * ⚠️ 这里**只记原因、不记"要不要恢复"**：播放器没有自动恢复入口，
   *    无论谁按的暂停，恢复都只能由用户点句子空白处触发（用户 2026-12-06 定）。
   *    保留这个参数是为了调试时能一眼看出是谁打断的（切后台 / 系统音频打断 / 用户 / 手势）。
   */
  lastPauseReason = reason
}

/** 最近一次暂停是谁触发的（排查"怎么自己停了"用） */
let lastPauseReason: 'user' | 'auto' | 'gesture' = 'user'
export function pauseReason(): string {
  return lastPauseReason
}

/**
 * ⭐ **重试当前曲目**（`error` 状态下由界面上的「重试」调用）。
 *
 * ⚠️ 曲目信息（src / 词时间戳 / 时长）还在，所以重试只是"再播一次"，
 *    不需要页面重新取列表。⚠️ 没有曲目就什么都不做（返回 false）。
 */
export async function retryTrack(): Promise<boolean> {
  if (!track) return false
  await playTrack(track)
  return true
}

/**
 * ⭐⭐ **补上这一句的逐词时间戳 / 响度包络**（用户 2026-12-06：真机加载太慢）。
 *
 * ⚠️⚠️ 原来 `playSlide` 会**先等** `ensureTiming`（一次句子详情请求）再开播 ——
 *    那是一个完整 RTT，被算进了"点开/打开的声音延迟"里。
 *    ⇒ 现在先按"等分估算"开播（高亮/光已经有估的值），
 *      详情回来后用这个函数把真实数据换上去，下一帧就按真时间戳走。
 * ⚠️ 只对**当前这一句**生效（换句后到达的旧数据直接丢弃）。
 */
export function updateTrackTiming(
  articleId: string,
  env: { starts: number[]; frameMs: number; levels: number[] } | null,
): void {
  if (!track || !env || track.articleId !== articleId) return
  track = {
    ...track,
    starts: env.starts.length > 0 ? env.starts : null,
    frameMs: env.frameMs,
    levels: env.levels,
  }
}

/** 当前失败的曲目（界面「重试」要知道有没有可重试的东西） */
export function hasTrack(): boolean {
  return track !== null
}

/** ⭐ **唯一恢复入口**：用户点句子空白处。 */
export function resumeByUser(): void {
  if (state.status !== 'paused') return
  resumeAudio()
  /**
   * ⚠️ **从冻结的位置重新起算墙钟**（否则暂停时长会被算成播放进度，
   *    见 freezeClock 的说明 —— 那正是"继续播放后逐词不跟随"的原因）。
   */
  resetClock(state.positionMs)
  /** ⚠️ 宽限从这一刻重新计时（见 GRACE_MS） */
  lastSoundStartAt = Date.now()
  emit({ status: 'playing', positionMs: state.positionMs })
  startTicker()
}

/** 停止：清空位置与曲目（换句 / 切状态 / 播完） */
export function stop(): void {
  stopTicker()
  stopAudio()
  track = null
  state = { ...IDLE }
  for (const fn of listeners) {
    try {
      fn(state)
    } catch {
      /* ignore */
    }
  }
}

/** 这一句是不是当前曲目 */
export function isCurrent(articleId: string): boolean {
  return state.articleId === articleId && state.status !== 'idle'
}

/** 播放器里的总时长（`currentAudioDuration` 是秒） */
export function playerDurationMs(): number {
  return Math.round(currentAudioDuration() * 1000)
}
