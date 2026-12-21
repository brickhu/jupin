/**
 * ⭐ **词典发音**（点词时"这个词怎么念"）—— 走有道的公开发音接口。
 *
 *     https://dict.youdao.com/dictvoice?audio=<word>&type=1   美音
 *     https://dict.youdao.com/dictvoice?audio=<word>&type=2   英音
 *
 * ## 为什么是它
 *
 * 实测过三个候选（2026-12-05）：
 *   · **有道 dictvoice** ✅ 200 / `audio/mpeg` / 10–11KB，**无需 key**，常用词覆盖好；
 *   · Free Dictionary API（dictionaryapi.dev）❌ 元数据能取到，音频 URL 返回 403/404；
 *   · 维基词典（Wikimedia）❌ 连接被重置，且素材多为 **OGG** —— 小程序 iOS 不支持。
 *   · ECDICT（本项目已在用于 IPA/释义）**没有音频**，只有音标与义项。
 *
 * ## ⚠️⚠️ 必须配的一个平台项
 *
 * 小程序 → 详情 → 开发设置 → **服务器域名 → downloadFile 合法域名** 里加
 * **`https://dict.youdao.com`**。
 *   · 开发者工具勾了「不校验合法域名」时**不用配**，所以本机看着是好的；
 *   · **真机不校验这一项的话，请求直接失败**（症状又是"点了没声音"）。
 *   · 我们用的是 `InnerAudioContext.src`（等于下载后播），所以归 **downloadFile** 那一栏。
 *
 * ⚠️ 这个文件**只管"拿到能播的地址"**，播放仍由 `lib/audio/play.ts` 那个单例负责
 *    （共用播放器、代次守卫、区间播放都在那边，不要在这里再建一个 InnerAudioContext）。
 */

import type { AudioRef, DictAudioRefs } from '@jushuo/shared'

import { ensureLocalAudio } from './standard'

/** 口音：1 = 美音，2 = 英音（与用户 2026-12 的"美音优先"口径一致） */
export type DictAccent = 1 | 2

/** 常用词才缓存"可用"结论；查不到的词不缓存（下次还可能查得到） */
const known = new Set<string>()

/** 去掉标点/大小写，只留词典能查的形 */
export function dictWordOf(raw: string): string {
  return String(raw ?? '')
    .replace(/[^A-Za-z'-]/g, '')
    .trim()
    .toLowerCase()
}

/**
 * ⚠️ **直连有道的兜底地址**（不是首选）。
 *
 * 首选是服务端返回的 `audio` 引用（我们自己的静态存储，见 `dictAudioSrc`）；
 * 只有那条没存到 / 取不到时，才退回这里。
 * 真机上要能用，`https://dict.youdao.com` 仍需在 **downloadFile 合法域名** 里。
 */
export function dictAudioUrl(word: string, accent: DictAccent = 1): string {
  const w = dictWordOf(word)
  if (!w) return ''
  return 'https://dict.youdao.com/dictvoice?audio=' + encodeURIComponent(w) + '&type=' + accent
}

/**
 * ⭐ **一个词的可播地址**：优先我们的静态副本，其次有道直连。
 *
 * - `ref` 由服务端 `/api/dict/:word` 或复习卡带回（`{ full, kind }`）；
 * - `ensureLocalAudio` 会把它下成本地临时文件（云端走 `wx.cloud`，本机走 `/media/...`），
 *   与标准音同一条链路；
 * - 静态副本取不到时退回有道直连；仍失败则调用方再退微信 TTS。
 *
 * 返回空串 = 两条都不行，调用方去走 TTS。
 */
export async function dictAudioSrc(
  word: string,
  accent: DictAccent = 1,
  ref?: AudioRef | null,
): Promise<string> {
  if (ref?.full) {
    try {
      const local = await ensureLocalAudio(ref.full, ref.kind)
      if (local) return local
    } catch {
      /* 落盘失败就退回直连 */
    }
  }
  return dictAudioUrl(word, accent)
}

/**
 * ⭐ 按**词典词条**取可播地址（词卡 / 短按 / 复习共用）。
 *
 * ⚠️ 查到了词、但 `audio.us` 与 `audio.uk` **都是 null** ⇒ 说明这个词根本没有静态发音
 *    （例如 `growth-driven` 这类连字符复合词，有道 dictvoice 直接回 500「returned null audio」）。
 *    这时**不要再拼有道直连 URL** —— 必然 500 + 解码失败刷一屏报错；
 *    直接返回空串，让调用方走微信 TTS 兜底。
 * ⚠️ 词条都没查到（`entry` 为 null / undefined）时仍保留有道直连兜底（有些屈折形能直连拿到）。
 */
export async function dictAudioSrcOfEntry(
  word: string,
  accent: DictAccent = 1,
  entry?: { audio?: DictAudioRefs | null } | null,
): Promise<string> {
  const audio = entry?.audio
  if (entry && !audio?.us && !audio?.uk) return ''
  return dictAudioSrc(word, accent, audio?.[accent === 2 ? 'uk' : 'us'])
}

/** 这个词刚才有没有成功播过（用来决定下次要不要还试词典） */
export function isDictWordKnown(word: string): boolean {
  return known.has(dictWordOf(word))
}

export function markDictWordKnown(word: string): void {
  const w = dictWordOf(word)
  if (w) known.add(w)
}
