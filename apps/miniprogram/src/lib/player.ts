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
 * · **谁暂停的**记在 `pausedBy` 里：`'auto'`（切页/浮层）只被 `autoResume()` 恢复、
 *   `'gesture'`（滑动过阈值）只被 `resumeFromGesture()` 恢复、
 *   `'user'`（用户点的）**任何自动入口都不会把它播起来**。
 */

import { trackComplete, trackPlay } from './behaviors'
import {
  currentAudioDuration,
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
   * ⭐ **谁暂停的**（只有对应的恢复入口才会把它接着播）：
   *   · `'user'`    用户点的暂停 —— 页面切回来**不该**自动响；
   *   · `'auto'`    浮层 / 二级页 / 切后台 —— 回到本页或关掉浮层时恢复；
   *   · `'gesture'` 滑动过阈值（顶栏隐藏）—— **回弹到原句**才恢复，翻页则丢弃。
   * ⚠️ 之前用一个布尔 `autoPaused` 表达，手势暂停只能绕过播放器直接 pause，
   *    于是播放器状态还停在 playing、回弹时恢复入口根本不触发（用户 2026-12-05 报的）。
   */
  pausedBy: '' | 'user' | 'auto' | 'gesture'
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
  pausedBy: '',
  error: '',
  level: 0,
  hasEnvelope: false,
}

let state: PlayerState = { ...IDLE }
let track: Track | null = null
let ticker: ReturnType<typeof setInterval> | null = null
/** 浮层嵌套计数：>0 表示有浮层盖着，恢复要等最后一个关掉 */
let overlayDepth = 0
const listeners = new Set<(s: PlayerState) => void>()

function emit(patch: Partial<PlayerState>): void {
  const next = { ...state, ...patch }
  if (
    next.status === state.status &&
    next.articleId === state.articleId &&
    next.positionMs === state.positionMs &&
    next.wordIndex === state.wordIndex &&
    next.words === state.words &&
    next.pausedBy === state.pausedBy &&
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
 * ⭐⭐ **切后台 / 回前台：播放器自己处理**（用户 2026-12-05 定）。
 *
 * ⚠️ 这些事件是 **App 级**的，和页面无关 —— 所以放在播放器里，
 *    任何页面都不需要写 `onHide` 里的暂停代码，也不会漏。
 * ⚠️ 只在**第一次订阅**时注册（订阅 = 有人在用播放器），
 *    这样单测 import 这个模块时不会去碰 `wx`。
 * ⚠️ 只恢复**自动暂停**：用户自己点的暂停，回前台不该自己响（见 `pausedBy`）。
 */
let appLifecycleBound = false
function bindAppLifecycle(): void {
  if (appLifecycleBound) return
  appLifecycleBound = true
  try {
    if (typeof wx.onAppHide === 'function') wx.onAppHide(() => autoPause())
    if (typeof wx.onAppShow === 'function') wx.onAppShow(() => autoResume())
  } catch {
    /* 老基础库没有这两个 API：退化成"页面自己调"，不影响主流程 */
  }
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

function startTicker(): void {
  stopTicker()
  ticker = setInterval(() => {
    if (!track || state.status !== 'playing') return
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
  emit({ status: 'loading', articleId: t.articleId, positionMs: from, wordIndex: -1, words: t.words, pausedBy: '', error: '' })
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
    emit({ status: 'error', error: msg, pausedBy: '' })
    return
  }
  if (!track || track.articleId !== t.articleId) return
  /**
   * ⚠️ 墙钟要**从真正出声那一刻**起算：取音/缓冲可能花几百毫秒，
   *    提前起算会把位置算快（高亮与光都跑在声音前面）。
   */
  resetClock(from)
  emit({ status: 'playing', positionMs: from, hasEnvelope: t.frameMs > 0 && t.levels.length > 0 })
  startTicker()
  /** ⭐ 真的出声了才计播放量（`onPlay` 的 resolve 就是"出声"本身） */
  trackPlay(t.articleId)
}

/** 用户主动暂停（点在播的那一句）：**不会被页面切回来自动恢复** */
export function pauseByUser(): void {
  if (state.status !== 'playing') return
  pauseAudio()
  stopTicker()
  emit({ status: 'paused', pausedBy: 'user' })
}

/** **手势暂停**：滑动过了顶栏隐藏的阈值。回弹到原句时由 `resumeFromGesture()` 恢复。 */
export function pauseForGesture(): void {
  if (state.status !== 'playing') return
  pauseAudio()
  stopTicker()
  emit({ status: 'paused', pausedBy: 'gesture' })
}

/** 手势回弹到原句 ⇒ 从原处继续（只认手势暂停，用户自己的暂停不动它） */
export function resumeFromGesture(): void {
  if (state.status !== 'paused' || state.pausedBy !== 'gesture') return
  resumeAudio()
  emit({ status: 'playing', pausedBy: '' })
  startTicker()
}

/**
 * **自动暂停**：浮层 / 二级页 / 离开前台。
 *
 * ⚠️ 只有这种暂停会被 `autoResume()` 恢复 —— 用户自己点的暂停，页面切回来时不自动播。
 */
export function autoPause(): void {
  if (state.status === 'playing') {
    pauseAudio()
    stopTicker()
    emit({ status: 'paused', pausedBy: 'auto' })
  }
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

/** 当前失败的曲目（界面「重试」要知道有没有可重试的东西） */
export function hasTrack(): boolean {
  return track !== null
}

/** 用户主动恢复（再点一下那句）：不看 `pausedBy` 是哪一类 */
export function resumeByUser(): void {
  if (state.status !== 'paused') return
  resumeAudio()
  emit({ status: 'playing', pausedBy: '' })
  startTicker()
}

/** 自动恢复（返回本页 / 关掉最后一个浮层时） */
export function autoResume(): void {
  if (state.status !== 'paused' || state.pausedBy !== 'auto') return
  if (overlayDepth > 0) return
  resumeAudio()
  emit({ status: 'playing', pausedBy: '' })
  startTicker()
}

/** 停止：清空位置与曲目（换句 / 切状态 / 播完） */
export function stop(): void {
  stopTicker()
  stopAudio()
  track = null
  overlayDepth = 0
  state = { ...IDLE }
  for (const fn of listeners) {
    try {
      fn(state)
    } catch {
      /* ignore */
    }
  }
}

/** 浮层打开（可嵌套）：第一次进浮层时自动暂停 */
export function enterOverlay(): void {
  overlayDepth++
  autoPause()
}

/** 浮层关闭：最后一个关掉时自动恢复 */
export function leaveOverlay(): void {
  /**
   * ⚠️ **没有被 enter 过的 leave 不能触发恢复**：同一个面板可能"关闭按钮 + bind:hide"
   *    各调一次（双路径），计数会一路减到负数，于是别的浮层还开着就恢复了。
   * ⇒ 只在计数真的从 >0 减到 0 时恢复。
   */
  if (overlayDepth <= 0) return
  overlayDepth--
  if (overlayDepth === 0) autoResume()
}

/** 这一句是不是当前曲目 */
export function isCurrent(articleId: string): boolean {
  return state.articleId === articleId && state.status !== 'idle'
}

/** 播放器里的总时长（`currentAudioDuration` 是秒） */
export function playerDurationMs(): number {
  return Math.round(currentAudioDuration() * 1000)
}
