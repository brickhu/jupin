/**
 * 句子难度 —— ⭐ **对外是 CEFR 六档，对内是三个判据**。
 *
 * 对外的档位（`difficulty`，0 A1 / 1 A2 / 2 B1 / 3 B2 / 4 C1 / 5 C2）：
 * 用户看到的是一枚 CEFR 徽章 + 一句「难在哪」，不是三个数。
 *
 * 定级时**分三个判据**想，加权合成那一个档位（权重与公式都在这里，
 * 因为「算分」是规则、不该塞给模型做算术）：
 *
 *   | 判据 | 权重 | L1 → L6（CEFR） |
 *   |------|------|------------------|
 *   | ① 词汇及句式 | 5 | A1 基础日常 / A2 高频日常 / B1 常见话题·四级 / B2 抽象话题·六级·考研·雅思6.5 / C1 学术·GRE·托福 / C2 近母语·文学·古语 |
 *   | ② 发音       | 3 | 全常见词 → 绕口令式（/s/ /ʃ/ /θ/ 反复切换） |
 *   | ③ 句子长度   | 2 | **按字符串长度（字符数，含空格标点）**：
 *   |              |   |   ≤50 / 51–90 / 91–140 / 141–190 / 191–250 / >250
 *   |              |   | ⚠️ 三个判据**全部由模型判**（长度只把字符数当事实喂给模型，档位由它落）
 *
 *   score = (5×① + 3×② + 2×③) / 10   （结果落在 1–6）
 *   档位 = score **四舍五入到整数**，再 1 → A1 … 6 → C2
 *   ⇒ 切分点在 **1.5 / 2.5 / 3.5 / 4.5 / 5.5**
 *
 * ⚠️ 为什么必须四舍五入（历史口径，仍然成立）：按 [3,4) 算 B2 时，
 *    「She sells seashells…」（词汇 A2）凭发音 6 就能得到 3.6 → B2 ——
 *    而词汇只到 A2 的句子不该靠发音冲到 B2。四舍五入把 3.6 放回 B1，
 *    只有真正的 4.x 才是 B2。
 *
 * ⚠️⚠️ **三个分要记进正文 JSON（`scores`）**：不是为了给谁看，
 *    是为了让 difficulty **可以被代码验算** —— 档位对不上就说明有一次算错了。
 *
 * ⚠️ 为什么权重是 5/3/2：词汇真正主导档位（发音 3、长度 2）。
 *    改权重 = 全库档位都可能变 ⇒ 必须整库重跑（pnpm content:regrade --apply）。
 *
 * ⚠️ 反例（两条判据各自把对方救回来，也是加权重而不是单指标的理由）：
 *    · "She sells seashells by the seashore…"
 *      → ① A1（全是小学词）但 ② C2（/s/ 与 /ʃ/ 反复切换）⇒ 不能被词简单骗成 A1
 *    · "The only thing we have to fear … paralyzes needed efforts."
 *      → ① A2（没有超纲词）而 ② C1（-zes / -rts 结尾、重音难猜）⇒ 不能判成 C2
 *
 * ⚠️ ⭐ **为什么不用可读性公式**（Flesch / Fog / SMOG / Coleman-Liau / ARI / Dale-Chall
 *    都试过，结论是不能用）：它们给整篇文章、母语者阅读设计，对 10–20 词的单句
 *    方差极小、几乎全挤在中段。真正站得住的是**词表分档**（Nation 的 word family +
 *    95%/98% 覆盖率那套），而 ECDICT 的 tag（zk/gk/cet4/cet6/ky/toefl/ielts/gre）
 *    几乎 1:1 对上我们的判据档 —— 但它只当 LLM 的 `dict_lookup` **核实工具**，
 *    档位由模型定（见 tools/pipeline 的 ecdict.ts）。
 *
 * ⚠️ 值是**档位数字 0–5**，不是字符串：
 *    · 它要落库（articles.difficulty）并按档位排序 / 筛选 —— 数字才单调可比；
 *    · CEFR 字样（A1…C2）只在 UI 上出现（LEVEL_LABEL），别写进数据里。
 *    ⚠️ 但**读取时接受** CEFR 字符串（`"B1"`）与旧 ASCII（easy/medium/hard）——
 *       手改过的 JSON / 老内容还能认，见 normalizeLevel。
 */

import type { ArticleLevel, DifficultyScores } from './types/content'

/**
 * 六档的 CEFR 标签。
 * ⚠️ 要显示档位时一律从这里取，别另写一份映射。
 */
export const LEVEL_LABEL: Record<ArticleLevel, string> = {
  0: 'A1',
  1: 'A2',
  2: 'B1',
  3: 'B2',
  4: 'C1',
  5: 'C2',
}

/** 由易到难 —— 排序 / 筛选 UI 一律用它，别各写一份顺序 */
export const LEVEL_ORDER: ArticleLevel[] = [0, 1, 2, 3, 4, 5]

/**
 * ⭐ 三个判据的权重，顺序与 DifficultyScores 一致：**[词汇, 发音, 长度]**。
 * ⚠️ 改这里就等于改全部内容的档位 —— 改了必须整库重跑（pnpm content:regrade --apply）。
 * ⚠️ 名字与 scoring.ts 的 SCORE_WEIGHTS 必须分得开：那个是**用户朗读的评分权重**，
 *    这个是**内容难度的判据权重**，两者毫无关系。
 */
export const DIFFICULTY_WEIGHTS: readonly [number, number, number] = [5, 3, 2]

/**
 * ⭐ 加权分 → 档位的切分点（六档五个下界）：
 * `<1.5` A1 · `[1.5,2.5)` A2 · `[2.5,3.5)` B1 · `[3.5,4.5)` B2 · `[4.5,5.5)` C1 · `≥5.5` C2。
 * ⚠️ 就是「把 score 四舍五入到整数」：1 → A1 … 6 → C2。
 * ⚠️ 只写**下界**（A1 没有下界，正好是「比第一个还小」）。
 * ⚠️ 管理台的「改分数 → 实时看档位」也读它（服务端随 bootstrap 下发）——
 *    前端不许自己再写一份阈值，否则调了公式页面就开始说谎。
 */
export const DIFFICULTY_BANDS: readonly number[] = [1.5, 2.5, 3.5, 4.5, 5.5]

/**
 * 旧正文里的三档 ASCII（CEFR 之前）—— **只为兼容，不要再往数据里写**。
 *
 * ⚠️ 为什么留着：正文是静态资源，可能比代码旧。这是**显式映射**，不是「补默认档位」。
 * ⚠️ 映射到 A2 / B1 / B2（原来那三档 = 初级 / 中级 / 高级）：
 *    老内容的「初级」其实是初高中词汇（A2），不是 A1。
 * ⚠️⚠️ 老 JSON 里的**数字** 0–3 无法与现在的 0–5 区分版本（0 仍是 A1，但
 *    老的 3 是「专家」、现在 3 是 B2）。这是已知代价：库里的 `difficulty`
 *    已由迁移 0072 按 `scores` 重算，正文 JSON 若还有存量数字需同样重跑。
 */
const LEGACY_LEVEL: Record<string, ArticleLevel> = { easy: 1, medium: 2, hard: 3 }

/** CEFR 字样 → 档位（大小写不敏感） */
const CEFR_LEVEL: Record<string, ArticleLevel> = {
  a1: 0, a2: 1, b1: 2, b2: 3, c1: 4, c2: 5,
}

/**
 * 把任意来源的值收成一个档位；认不出就是 null。
 *
 * 认：`0–5`（数字或数字字符串）、`'A1'…'C2'`（大小写不敏感）、旧 ASCII（easy/medium/hard）。
 *
 * ⚠️ 认不出时**返回 null，绝不默认成某一档**：
 *    编出来的档位比没有档位更糟 —— 用户会以为这一句真的被评过级。
 */
export function normalizeLevel(v: unknown): ArticleLevel | null {
  if (typeof v === 'number') {
    return Number.isInteger(v) && v >= 0 && v <= 5 ? (v as ArticleLevel) : null
  }
  if (typeof v === 'string') {
    const s = v.trim()
    if (/^[0-5]$/.test(s)) return Number(s) as ArticleLevel
    const cefr = CEFR_LEVEL[s.toLowerCase()]
    if (cefr !== undefined) return cefr
    const legacy = LEGACY_LEVEL[s.toLowerCase()]
    if (legacy !== undefined) return legacy
  }
  return null
}

/**
 * 三个判据的评分（顺序 **词汇 / 发音 / 长度**）—— 各是 **1–6** 的整数；认不出 ⇒ null。
 *
 * ⚠️ 认不出就整组丢掉，**不许只补其中缺的那个** —— 一个补出来的分会让
 *    difficultyFromScores 算出一个「看着合理但没人给过」的档位。
 */
export function normalizeScores(v: unknown): DifficultyScores | null {
  if (!Array.isArray(v) || v.length !== 3) return null
  const out: number[] = []
  for (const item of v) {
    const n = typeof item === 'number' ? item : Number(item)
    if (!Number.isInteger(n) || n < 1 || n > 6) return null
    out.push(n)
  }
  return out as DifficultyScores
}

/**
 * ⭐ 三个判据分 → **一个**档位：score = (5a + 3b + 2c) / 10，再按档位切分。
 *
 * ⚠️ 这是**规则**：模型只负责给三个分，算术在这里做 —— 让 LLM 自己算加权和，
 *    它总有几个算错，而错了以后正文里存的档位就**和它自己给的分对不上**了。
 * ⚠️ 边界是**左闭右开**：[1.5,2.5) A2、[2.5,3.5) B1 …；等价于「四舍五入到 1–6」。
 */
export function difficultyFromScores(v: unknown): ArticleLevel | null {
  const s = normalizeScores(v)
  if (!s) return null
  const score = weightedScoreOf(s)!
  let level = 0
  for (const band of DIFFICULTY_BANDS) if (score >= band) level++
  return level as ArticleLevel
}

/**
 * 三个判据分 → 加权总分（1.0–6.0）—— **只给管理台与日志看**，不进正文 JSON。
 * ⚠️ 与 difficultyFromScores 用同一个公式与权重，别在两处各写一遍。
 */
export function weightedScoreOf(v: unknown): number | null {
  const s = normalizeScores(v)
  if (!s) return null
  return (DIFFICULTY_WEIGHTS[0] * s[0] + DIFFICULTY_WEIGHTS[1] * s[1] + DIFFICULTY_WEIGHTS[2] * s[2]) / 10
}
