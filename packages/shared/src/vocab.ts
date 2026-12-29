/**
 * ⭐ **生词本**的纯规则（prd §7.12）——
 *    词形清洗、复习卡选项都只在这一处，
 *    服务端与小程序共用同一份实现（两边各写一份必然会算出不同的题）。
 *    复习奖励（每个答对的词 2 积分）在 `points.ts` 的 `vocabReviewPointsOf`。
 *
 * ⚠️ 这里**不碰数据库、不碰网络**：候选池由调用方查好传进来，
 *    这样"选项怎么选"可以单测（随机数也由调用方注入）。
 */

/** 一次复习最多取多少个未掌握词（prd §7.12：一次会话 20 个上限） */
export const VOCAB_REVIEW_LIMIT = 20
/** 卡片选项数（1 个正确 + 3 个干扰） */
export const VOCAB_OPTION_COUNT = 4
/** 卡片正面最多显示几条义项（再多就成词典页了） */
export const VOCAB_CARD_MAX_SENSES = 2
/** 端上词典本地缓存：最多几个词 / 多少天（与 §7.12 的"缓存本地"对应） */
export const VOCAB_CLIENT_CACHE_WORDS = 300
export const VOCAB_CLIENT_CACHE_DAYS = 30

/**
 * ⭐ **词形清洗** —— 词典与生词本只认小写字母 / 连字符 / 撇号。
 *
 * ⚠️ 必须与端上长按拿到的词一致：`"Count."` / `“opportunity”` 都要洗成 `count` /
 *    `opportunity`，否则同一个人加两次会变成两条生词。
 * ⚠️ 不处理屈折形（seashells 就存 seashells）：用户看到的是哪个形，复习卡就考哪个形；
 *    原形由词典的 headword 回答。
 */
export function cleanVocabWord(raw: string): string {
  return String(raw ?? '')
    .replace(/[^A-Za-z'-]/g, '')
    .replace(/^[-']+|[-']+$/g, '')
    .trim()
    .toLowerCase()
}

/** 干扰词候选（meaning 可空 —— 有些池子里只有词形） */
export interface VocabCandidate {
  word: string
  meaning?: string
}

/**
 * 释义的「指纹」：只留中日韩与字母数字，去掉词性前缀（`n.` / `adj.`）。
 *
 * ⚠️ 目的是"别把同义词当干扰项"（两个都写"机会"的选项，题就无解了）。
 *    它不需要多精确 —— 宁可少排一个候选，也不要在卡片上出双答案。
 */
function glossKey(text: string | undefined): string {
  return String(text ?? '')
    .replace(/^[a-z]+\.\s*/i, '')
    .replace(/[^A-Za-z0-9\u3400-\u9fff]/g, '')
    .slice(0, 12)
}

function sameGloss(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b) return true
  /** 前 2 个字相同就当成同一个义项（"机会" vs "机会成本" 也不能同场） */
  return a.slice(0, 2) === b.slice(0, 2)
}

/** Fisher–Yates，**不改入参**；`random` 注入是为了单测可复现 */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))))
    const tmp = out[i] as T
    out[i] = out[j] as T
    out[j] = tmp
  }
  return out
}

/** 容易互相写混的字母（偏拼写近形，不跨大小写） */
const CONFUSABLES: Record<string, string> = {
  a: 'eoiu', e: 'aiou', i: 'aeouy', o: 'aeiu', u: 'aeio',
  b: 'pdv', c: 'ksg', d: 'tb', f: 'vp', g: 'jkc', h: 'gkn', j: 'g', k: 'cg',
  l: 'rnm', m: 'nl', n: 'ml', p: 'bd', q: 'k', r: 'ln', s: 'czx', t: 'dg',
  v: 'fw', w: 'vu', x: 'sz', y: 'iu', z: 'sc',
}
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz'

function replacementsOf(ch: string): string[] {
  const lower = ch.toLowerCase()
  const preferred = (CONFUSABLES[lower] ?? '').split('').filter((c) => c && c !== lower)
  return [...preferred, ...ALPHABET.split('').filter((c) => c !== lower && !preferred.includes(c))]
}

/**
 * 把一个词改成近形错拼：只替换字母，不增删字符。
 * 两个及以上字母的词保留首字母（避免首字母直接泄题）；1 个字母的词只能改自身。
 * 同时生成只改 1 个字母与（长度 ≥5 时）改 2 个字母的候选，再由调用方打乱。
 */
function nearMissCandidates(word: string, reserved: Set<string>): string[] {
  const positions: number[] = []
  for (let i = 0; i < word.length; i++) {
    if (!/[A-Za-z]/.test(word[i]!)) continue
    if (word.length > 1 && i === 0) continue
    positions.push(i)
  }
  const out = new Set<string>()
  const add = (v: string): void => {
    if (v !== word && !reserved.has(v)) out.add(v)
  }
  for (const i of positions) {
    for (const ch of replacementsOf(word[i]!)) {
      add(word.slice(0, i) + ch + word.slice(i + 1))
    }
  }
  if (word.length >= 5 && positions.length >= 2) {
    for (let a = 0; a < positions.length - 1; a++) {
      for (let b = a + 1; b < positions.length; b++) {
        const i = positions[a]!
        const j = positions[b]!
        for (const ci of replacementsOf(word[i]!).slice(0, 2)) {
          for (const cj of replacementsOf(word[j]!).slice(0, 2)) {
            const chars = [...word]
            chars[i] = ci
            chars[j] = cj
            add(chars.join(''))
          }
        }
      }
    }
  }
  return [...out]
}

function pickPoolOptions(
  word: string,
  answerMeaning: string,
  pool: readonly VocabCandidate[],
  target: number,
  random: () => number,
): string[] {
  const gloss = glossKey(answerMeaning)
  const seen = new Set<string>([word])
  const candidates: VocabCandidate[] = []
  for (const raw of pool) {
    const w = cleanVocabWord(raw.word)
    if (!w || seen.has(w)) continue
    /** 互为子串的不能同场（count / counts） */
    if (word.includes(w) || w.includes(word)) continue
    if (sameGloss(gloss, glossKey(raw.meaning))) continue
    seen.add(w)
    candidates.push({ word: w, ...(raw.meaning ? { meaning: raw.meaning } : {}) })
  }
  const answerLen = word.length
  const answerFirst = word[0]
  const near = candidates.filter(
    (c) => Math.abs(c.word.length - answerLen) <= 3 && c.word[0] !== answerFirst,
  )
  const picked: string[] = shuffled(near, random)
    .slice(0, target - 1)
    .map((c) => c.word)
  if (picked.length < target - 1) {
    const used = new Set(picked)
    for (const c of shuffled(candidates, random)) {
      if (picked.length >= target - 1) break
      if (used.has(c.word)) continue
      used.add(c.word)
      picked.push(c.word)
    }
  }
  return picked
}

/**
 * ⭐⭐ **生成 4 选 1 的选项**（正确词 + 3 个近形错拼，顺序已打乱）。
 *
 * 干扰项（用户 2026-12-30 定）：从正确词出发，保留首字母（单字母词除外），
 * 只替换 1–2 个**字母**得到错拼；不增删字符，不从候选池挑无关真词。
 * 生成前排除本人词库 / 词典缓存 / 正文词表里已有的真实单词，避免出现另一张
 * 合法答案或明显可选的词；生成不足时才回退旧候选池。仍不足则少给选项。
 *
 * @param answer 正确词（原形，大小写无关）
 * @param answerMeaning 正确词释义（只在回退旧候选池时排同义词）
 * @param pool 真实词池（用于避开已有单词；少量短缺时回退）
 * @param count 目标选项数，默认 4
 * @param random 0–1 随机数源（默认 Math.random；单测传固定序列）
 */
export function pickVocabOptions(
  answer: string,
  answerMeaning: string,
  pool: readonly VocabCandidate[],
  count: number = VOCAB_OPTION_COUNT,
  random: () => number = Math.random,
): string[] {
  const word = cleanVocabWord(answer)
  const target = Math.max(1, Math.floor(count))
  if (!word) return []

  const reserved = new Set<string>([word])
  for (const raw of pool) {
    const w = cleanVocabWord(raw.word)
    if (w) reserved.add(w)
  }

  const needed = target - 1
  const picked: string[] = shuffled(nearMissCandidates(word, reserved), random).slice(0, needed)
  if (picked.length < target - 1) {
    const used = new Set(picked)
    for (const w of pickPoolOptions(word, answerMeaning, pool, target, random)) {
      if (picked.length >= needed) break
      if (used.has(w) || w === word) continue
      used.add(w)
      picked.push(w)
    }
  }

  return shuffled([word, ...picked], random)
}
