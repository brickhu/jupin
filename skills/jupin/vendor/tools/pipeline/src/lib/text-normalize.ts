/**
 * 正文里的词内连接符规范化：
 *   · em/en dash（— / –）是标点，不是词的一部分 ⇒ 一律变空格；
 *   · ASCII hyphen 只有整词确实存在于 ECDICT / CMU 词典（mother-in-law / well-known）才保留，
 *     否则视为把两个词粘在一起的排版错误 ⇒ 变空格（gracefully-and → gracefully and）。
 *
 * 只在内容定稿（算 id / 词表 / 时间轴）前调用；plainWordsOf 本身仍按空白切词不变。
 */
import { splitWordPunctuation } from '@jushuo/shared'
import { dictionary as cmu } from 'cmu-pronouncing-dictionary'

import { dictLookup } from './ecdict'

function isKnownHyphenatedWord(word: string): boolean {
  const w = word.toLowerCase().replace(/’/g, "'")
  const info = dictLookup(w)
  if (!('found' in info && info.found === false)) return true
  return Object.prototype.hasOwnProperty.call(cmu, w)
}

export function normalizeInlineDashes(
  text: string,
  isKnown: (word: string) => boolean = isKnownHyphenatedWord,
): string {
  return String(text ?? '').replace(/\S+/g, (token) => {
    const { lead, word, trail } = splitWordPunctuation(token)
    if (!/[A-Za-z]/.test(word) || !/[—–-]/.test(word)) return token
    /** 纯 ASCII hyphen 且整词是词典里的合法复合词 ⇒ 保留；em/en dash 永远不保留 */
    if (!/[—–]/.test(word) && isKnown(word)) return token
    const pieces = word.split(/[—–-]+/).filter((p) => p !== '')
    if (pieces.length <= 1) return token
    return lead + pieces.join(' ') + trail
  })
}
