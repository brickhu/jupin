/**
 * ⭐ **播一个单词的发音**（首页浏览态短按单词用）。
 *
 * 音源顺序：
 *   ① **当前句 TTS 标准音的单词切片**（`options.segment`，本地已有，不查词、不等网）；
 *   ② 回退到词典发音：我们自己的静态词典音频 → 有道直连 → 微信 TTS。
 * ⚠️ 调用方先停掉当前在响的声音；这里只负责这条查词 → 出声的链路，
 *    不创建播放器、也不碰原声状态机（播放仍归 `lib/playback` 的单例）。
 *
 * ⚠️ `isLive` 是异步查词 / 取音期间的作废判据：连点换词、切屏、离页之后，
 *    上一条晚到的请求不能再抢着出声（最后一次点击才作数）。
 */

import { lookupWord } from '../api/dict'
import { playAudioUrl } from '../playback'
import { dictAudioSrc, markDictWordKnown } from './dict-audio'
import { speak } from './tts'
import type { WordSegment } from './word-segment'

export interface WordPronounceOptions {
  /** 这次请求现在还该不该出声（默认总是出声） */
  isLive?: () => boolean
  /** 当前句 TTS 标准音里这个词的切片（没有 / 不合法 ⇒ 自动走词典链路） */
  segment?: WordSegment | null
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

  /** ① 句中原声切片：本地文件直接按区间播，零查词、零网络等待 */
  const segment = options.segment
  if (segment && segment.src) {
    if (!isLive()) return false
    try {
      await playAudioUrl(segment.src, '单词原声', () => {}, {
        startMs: segment.startMs,
        endMs: segment.endMs,
      })
      return isLive()
    } catch {
      /** 切片播不出来（文件没了 / 区间不对）⇒ 下面退回词典发音 */
      if (!isLive()) return false
    }
  }

  const { entry } = await lookupWord(clean)
  if (!isLive()) return false

  const src = await dictAudioSrc(clean, 1, entry?.audio?.us)
  if (!isLive()) return false
  try {
    if (src) {
      await playAudioUrl(src, '词典发音', () => {})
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
    await playAudioUrl(file, '插件发音', () => {})
    return true
  } catch {
    return false
  }
}
