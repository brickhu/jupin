/**
 * ⭐⭐ **播放单元的唯一对外入口**（用户 2026-12-06 定的形态）。
 *
 * 一个播放单元 = **三个内部文件**，自成闭环，脱离宿主页面也能独立工作：
 *
 * | 文件 | 是什么 |
 * |---|---|
 * | `lib/audio/play.ts` | **音频引擎**：唯一的 `InnerAudioContext` 单例（放 / 停 / 定位 / 缓冲） |
 * | `lib/player.ts` | **播放状态机**：idle / loading / playing / paused / error + 位置与词下标 |
 * | `lib/playback/guard.ts` | **中断守卫**：切后台 / 回前台 / 系统音频打断 / 被平台暂停 |
 *
 * ## 约定
 *
 * · 页面 / 组件**只 import 这里**，不要直接摸上面三个内部文件
 *   （它们是"这个单元的零件"，改了不需要通知使用方）；
 * · 对外只暴露两类东西：**控制接口**（play / pause / resume / stop / resync）
 *   与**事件**（`subscribePlayer` 的状态广播）；
 * · 这一层**不认识页面**：没有页面也能播、能停、能报错。
 *   反过来，宿主通过控制接口 + 订阅与它联动（切屏、浮层、录音都只是调用方）。
 *
 * ⚠️ `lib/audio/play.ts` 里还有几个**引擎级**的旁路（提示音 beep / ding、词卡试听）：
 *    它们也属于"音频输出"这件事，一并从这里出 —— 使用方不必知道底下是同一个 context。
 */
import { bindPlaybackGuard } from './guard'

/* ── 控制接口（播放状态机） ───────────────────────────────── */
export {
  playTrack,
  pause,
  resumeByUser,
  stop,
  retryTrack,
  resyncFromAudio,
  updateTrackTiming,
  playerState,
  playerDurationMs,
  subscribePlayer,
  pauseReason,
  hasTrack,
} from '../player'
export type { PlayerState, PlayerStatus } from '../player'

/* ── 事件 / 状态广播 ─────────────────────────────────────── */
export { bindPlaybackGuard, resyncAfterForeground } from './guard'

/* ── 引擎级（同一个 InnerAudioContext） ──────────────────── */
export {
  playAudioUrl,
  pauseAudio,
  resumeAudio,
  stopAudio,
  stopAndResetAudio,
  isAudioPlaying,
  playbackTime,
  currentAudioDuration,
  currentAudioSrc,
  currentAudioBuffered,
  isFullyBuffered,
  setBufferingHandler,
  setAudioStartHandler,
  setAudioProgressHandler,
  stopCues,
  playBeep,
  playDing,
} from '../audio/play'
export type { PlaySegment } from '../audio/play'

/** 内容音频互斥：停用户录音（含在途请求）、词/词典音、提示音。 */
export { stopVoiceAndWordAudio } from '../audio/exclusive'

/**
 * ⭐ **初始化**：绑定中断守卫。`app.onLaunch` 调一次（幂等）。
 * ⚠️ 放在这里而不是"第一次播放时偷偷绑"：后台事件从启动起就该生效。
 */
export function initPlayback(): void {
  bindPlaybackGuard()
}
