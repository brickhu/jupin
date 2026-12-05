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
 * · 自动暂停（切页/浮层/离开前台）记在 `autoPaused` 里：**只有它**会被
 *   `autoResume()` 恢复。用户自己点的暂停不会被页面切回来自动播。
 */

import {
  currentAudioDuration,
  pauseAudio,
  playbackTime,
  playAudioUrl,
  resumeAudio,
  stopAudio,
} from './audio/play'

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering'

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
  /** 是否是我们**自动**暂停的（只有它会自动恢复） */
  autoPaused: boolean
}

const IDLE: PlayerState = {
  status: 'idle',
  articleId: '',
  positionMs: 0,
  wordIndex: -1,
  words: 0,
  autoPaused: false,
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
    next.autoPaused === state.autoPaused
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

/** 订阅播放器状态；返回取消订阅的函数 */
export function subscribePlayer(fn: (s: PlayerState) => void): () => void {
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
function startTicker(): void {
  stopTicker()
  ticker = setInterval(() => {
    if (!track || state.status !== 'playing') return
    const ms = Math.round(playbackTime() * 1000)
    if (ms <= state.positionMs) return
    let idx = state.wordIndex
    const n = track.words
    /** 有逐词时间戳就用它；条数对不上（老时间戳文件）⇒ 等分估 */
    if (track.starts && track.starts.length === n) {
      idx = -1
      for (let i = 0; i < n; i++) if (ms >= (track.starts[i] ?? 0)) idx = i
    } else if (track.durationMs > 0) {
      idx = Math.min(n - 1, Math.floor((ms / track.durationMs) * n))
    }
    const done = track.durationMs > 0 && ms >= track.durationMs - 60
    emit({ positionMs: ms, wordIndex: done ? n : idx })
    if (done) stop()
  }, 100)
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
  emit({ status: 'loading', articleId: t.articleId, positionMs: from, wordIndex: -1, words: t.words, autoPaused: false })
  try {
    await playAudioUrl(
      t.src,
      '标准音',
      () => stop(),
      from > 0 ? { startMs: from, endMs: t.durationMs > 0 ? t.durationMs : from + 600_000 } : undefined,
    )
  } catch {
    stop()
    throw new Error('播放失败')
  }
  if (!track || track.articleId !== t.articleId) return
  emit({ status: 'playing', positionMs: from })
  startTicker()
}

/** 用户主动暂停（点在播的那一句）：**不会被页面切回来自动恢复** */
export function pauseByUser(): void {
  if (state.status !== 'playing') return
  pauseAudio()
  stopTicker()
  emit({ status: 'paused', autoPaused: false })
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
    emit({ status: 'paused', autoPaused: true })
    return
  }
  if (state.status === 'paused' && !state.autoPaused) {
    /** 用户已暂停：标记成"这也是自动暂停"，这样回来时**保持暂停**而不是被忽略 */
    emit({ autoPaused: true })
  }
}

/** 用户主动恢复（再点一下那句）：与 `autoResume` 同一件事，但不看 `autoPaused` */
export function resumeByUser(): void {
  if (state.status !== 'paused') return
  resumeAudio()
  emit({ status: 'playing', autoPaused: false })
  startTicker()
}

/** 自动恢复（返回本页 / 关掉最后一个浮层时） */
export function autoResume(): void {
  if (state.status !== 'paused' || !state.autoPaused) return
  if (overlayDepth > 0) return
  resumeAudio()
  emit({ status: 'playing', autoPaused: false })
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
