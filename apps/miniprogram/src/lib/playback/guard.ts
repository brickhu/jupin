/**
 * ⭐⭐ **播放的中断守卫**（用户 2026-12-06 定的分层）。
 *
 * ## 分工（这一层就是"监听与判断"的全部归属）
 *
 * ```
 * lib/audio/play.ts      只管「把这段音频放出来 / 停掉」—— 单一 InnerAudioContext 单例
 * lib/player.ts         只管「播放状态机」：play / pause / resume / stop / 状态切换
 * lib/playback-guard.ts **所有外部事件**都收在这里：切后台、回前台、系统音频打断、被外部暂停
 * ```
 *
 * ⚠️⚠️ 播放器**不监听任何外部事件**：它只会被告知"该暂停了"或"该校时了"。
 *    这样单测里 import 播放器不必碰 `wx`，行为也不会随平台事件漂移。
 *
 * ## 口径（用户 2026-12-05 / 12-06 定）
 *
 * · 切后台 / 系统打断 / 被外部暂停 ⇒ **一律暂停**；
 * · 回前台 ⇒ **绝不自动续播**，只做两件事：校时、重挂 ticker
 *   （后台期间定时器会被挂起或清掉，不接上就是"声音在放、词块不动"）。
 */
import { isAudioPlaying, playbackTime, setExternalPauseHandler } from '../audio/play'
import { pause, playerState, resyncFromAudio } from '../player'
import { radioInterrupt, radioLeaveFeed, radioResumeAfterInterrupt } from '../audio/radio'

let bound = false

/**
 * 绑定所有外部事件。**App 级调用一次**（`app.ts` 的 `onLaunch`）。
 * ⚠️ 幂等：多次调用只有第一次生效。
 */
export function bindPlaybackGuard(): void {
  if (bound) return
  bound = true

  try {
    if (typeof wx.onAppHide === 'function')
      wx.onAppHide(() => {
        pause('auto')
        /** 背景乐电台也停（页面 onHide 一般也会调；幂等，多这一下防漏） */
        radioLeaveFeed()
      })
  } catch {
    /* 老基础库没有：不阻断启动 */
  }

  try {
    if (typeof wx.onAppShow === 'function') wx.onAppShow(() => resyncAfterForeground())
  } catch {
    /* 同上 */
  }

  try {
    /**
     * ⚠️ 系统音频打断（来电 / 闹钟 / 别的 App 抢音频 / 锁屏）。
     *    原声**刻意不注册恢复**：注意力已经不在句子上，突然出声比静音更吓人 ——
     *    恢复只能由用户点句子空白处。背景乐电台则按自己的开关在打断结束时续上。
     */
    const onBegin = (wx as unknown as { onAudioInterruptionBegin?: (cb: () => void) => void })
      .onAudioInterruptionBegin
    if (typeof onBegin === 'function')
      onBegin(() => {
        pause('auto')
        radioInterrupt()
      })
    const onEnd = (wx as unknown as { onAudioInterruptionEnd?: (cb: () => void) => void })
      .onAudioInterruptionEnd
    if (typeof onEnd === 'function') onEnd(() => radioResumeAfterInterrupt())
  } catch {
    /* 同上 */
  }

  /**
   * ⚠️ 平台把音频自己停住（系统打断、锁屏、音频会话被抢）时，`InnerAudioContext`
   *    只会回调一次 `onPause` —— 我们这边毫无状态通知，墙钟照走 ⇒ 静音空转。
   *    音频层分辨"是不是我们自己按的"，不是就通知到这里 ⇒ 转暂停。
   */
  setExternalPauseHandler(() => pause('auto'))
}

/**
 * 回到前台后的"接上"：只校时 / 重挂 ticker，**不主动开始播放**。
 * 音频若已经不在响，就转成暂停（等用户点）。
 */
export function resyncAfterForeground(): void {
  if (playerState().status !== 'playing') return
  if (!isAudioPlaying()) {
    pause('auto')
    return
  }
  resyncFromAudio()
  void playbackTime
}
