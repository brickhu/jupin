/**
 * ⭐ **播一个单词的发音**（首页浏览态短按单词用）。
 *
 * 音源顺序与词卡的「播放原声」一致：我们自己的静态词典音频 → 有道直连 → 微信 TTS。
 * ⚠️ 调用方先停掉当前在响的声音；这里只负责这条查词 → 出声的链路，
 *    不创建播放器、也不碰原声状态机（播放仍归 `lib/playback` 的单例）。
 *
 * ⚠️ `isLive` 是异步查词 / 取音期间的作废判据：连点换词、切屏、离页之后，
 *    上一条晚到的请求不能再抢着出声（最后一次点击才作数）。
 */

import { lookupWord } from '../api/dict'
import { playAudioUrl } from '../playback'
import { dictAudioSrcOfEntry, markDictWordKnown } from './dict-audio'
import { speak } from './tts'
import { COPY } from '../../copy/zh-CN'

export interface WordPronounceOptions {
  /** 这次请求现在还该不该出声（默认总是出声） */
  isLive?: () => boolean
  /** 真正起播前再让其它音频让路（异步查词期间用户可能又播了别的声音） */
  beforePlay?: () => void
  /** 这个词的声音自然播完（onEnded）时回调 —— 首页用它收起提示条 */
  onEnded?: () => void
}

/**
 * 播放一个单词的发音。
 * 返回 true = 已出声（`playAudioUrl` 的 onPlay 已到）；false = 三条音源都不行。
 */
export async function playWordPronunciation(
  word: string,
  options: WordPronounceOptions = {},
): Promise<boolean> {
  const clean = String(word || '').trim()
  if (!clean) return false
  const isLive = options.isLive ?? (() => true)
  const onEnded = () => options.onEnded?.()

  const { entry } = await lookupWord(clean)
  if (!isLive()) return false

  const src = await dictAudioSrcOfEntry(clean, 1, entry)
  if (!isLive()) return false
  try {
    if (src) {
      options.beforePlay?.()
      await playAudioUrl(src, COPY.messages.common.dictVoice, onEnded)
      markDictWordKnown(clean)
      return true
    }
  } catch {
    /* 静态副本 / 有道直连都不行 ⇒ 退微信 TTS */
  }
  if (!isLive()) return false

  try {
    const file = await speak(clean)
    if (!isLive() || !file) return false
    options.beforePlay?.()
    await playAudioUrl(file, COPY.messages.common.pluginVoice, onEnded)
    return true
  } catch {
    return false
  }
}
