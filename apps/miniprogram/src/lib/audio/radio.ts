/**
 * ⭐ 首页「刷句子」时的背景乐电台（B306，用户 2026-12-18 定）。
 *
 * ## 它是什么
 *
 * 一条**全首页共用**的循环纯音乐（`radio-loop.mp3`）—— 像一个小 radio：
 *  · 默认开；用户点底部「♪ 背景乐 开 / 关」小胶囊可以单独播放 / 暂停；
 *  · 换句子**不重启**：音乐的位置只跟「离开首页 / 被覆盖态暂停」有关；
 *  · 只属于首页 feed。离开首页 / 切后台 → 停；回来 → 按开关接着上次的位置。
 *
 * ## 什么时候才真的出声（`wanted()`）
 *
 *     on（用户开关） && inFeed（首页可见） && browsing（浏览态） && !interrupted
 *
 * · **录音态绝不能响**：进 recording / recorded / checking / confirm → `browsing=false`
 *   ⇒ 立刻停。否则会被麦克风原样录进去（§7.2：开始录音前必须把正在响的声音全停掉）。
 * · 切后台 / 系统音频打断：`radioLeaveFeed()` / `radioInterrupt()` ⇒ 停。
 * · 回浏览态 / 回前台：电台自己的开关还开着 ⇒ 自动续上（原声仍按 guard：不自动续播）。
 *
 * ## 让位（duck）
 *
 * 标准音 / 录音回放 / 提示音 / 词典发音在响时，背景乐只**轻微压低**到 `DUCK_VOLUME`
 * （仍能听见；2026-12-18 用户反馈「一说话，就停止了」—— 不能压到近乎无声），
 * 结束后回到 `BASE_VOLUME`。判断来自三个音频内核的现状（WebAudio 标准音、
 * WebAudio 录音旁路、WebAudio 音效、InnerAudioContext）—— 它们没有统一的「正在出声」事件，
 * 所以**只有背景乐自己在响时**每 `DUCK_POLL_MS` 看一眼，平时没有定时器。
 *
 * ⚠️ 不能为了 duck 去改各路的播放状态机（它们各有各的异步窗口）；这里只读它们的只读状态。
 * ⚠️ 音量只动背景乐自己的 gain，不碰标准音 / 录音回放。
 */
import { isAudioPlaying } from './play'
import {
  hasActiveWebAudioCues,
  playWebAudioLoop,
  setWebAudioLoopVolume,
  stopWebAudioLoop,
  voicePlayerStatus,
  webAudioLoopDurationMs,
  webAudioLoopElapsedMs,
  webAudioLoopStatus,
  webAudioDiag,
  webAudioStatus,
} from './webaudio'

/** 包内路径（和提示音一样放主包 assets/；只有首页用，但首页就是首屏） */
export const RADIO_SRC = '/assets/radio-loop.mp3'
/** 用户在首页的开关选择（本机持久化；没存过 = 默认开） */
const PREF_KEY = 'jushuo.radio.on'

/**
 * 音量（线性增益，0~1）。
 * 素材本身 RMS ≈ −22 dBFS；0.2 ⇒ 播出来的均方根 ≈ −36 dBFS（比标准音轻约 16dB）。
 * 说话时只压到 0.12 ⇒ ≈ −41 dBFS（比基准轻约 4dB，仍然听得到）。
 */
const BASE_VOLUME = 0.2
const DUCK_VOLUME = 0.12
/** 只看一眼「别人是不是在响」—— 120ms 以内压下去 / 回上来就够，且只在播放中轮询 */
const DUCK_POLL_MS = 120

/** 用户开关（默认开）。读不到存储就按默认开。 */
function readOn(): boolean {
  try {
    const raw = wx.getStorageSync(PREF_KEY)
    if (raw === '' || raw === null || raw === undefined) return true
    return raw !== false && raw !== 0 && raw !== '0'
  } catch {
    return true
  }
}

let on = readOn()
/** 首页此刻可见（onShow ↔ onHide） */
let inFeed = false
/** 处在浏览态（loading / browsing）还是整屏覆盖态（recording / recorded / checking / confirm） */
let browsing = true
/** 被系统音频打断（来电 / 闹钟 / 别的 App 抢音频） */
let interrupted = false
/** 上次停的时候播到哪（毫秒，取模后的循环内位置）—— 恢复时接着放 */
let savedMs = 0

let starting = false
/** 起播的代次：等待解码时被停掉 / 又发起新的 ⇒ 旧的那次回来直接作废 */
let seq = 0
let duckTimer: ReturnType<typeof setInterval> | null = null
let ducked: boolean | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let retryCount = 0

export function radioIsOn(): boolean {
  return on
}

function wanted(): boolean {
  return on && inFeed && browsing && !interrupted
}

/** 有没有别的音频在响（背景乐要让位）。⚠️ 只读状态，不触发任何播放 / 停止。 */
function othersPlaying(): boolean {
  return (
    webAudioStatus() === 'playing' ||
    voicePlayerStatus() === 'playing' ||
    hasActiveWebAudioCues() ||
    isAudioPlaying()
  )
}

function applyVolume(): void {
  const next = othersPlaying()
  if (ducked === next) return
  ducked = next
  setWebAudioLoopVolume(next ? DUCK_VOLUME : BASE_VOLUME)
}

function stopDuckTimer(): void {
  if (duckTimer !== null) {
    clearInterval(duckTimer)
    duckTimer = null
  }
  ducked = null
}

/**
 * 轮询两件事：
 *  ① 别人响了 → 压到 DUCK；别人停了 → 回 BASE；
 *  ② 循环源意外不在了（平台把 context 挂起 / 某基础库不认 loop）而电台还想放 → 重新 sync。
 */
function tick(): void {
  if (!wanted()) {
    sync()
    return
  }
  if (webAudioLoopStatus() === 'playing') {
    /**
     * ⚠️ InnerAudioContext（词典发音等）可能把共享的 WebAudioContext 挂起 ——
     *    声音没了但 loopStatus 还是 playing。没有别的音在响时重起一次：
     *    playWebAudioLoop 起播前会 ensureRunning，把 context 叫醒。
     */
    if (webAudioDiag().state === 'suspended' && !othersPlaying()) {
      stopNow()
      sync()
      return
    }
    applyVolume()
    return
  }
  if (!starting) sync()
}

function ensureDuckTimer(): void {
  if (duckTimer === null) duckTimer = setInterval(tick, DUCK_POLL_MS)
}

/** 电台对外的「立即看一眼」—— 原声开始 / 暂停时由页面同步调一下，不用等轮询那一跳。 */
export function radioSyncVolume(): void {
  if (wanted() && webAudioLoopStatus() === 'playing') applyVolume()
}

function rememberOffset(): void {
  if (webAudioLoopStatus() !== 'playing') return
  const duration = webAudioLoopDurationMs()
  const elapsed = webAudioLoopElapsedMs()
  savedMs = duration > 0 ? Math.round(elapsed % duration) : Math.round(elapsed)
}

/** 停掉当前这一声（位置留在 savedMs）。幂等：本来就没在放也安全。 */
function stopNow(): void {
  rememberOffset()
  seq += 1
  starting = false
  stopDuckTimer()
  /** ⚠️ 不管当时是不是在响都要调：它同时让还在解码的旧代次作废 */
  stopWebAudioLoop()
}

async function beginPlay(): Promise<void> {
  if (starting) return
  starting = true
  const my = ++seq
  try {
    /** 先按「别人是否在响」定好起播音量，再真正出声（避免前 120ms 的残留音量） */
    ducked = null
    applyVolume()
    await playWebAudioLoop(RADIO_SRC, savedMs)
    if (my !== seq) return
    if (!wanted()) {
      stopNow()
      return
    }
    retryCount = 0
    applyVolume()
    ensureDuckTimer()
  } catch (err) {
    if (my === seq) {
      console.warn('[radio] 背景乐起播失败', err)
      /** 起播失败（解码瞬时失败等）—— 还想要就隔一会儿再试，最多两次 */
      if (wanted() && retryCount < 2) {
        retryCount += 1
        if (retryTimer === null) {
          retryTimer = setTimeout(() => {
            retryTimer = null
            if (wanted()) sync()
          }, 600)
        }
      }
    }
  } finally {
    if (my === seq) starting = false
  }
}

/** 唯一的「该响还是该停」决策入口。幂等，哪里状态变了都调它。 */
function sync(): void {
  if (!wanted()) {
    stopNow()
    return
  }
  if (webAudioLoopStatus() === 'playing') {
    ensureDuckTimer()
    applyVolume()
    return
  }
  if (starting) return
  void beginPlay()
}

/** 用户点开关：翻转 + 存本机 + 立刻生效。返回新的开关状态。 */
export function radioToggle(): boolean {
  on = !on
  retryCount = 0
  try {
    wx.setStorageSync(PREF_KEY, on ? '1' : '0')
  } catch {
    /* 存不了只影响下次进来记不住，不影响这次 */
  }
  sync()
  return on
}

/** 首页 onShow：可见了。 */
export function radioEnterFeed(): void {
  inFeed = true
  interrupted = false
  retryCount = 0
  sync()
}

/** 首页 onHide / onUnload：离开 feed（含切后台）→ 停，记下位置。 */
export function radioLeaveFeed(): void {
  inFeed = false
  sync()
}

/**
 * 首页播放器切态：loading / browsing 算在刷句子；其余（录音 / 已录 / 检测 / confirm）停。
 * ⚠️ 录音前必须停 —— 麦克风在旁边，BGM 会被原样录进去。
 */
export function radioSetBrowsing(value: boolean): void {
  if (browsing === value) return
  browsing = value
  retryCount = 0
  sync()
}

/** 系统音频打断开始（guard 调用）→ 停。 */
export function radioInterrupt(): void {
  interrupted = true
  sync()
}

/** 系统音频打断结束（guard 调用）→ 若电台开关还开着就接着放。 */
export function radioResumeAfterInterrupt(): void {
  interrupted = false
  sync()
}
