import { rankOf } from './level'
import type { ArticleLevel } from './types/content'
import { COOKIE_RECHARGE } from './constants/index'

/**
 * ⭐ 饼干（🍪）—— **奖励 + 可花的虚拟货币**；「只增不减的累计进度」归积分（见 shared/points.ts）。
 *    规格：prd §7.6。
 *
 * ⚠️⚠️ 整段必须是**纯函数**（与它取代的 `growth.ts` 同理）：
 *    结果会**落进 submissions 的快照**，而它依赖「提交那一刻的历史」
 *    （我在这句的历史最好分、当时的连战天数）—— **事后无法重算**。
 *    写错一次就是永久的数据损坏，所以边界要逐个单测掉。
 *
 * ⭐ 现行发放（用户 2026-12-27 定，prd §7.6）：
 *    · 只有**新句首次确认**或**重读超过自己在这句的前高**才发
 *    · 基础 = round(得分 ÷ 10 × 难度系数)；难度 A1..C2 = 0.5 / 0.6 / 0.7 / 0.8 / 0.9 / 1.0
 *    · 连战加成：满 7 天 +20%、满 30 天 +50%、满 360 天 +100%（按最高档取，不逐档相加）
 *    · 最终 = min(20, round(基础 × (1 + 连战加成)))
 *    ⚠️ 单词数、名次分位、7 天一次性里程碑**都不再参与发放**。
 */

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

/** 饼干充值的数量是否合法（≥100、按 100 递增、≤10000 —— 规则在 constants 的 `COOKIE_RECHARGE`） */
export function isValidCookieRechargeQuantity(quantity: number): boolean {
  return (
    Number.isInteger(quantity) &&
    quantity >= COOKIE_RECHARGE.min &&
    quantity <= COOKIE_RECHARGE.max &&
    quantity % COOKIE_RECHARGE.step === 0
  )
}

/**
 * 输入框失焦时把用户输入收成合法数量：
 * 空 / 非数字 / 太小 → 最小值；不是 100 的整数倍 → **向上**取到下一个 100；
 * 太大 → 上限。± 按钮则直接在合法值之间加减 step。
 */
export function normalizeCookieRechargeQuantity(raw: number): number {
  if (!Number.isFinite(raw) || raw <= COOKIE_RECHARGE.min) return COOKIE_RECHARGE.min
  const stepped = Math.ceil(raw / COOKIE_RECHARGE.step) * COOKIE_RECHARGE.step
  return Math.min(COOKIE_RECHARGE.max, stepped)
}

/**
 * ⭐ 充值 `quantity` 个饼干应付多少分 —— 单价来自 goods 种子（`amount` 个 = `priceFen` 分）。
 * ⚠️ 端侧只用来显示「应付 ¥N」；**真正下单时由服务端按同一条规则重算**（不信端侧金额）。
 */
export function cookieRechargePriceFen(
  quantity: number,
  unitAmount: number,
  unitPriceFen: number,
): number {
  if (
    !Number.isFinite(quantity) ||
    !Number.isFinite(unitAmount) ||
    unitAmount <= 0 ||
    !Number.isFinite(unitPriceFen)
  ) {
    return 0
  }
  return Math.round((quantity / unitAmount) * unitPriceFen)
}

/**
 * ⭐ **难度系数**（用户 2026-12-27 定）—— 按 `ArticleLevel` 下标取：
 *    A1 0.5 / A2 0.6 / B1 0.7 / B2 0.8 / C1 0.9 / C2 1.0。
 * ⚠️ 与积分的难度系数（POINT_DIFFICULTY_FACTORS）是两张表，目前各自独立。
 * ⚠️ 认不出的难度按 A1 兜底（不报错也不给 0）。
 */
export const COOKIE_DIFFICULTY_FACTORS: readonly number[] = [0.5, 0.6, 0.7, 0.8, 0.9, 1]

export function cookieDifficultyFactorOf(level: ArticleLevel | null | undefined): number {
  const rank = rankOf(level)
  return rank === null
    ? (COOKIE_DIFFICULTY_FACTORS[0] as number)
    : (COOKIE_DIFFICULTY_FACTORS[rank] ?? (COOKIE_DIFFICULTY_FACTORS[0] as number))
}

/**
 * ⭐ **连战加成**（用户 2026-12-27 定）—— 按**最高达到的档位**取，不逐档累加：
 *    满 7 天 +20% / 满 30 天 +50% / 满 360 天 +100%。
 * ⚠️ 天数是**这次确认之后**的 `streakDays`（今天读到了第 7 天，这一把就按 +20%）。
 * ⚠️ 断档后下次读连战归 1 ⇒ 回 0% 档；`streakBest` 不影响加成。
 */
export const COOKIE_STREAK_BONUS_TIERS: readonly { days: number; bonus: number }[] = [
  { days: 7, bonus: 0.2 },
  { days: 30, bonus: 0.5 },
  { days: 360, bonus: 1 },
]

export function cookieStreakBonusOf(streakDays: number): number {
  const d = Number(streakDays)
  if (!Number.isFinite(d) || d <= 0) return 0
  for (let i = COOKIE_STREAK_BONUS_TIERS.length - 1; i >= 0; i--) {
    const tier = COOKIE_STREAK_BONUS_TIERS[i]!
    if (d >= tier.days) return tier.bonus
  }
  return 0
}

/**
 * ⭐ **单次朗读最多发多少饼干**（用户 2026-12-27 定）。
 * ⚠️ 它必须作用在「基础 × 连战加成」**之后**才是真正的封顶；
 *    只截基础金额会让连战加成在顶格时看不出效果。
 */
export const COOKIE_MAX_PER_READ = 20

export interface CookieAwardInput {
  /** 本次得分 */
  score: number
  /** 我在这句上的历史最好分（**本次之前**）；null / 0 = 还没读过这句 */
  bestInSentence: number | null | undefined
  /** 这一句的难度档位 */
  difficulty: ArticleLevel | null | undefined
  /** ⭐ 这次确认**之后**的连战天数（今天读到了第 7 天，这一把就按满 7 天加成） */
  streakDays: number
}

export interface CookieAward {
  /** ⭐ 这一把赚到的饼干（0 = 没有新增） */
  earned: number
  /** ⭐ 基础饼干（未计连战）= round(得分 ÷ 10 × 难度系数)，0–10 */
  base: number
  /** 难度系数（0.5–1.0）—— 快照留档，金额才能被复核 */
  difficultyFactor: number
  /** 这一把用的连战天数（结算后的值） */
  streakDays: number
  /** 连战加成（0 / 0.2 / 0.5 / 1）—— 按最高达到的档位取 */
  streakBonus: number
}

/**
 * ⭐⭐ **一次结算能拿多少饼干**（用户 2026-12-27 定）：
 *   · 基础 = `round(得分 ÷ 10 × 难度系数)`（0–10）
 *   · 连战加成：满 7 天 +20% / 满 30 天 +50% / 满 360 天 +100%（最高档）
 *   · 最终 = `min(20, round(基础 × (1 + 连战加成)))`
 *   · 新句首次确认发；重读必须**严格超过**自己在这句的已确认前高才发，按本次分数重算。
 *   ⚠️ 单词数 / 名次分位 / 7 天一次性里程碑都不再参与；难度和得分只决定"基础"。
 */
export function cookieAwardOf(input: CookieAwardInput): CookieAward {
  const factor = cookieDifficultyFactorOf(input.difficulty)
  const best = Number.isFinite(input.bestInSentence ?? NaN)
    ? Math.max(0, Number(input.bestInSentence))
    : 0
  const isNew = input.bestInSentence === null || input.bestInSentence === undefined
  /** ⚠️ 引擎分是 0–100；夹一下，避免脏数据/越界输入把基础推过封顶线 */
  const score = Math.min(100, Math.max(0, Number(input.score) || 0))
  const streakDays = Math.max(0, Math.floor(Number(input.streakDays) || 0))
  const streakBonus = cookieStreakBonusOf(streakDays)
  /**
   * ⚠️ 先算基础（四舍五入到整块），再乘 `(1 + 加成)`，最后才封顶 20。
   *    顺序反了会让「单次不超过 20」把连战加成的效果吃掉。
   */
  const base = Math.round((score / 10) * factor)
  const raw = Math.round(base * (1 + streakBonus))
  const earned = isNew || score > best ? Math.min(COOKIE_MAX_PER_READ, raw) : 0
  return {
    earned,
    base,
    difficultyFactor: factor,
    streakDays,
    streakBonus,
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
