import { COPY } from '../copy/zh-CN'

/**
 * ⭐ 用户录音的收听权限（单一判定入口）。
 *
 * 三种结果：
 *   · `hidden`：录音主人关闭了「允许别人收听这条录音」⇒ 锁图标 + 原因 toast；
 *   · `need-participant`：无收听权限（如分享回流未带音频授权）⇒ 保持波形图标 + 原因 toast；
 *   · `allowed`：可以取音 / 播放（自动播放也只在 allowed 时发生）。
 *
 * ⚠️ 这里只算权限与文案，不取数、不播放：`user-voice` 与 `word-score-sheet`
 *    共用同一套判定，避免两个入口对「锁 / 未参与」给出不同说法。
 */
export type RecordingAccess = 'allowed' | 'hidden' | 'need-participant'

export function recordingAccessOf(args: {
  recordingHidden?: boolean
  canListen?: boolean
}): RecordingAccess {
  if (args.recordingHidden) return 'hidden'
  if (args.canListen === false) return 'need-participant'
  return 'allowed'
}

export function recordingAccessMessageOf(access: RecordingAccess): string {
  if (access === 'hidden') return COPY.messages.common.recordingHidden
  if (access === 'need-participant') return COPY.messages.common.participantsOnlyAudio
  return ''
}

/** 无权限时统一弹 toast（返回 true 表示已拦下，调用方不得取音 / 播放） */
export function showRecordingBlockedToast(access: RecordingAccess): boolean {
  if (access === 'allowed') return false
  wx.showToast({ title: recordingAccessMessageOf(access), icon: 'none' })
  return true
}
