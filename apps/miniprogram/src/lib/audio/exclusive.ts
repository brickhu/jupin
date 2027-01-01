/**
 * ⭐ **内容音频互斥的统一停声入口**。
 *
 * 全站的内容音频有三条通道：
 *   · 用户录音（Web Audio 旁路，低版本回退 InnerAudioContext）—— user-voice-channel；
 *   · 词 / 词典 / 标准音回退（InnerAudioContext 单例）—— play.ts；
 *   · 提示音 / 音效（Web Audio cue 或独立 InnerAudioContext）—— play.ts。
 *
 * 任何一路要出声之前都先调这里：停声 + 作废在途请求，避免“点了词音、用户录音还在播”。
 * ⚠️ 标准音 WebAudio 的暂停 / 恢复状态由 `lib/player.ts` 管：这里不直接 stopWebAudio，
 *    否则会把它从 paused 落成 idle，浮层关闭后无法按原位置恢复。
 */
import { stopAudio, stopCues } from './play'
import { stopUserVoiceChannel } from './user-voice-channel'

export function stopVoiceAndWordAudio(): void {
  stopUserVoiceChannel()
  stopAudio()
  stopCues()
}
