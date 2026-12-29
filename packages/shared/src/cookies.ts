import { COOKIE_RECHARGE } from './constants/index'
import { difficultyFactorOf } from './difficulty-factor'
import type { ArticleLevel } from './types/content'

/**
 * ⭐ 饼干（🍪）—— **奖励 + 可花的虚拟货币**；「只增不减的累计进度」归积分（见 shared/points.ts）。
 *    规格：prd §7.6。
 *
 * ⚠️⚠️ 整段必须是**纯函数**（与它取代的 `growth.ts` 同理）：
 *    结果会**落进 submissions 的快照**，而它依赖「提交那一刻的历史」
 *    （我在这句的历史最好分）—— **事后无法重算**。
 *    写错一次就是永久的数据损坏，所以边界要逐个单测掉。
 *
 * ⭐ 现行发放（用户 2026-12-29 定，prd §7.6）：
 *    · 只有**新句首次确认**或**重读严格超过自己在这句的前高**才发
 *    · 基础 = round(本次句子得分 × 0.1 × 难度系数)（0–10；≥5 分开始有 1 块，满分 10 块）
 *    · 最终 = 基础 × (本次是最佳战绩 ? 1 : 0)
 *    ⚠️ 连战加成、单次封顶 20 已取消；难度系数统一取 shared/difficulty-factor（用户 2026-12-30 定）。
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
 * ⭐ **跟读上榜奖励的系数**（用户 2026-12-30 定）：
 *    `round(本次句子得分 × 0.1 × 难度系数)`。
 *    句子得分 0–100 ⇒ 0–10；≥5 分开始有 1 块，满分 10 块（C2=1 时封顶 10）。
 *    ⚠️ 难度系数见 shared/difficulty-factor；连战加成 / 单次封顶 20 已取消。
 */
export const COOKIE_BEST_SCORE_FACTOR = 0.1

export interface CookieAwardInput {
  /** 本次句子得分（0–100） */
  score: number
  /** 我在这句上的历史最好分（**本次之前**）；null / 0 = 还没读过这句 */
  bestInSentence: number | null | undefined
  /** 句子难度；缺失/无法识别按 A1=0.55 兜底 */
  difficulty?: ArticleLevel | string | null
}

export interface CookieAward {
  /** ⭐ 这一把赚到的饼干（0 = 没有新增） */
  earned: number
  /** ⭐ 基础（是否最佳战绩之前）= round(本次句子得分 × 0.1 × 难度系数)，0–10 */
  base: number
  /** 本次是否是最佳战绩（新句首次，或严格超过自己的前高）—— 决定发不发 */
  isBest: boolean
}

/**
 * ⭐⭐ **一次结算能拿多少饼干**（用户 2026-12-29 定）：
 *   · 基础 = `round(本次句子得分 × 0.1 × 难度系数)`（0–10：≥5 分开始有 1 块，满分 10 块）
 *   · 最终 = 基础 × (本次是最佳战绩 ? 1 : 0)
 *   · 新句首次确认是最佳战绩；重读必须**严格超过**自己在这句的已确认前高（追平 / 退步不发）。
 *   ⚠️ 难度系数见 shared/difficulty-factor（缺失按 A1=0.55）；连战、排名、单词数不参与。
 */
export function cookieAwardOf(input: CookieAwardInput): CookieAward {
  const best = Number.isFinite(input.bestInSentence ?? NaN)
    ? Math.max(0, Number(input.bestInSentence))
    : 0
  const isNew = input.bestInSentence === null || input.bestInSentence === undefined
  /** ⚠️ 引擎分是 0–100；夹一下，避免脏数据/越界输入把基础推过 10 */
  const score = Math.min(100, Math.max(0, Number(input.score) || 0))
  const isBest = isNew || score > best
  const base = Math.round(score * COOKIE_BEST_SCORE_FACTOR * difficultyFactorOf(input.difficulty))
  const earned = isBest ? base : 0
  return { earned, base, isBest }
}
/**
 * ⭐ **这一把的结果属于哪一种形态** —— 底部状态胶囊的文案。
 *
 * 口径（用户 2026-12-02：**没有「85 分攻克线」这个概念了**）：
 *   · 首次读（没有前高）⇒ 拿到饼干：`本句开分，+N 🍪`；否则 `第一次读，再读一遍会更好`
 *   · 超过前高          ⇒ 拿到饼干时 `超越前高，+N 🍪`；没有饼干时只显示 `超越前高`
 *   · 没超前高          ⇒ `差 N 分突破前高`（N = 前高 + 0.1 − 本次，向上取整）
 * ⚠️ 屏幕文案里永远不出现 `+0 🍪` —— 基础四舍五入为 0 的最佳战绩也不带 +0。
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
    return input.earned > 0
      ? { form: 'beat-record', text: '超越前高，+' + input.earned + ' 🍪' }
      : { form: 'beat-record', text: '超越前高' }
  }
  /** 跨过前高要 0.1（分是一位小数），向上取整 —— 说少了会让人练了也过不去 */
  const gap = Math.max(1, Math.ceil(best + SCORE_STEP - input.score))
  return { form: 'short-of-record', text: '差' + gap + '分突破前高' }
}
