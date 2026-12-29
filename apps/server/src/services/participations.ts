import { and, asc, count, desc, eq, isNull, max, min, sql, sum } from 'drizzle-orm'

import { db, type Executor } from '../db'
import { participationIdOf } from '@jushuo/shared'
import type { ScoreDimensions, WordScore } from '@jushuo/shared'
import type { ArticleTheme, ArticleWordItem, ParticipationRecord, ScoreParts, WeakPoint } from '@jushuo/shared'
import { countedAsRecord } from './record-rule'
import { getRank } from './leaderboard'
import { playbackRefOf } from './recording'
import { confirmedParticipation } from './participation-filter'
import { addWordStatsForSubmission, rebuildWordStatsForUser } from './word-stats'

import { articles, participationLikes, participations, submissions } from '../db/schema'

/**
 * ⭐⭐ **参与记录的唯一写入方**。
 *
 * 层级（用户 2026-09 定）：竞技场（一篇正文）⊃ 参与记录（一人一行）⊃ 挑战记录（submissions）。
 * 真相永远在 submissions；participations 是**派生索引** —— 与 articles.difficulty /
 * articles.difficulty 同一套路（见 services/article-index.ts 的说明）：
 *   · **只由这里写**；
 *   · **随时可整表重建**，重建前后必须一模一样（rebuildParticipations 的 check 模式就是这条判据）。
 *
 * ⚠️⚠️ **重算，不是累加**：每次挑战结算后拿 submissions 现算**整行**再 upsert。
 *    所以重试 / 重放 / 打分被接管重跑都是**幂等**的，也不会出现
 *    「自增漏了一次就永远差一」这种只有对账才能发现的漂移 ——
 *    0034 删掉的 participant_count / conquered_count 正是那样坏掉的。
 *
 * ⚠️ 口径：**已确认的 `status='scored'` 挑战**才进最佳 / 榜单 / 参与次数（`countedAsRecord()`）——
 *    「音频读不出来 / 引擎判无效」和「出分但没确认」都不算参与次数。
 *    `firstAt` / `lastAt` 仍取该句所有有效出分提交的时刻：待确认参与行要靠它们排序与展示。
 * ⚠️ **对比标准**（bestSubmissionId）= 按榜单的三键全序
 *    （分数降序 → 首次达到该分的时刻升序 → id 升序）取第一条。
 *    所以「我拿什么去比」与「我在榜上排第几」共用同一个定义，不可能各说各话。
 */

/** 库句柄 —— 可注入，理由同 services/article-index.ts 的 Database */
type Database = Executor

/** 参与记录的一行（不含任何时间戳以外的派生） */

export interface ParticipationRow {
  /** ⭐ 对外地址（派生值，见 participationIdOf） */
  id: string
  userId: number
  articleId: string
  attempts: number
  /** ⭐ 三项成长值累计（这条参与下已出分 submissions 之和，见 schema 的说明） */
  cookies: number
  bestScore: string
  worstScore: string
  firstAt: Date
  lastAt: Date
  bestSubmissionId: string
  reachedAt: Date
  /**
   * ⭐ 这一句的**词表快照**（用户 2026-09 要求：「participation 应该快照的（是）words」）。
   * ⚠️ 它同时承载**原文**：`words[].text` 含标点，拼起来就是原句 ——
   *    所以 2026-09 把 `text` 列删了（原文是派生值，不再存第二份）。
   * ⚠️ 只在重算时刷新；句子查不到时退回表里已有的值（见 computeParticipation）。
   */
  words: ArticleWordItem[] | null
  /** ⭐ 与 words 同源同一次读取的**连读标注快照**（`links[i]` 描述 words[i]→words[i+1]） */
  links: string[] | null
}

/** 只算这一句上「已出分」的那批挑战 —— 全文件共用，别在别处各写一遍口径 */
function scoredOf(userId: number, articleId: string) {
  return and(
    eq(submissions.userId, userId),
    eq(submissions.articleId, articleId),
    eq(submissions.status, 'scored'),
    /** ⭐⭐ **确认才算数**：判据在 `record-rule.ts`（**一处**，别抄） */
    countedAsRecord(),
  )
}

/**
 * 这一句上**所有已出分**的提交（含未确认的）—— 只给 firstAt / lastAt 用。
 * ⚠️ attempts / best / worst / cookies 只认 scoredOf（已确认），不是这里。
 */
function allScoredOf(userId: number, articleId: string) {
  return and(
    eq(submissions.userId, userId),
    eq(submissions.articleId, articleId),
    eq(submissions.status, 'scored'),
  )
}

/**
 * 算出一行参与记录 —— **只读，不写**。
 * sync 与 rebuild **共用这一份**，所以「每次挑战后写下的」和「整表重建算出来的」
 * 不可能分叉。
 *
 * @returns 这一句上没有已出分记录、或没有任何已确认挑战时 null
 */
async function computeParticipation(
  userId: number,
  articleId: string,
  database: Database,
): Promise<ParticipationRow | null> {
  /** firstAt / lastAt 取该句所有有效出分提交的时刻（含待确认，参与行要据此排序）。 */
  const [attemptsAgg] = await database
    .select({
      firstAt: min(submissions.createdAt),
      lastAt: max(submissions.createdAt),
    })
    .from(submissions)
    .where(allScoredOf(userId, articleId))

  if (!attemptsAgg?.firstAt || !attemptsAgg.lastAt) return null

  /**
   * ⭐ attempts / best / worst / cookies 只统计**已确认**的提交（`countedAsRecord()`）。
   *    还没确认过任何一条时返回 null —— participation 行由 `ensurePendingParticipation`
   *    保持 pending（attempts=0、bestSubmissionId 为 null，榜单排除它）。
   */
  const [agg] = await database
    .select({
      attempts: count(),
      best: max(submissions.score),
      worst: min(submissions.score),
      /**
       * ⭐⭐ 累计成长值：这条参与下已确认的每次挑战之和。
       */
      cookies: sum(submissions.cookiesEarned),
    })
    .from(submissions)
    .where(scoredOf(userId, articleId))

  if (
    !agg ||
    Number(agg.attempts ?? 0) === 0 ||
    agg.best === null ||
    agg.best === undefined ||
    agg.worst === null ||
    agg.worst === undefined
  ) {
    return null
  }

  /**
   * ⭐ 对比标准 = 已确认提交按全序的第一条。
   * ⚠️ 三个键与 services/leaderboard.ts 的排序**逐字相同**：
   *    分数降序 → reachedAt 升序 → userId 升序。
   */
  const [best] = await database
    .select({ id: submissions.id, createdAt: submissions.createdAt })
    .from(submissions)
    .where(scoredOf(userId, articleId))
    .orderBy(desc(submissions.score), asc(submissions.createdAt), asc(submissions.id))
    .limit(1)

  if (!best) return null

  /**
   * ⭐ 取这一句的**快照来源**：词表 + 连读标注。
   */
  const [art] = await database
    .select({ words: articles.words, links: articles.links })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1)

  const words = art?.words ?? null
  const links = art?.links ?? null

  return {
    words,
    links,
    userId,
    articleId,
    id: participationIdOf(userId, articleId),
    attempts: Number(agg.attempts),
    cookies: Number(agg.cookies ?? 0),
    bestScore: String(agg.best),
    worstScore: String(agg.worst),
    firstAt: attemptsAgg.firstAt,
    lastAt: attemptsAgg.lastAt,
    bestSubmissionId: best.id,
    reachedAt: best.createdAt,
  }
}

/** 幂等写一行 */
async function upsertOne(row: ParticipationRow, database: Database): Promise<void> {
  await database
    .insert(participations)
    .values(row)
    .onDuplicateKeyUpdate({
      set: {
        // ⚠️ id 是派生值，重算必然相同 —— 但仍然写上去：万一某天算法改了，
        //    这一行会跟着修正，而不是留着一个按旧算法算出来的地址
        id: row.id,
        attempts: row.attempts,
        cookies: row.cookies,
        bestScore: row.bestScore,
        worstScore: row.worstScore,
        firstAt: row.firstAt,
        lastAt: row.lastAt,
        bestSubmissionId: row.bestSubmissionId,
        reachedAt: row.reachedAt,
        words: row.words,
        links: row.links,
      },
    })
}

/**
 * ⭐ **每次挑战结算后调用** —— 参与记录唯一的生产入口（见 services/scoring.ts）。
 *
 * ⚠️ 结算前那一条还是 scoring / 失败的，口径上不算参与 ⇒ 这里会直接返回、不写。
 */
export async function syncParticipation(
  userId: number,
  articleId: string,
  database: Database = db,
): Promise<void> {
  const row = await computeParticipation(userId, articleId, database)
  if (!row) return
  await upsertOne(row, database)
}

export interface ParticipationMismatch {
  userId: number
  articleId: string
  what: string
  expected: string
  actual: string
}

export interface RebuildResult {
  /** 算出来的参与记录条数 */
  computed: number
  /** 实际写入 / 检查的条数 */
  rows: number
  /** 表里有、但按 submissions 不该有的（只有写入模式会删） */
  orphans: number
  mismatches: ParticipationMismatch[]
}

/** 把一行摊成可比较的字符串（Date → ISO，NaN 之类都在这里暴露） */
function flat(row: ParticipationRow | null): Record<string, string> | null {
  if (!row) return null
  return {
    id: String(row.id),
    attempts: String(row.attempts),
    cookies: String(row.cookies),
    bestScore: String(row.bestScore),
    worstScore: String(row.worstScore),
    firstAt: row.firstAt.toISOString(),
    lastAt: row.lastAt.toISOString(),
    bestSubmissionId: String(row.bestSubmissionId),
    reachedAt: row.reachedAt.toISOString(),
    // ⚠️ 两个快照列也进对账：重建前后不一致要报出来（"派生索引"的验收判据）
    words: JSON.stringify(row.words ?? null),
    links: JSON.stringify(row.links ?? null),
  }
}

/**
 * 整表重建 / 对账。
 *
 * ⚠️ 两种模式共用同一份计算：
 *   · 默认（写入）：把每个 (user, article) 重算一遍写回去，**并删掉孤儿行**
 *     （挑战记录被清掉之后留下的参与行 —— 不删的话榜单会显示"幽灵参与者"）；
 *   · check: true：**只算不写**，把与表里不一致的逐字段报出来。
 *     ⚠️ 这是它作为"派生索引"的验收判据：全量重建前后必须完全一致。
 */
export async function rebuildParticipations(
  opts: { check?: boolean; database?: Database } = {},
): Promise<RebuildResult> {
  const database = opts.database ?? db
  const check = opts.check ?? false

  /** 该有参与记录的那些 (user, article) —— 从**真相**里数出来，不是从表里读 */
  const pairs = await database
    .selectDistinct({ userId: submissions.userId, articleId: submissions.articleId })
    .from(submissions)
    .where(eq(submissions.status, 'scored'))

  const existing = await database
    .select({
      userId: participations.userId,
      articleId: participations.articleId,
      attempts: participations.attempts,
      bestScore: participations.bestScore,
      worstScore: participations.worstScore,
      firstAt: participations.firstAt,
      lastAt: participations.lastAt,
      bestSubmissionId: participations.bestSubmissionId,
      reachedAt: participations.reachedAt,
      /** ⚠️ 同上：对账要逐字段比，id 与三项成长值不选出来就会报假不一致 */
      id: participations.id,
      cookies: participations.cookies,
      // ⚠️ 两个快照列必须在这里也选出来：漏了的话对账会拿 undefined 去比，
      //    报出"expected 有值 / actual 空"的假不一致（我第一次就漏了）
      words: participations.words,
      links: participations.links,
    })
    .from(participations)

  const stored = new Map<string, Record<string, string>>()
  for (const r of existing) {
    stored.set(r.userId + ':' + r.articleId, {
      /** ⚠️ 这里和上面那个 select 是**两处**：选出来了还要在映射里放进去，
       *  漏了就会报「expected 有值 / actual 空」的假不一致（id 上我正好又踩了一次） */
      id: String(r.id),
      attempts: String(r.attempts),
      cookies: String(r.cookies),
      bestScore: String(r.bestScore),
      worstScore: String(r.worstScore),
      firstAt: r.firstAt.toISOString(),
      lastAt: r.lastAt.toISOString(),
      bestSubmissionId: r.bestSubmissionId ?? '',
      /** ⚠️ 待确认的行没有 reachedAt（bestSubmissionId 也为 null）—— 对账时按空串 */
      reachedAt: r.reachedAt ? r.reachedAt.toISOString() : '',
      words: JSON.stringify(r.words ?? null),
      links: JSON.stringify(r.links ?? null),
    })
  }

  let computed = 0
  let rows = 0
  const mismatches: ParticipationMismatch[] = []

  for (const p of pairs) {
    const expected = await computeParticipation(p.userId, p.articleId, database)
    if (!expected) continue
    computed++

    const actual = stored.get(p.userId + ':' + p.articleId)
    if (check) {
      if (!actual) {
        mismatches.push({
          userId: p.userId,
          articleId: p.articleId,
          what: '整行缺失',
          expected: JSON.stringify(flat(expected)),
          actual: '(表里没有)',
        })
        continue
      }
      for (const [what, want] of Object.entries(flat(expected) ?? {})) {
        const got = actual[what] ?? ''
        if (got !== want) {
          mismatches.push({ userId: p.userId, articleId: p.articleId, what, expected: want, actual: got })
        }
      }
      continue
    }

    await upsertOne(expected, database)
    rows++
  }

  let orphans = 0
  if (!check) {
    const want = new Set(pairs.map((p) => p.userId + ':' + p.articleId))
    for (const key of stored.keys()) {
      if (want.has(key)) continue
      orphans++
      const [userId, articleId] = key.split(':')
      await database
        .delete(participations)
        .where(and(eq(participations.userId, Number(userId)), eq(participations.articleId, String(articleId))))
    }
  }

  /**
   * ⭐⭐ 顺带核对 / 修复 `submissions.participation_id` —— 它是**派生列**，
   *    按同一个式子（shared 的 participationIdOf）现算，不依赖参与行是否存在。
   *
   * ⚠️ 为什么必须有这一段：这一列没有外键兜底（提交先于参与行存在，加了外键就写不进去），
   *    所以"写歪了"只能靠这里发现并修回来 —— 老代码写的、手改的、迁移出错的，都归它管。
   * ⚠️ 它是这一列的**唯一读者**（见 db/schema.ts 的说明），也是它敢存在的理由。
   */
  const links = await database
    .select({
      id: submissions.id,
      participationId: submissions.participationId,
      userId: submissions.userId,
      articleId: submissions.articleId,
    })
    .from(submissions)

  for (const l of links) {
    const want = participationIdOf(l.userId, l.articleId)
    if (l.participationId === want) continue
    /**
     * ⚠️ 只有 **check 模式**才报出来（与上面 participations 那段同一套写法）：
     *    apply 模式是"把它改对"，改对了就不再是"不一致" —— 报出来会让
     *    `pnpm db:participations --apply` 永远以失败退出，运维就分不清
     *    "修好了" 和 "修不动" 了（我第一版就是这么写的，实测才发现）。
     */
    if (check) {
      mismatches.push({
        userId: l.userId,
        articleId: l.articleId,
        what: `submissions.participation_id（${l.id}）`,
        expected: want,
        actual: l.participationId,
      })
      continue
    }
    await database.update(submissions).set({ participationId: want }).where(eq(submissions.id, l.id))
  }

  return { computed, rows, orphans, mismatches }
}

/**
 * ⭐⭐ **一条 ParticipationRecord**（一人一句）—— 列表与单取**共用同一个投影**。
 *
 * ⚠️⚠️ 为什么要有这个函数：`GET /api/user/participations`（列表）与
 *    `GET /api/user/participation/{articleId}`（单取）回答的是**同一个事实**。
 *    两处各写一遍映射，迟早出现"列表说读了 3 次、单取说 1 次"这种同一屏自相矛盾。
 *    ⇒ 口径（原文取快照、词数优先用快照、名次跨用户现算）只留这一份。
 *
 * ⚠️ 原始行的列名与 drizzle 的 select 别名一一对应（`best` / `worst` 是别名）。
 * ⚠️ DECIMAL 读回来是**字符串** ⇒ 一律 Number()；`lastAt` 可能是字符串或 Date。
 */
export interface ParticipationRecordSource {
  /** ⭐ 这一行是谁（分享回流时用它回查昵称 / 头像） */
  userId: number
  articleId: string
  attempts: number
  /** ⭐ 这条参与累计赚到的饼干 */
  cookies: number
  /** DECIMAL，drizzle 读回来是字符串 */
  best: string | number | null
  /** 同上 */
  worst: string | number | null
  lastAt: Date | string
  /** 词表**快照**（同时是原文的来源：`words[].text` 拼起来就是原句） */
  words: unknown
  /** ⭐ 达到最高分的时刻（战绩卡「X前上榜」；老行缺就退 lastAt） */
  reachedAt?: Date | string | null
  /** ⭐ 这条参与记录被点赞的次数（公开聚合值；战绩卡用） */
  likeCount?: number | null
  /** ⭐ 被采纳那份的四维（submissions.dimensions 的 JSON 文本） */
  bestDimensions?: string | null
  /** ⭐ 被采纳那份提交的 id（端侧播放录音要它） */
  bestSubmissionId?: string | null
  /** ⭐ 被采纳那份的逐词分（JSON 文本） */
  bestWordScores?: string | null
  /** ⭐ 录音时长（毫秒） */
  bestDurationMs?: number | null
  /** ⭐ 对外地址（派生值，见 participationIdOf） */
  id: string
  /** 连读标注**快照**（与 words 一一对应；老记录没有 ⇒ 空数组） */
  links: unknown
  /**
   * ⭐ `articles.text`（**不是快照**）—— 只用于"词表快照为空"时的**兜底原文**。
   * ⚠️ 有 3 篇内容的 `articles.words` 是空的（内容缺口），那种句子拼不出原文，
   *    只能现取一次 articles.text（路由本来就 join 了 articles）。
   */
  articleText?: string | null
  theme: ArticleTheme | null
  // ── ⭐⭐ 竞技档案（2026-10-15，见 prd §7.2）────────────────────────────
  /** 被采纳那一份的五维明细（JSON 文本） */
  scoreParts?: string | null
  /** 被采纳那份录音 */
  audioUrl?: string | null
  audioDurationMs?: number | null
  /** 累计薄弱词汇（JSON 文本） */
  weakPoints?: string | null
  /** 参与行上的待确认指针（DB 列 `pending_submission_id`）—— 内部用，不对外输出 */
  pendingRef?: string | null
  /**
   * 这一句上**待确认**的成绩单 —— 由参与行的 `pendingRef` 指针解析后塞进来。
   * （见 shared 的说明）
   */
  pendingSubmissionId?: string | null
  pendingScore?: number | null
}

/** 参与行 + 名次 → ParticipationRecord（两个接口唯一的映射入口） */
export function toParticipationRecord(
  row: ParticipationRecordSource,
  rankInfo: { rank: number; participantCount: number },
): ParticipationRecord {
  /**
   * ⚠️ **直接给快照本身**（2026-09 改）：以前这里只给一个词数（`words.length`），
   *    而原文又要靠另一个 `text` 列 —— 于是同一件事有两份数据，还闹出过
   *    「快照是空数组 ⇒ 词数显示 0」的 bug（`Array.isArray([])` 为真，兜底走不到）。
   *    现在：`words`（含标点，**端侧拼出原文**）+ `links`（连读标注）。
   */
  const words = Array.isArray(row.words) ? (row.words as ArticleWordItem[]) : []
  const links = Array.isArray(row.links) ? (row.links as string[]) : []
  /**
   * ⚠️⚠️ **兜底**：词表快照为空（内容缺口，`articles.words = []`）时，
   *    端侧拼不出任何字 ⇒ 这时才把 `articles.text` 现取一次带上（**不落库**）。
   *    ⚠️ 只有这一种情况会给 `text` —— 正常行**没有**这个字段，
   *      免得它变成第二份原文（那正是这轮删掉的东西）。
   */
  const fallbackText =
    words.length === 0 && row.articleText ? { text: row.articleText } : {}

  return {
    id: row.id,
    /** ⭐ 公开面与榜单一致：userId 不是隐私（分享回流要回查资料） */
    userId: Number(row.userId),
    articleId: row.articleId,
    /**
     * ⭐ 这一句累计赚到的饼干（与 users.cookies 同一套口径）。
     * ⚠️ 公开接口也给：成长值本来就是公开的（/api/profile/{id} 就展示这三项）。
     */
    cookies: Number(row.cookies ?? 0),
    words,
    links,
    ...fallbackText,
    attempts: Number(row.attempts ?? 0),
    bestScore: Number(row.best ?? 0),
    worstScore: Number(row.worst ?? 0),
    rank: rankInfo.rank,
    participantCount: rankInfo.participantCount,
    lastAt: new Date(row.lastAt as unknown as string).toISOString(),
    reachedAt: row.reachedAt
      ? new Date(row.reachedAt as unknown as string).toISOString()
      : new Date(row.lastAt as unknown as string).toISOString(),
    likeCount: Number(row.likeCount ?? 0),
    theme: row.theme,
    // ── ⭐⭐ 竞技档案（见 prd §7.2）───────────────────────────────────────
    /** ⚠️ 老列是 JSON 文本，解析失败就当作没有（**不要**让一条脏数据把整个列表打挂） */
    scoreParts: parseJson<ScoreParts>(row.scoreParts),
    audio:
      row.audioUrl
        ? { url: row.audioUrl, durationMs: Number(row.audioDurationMs ?? 0) }
        : null,
    weakPoints: parseJson<WeakPoint[]>(row.weakPoints) ?? [],
    pendingSubmissionId: row.pendingSubmissionId ?? null,
    pendingScore: row.pendingScore ?? null,
    /** ⭐ 被采纳那份的四维（老数据 / 引擎没给就是 null） */
    dimensions: parseJson<ScoreDimensions>(row.bestDimensions),
    /** ⭐ 被采纳那份提交的 id —— 播放录音用它（recording-player 按它取音） */
    bestSubmissionId: row.bestSubmissionId ?? '',
    /** ⭐ 被采纳那份的逐词分 —— 卡片给句子逐词上色 */
    wordScores: parseJson<WordScore[]>(row.bestWordScores),
    /** ⭐ 录音时长 —— 本地存储没有 audio_url，播放时长单独下发 */
    bestDurationMs: Number(row.bestDurationMs ?? 0),
  }
}

/**
 * ⭐⭐ **把一次"确认"的结果落到档案的状态列上**（prd §7.2）。
 *
 * ⚠️⚠️ 它必须在这里 —— `participations` 的**唯一写入方是本文件**（`domain-write-guard` 机器守着）。
 *    确认流程（services/confirm.ts）只调它，不自己 `db.update(participations)`。
 *
 * 规则（用户 2026-10-15 定）：
 *   · **采纳**（分 ≥ 前高）⇒ 分数明细 / 录音**换成这一份**；
 *   · **没采纳** ⇒ 这三样**一个字都不动**（只进不退）；
 *   · **两条路都**：薄弱词累计。
 *
 * ⚠️ 分数本身（bestScore）不在这里写 —— 它是**派生列**，由 `syncParticipation` 从
 *    "已确认的 submissions"聚合出来（见 upsertOne），两处都写就成了两份真相。
 */
export async function applyConfirmation(
  args: {
    userId: number
    articleId: string
    weakPoints: WeakPoint[]
    adopted: boolean
    scoreParts: string | null
    audioKey: string | null
    audioUrl: string | null
    audioDurationMs: number | null
  },
  database: Database = db,
): Promise<void> {
  await database
    .update(participations)
    .set({
      weakPoints: args.weakPoints,
      ...(args.adopted
        ? {
            scoreParts: args.scoreParts,
            audioKey: args.audioKey,
            audioUrl: args.audioUrl,
            audioDurationMs: args.audioDurationMs,
          }
        : {}),
    })
    .where(and(eq(participations.userId, args.userId), eq(participations.articleId, args.articleId)))
}


/**
 * ⭐⭐ **第一次提交时建参与行**（用户 2026-12-03 定）—— 三态共用一行：
 *    `status='pending'` + `pendingSubmissionId`；已有行也要切回 pending 并更新指针
 *    （不碰最佳成绩）。这就是「这条参与上有未确认的 submission」的状态来源。
 *
 * ⚠️ 每次提交都指向**这一条**；点「更新最佳」或「保留最佳」确认后，
 *    `recordConfirmationStats()` 把 status 转 confirmed 并把指针清空。
 *
 * ⚠️ 唯一写入方规则：`participations` 只允许本文件写（见 db/domain-write-guard.test.ts）。
 * ⚠️ 与路由的「锁能量 + 落 submission」在**同一个事务**里，保证不会出现"有提交无参与行"。
 */
export async function ensurePendingParticipation(
  database: Database,
  userId: number,
  articleId: string,
  submissionId: string,
): Promise<void> {
  await database
    .insert(participations)
    .values({
      id: participationIdOf(userId, articleId),
      userId,
      articleId,
      /** 只数已确认提交；待确认行创建时 attempts 保持 0 */
      attempts: sql`(select count(*) from ${submissions} where ${submissions.userId} = ${userId} and ${submissions.articleId} = ${articleId} and ${submissions.status} = 'scored' and ${countedAsRecord()})`,
      bestScore: '0.00000',
      worstScore: '0.00000',
      cookies: 0,
      /** ⚠️ 与 computeParticipation 使用同一来源（submissions 的 createdAt），
       *    不要用 JS `new Date()`：那会和 submit 行差几毫秒，重建对账永远报不一致。 */
      firstAt: sql`(select min(${submissions.createdAt}) from ${submissions} where ${submissions.userId} = ${userId} and ${submissions.articleId} = ${articleId} and ${submissions.status} = 'scored')`,
      lastAt: sql`(select max(${submissions.createdAt}) from ${submissions} where ${submissions.userId} = ${userId} and ${submissions.articleId} = ${articleId} and ${submissions.status} = 'scored')`,
      weakPoints: null,
      bestSubmissionId: null,
      reachedAt: null,
      status: 'pending',
      pendingSubmissionId: submissionId,
    })
    /**
     * ⚠️ `status` 必须一起切回 `pending`；attempts 用**现算的已确认提交数**，
     *    不做 `attempts + 1`。出分但未确认不增加参与次数（2026-12-29 定），
     *    确认后由 syncParticipation 按已确认数重算。
     */
    .onDuplicateKeyUpdate({
      set: {
        pendingSubmissionId: submissionId,
        status: 'pending',
        attempts: sql`(select count(*) from ${submissions} where ${submissions.userId} = ${userId} and ${submissions.articleId} = ${articleId} and ${submissions.status} = 'scored' and ${countedAsRecord()})`,
        firstAt: sql`(select min(${submissions.createdAt}) from ${submissions} where ${submissions.userId} = ${userId} and ${submissions.articleId} = ${articleId} and ${submissions.status} = 'scored')`,
        lastAt: sql`(select max(${submissions.createdAt}) from ${submissions} where ${submissions.userId} = ${userId} and ${submissions.articleId} = ${articleId} and ${submissions.status} = 'scored')`,
      },
    })
}

/**
 * ⭐ 确认时的**统计聚合**（用户 2026-12-03 定）：
 *    · 词汇积分表（按词形累计 sum/count）、错误分布（按音素累计）——**从该句全部已确认提交重算**，
 *      这样重复确认或崩溃恢复都不会翻倍/漏算；
 *    · 记下确认那一刻的名次与人数（只有本次确实在确认该提交时才刷新）；
 *    · 只有当待确认指针仍指向本提交（或已空）时，才清 pending 并转 confirmed；
 *      若期间已有更新的提交待确认，保留那个指针与 pending 状态。
 *    · 用户级单词统计：新确认走增量；恢复旧的半确认状态时整用户重建（绝对值）。
 *
 * ⚠️ 必须在确认事务内、已锁定用户/提交/参与行后调用；出错必须让调用方回滚整笔事务。
 */
export async function recordConfirmationStats(
  database: Database,
  userId: number,
  articleId: string,
  wordScores: WordScore[],
  opts: {
    wordStatsMode: 'increment' | 'rebuild'
    snapshotRank: boolean
    clearPendingFor?: string | null
  },
): Promise<void> {
  const rows = await database
    .select({ wordScores: submissions.wordScores })
    .from(submissions)
    .where(
      and(
        eq(submissions.userId, userId),
        eq(submissions.articleId, articleId),
        eq(submissions.status, 'scored'),
        countedAsRecord(),
      ),
    )

  const wordStats: Record<string, { sum: number; count: number }> = {}
  const errorStats: Record<string, number> = {}
  for (const row of rows) {
    if (!row.wordScores) continue
    let scores: WordScore[] = []
    try {
      const parsed: unknown = JSON.parse(row.wordScores)
      if (Array.isArray(parsed)) scores = parsed as WordScore[]
    } catch {
      /* 坏 JSON 不阻断确认；这一条不参与聚合 */
      continue
    }
    for (const w of scores) {
      const key = String(w.word ?? '').trim()
      if (key) {
        const cur = wordStats[key] ?? { sum: 0, count: 0 }
        wordStats[key] = { sum: cur.sum + Number(w.score ?? 0), count: cur.count + 1 }
      }
      for (const phone of w.badPhones ?? []) {
        const p = String(phone ?? '').trim()
        if (p) errorStats[p] = (errorStats[p] ?? 0) + 1
      }
    }
  }

  const [part] = await database
    .select({ pendingSubmissionId: participations.pendingSubmissionId })
    .from(participations)
    .where(and(eq(participations.userId, userId), eq(participations.articleId, articleId)))
    .for('update')
    .limit(1)
  if (!part) return

  const rank = opts.snapshotRank ? await getRank(articleId, userId, database) : null
  let pendingPatch: { pendingSubmissionId: string | null; status: string } | null = null
  if (opts.clearPendingFor) {
    if (
      part.pendingSubmissionId === null ||
      part.pendingSubmissionId === opts.clearPendingFor
    ) {
      pendingPatch = { pendingSubmissionId: null, status: 'confirmed' }
    } else {
      pendingPatch = { pendingSubmissionId: part.pendingSubmissionId, status: 'pending' }
    }
  }

  await database
    .update(participations)
    .set({
      wordStats,
      errorStats,
      ...(rank
        ? { lastRank: rank.rank, lastRankCount: rank.participantCount }
        : {}),
      ...(pendingPatch ?? {}),
    })
    .where(and(eq(participations.userId, userId), eq(participations.articleId, articleId)))

  /**
   * 用户级单词统计（prd §7.15）：跨句累计「读过的单词 / 次数 / 平均分」。
   * 新确认直接在本事务内增量；恢复旧数据时整用户重算，避免半途写入导致重复累计。
   */
  if (opts.wordStatsMode === 'increment') {
    await addWordStatsForSubmission(userId, articleId, wordScores, database)
  } else {
    await rebuildWordStatsForUser(userId, database)
  }
}

/**
 * ⭐⭐ **待确认战绩 = participation 上的 `pending_submission_id` 指针。**
 *
 * 它有值 ⇔ 这条参与上有一份刚出分、还没确认的成绩单；为空 ⇔ 没有待确认。
 * 每次提交出分把这一条的 ID 写进指针（`ensurePendingParticipation`）；
 * 用户点「更新最佳」或「保留最佳」确认后清空（`recordConfirmationStats`）。
 * 首页拉到了 participation 就直接看这个字段，不再从 submissions 里按时间或最佳去挑。
 */
export function pendingRefOf(pendingRef: string | null | undefined): string | null {
  return pendingRef || null
}

async function pendingSubmissionOf(
  userId: number,
  articleId: string,
  pendingRef: string | null | undefined,
): Promise<{ id: string; score: number | null } | null> {
  const submissionId = pendingRefOf(pendingRef)
  if (!submissionId) return null
  const [row] = await db
    .select({ id: submissions.id, score: submissions.score })
    .from(submissions)
    .where(
      and(
        eq(submissions.id, submissionId),
        eq(submissions.userId, userId),
        eq(submissions.articleId, articleId),
      ),
    )
    .limit(1)
  return row ? { id: row.id, score: row.score === null ? null : Number(row.score) } : null
}

/** 把参与行的「待确认」指针与分数塞进记录源（两个读取口共用，别各查一次） */
async function withPending<
  T extends { userId: number; articleId: string; pendingRef?: string | null },
>(row: T) {
  const p = await pendingSubmissionOf(row.userId, row.articleId, row.pendingRef)
  return { ...row, pendingSubmissionId: p?.id ?? null, pendingScore: p?.score ?? null }
}

/**
 * ⚠️ **解析失败就当作没有** —— 一条脏 JSON 不该把整个列表打挂
 *    （这些字段是"锦上添花"的档案信息，不是主数据）。
 */
function parseJson<T>(text: string | null | undefined): T | null {
  if (!text) return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

/**
 * ⭐ **按地址取一行**（`GET /api/participation/{id}` 用）—— 地址就是 participations.id。
 *
 * ⚠️ 与 participationRecordOf 共用同一套映射（toParticipationRecord）与同一个名次来源
 *    （getRank，跨用户算的），所以"从榜单点进来"看到的数就是榜上那一行的数。
 * ⚠️ 没有这一行 ⇒ null（**不是**一条全 0 的假记录）。
 */
export async function participationRecordById(
  participationId: string,
  opts: { withAudio?: boolean } = {},
): Promise<ParticipationRecord | null> {
  const [row] = await db
    .select({
      id: participations.id,
      userId: participations.userId,
      articleId: participations.articleId,
      attempts: participations.attempts,
      cookies: participations.cookies,
      best: participations.bestScore,
      worst: participations.worstScore,
      lastAt: participations.lastAt,
      reachedAt: participations.reachedAt,
      /** ⭐ 公开点赞数（与排行榜行的 likeCount 同一口径：按 participation id 数） */
      likeCount: sql<number>`(select count(*) from ${participationLikes} where ${participationLikes.participationId} = ${participations.id})`,
      words: participations.words,
      links: participations.links,
      /** ⚠️ 只用于"词表快照为空"时的兜底原文（不落库，见 toParticipationRecord） */
      articleText: articles.text,
      theme: articles.theme,
      /**
       * ⭐⭐ **战绩卡 / 回流弹层要的档案**（与 `participationRecordOf` 同一份投影）：
       *    逐词上色要 wordScores、四维条要 dimensions、试听要被采纳录音。
       *    ⚠️ 这些以前只有"我的"那条接口才 join，公开详情只给了一个空壳；
       *    分享卡片正是**公开**的那条路，缺了它就只能画一半。
       */
      scoreParts: participations.scoreParts,
      audioUrl: participations.audioUrl,
      bestAudioKey: submissions.audioKey,
      bestDurationMs: participations.audioDurationMs,
      /** ⭐ 待确认只看这个指针：有值就有待确认，空就没有 */
      pendingRef: participations.pendingSubmissionId,
      bestSubmissionId: participations.bestSubmissionId,
      bestWordScores: submissions.wordScores,
      bestDimensions: submissions.dimensions,
    })
    .from(participations)
    .innerJoin(articles, eq(articles.id, participations.articleId))
    .leftJoin(submissions, eq(submissions.id, participations.bestSubmissionId))
    .where(and(confirmedParticipation, eq(participations.id, participationId)))
    .limit(1)

  if (!row) return null
  /**
   * ⚠️ 待确认只看参与行自己的 `pending_submission_id` 指针（有值 = 有待确认，空 = 没有），
   *    `withPending` 再取指针那条的分数；不再从 submissions 里另挑一条。
   */
  const record = toParticipationRecord(
    await withPending(row),
    await getRank(row.articleId, row.userId),
  )
  /**
   * ⭐ 录音同样换成**可播地址**（与"我的"那条接口一致，客户端不用再换一次）。
   * ⚠️ 解析失败（对象存储抖了 / 文件没了）**不影响这条记录**：分享卡要的是分数与文案，
   *    音频只是"能试听"的加分项 —— 为一个可选的音频把公开接口打成 500 不值得。
   * ⚠️ `withAudio:false` 时**连解析都不做**（默认不公开，公开详情不带 token 时用）：
   *    否则每次生成小程序码都要白跑一次对象存储。
   */
  if (opts.withAudio === false) {
    record.audio = null
    return record
  }
  try {
    record.audio = await playableAudioOf(row.bestSubmissionId, row.bestAudioKey, record.bestDurationMs)
  } catch {
    record.audio = null
  }
  return record
}

/**
 * ⭐ 单个 (userId, articleId) 的参与记录；**没参与过返回 null**。
 *
 * ⚠️ 坚决**不编一条全 0 的假记录**：0 分是合法成绩，两者混起来客户端会把
 *    「没挑战过」显示成「最高 0 分」。
 * ⚠️ 名次（rank/participantCount）走 getRank —— 跨用户算的，端侧算不出来；
 *    与榜单、与列表接口**同源**。
 */
export async function participationRecordOf(
  userId: number,
  articleId: string,
): Promise<ParticipationRecord | null> {
  const [row] = await db
    .select({
      id: participations.id,
      userId: participations.userId,
      articleId: participations.articleId,
      attempts: participations.attempts,
      best: participations.bestScore,
      worst: participations.worstScore,
      /** ⭐ 这一句累计赚到的饼干（与列表、详情同一份口径） */
      cookies: participations.cookies,
      lastAt: participations.lastAt,
      reachedAt: participations.reachedAt,
      likeCount: sql<number>`(select count(*) from ${participationLikes} where ${participationLikes.participationId} = ${participations.id})`,
      words: participations.words,
      links: participations.links,
      /** ⚠️ 只用于"词表快照为空"时的兜底原文（不落库，见 toParticipationRecord） */
      articleText: articles.text,
      theme: articles.theme,
      /**
       * ⭐ **被采纳那一份的全部档案**（与列表路由同源）——
       *    pb 态要"按最佳战绩"重画分数 / 分项 / 逐词 / 录音时长：
       *    少任何一列都会让确认后的 pb 退回成"刚确认的那一把"。
       */
      scoreParts: participations.scoreParts,
      audioUrl: participations.audioUrl,
      /** ⭐ 被采纳那份的 audioKey —— 用来现场解析出**可播地址**（见下方 attachPlayableAudio） */
      bestAudioKey: submissions.audioKey,
      /** ⚠️ 映射函数读的是 bestDurationMs（记录里的字段名），这里按名取，别让时长恒为 0 */
      bestDurationMs: participations.audioDurationMs,
      /** ⭐ 待确认只看这个指针：有值就有待确认，空就没有 */
      pendingRef: participations.pendingSubmissionId,
      bestSubmissionId: participations.bestSubmissionId,
      bestWordScores: submissions.wordScores,
      bestDimensions: submissions.dimensions,
    })
    .from(participations)
    .innerJoin(articles, eq(articles.id, participations.articleId))
    .leftJoin(submissions, eq(submissions.id, participations.bestSubmissionId))
    // ⚠️ 必须同时限 userId 与 articleId（见 routes/participation-scope.test.ts）：
    //    只按 articleId 查会把**别人**的那一行当成"我的"
    .where(and(eq(participations.userId, userId), eq(participations.articleId, articleId)))
    .limit(1)

  if (!row) return null
  const record = toParticipationRecord(await withPending(row), await getRank(articleId, userId))
  /** ⭐ 把「录音」换成**可播地址**（服务端现场解析，客户端直接用，不用再拿 submissionId 去换） */
  record.audio = await playableAudioOf(row.bestSubmissionId, row.bestAudioKey, record.bestDurationMs)
  return record
}

/**
 * ⭐⭐ 参与记录里的录音 = **可播地址**。
 *
 * ⚠️ 落库的 `audio_url` 不可靠：本地存储时它恒为 null（只有 audioKey），
 *    云端还可能是会过期的临时地址 —— 所以统一走 `playbackRefOf` **现场解析**：
 *    · 云存储 → fileID（客户端播放器会换成临时地址）
 *    · 本地   → `/media/recording/<sid>`（客户端播放器会补基地址）
 * ⚠️ 解析不出来（文件已被清）⇒ null，客户端只显示时长、不给播。
 */
async function playableAudioOf(
  bestSubmissionId: string | null | undefined,
  bestAudioKey: string | null | undefined,
  durationMs: number,
): Promise<{ url: string; durationMs: number } | null> {
  if (!bestSubmissionId || !bestAudioKey) return null
  const ref = await playbackRefOf(bestSubmissionId, bestAudioKey)
  return ref ? { url: ref.src, durationMs } : null
}
