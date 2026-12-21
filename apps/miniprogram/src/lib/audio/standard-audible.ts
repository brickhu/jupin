/**
 * ⭐ **这一句的标准音现在还在不在响**（player 采样器的兜底判据）。
 *
 * ⚠️ WebAudio 可用时，标准音只可能走 WebAudio 那一路 —— 只能用 `webAudioStatus()` 判断。
 *    不能用 `isAudioPlaying()`：它读的是**共用的 InnerAudioContext**，词典单词发音 /
 *    词典试听也会让它为真；若拿它兜底，已暂停的原声会被误判成"在播"，
 *    底部响度光 / 背景放大缩小就会被单词音带起来（B383）。
 *
 * ⚠️ 旧基础库没有 WebAudio 时才回退去问 InnerAudioContext。
 */

export interface StandardAudibleProbe {
  webAudioAvailable: () => boolean
  webAudioStatus: () => string
  /** `isAudioPlaying()`（读共用 InnerAudioContext） */
  legacyPlaying: () => boolean
}

export function standardAudioAudible(probe: StandardAudibleProbe): boolean {
  try {
    return probe.webAudioAvailable()
      ? probe.webAudioStatus() === 'playing'
      : probe.legacyPlaying()
  } catch {
    return false
  }
}
