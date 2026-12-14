/**
 * ⭐ **生词本**的纯规则（prd §7.12）——
 *    词形清洗、复习卡选项、饼干的每日上限都只在这一处，
 *    服务端与小程序共用同一份实现（两边各写一份必然会算出不同的题）。
 *
 * ⚠️ 这里**不碰数据库、不碰网络**：候选池由调用方查好传进来，
 *    这样"选项怎么选"可以单测（随机数也由调用方注入）。
 */

/** 一次复习最多取多少个到期词（prd §7.12：一次会话 20 个上限） */
export const VOCAB_REVIEW_LIMIT = 20
/** 「随便复习」最多取多少个（不必到期，也不发饼干） */
export const VOCAB_EXTRA_LIMIT = 10
/** 卡片选项数（1 个正确 + 3 个干扰） */
export const VOCAB_OPTION_COUNT = 4
/** 每个到期词答对发多少饼干 */
export const VOCAB_REWARD_PER_WORD = 2
/** 每个自然日最多给多少个词的饼干（= 40 🍪） */
export const VOCAB_REWARD_DAILY_WORDS = 20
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

/**
 * ⭐⭐ **生成 4 选 1 的选项**（正确词 + 3 个干扰词，顺序已打乱）。
 *
 * 干扰词的挑法（按优先级）：
 *   ① 长度接近（±3）且首字母不同 —— 让用户必须读完整词，不能靠首字母猜；
 *   ② 释义不撞（`sameGloss`）—— 避免一张卡有两个正确答案；
 *   ③ 不互为子串（`count` / `counts` 同场会显得像在考单复数）。
 * 不够 3 个时**放宽长度/首字母**再挑；仍然不够就**少给选项**（不硬造）。
 *
 * @param answer 正确词（原形，大小写无关）
 * @param answerMeaning 正确词在卡片上的释义（用于排同义词）
 * @param pool 候选词池（本人词库 / 词典缓存 / 正文词表）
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

  return shuffled([word, ...picked], random)
}

/**
 * ⭐ **一次复习会话的饼干结算计划**（用户 2026-12-14 定：完成整场后统一下发）。
 *
 * 输入是这一场里「**到期 + 答对**」的词数（提前复习 / 答错的已经不算），
 * 输出是今天还能给几个词、一共发多少饼干。
 *
 * ⚠️ 日上限按**词数**算，不是按"场次"算：一场 20 个词刚好是上限。
 * ⚠️ 上限是**上限**，不是目标：只有 3 个到期词答对就只发 3 个，不凑数。
 */
export interface VocabRewardPlan {
  /** 这一场实际拿到饼干的词数 */
  words: number
  /** 这一场实际发放的饼干总数 */
  earned: number
}

export function planVocabReward(input: {
  /** 这一场「到期 + 答对」的词数 */
  dueCorrectWords: number
  /** 今天已经发过饼干的词数（不是饼干数） */
  rewardedWordsToday: number
  /** 每日上限（词数），默认 20 */
  capWords?: number
  /** 每个词发多少饼干，默认 2 */
  rewardPerWord?: number
}): VocabRewardPlan {
  const due = Math.max(0, Math.floor(Number(input.dueCorrectWords) || 0))
  const used = Math.max(0, Math.floor(Number(input.rewardedWordsToday) || 0))
  const cap = Math.max(0, Math.floor(Number(input.capWords ?? VOCAB_REWARD_DAILY_WORDS) || 0))
  const perWord = Math.max(0, Math.floor(Number(input.rewardPerWord ?? VOCAB_REWARD_PER_WORD) || 0))
  const words = Math.max(0, Math.min(due, cap - used))
  return { words, earned: words * perWord }
}
