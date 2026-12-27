import { WORD_GREEN_LINE } from './constants/index'
import { rankOf } from './level'
import type { ArticleLevel } from './types/content'

/**
 * ⭐ 饼干（🍪）—— **奖励 + 可花的虚拟货币**；「只增不减的累计进度」归积分（见 shared/points.ts）。
 *    规格：prd §7.6。
 *
 * ⚠️⚠️ 整段必须是**纯函数**（与它取代的 `growth.ts` 同理）：
 *    结果会**落进 submissions 的快照**，而它依赖「提交那一刻的历史」
 *    （我在这句的历史最好分、当时的榜单分位）—— **事后无法重算**。
 *    写错一次就是永久的数据损坏，所以边界要逐个单测掉。
 *
 * ⭐ 它取代了原来的三个成长值（自我超越 / 坚持不懈 / 人中翘楚）：
 *    其中「坚持不懈」与连战是同一个数、「人中翘楚」与名次是同一个数，
 *    而「自我超越」相对自己的最好成绩 ⇒ **平台期永远返回 0**，本来就不能当累计值。
 */

/**
 * ⭐ 难度基准，按 `ArticleLevel` 下标取： **初级 10 / 中级 20 / 高级 30 / 专家 40**。
 */
export const COOKIE_BASE: readonly number[] = [10, 20, 30, 40, 50, 60]

/**
 * ⭐ **样本不足这个数时一律按满额**（= 名次前 10%）。
 *
 * ⚠️⚠️ 这是**刻意**的，不是漏洞：它奖励"**去填补没人读过的句子**"。
 *    场上没人比你强，那按定义你就是前 10%。
 *    池子有限（现在 16 句）⇒ 最多薅 16 次，之后要有新句才有新机会 ——
 *    而"新句"正是产品想要的那件事。
 *
 * ⚠️ 注意它与 `STANDOUT_WEIGHT_BANDS`（已随成长值删除）**方向相反**：
 *    那个是"样本少就给低权重"（防刷），这个是"样本少就给满额"（奖早鸟）。
 *    两者的目的不同，别把参数照搬过来。
 */
export const COOKIE_RANK_MIN_SAMPLE = 10

/** ⭐ 分数的最小步长（一位小数）—— 所有"还差多少分"的计算都以它为粒度 */
export const SCORE_STEP = 0.1

/**
 * ⭐ **补 1% 能量要多少饼干** —— 0.5（用户 2026-12-27 定）。
 *
 * 0.5 块 / 1% ⇒ 缺 20% = 10 块、缺 10% = 5 块、0→100% = 50 块。
 * ⚠️ 饼干余额 / 账本都是**整数块**：缺的百分点出现奇数时，向上取整到整块
 *    （`cookiesForEnergyRefill` 是唯一的换算入口）。能量正常以 20% 为步长变化，
 *    常见缺口（10 的倍数）都除得尽，没有零头。
 * ⚠️ 这次只改单价；「一次补满到 100%、不换一半」的规则没变。
 */
export const COOKIES_PER_ENERGY = 0.5

/**
 * ⭐ 补 `missingPercent` 点能量需要多少饼干（向上取整到整块）。
 * ⚠️ 服务端扣费与端侧文案**都从这一处取**，别在页面上再写一份 `× 0.5`。
 */
export function cookiesForEnergyRefill(missingPercent: number): number {
  if (!Number.isFinite(missingPercent) || missingPercent <= 0) return 0
  return Math.ceil(missingPercent * COOKIES_PER_ENERGY)
}

/**
 * ⭐ 这些饼干能换几点能量（向下取整）。
 * ⚠️ 旧 helper（现在「一次补满」的换算走 `cookiesForEnergyRefill`）；
 *    它按 0.5 块 / 1% 的口径保留，别在服务端另写一份。
 */
export function energyFromCookies(cookies: number): number {
  if (!Number.isFinite(cookies) || cookies <= 0) return 0
  return Math.floor(cookies / COOKIES_PER_ENERGY)
}

/** 难度 → 基准；难度未知（老内容 / null）按初级兜底，不报错也不给 0 */
export function cookieBaseOf(level: ArticleLevel | null | undefined): number {
  const rank = rankOf(level)
  return rank === null ? (COOKIE_BASE[0] as number) : (COOKIE_BASE[rank] ?? (COOKIE_BASE[0] as number))
}

/**
 * ⭐ **名次分位 → 系数**：前 10% ⇒ 100%，每退一档 −10%，最后 10% ⇒ 10%。
 *
 * @param percentile 名次分位，**0 = 最好、1 = 最差**（左闭右开，逐档递减）
 * @param sampleSize 榜单样本量（一人一条，不是提交次数）
 */
export function cookieRankFactor(percentile: number | null, sampleSize: number): number {
  // 样本不足 ⇒ 满额（早鸟优势，见 COOKIE_RANK_MIN_SAMPLE）
  if (sampleSize < COOKIE_RANK_MIN_SAMPLE) return 1

  /**
   * ⚠️ 样本够、但分位拿不到 ⇒ **也给满额**。
   *    方向是刻意的：宁可多发一块，也不要**凭空扣**一个人的奖励 ——
   *    「少发」是少赚一次，「冤枉人」是让他觉得这套东西在骗他。
   */
  if (percentile === null || !Number.isFinite(percentile)) return 1

  // ⚠️ 上界取 0.999… 而不是 1：percentile === 1（最后一名且只有一人分母）会算到第 10 档
  const p = Math.min(Math.max(percentile, 0), 0.999999)
  const band = Math.floor(p * 10) // 0..9
  // ⚠️ round 一下：1 - 3 * 0.1 在浮点下是 0.7000000000000001
  return Math.round((1 - band * 0.1) * 100) / 100
}

export interface CookieAwardInput {
  /** 本次得分 */
  score: number
  /** 我在这句上的历史最好分（**本次之前**）；null / 0 = 还没读过这句 */
  bestInSentence: number | null | undefined
  /** 这一句的难度档位 */
  difficulty: ArticleLevel | null | undefined
  /** ⭐ 这一句的单词数 —— `wordCountOf(正文)` 算出来的（见 shared/tokenize.ts） */
  wordCount: number
  /** 名次分位（0 = 最好）；拿不到给 null */
  percentile: number | null
  /** 榜单样本量 */
  sampleSize: number
}

export interface CookieAward {
  /** ⭐ 这一把赚到的饼干（0 = 没有新增） */
  earned: number
  /** 难度系数 ×100（明细里要能解释"为什么是这个数"） */
  base: number
  /** 生效的名次系数（现在恒为 1） */
  rankFactor: number
  /** 参与计算的单词数（快照要留，金额才能被复核） */
  wordCount: number
}

/**
 * ⭐⭐ **一次结算能拿多少饼干**（用户 2026-12-07 定）：
 *   · 新句：`round(得分 × 难度系数 × 单词数)`
 *   · 重读：**没超过前高 = 0**（一律不发）；超过了 = `round(本次得分 × 难度系数 × 单词数)`
 *     ⚠️ 重读发的是**本次分数**乘以系数，不是「本次 − 前高」的差额 ——
 *        用户的口径是"我这次读得好，就该按这次的分拿"。
 *   · 系数：A1 0.05 / A2 0.06 / B1 0.07 / B2 0.08 / C1 0.09 / C2 0.10
 *   · 单词数：**纯算法**从正文数（shared/tokenize.ts 的 `wordCountOf`），不读词表快照
 */
export function cookieAwardOf(input: CookieAwardInput): CookieAward {
  /**
   * ⚠️ 系数与难度档位的对应关系只有这一处 —— 管理台/文档都不许再写一份。
   *    改它 = 改所有人的收益，必须同时改 prd §7.6 与这里。
   */
  const factors: Record<number, number> = { 0: 0.05, 1: 0.06, 2: 0.07, 3: 0.08, 4: 0.09, 5: 0.1 }
  /** ⚠️ 档位是标签（A1..C2）⇒ 用 rankOf 换成 0..5 再取系数；认不出按 A1（最低档） */
  const level = rankOf(input.difficulty) ?? 0
  const factor = factors[level] ?? 0.05
  const best = Number.isFinite(input.bestInSentence ?? NaN)
    ? Math.max(0, Number(input.bestInSentence))
    : 0
  const isNew = input.bestInSentence === null || input.bestInSentence === undefined
  const score = Math.max(0, Number(input.score) || 0)
  /**
   * ⚠️ 单词数取不到（空正文 / 脏数据）就是 0 ⇒ 不发 ——
   *    与「读不出来的录音不该给饼干」同一条：算不出金额的，宁可不发。
   */
  const wordCount = Math.max(0, Math.floor(Number(input.wordCount) || 0))
  /**
   * 新句：按本次分数发；
   * 重读：**只有超过前高**才发，数额仍是「本次分数 × 系数 × 单词数」。
   */
  const earned = isNew || score > best ? Math.round(score * factor * wordCount) : 0
  return {
    earned,
    /** 难度系数 ×100（明细里解释"为什么是这个数"用） */
    base: Math.round(factor * 100),
    rankFactor: 1,
    wordCount,
  }
}
/**
 * ⭐ **这一把的结果属于哪一种形态** —— 底部状态胶囊的文案。
 *
 * 口径（用户 2026-12-02：**没有「85 分攻克线」这个概念了**）：
 *   · 首次读（没有前高）⇒ 拿到饼干：`本句开分，+N 🍪`；否则 `第一次读，再读一遍会更好`
 *   · 超过前高          ⇒ `超越前高，+N 🍪`
 *   · 没超前高          ⇒ `差 N 分突破前高`（N = 前高 + 0.1 − 本次，向上取整）
 */
export type ResultForm = 'first' | 'beat-record' | 'short-of-record'

export interface ResultLine {
  form: ResultForm
  /** 底部那颗**状态胶囊**的文案（它同时是唯一的出口，所以必须说清"然后呢"） */
  text: string
}

export function resultFormOf(input: {
  score: number
  /** 这一把拿到的饼干（0 = 没有新增） */
  earned: number
  /** **这一把之前**的个人最好；null = 第一次读 */
  previousBest: number | null
}): ResultLine {
  const best = input.previousBest
  if (best === null) {
    return input.earned > 0
      ? { form: 'first', text: '本句开分，+' + input.earned + ' 🍪' }
      : { form: 'first', text: '第一次读，再读一遍会更好' }
  }
  if (input.score > best) {
    return { form: 'beat-record', text: '超越前高，+' + input.earned + ' 🍪' }
  }
  /** 跨过前高要 0.1（分是一位小数），向上取整 —— 说少了会让人练了也过不去 */
  const gap = Math.max(1, Math.ceil(best + SCORE_STEP - input.score))
  return { form: 'short-of-record', text: '差' + gap + '分突破前高' }
}

/**
 * ⭐ **连战里程碑奖励**（用户 2026-12-23 定，prd §7.6）：
 *   每满 7 天一轮（连战天数到 7、14、21… 时发一轮饼干）；补签补回的天照常计入连战，
 *   所以也照常触发里程碑 —— 补签是补签的逻辑，连战是连战的逻辑。
 *
 * ⚠️ 金额**暂定 200 块、待测算**（用户：饼干数值后面单独按 1 元 : 100 饼干的比率重标定）。
 *    改它 = 改 prd §7.6 与这里，别在服务端 / 端侧另写一份。
 */
export const STREAK_MILESTONE_DAYS = 7
export const STREAK_MILESTONE_COOKIES = 200

export interface StreakMilestoneAward {
  /** 这一把是否命中里程碑（发放条件成立） */
  reached: boolean
  /** 命中的连战天数（7 / 14 / 21…）；没命中为 0 */
  milestoneDays: number
  /** 发多少饼干；没命中为 0 */
  reward: number
}

/**
 * ⭐ **这一次朗读确认是否触发连战里程碑**。
 *
 * @param streakDays 记账后的连战天数
 * @param counted 这一把是否**真的把连战计入了一天**（同一天读多遍只有第一把 counted）
 * ⚠️ 必须带 `counted`：同一天第二次确认时 streakDays 仍是 7，但不能再发一轮。
 */
export function streakMilestoneOf(input: {
  streakDays: number
  counted: boolean
}): StreakMilestoneAward {
  const days = Math.floor(Number(input.streakDays) || 0)
  if (!input.counted || days <= 0 || days % STREAK_MILESTONE_DAYS !== 0) {
    return { reached: false, milestoneDays: 0, reward: 0 }
  }
  return { reached: true, milestoneDays: days, reward: STREAK_MILESTONE_COOKIES }
}
