/**
 * ⭐ **生词本**的纯规则（prd §7.12）——
 *    词形清洗、复习卡选项、饼干的每日上限都只在这一处，
 *    服务端与小程序共用同一份实现（两边各写一份必然会算出不同的题）。
 *
 * ⚠️ 这里**不碰数据库、不碰网络**：候选池由调用方查好传进来，
 *    这样"选项怎么选"可以单测（随机数也由调用方注入）。
 */

import { addDays, dayStartUtc, today } from './day'

/** 一次复习最多取多少个到期词（prd §7.12：一次会话 20 个上限） */
export const VOCAB_REVIEW_LIMIT = 20
/** 「随便复习」最多取多少个（不必到期，也不发饼干） */
export const VOCAB_EXTRA_LIMIT = 10
/** 卡片选项数（1 个正确 + 3 个干扰） */
export const VOCAB_OPTION_COUNT = 4
/**
 * ⭐ 一次**到期复习**（一场会话）最多发多少饼干（用户 2026-12-14 定）。
 * ⚠️ 按正确率打折，不按单词数量：`floor(100 × 答对数 / 本场答题数)`。
 *    否则用户可以无限加生词，按词数刷饼干。
 */
export const VOCAB_REVIEW_REWARD_MAX = 100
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
 * ⭐ **一场复习的饼干计划**（用户 2026-12-14 改：按正确率，不按词数）。
 *
 * `earned = floor(VOCAB_REVIEW_REWARD_MAX × 答对数 / 本场答题数)`，最多 100。
 * ⚠️ 「随便复习」不调用这个计划（不发饼干）；
 * ⚠️ 只有整场结束、点「完成复习」时才结算；同一场重复结算由账本幂等返回同一金额。
 */
export interface VocabRewardPlan {
  /** 这一场实际发放的饼干总数（0–100） */
  earned: number
}

/** 新加入 / 取消已掌握的词什么时候进待复习：**次日 00:00（北京时间）** */
export function nextVocabDueAt(now: Date = new Date()): Date {
  return dayStartUtc(addDays(today(now), 1))
}

export function planVocabReward(input: {
  /** 这一场答对的词数 */
  correctWords: number
  /** 这一场一共答了多少词（本场答题数；0 → 不发） */
  totalWords: number
}): VocabRewardPlan {
  const total = Math.max(0, Math.floor(Number(input.totalWords) || 0))
  const correct = Math.max(0, Math.min(total, Math.floor(Number(input.correctWords) || 0)))
  if (total <= 0) return { earned: 0 }
  return { earned: Math.min(VOCAB_REVIEW_REWARD_MAX, Math.floor((VOCAB_REVIEW_REWARD_MAX * correct) / total)) }
}

/**
 * ⭐ **当天累计再封顶 100**（用户 2026-12-14：练习间隔 1 天一次，一次最多 100 ⇒ 每天上限 100）。
 *
 * ⚠️ 只按场封顶还不够：当前「新词加入即到期」「已掌握恢复复习会把到期拉回现在」，
 *    用户可以当天再开多场。所以结算时用**当天账本已发的 vocab 复习奖励**再扣一次。
 * @param rawEarned 本场按正确率算出的金额（0–100）
 * @param earnedToday 今天已经通过生词复习拿到的饼干（从 cookie_ledger 汇总）
 */
export function capVocabRewardByDaily(rawEarned: number, earnedToday: number): number {
  const raw = Math.max(0, Math.floor(Number(rawEarned) || 0))
  const used = Math.max(0, Math.floor(Number(earnedToday) || 0))
  return Math.max(0, Math.min(raw, VOCAB_REVIEW_REWARD_MAX - used))
}

