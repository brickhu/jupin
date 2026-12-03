import { and, asc, eq, inArray, lt } from 'drizzle-orm'
import { LEVEL_LABEL, dayNumber, dayStartUtc, normalizeLevel } from '@jushuo/shared'
import type { ArticleLevel, TodayReasonWhy } from '@jushuo/shared'
import { db } from '../db'
import { confirmedParticipation } from './participation-filter'
import { articles, participations, users } from '../db/schema'
import { hasContent } from './content'
import { getArenaStatsBatch } from './leaderboard'

/**
 * ⭐⭐ **今日推荐** —— 按参与记录**分场**，不再给所有人同一句。
 *
 * ⚠️⚠️ 与 services/schedules.ts 的分工（这是这次改动的核心）：
 *   · schedules = 「哪一天读哪一句」：运营排期 / 按天轮转，**对所有人一样**。
 *     它现在只负责「这次提交记到哪一天」；首页下半段是「最新上线」（句库按上线时间取）。
 *   · 这里 = 「**你今天适合读哪一句**」：按我的参与记录分场。
 *     ⇒ 首页那张"今日挑战"卡从这里来，不再用轮转那句。
 *
 * ⭐ 四条规则（用户 2026-09 定），**顺序就是优先级**：
 *
 *   ① **先定我的档位**（levelOf）：最近参与的句子都在哪一档，就推哪一档。
 *      长期在 C2 的人不会被推回 A1 —— 这正是旧轮转最鸡肋的地方。
 *   ② **同档同句**：同一档位的用户当天拿到**同一句**。不能完全千人千面 ——
 *      每个人的句子都不一样的话，就没有"竞技场"了（榜单会散成一人一张）。
 *   ③ **未读优先**（只算**今天之前**读过的）：如果这一档今天那句我**以前**参与过，
 *      就换成"我还没参与过的"。
 *      池子越小这条越关键（句子量少时，同一句几天就轮回来一次）。
 *   ④ **兜底**：该档一句都没有（内容还没铺到那一档）→ 就近换档。
 *      ⚠️ 「换了档」这件事**只记在 level / myLevel 两个字段上**（端侧要区分时自己比），
 *        曾经还拼一句 reason 显示给用户 —— 已删（见 TodayPick 的说明）。
 *
 * ⚠️ 只返回「选哪一句 + 为什么」；正文 / 统计 / 音频由路由去补
 *    （见 routes/articles.ts 的 today 路由）—— 这一层不碰内容文件。
 */

/** 库句柄 —— 可注入，理由同 services/article-index.ts 的 Database */
type Database = typeof db

/**
 * ⚠️⚠️ **这两个数是"英文水平"的定义**（用户 2026-09 亲自界定的），改这里就够了：
 *
 *   · MASTERY_SCORE 多少分算"这一档过了"
 *   · MASTERY_COUNT 要几**句**（不是几次）达到这条线才算过
 *
 * ⚠️ 记的是"句"不是"次"：参与记录是**一人一句一行**，所以"两句 ≥85"
 *    天然要求你在这一档的不同句子上都做到 —— 反复重读同一句凑不出来。
 */
const MASTERY_SCORE = 85
const MASTERY_COUNT = 2

/**
 * ⭐⭐ **降档的两条判据**（2026-10-15 加，见 demoteOf）。
 *
 * ⚠️ 为什么需要"降档"：原来的档位**只会升不会降**（② 那条"没过线 ⇒ 练过的最高档"），
 *    于是断档半年回来的人、或在自己档里连着读崩的人，会被**一直钉在**那个档上 ——
 *    越读越挫败，而连战也保不住。**这一条是保体验的，不是保难度的。**
 */
const DEMOTE_GAP_DAYS = 7
const DEMOTE_LOW_SCORE = 60
const DEMOTE_LOW_RUN = 3

/**
 * ⭐ **汇总多少个薄弱词**（`tierTroubleWords` 的 limit）。
 * ⚠️ 别取太大：取到几百个之后"踩中"就变成了必然，排序等于没排。
 */
const TROUBLE_WORDS_LIMIT = 30

export interface MyLevel {
  /** 我的水平档（0 A1 / 1 A2 / 2 B1 / 3 B2 / 4 C1 / 5 C2） */
  level: ArticleLevel
  /** 这个档位是怎么来的（人话，只供排查；**不给用户看**，见 TodayPick.why） */
  basis: string
  /**
   * ⭐ **新用户**：一条参与记录都没有 —— 首页理由要说「先从 A1 开始」（prd §7.1）。
   * ⚠️ 只有"确实没有任何参与记录"才是 true；有记录但难度认不出来（老内容）
   *    不算新用户 —— 那是内容缺口，不是这个人没来过。
   */
  isNew: boolean
}

/**
 * ⭐ 档位文案直接用 `@jushuo/shared` 的 `LEVEL_LABEL`（A1…C2）——
 *    这里**不再留第二份映射**（曾经有一份同值的 `LABEL`，与界面那份各改各的）。
 *    拼推荐理由时只用它，保证服务端算出来的那句话与界面徽章一致。
 */

/** 高 → 低，找"最高的那一档"时用 */
const DESC_LEVELS: ArticleLevel[] = [5, 4, 3, 2, 1, 0]

/**
 * ⭐⭐ 定我的**英文水平**。
 *
 * ⚠️⚠️ 用户 2026-09 纠正过一次概念，这里写的才是对的那个：
 *
 *     ❌ 不是「你最近老在哪个场练，就推哪个场」—— 那只是"最近去过哪儿"。
 *     ✅ 看的是**成绩单**：某一档拿到过 MASTERY_COUNT 句 MASTERY_SCORE 分以上，
 *        那一档就是你的英文水平。
 *        例：在 B2 场有过两次 >85 的成绩 ⇒ **B2 用户**（与他在那儿读过几次无关）。
 *
 * 判定顺序：
 *   ① 从高往低扫，**最高的那一档**里"过了的句子数"够 ⇒ 就是它
 *   ② 一档都没过 ⇒ 退到**你练过的最高档**（你至少在那儿练，但还没证明）
 *   ③ 什么都没练过 ⇒ A1（新用户）
 *
 * ⚠️ 用参与记录（rather than 逐条 submissions）是有意的：一人一句一行，
 *    "两句 ≥85"比"两条成绩 ≥85"更严 —— 重读同一句凑不出水平。
 */
/**
 * ⭐⭐ **要不要降一档**（纯函数，便于单测）。
 *
 * 两条判据，命中任一条就降：
 *   · **断档**：距上一次参与超过 `DEMOTE_GAP_DAYS` 天 ⇒ 手生了，回来先读简单一档；
 *   · **手感**：**该档最近 `DEMOTE_LOW_RUN` 次**全都低于 `DEMOTE_LOW_SCORE` ⇒ 这一档现在读不动。
 *
 * ⚠️ 只看**当前这一档内**的成绩（别的档读了不算 —— 与"未读优先只看本档池子"同一条口径）。
 * ⚠️ 降一档就停（不是"降到能读动为止"）：一次只降一档，下一轮还能再判。
 * ⚠️ 到 A1（0）就不再降。
 * ⚠️ 断档时**不要求**有本档记录：刚升上来就没再来的也一样该降。
 */
export function demoteOf(input: {
  /** 当前档位 */
  level: ArticleLevel
  /** 该档的参与记录（`best` 分数 + `lastAt`） */
  inTier: { best: number | string | null; lastAt: Date | string }[]
  /** 这个人最近一次参与的时间（没有任何参与记录时 null） */
  lastAt: Date | string | null
  /** 现在（注入以便单测） */
  now: Date
}): { level: ArticleLevel; basis: string } | null {
  const { level, inTier, lastAt, now } = input
  if (level <= 0) return null

  const gapDays =
    lastAt === null
      ? null
      : Math.floor((now.getTime() - new Date(lastAt as unknown as string).getTime()) / 86400_000)

  /** ⚠️ 时钟回拨等脏数据（负数）不算断档 —— 那是"没数据"，不是"很久没读" */
  if (gapDays !== null && gapDays >= DEMOTE_GAP_DAYS) {
    return {
      level: (level - 1) as ArticleLevel,
      basis:
        '距上次参与已经 ' + gapDays + ' 天 —— 先回' + LEVEL_LABEL[(level - 1) as ArticleLevel] +
        '场找回手感（连战也保得住）',
    }
  }

  const recent = [...inTier]
    .sort((a, b) => new Date(b.lastAt as unknown as string).getTime() - new Date(a.lastAt as unknown as string).getTime())
    .slice(0, DEMOTE_LOW_RUN)
  if (recent.length === DEMOTE_LOW_RUN && recent.every((r) => Number(r.best) < DEMOTE_LOW_SCORE)) {
    return {
      level: (level - 1) as ArticleLevel,
      basis:
        LEVEL_LABEL[level] + '场最近 ' + DEMOTE_LOW_RUN + ' 句都没到 ' + DEMOTE_LOW_SCORE +
        ' 分 —— 先回' + LEVEL_LABEL[(level - 1) as ArticleLevel] + '场',
    }
  }
  return null
}

/**
 * ⭐⭐ **这一档"普遍读不好的词"**（用户 2026-10-15：让推荐更懂这个人）。
 *
 * 数据来自 `participations.weak_points`（B82/B83 落地的**结构化事实**：词 + 次数 + 最低分）。
 * 把这一档里所有人的薄弱词按次数汇总，取最高的若干个 ⇒ 用来给候选句子打分。
 *
 * ⚠️⚠️ **只算"窗口起始日之前更新过"的参与记录**（`last_at < dayStartUtc(date)`）——
 *    这是"同档同句"能成立的**前提**：汇总如果随今天新产生的数据变，
 *    那今天早开始窗口的人与晚开始的人会算出**不同的排序** ⇒ 同一档同一天拿到不同句子，
 *    竞技场就碎了（那正是这条设计要避免的）。
 *    ⇒ 用"昨天的状态"排今天的句：**当天内稳定**，跨天才微调。
 *
 * ⚠️ 返回的是 `Map<词, 次数>`；词按原文（含标点）存，与 `weak_points` 的口径一致。
 */
export async function tierTroubleWords(
  level: ArticleLevel,
  date: string,
  limit: number,
  database: Database = db,
): Promise<Map<string, number>> {
  const rows = await database
    .select({ weak: participations.weakPoints })
    .from(participations)
    .innerJoin(articles, eq(articles.id, participations.articleId))
    .where(
      and(
        confirmedParticipation,
        eq(articles.difficulty, level),
        lt(participations.lastAt, dayStartUtc(date)),
      ),
    )

  const total = new Map<string, number>()
  for (const r of rows) {
    const list = (r.weak ?? []) as { word?: unknown; count?: unknown }[]
    if (!Array.isArray(list)) continue
    for (const w of list) {
      const word = String(w.word ?? '')
      if (!word) continue
      total.set(word, (total.get(word) ?? 0) + (Number(w.count) || 0))
    }
  }

  return new Map(
    [...total.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit),
  )
}

/**
 * ⭐ **一句候选句子里"踩中多少薄弱词"**（纯函数，便于单测）。
 *
 * ⚠️ 比对用**去标点小写**的形式：`weak_points` 里的词带标点（`count.` / `simpler.`），
 *    而比对时不带 —— 否则"同一个词换个标点"就算两回事，命中率会虚低。
 * ⚠️ 不用子串匹配（`in` 会把 `as` 命中 `simpleaspossible` 那种）—— 逐词比 ✅。
 */
export function troubleScoreOf(words: string[], trouble: Map<string, number>): number {
  if (trouble.size === 0) return 0
  const norm = (w: string) => w.toLowerCase().replace(/[^a-z']/g, '')
  let score = 0
  for (const w of words) {
    const n = norm(w)
    if (n && trouble.has(n)) score += trouble.get(n) ?? 0
  }
  return score
}

export async function myLevelOf(
  userId: number,
  database: Database = db,
  /** 现在（注入以便单测"断档"那条判据） */
  now: Date = new Date(),
): Promise<MyLevel> {
  const rows = await database
    .select({
      // difficulty 在 articles 上（参与记录只存句子 id）—— 一次 join 拿回来
      difficulty: articles.difficulty,
      best: participations.bestScore,
      /** ⭐ 降档判据要用（断档 + 该档最近几次的手感） */
      lastAt: participations.lastAt,
    })
    .from(participations)
    .innerJoin(articles, eq(articles.id, participations.articleId))
    .where(and(confirmedParticipation, eq(participations.userId, userId)))

  if (rows.length === 0) {
    return { level: 0, basis: '还没有参与记录 —— 从 A1 开始', isNew: true }
  }

  /** 每档：练过的句子数 / 过了线的句子数 */
  const played = new Map<ArticleLevel, number>()
  const proven = new Map<ArticleLevel, number>()
  for (const r of rows) {
    const lv = normalizeLevel(r.difficulty)
    if (lv === null) continue // 老内容没有难度 ⇒ 不进画像（不猜）
    played.set(lv, (played.get(lv) ?? 0) + 1)
    if (Number(r.best) >= MASTERY_SCORE) proven.set(lv, (proven.get(lv) ?? 0) + 1)
  }

  /** 基准档（升档那两条）—— ⚠️ 算完还要过一遍降档，见下面 */
  /** ⚠️ 这里不带 isNew：它只在"一条记录都没有"那一支为 true（见上面的提早 return） */
  let base: { level: ArticleLevel; basis: string } | null = null

  // ① 最高的、过了线的那一档
  for (const lv of DESC_LEVELS) {
    const n = proven.get(lv) ?? 0
    if (n >= MASTERY_COUNT) {
      base = {
        level: lv,
        basis: '在' + LEVEL_LABEL[lv] + '场有 ' + n + ' 句拿到 ' + MASTERY_SCORE + ' 分以上 —— 你的水平在这一档',
      }
      break
    }
  }

  // ② 没过线 ⇒ 练过的最高档
  if (!base) {
    for (const lv of DESC_LEVELS) {
      const n = played.get(lv) ?? 0
      if (n > 0) {
        base = {
          level: lv,
          basis:
            '还没有哪一档拿到 ' + MASTERY_COUNT + ' 句 ' + MASTERY_SCORE + ' 分以上 —— ' +
            '先按你练过的最高档（' + LEVEL_LABEL[lv] + '，' + n + ' 句）',
        }
        break
      }
    }
  }

  // ③ 有参与记录但难度都认不出来（老内容）⇒ 兜底 A1
  if (!base) return { level: 0, basis: '参与过的句子没有难度信息 —— 先按 A1', isNew: false }

  /**
   * ⭐⭐ **降档**（2026-10-15 加）：档位原来**只会升不会降** ⇒ 断档半年回来的人、
   *    或在自己档里连着读崩的人，会被一直钉在那个档上。判据与理由见 demoteOf。
   */
  const lastAt = rows.reduce<Date | null>((acc, r) => {
    const t = new Date(r.lastAt as unknown as string)
    return Number.isFinite(t.getTime()) && (acc === null || t > acc) ? t : acc
  }, null)
  const demote = demoteOf({
    level: base.level,
    inTier: rows.filter((r) => normalizeLevel(r.difficulty) === base.level),
    lastAt,
    now,
  })
  return demote ? { ...demote, isNew: false } : { ...base, isNew: false }
}

export interface TodayPick {
  articleId: string
  /** 实际用了哪一档（与 myLevel 不同 = 发生了兜底换档） */
  level: ArticleLevel
  /** 我原本的档位 */
  myLevel: ArticleLevel
  /** 档位是怎么来的（人话，**只供排查**；给用户看的是 why → 路由渲染成 reason） */
  levelBasis: string
  /**
   * ⭐ **为什么是这一句** —— 四种来源之一（prd §7.1）：
   *   · `new`        新用户（一条参与记录都没有）
   *   · `same-level` 同档同句（正常情况）
   *   · `unread`     未读优先真正挪过句（默认那句"窗口开始前读过"）
   *   · `fallback`   该档没有句子 ⇒ 就近换档
   *
   * ⚠️ 路由用 `todayReasonOf()` 把它渲染成人话（≤20 字）给端侧 ——
   *    本文件**不拼文案**（文案是产品口径，在 shared 的纯函数里、有单测）。
   * ⚠️ 窗口内**已分配**的那一句再次请求时（★①），`unread` 无法从库里复原
   *    （它取决于"分配那一刻"的未读状态）⇒ 那一路按 `new` / `fallback` / `same-level`
   *    三选一诚实给出；句子本身仍然固定不变。
   */
  why: TodayReasonWhy
}

/** 该档的句子，顺序**必须稳定**（按 id）—— 取模结果不能让查询计划改变 */
async function bandOf(lv: ArticleLevel, database: Database): Promise<string[]> {
  const rows = await database
    .select({ id: articles.id })
    .from(articles)
    .where(and(eq(articles.isActive, true), eq(articles.difficulty, lv)))
    .orderBy(asc(articles.id))
  return rows.map((r) => r.id)
}

/**
 * 就近换档：距离近的先试；同距离**先往下**（别把 A1 用户扔进 C2 场）。
 * ⚠️ 内容没铺满时这条会被频繁走到 —— 所以 level / myLevel 必须如实反映它。
 */
function neighborLevels(lv: ArticleLevel): ArticleLevel[] {
  const all: ArticleLevel[] = [0, 1, 2, 3]
  return all
    .filter((x) => x !== lv)
    .sort((a, b) => {
      const da = Math.abs(a - lv)
      const db2 = Math.abs(b - lv)
      if (da !== db2) return da - db2
      // 同距离先试**数值小**的（= 更简单那一档）：宁可降一点，也别把 A1 用户扔进 C2 场
      return a - b
    })
}

/**
 * ⭐⭐ 今日推荐窗口的长度 —— **以用户为单位，每 24 小时换一次**（用户 2026-09 定的口径）。
 *
 * ⚠️⚠️ 它与 shared/day.ts 的「自然日」是**两套东西**，别再混：
 *    · 自然日（北京时间 0 点切）—— streak、每日能量补足、提交归属用的还是它；
 *    · 这个 24 小时窗口 —— **只用于「首页今日挑战这一句」**。
 *    窗口的起点是**这个人第一次被分配的那一刻**（users.today_assigned_at），
 *    不是全站统一的 0 点，所以同一个人永远是「从上一次分配算起的 24 小时」。
 */
const WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * ⭐ 选今天（这一个 24 小时窗口）的这一句。
 *
 * ⚠️⚠️ 语义（2026-09 改）：
 *    · 已有分配且 now - assigned_at < 24h ⇒ **原样返回那一句**
 *      （只要文章还在、isActive；下架/删了就重新分配）；
 *    · 否则 ⇒ 按下面四条规则选一句，把 today_article_id / today_assigned_at 落库。
 *
 * ⚠️⚠️⚠️ **选句按「窗口起始日」的天号取模，不按当前时刻** —— 这是竞技场不散的根据：
 *    如果按「当前时刻」取模，那么任意两个在不同分钟开始窗口的人都会落到不同的句子上，
 *    竞技场就碎成一人一句、榜单失去可比性。
 *    按**窗口起始日**取模之后：同一天开始窗口的人拿到**同一句**；
 *    而窗口只有 24 小时，所以任意时刻每个档位**最多两句「在飞」**
 *    （昨天开始、还没到 24 小时的那句 + 今天开始的这句）。
 *    ⇒ 首页那一句只可能和另一批人在同一个竞技场里，榜单是满的。
 *
 * @param date 'YYYY-MM-DD'（服务端的今天，见 shared/day.ts）——
 *   它是**新窗口的起始日**，不是「当前时刻」。同一天分配的人取模结果相同。
 * @returns 句库一句都没有时 null（调用方按"部署问题"报 503）
 */
export async function recommendToday(
  userId: number,
  date: string,
  database: Database = db,
): Promise<TodayPick | null> {
  const me = await myLevelOf(userId, database)

  /**
   * ★ ① 先认这个用户**当前窗口里已经分到的那一句**。
   *
   * ⚠️⚠️ 这一步是这轮改动的核心，别再删：窗口内一律以**库里那一句**为准。
   *    不能因为「他刚把这一句读了」就重选 —— 那正是上一个 bug 的形状
   *    （读完返回首页，卡片当着他的面变成另一句，当天的成果也跟着没了）。
   *    「今天读了它」= 正在完成这件事，不是「该换一句」的理由。
   *
   * ⚠️ 分配过的文章**下架或删了**（isActive=false / 查不到）就作废、往下重新分配 ——
   *    否则用户会拿到一张点进去「正文加载失败」的卡。
   * ⚠️ 只看 assigned_at 与 now 的差；**不按自然日**判断（那是上一版口径）。
   */
  const [assigned] = await database
    .select({ articleId: users.todayArticleId, assignedAt: users.todayAssignedAt })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  if (assigned?.articleId && assigned.assignedAt) {
    const ageMs = Date.now() - new Date(assigned.assignedAt).getTime()
    // ⚠️ ageMs >= 0：时间戳在未来（时钟回拨等脏数据）不算「窗口内」，重新分配更安全
    if (ageMs >= 0 && ageMs < WINDOW_MS) {
      const [stillThere] = await database
        .select({ id: articles.id, difficulty: articles.difficulty })
        .from(articles)
        .where(and(eq(articles.id, assigned.articleId), eq(articles.isActive, true)))
        .limit(1)
      if (stillThere) {
        const level = normalizeLevel(stillThere.difficulty) ?? me.level
        return {
          articleId: stillThere.id,
          // ⚠️ 实际档位以**这一句自己的难度**为准（分配时可能发生过兜底换档）
          level,
          myLevel: me.level,
          levelBasis: me.basis,
          /**
           * ⚠️ 窗口内再次请求：`unread` **无法复原**（它取决于分配那一刻的未读状态），
           *    所以这里诚实退到 new / fallback / same-level 三种之一 ——
           *    句子本身仍然固定不变，变的只是这行理由的**归类**。
           */
          why: me.isNew ? 'new' : level !== me.level ? 'fallback' : 'same-level',
        }
      }
    }
  }

  // ★ ② 该档的候选；空了就就近换档
  let level = me.level
  let pool = await bandOf(level, database)
  if (pool.length === 0) {
    for (const alt of neighborLevels(me.level)) {
      const p = await bandOf(alt, database)
      if (p.length > 0) {
        pool = p
        level = alt
        break
      }
    }
  }
  if (pool.length === 0) return null
  /** ⭐ 兜底换档有没有发生（理由要如实说；见 TodayPick.why） */
  const fellBack = level !== me.level

  /**
   * ⭐⭐ **① 用上"这一档普遍读不好的词"**（用户 2026-10-15 定：让推荐更懂这个人）。
   *
   * ⚠️ 数据来自 `participations.weak_points`（B82/B83 落地的**结构化事实**）——
   *    在这之前它**完全没被用过**：每个人辛苦攒的薄弱词，只躺在库里。
   * ⚠️⚠️ 排序**必须当天稳定**（否则同一个档今天早开始窗口的人与晚开始的人拿到不同句子，
   *    竞技场就碎了）⇒ `tierTroubleWords` 只算"窗口起始日**之前**更新过"的参与记录，
   *    今天新产生的数据不参与 ⇒ 当天内排序不会变、跨天才微调。
   * ⚠️ 打分相同就**按 id 升序**兜底（`orderBy` 已经按 id 排过，排序是稳定的 ✅）。
   */
  const trouble = await tierTroubleWords(level, date, TROUBLE_WORDS_LIMIT, database)
  if (trouble.size > 0) {
    const wordRows = await database
      .select({ id: articles.id, words: articles.words })
      .from(articles)
      .where(inArray(articles.id, pool))
    const scoreOf = new Map(
      wordRows.map((r) => [
        r.id,
        troubleScoreOf(
          ((r.words ?? []) as { text?: unknown }[]).map((w) => String(w.text ?? '')),
          trouble,
        ),
      ]),
    )
    /** ⭐ 踩中越多薄弱词的排越前 —— 再取模，于是"今天这一档读哪句"就被薄弱词影响了 */
    pool = [...pool].sort((a, b) => (scoreOf.get(b) ?? 0) - (scoreOf.get(a) ?? 0))
  }

  // ★ ③ 同档同句：**窗口起始日**的天号取模（不是当前时刻，见上面的说明）
  let pickId = pool[((dayNumber(date) % pool.length) + pool.length) % pool.length] as string
  /** 规则 ④ 真的把句子挪走了吗（理由要说「这句你还没读过」） */
  let movedToUnread = false

  /**
   * ★ ④ 未读优先 —— 判据是「**这个窗口开始之前**读过的」，
   *    不是「今天之前」也不是「曾经读过」。
   *
   * ⚠️⚠️ 为什么必须是「窗口开始之前」，把上一版的口径讲清楚：
   *    上一版按自然日判（lastAt < dayStartUtc(date)，date = 今天），
   *    于是「今天刚读完这一句」会被判成读过 ⇒ 返回首页时规则④立刻换一句，
   *    卡片当着他的面变（这个 bug 用户报过）。
   *    现在把比较基准换成**窗口起始日的 UTC 起点**（dayStartUtc(窗口起始日)）：窗口内读的那次不算数，
   *    只有「窗口开始前就参与过这一句」才会被挪开。
   *    窗口内那一句是**固定**的，这条与上面的 ★① 一起构成那个保证。
   *
   * ⚠️ 仍然只看**这个档位的池子**：换档才需要重新判未读，别的档读了不算。
   */
  const mine = await database
    .select({ articleId: participations.articleId, lastAt: participations.lastAt })
    .from(participations)
    .where(
      and(
        confirmedParticipation,
        eq(participations.userId, userId),
        inArray(participations.articleId, pool),
        // ⚠️ date 是窗口起始日；它的 UTC 起点就是窗口开始的自然日边界
        lt(participations.lastAt, dayStartUtc(date)),
      ),
    )
  const read = new Map(mine.map((r) => [r.articleId, r.lastAt]))

  if (read.has(pickId)) {
    const fresh = pool.filter((id) => !read.has(id))
    if (fresh.length > 0) {
      pickId = fresh[((dayNumber(date) % fresh.length) + fresh.length) % fresh.length] as string
      movedToUnread = true
    } else {
      // ★ ⑤ 整档都读过了 → 挑**放得最久**的那句（不是随机，也不是从头再来）
      let oldest = pickId
      let oldestAt = Number.POSITIVE_INFINITY
      for (const [id, at] of read) {
        const t = new Date(at as unknown as string).getTime()
        if (t < oldestAt) {
          oldestAt = t
          oldest = id
        }
      }
      pickId = oldest
    }
  }

  /**
   * ⭐⭐ **理由归类**（prd §7.1）—— 只给 `why`，文案由路由用 shared 的
   *    `todayReasonOf()` 渲染（≤20 字的人话）。优先级 = 先发生的事先说：
   *      ① 兜底换档（实际档 ≠ 我的档）⇒ 说清"哪档没句子"
   *      ② 新用户 ⇒ 「先从 A1 开始」
   *      ③ 规则 ④ 真的挪过句 ⇒ 「这句你还没读过」
   *      ④ 其余 ⇒ 「这是你熟悉的{难度}」
   *
   * ⚠️ **不再拼"选取规则原文"**（2026-09 用户否掉过）—— 这里只说用户关心的那句人话；
   *    规则细节留在上面那几段注释里（那才是它们该在的地方）。
   */
  const why: TodayReasonWhy = fellBack
    ? 'fallback'
    : me.isNew
      ? 'new'
      : movedToUnread
        ? 'unread'
        : 'same-level'

  /**
   * ★ ⑥ 落库 —— 这是「同一个窗口内不再变」的唯一依据。
   * ⚠️ assigned_at 记的是**现在**（窗口从此刻开始，24 小时后才允许换），
   *    而取模用的是**窗口起始日**（上面的 date）。
   * ⚠️ 必须 UPDATE 到 users 这一行：没有它，下一次请求又会从参与记录现算，
   *    而参与记录会因为他刚读完而变 —— 那正是要消灭的行为。
   */
  await database
    .update(users)
    .set({ todayArticleId: pickId, todayAssignedAt: new Date() })
    .where(eq(users.id, userId))

  return {
    articleId: pickId,
    level,
    myLevel: me.level,
    levelBasis: me.basis,
    why,
  }
}

/**
 * ⭐ **确定性伪随机**（mulberry32）—— 同一个种子给同一串数。
 *
 * ⚠️ 为什么需要它：游客的今日推荐要**按天确定**（见 pickAnonymousArticle），
 *    而"按权重抽"这件事本身需要随机数 ⇒ 用**服务端当天的天号**当种子，
 *    于是"同一天所有人同一句、跨天才换"，同时保留"偏热门"的意图。
 * ⚠️ 不用"先随机再缓存"的做法：那要求调用方有状态，而这里要的是**无状态纯函数**——
 *    谁调、调几次，结果都一样（路由、单测、未来的定时任务都不会各自记一份）。
 */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * ⭐ **加权随机（轮盘赌）** —— 纯函数，单独抽出来是为了能单测。
 *
 * ⚠️ 权重 ≤ 0 的一律按 0 处理（参与人数不可能为负，但脏数据不该让抽样炸掉）。
 * ⚠️ 总权重 ≤ 0（冷启动：这一档还没人参与过）⇒ **等概率**，
 *    而不是固定挑第一条 —— 否则游客永远只看到同一句。
 *
 * @param rng 随机源，默认 Math.random；单测注入它把边界钉死
 * @returns 空数组时 null
 */
export function weightedPick<T>(
  items: T[],
  weights: number[],
  rng: () => number = Math.random,
): T | null {
  if (items.length === 0) return null
  const total = weights.reduce((a, w) => a + Math.max(0, w), 0)
  if (total <= 0) return items[Math.floor(rng() * items.length)] ?? items[0] ?? null

  let roll = rng() * total
  for (let i = 0; i < items.length; i++) {
    roll -= Math.max(0, weights[i] ?? 0)
    if (roll < 0) return items[i]!
  }
  // 浮点边界兜底（rng() 逼近 1 时理论上到不了这里）
  return items[items.length - 1]!
}

/**
 * ⭐⭐ **匿名推荐**（未登录 / 无 uid）—— 首页对游客也要有一张"今日"卡。
 *
 * 口径（用户 2026-09 定）：
 *   · **默认 A1 档**（0）—— 游客没有画像，从 A1 那一档开始；
 *   · 在该档**有正文**的句子里**随机**挑一条；
 *   · 且**参与人数多的更容易被挑中** —— 越热闹的场子越可能被游客看到
 *     （卡片上那行"N 人参与"也更好看）。
 *
 * ⚠️ 与 recommendToday 的关系，以及为什么**不**复用它的 uid=0 分支：
 *   · 有 uid：24 小时窗口 + 这个人的难度档，**确定性**、窗口内固定（会写 users 那一行）；
 *   · 无 uid：根本没有"这个人"，也就没有窗口可谈 ⇒ 每次请求现摇一次，
 *     而且**一个用户行都不写**（纯只读兜底 —— 公开接口不该有建号/改库的副作用）。
 *     recommendToday(0) 是"按窗口起始日取模"的确定性选法，与"随机 + 热度"不是一回事。
 *
 * ⚠️ 权重 = 参与人数（与卡片上"N 人参与"**同源**，都来自 getArenaStatsBatch）。
 * ⚠️ 只从**有正文**的行里挑：给一张点进去空白的卡比不给更糟。
 *
 * @returns A1 档一句都没有（内容没铺到那一档 / 句库为空）时 null，调用方按部署问题报 503
 */
export async function pickAnonymousArticle(
  /** **服务端的今天**（`shared/day.ts` 的 `today()`）—— 抽样的种子，只用来"按天确定" */
  date: string,
  database: Database = db,
): Promise<string | null> {
  // ① A1 档 + 有正文 —— 顺序按 id，保证"等概率"那一支抽样的集合是稳定的
  const rows = await database
    .select({ id: articles.id, text: articles.text })
    .from(articles)
    .where(and(eq(articles.isActive, true), eq(articles.difficulty, 0)))
    .orderBy(asc(articles.id))
  const pool = rows.filter((r) => hasContent(r))
  if (pool.length === 0) return null

  // ② 热度 = 参与人数（一次批量取数，走与卡片、与榜单同一处实现）
  const stats = await getArenaStatsBatch(
    pool.map((r) => r.id),
    0,
  )
  const weights = pool.map((r) => stats.get(r.id)?.participantCount ?? 0)

  /**
   * ⭐⭐ **按「天」确定**（用户 2026-10-15）。
   *
   * ⚠️⚠️ 原来是 `weightedPick(pool, weights)`（默认 `Math.random`）⇒ **每次调用都换一句**：
   *    同一个游客刷新一次首页就换一句，"今日推荐"对游客根本不成立
   *    （首页那张卡"老变"有一半是这里 —— 另一半是端侧每次都重问，已修）。
   * ⚠️ 现在用**服务端当天的天号**当种子：同一天所有人拿到同一句、跨天才换，
   *    而"按参与人数加权"（偏热门）的意图**保留** —— 只是同一天里这件事不再抖。
   * ⚠️ 种子取**服务端的**日期（调用方算好传进来）：客户端时钟可改，而且"同一天"这件事
   *    必须所有人算出来一样。
   */
  return weightedPick(pool, weights, seededRng(dayNumber(date)))?.id ?? null
}
