import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import { and, eq, or, sql } from 'drizzle-orm'
import { invalidMessageOf, today } from '@jushuo/shared'
import type {
  ScoreDimensions,
  ScoreParts,
  StreakDelta,
  SubmissionStatusResponse,
  SubmitResponse,
  WordScore,
} from '@jushuo/shared'
import { db } from '../db'
import { ensurePendingParticipation } from '../services/participations'
import { articles, submissions, users } from '../db/schema'
import { participationIdOf } from '@jushuo/shared'
import { env } from '../env'
import { assertAudioKeyOwnedBy, assertAudioUrlMatchesKey, makeSubmissionId } from '../services/audio-key'
import { releaseChallengeEnergy, holdChallengeEnergy, readEnergyState } from '../services/energy'
import { getBestExcluding, getLeaderboardAround, getRank } from '../services/leaderboard'
import { claimStaleScoring, computeSubmission, finalizeScored, markScoringFailed, MAX_SCORING_ATTEMPTS, rememberInvalidSubmission, runScoring } from '../services/scoring'
import { EngineRejectedError } from '../engines/types'
import { ReadingMismatchError } from '../services/content-asr'
import { sentenceCookiesOf } from '../services/cookies'
import { confirmSubmission } from '../services/confirm'
import { describe } from '../services/submission-view'
import type { Variables } from '../middleware/auth'
import { defaultHook } from '../openapi'
import {
  ClaimCookiesResponseSchema,
  errorResponse,
  okEnvelope,
  SubmissionStatusResponseSchema,
} from '../openapi/schemas'

export const submissionsRoutes = new OpenAPIHono<{ Variables: Variables }>({ defaultHook })

/** 心跳多久没刷新就认为跑打分的进程已经死了 —— 与 services/scoring.ts 保持一致 */
const HEARTBEAT_TIMEOUT_MS = 30_000

/*
 * ⭐ 提交检测 —— 全产品唯一花钱的地方。
 *
 * ⚠️⚠️ 本路由是**异步任务模型**，不是「一个请求干完所有事」：
 *
 *      POST /       受理 → 立刻返回 { submissionId, status:'scoring' }
 *      后台         跑评测（services/scoring.ts），边跑边刷心跳
 *      GET  /:id    轮询 → scoring / scored / failed
 *
 *   为什么必须这样：一次讯飞评测实测 **9.8 秒**，长句 15 秒以上，
 *   而云托管 callContainer 的**单次超时上限是 15 秒**（硬限制）。
 *   一个请求装不下一次打分，这不是调参能解决的。
 *
 *   曾经的同步版本被迫设「总预算 50 秒」之类的固定上限 —— 那等于
 *   **给句子长度设了上限**，而且撞上去的表现是「用户永远拿不到分」。
 *   现在链路上没有任何时长上限，唯一的判据是**心跳**。
 *
 * 受理顺序很讲究：
 *   1. **校验音频路径属于当前用户**（安全边界，最便宜的拒绝放最前）
 *   2. **幂等检查** —— 同一段音频已提交过就回放同一个 submissionId，
 *      **必须在冷却之前**（否则「重试」会被自己造成的冷却挡住，得到 429）
 *   3. 冷却检查
 *   4. 生成 submissionId（= hash(attemptId)）—— ⚠️ 序号已不再是存的列，见下
 *   5. 落 status='scoring' 的行 → 后台开跑
 *
 * ⚠️⚠️ 服务端不接受客户端传 fileID，只接受结构化路径并校验它。
 * ⚠️ 音频**永久保留**，只在检测失败时删除。
 */
/**
 * ⭐ 路由声明（POST /api/user/submissions）。
 *
 * ⚠️ 请求体只把**服务端真正必需的**两个字段标成必填（articleId / audioKey）——
 *    其余（audioUrl / attemptId）保持可选：
 *    它们各有自己的校验分支与错误文案（比如 attemptId 不合法时的提示语），
 *    在这里标必填会把那些分支挡掉、错误文案也跟着变。
 *
 * ⚠️ **没有 `scheduleDate`**（2026-09 删）：以前它是"这次挑战归到哪一天"的
 *    客户端声明（服务端再校验），现在**一律由服务端取自己的今天**。
 */
const submitRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['挑战提交'],
  summary: '提交一段录音去检测（受理后立刻返回 submissionId，打分在后台跑）',
  description:
    '⚠️⚠️ 受理与打分**在协议上是分开的**：一次评测要 10–20 秒，而云托管单次请求上限 15 秒 ——' +
    '一个请求装不下一次打分。所以这里立刻返回 submissionId，客户端轮询' +
    '`GET /api/user/submissions/{id}` 直到 status 变成 scored / failed。\n\n' +
    '⚠️ 幂等键是 `attemptId`（32 位十六进制）：同一次尝试重发只会受理一次；' +
    '命中已存在的那一条时返回 **200**（而非 202），响应体形状相同。',
  security: [{ userToken: [] }],
  request: {
    body: {
      content: {
        'application/json': {
          schema: z.object({
            articleId: z.string().openapi({ description: '句子 id' }),
            audioKey: z.string().openapi({ description: 'audio/{句子}/{我}/{attemptId}.mp3' }),
            /**
             * ⚠️⚠️ 可选字段一律用 `nullish()`（= 可选 + **可为 null**），不是 `optional()`：
             *    端侧会把没有的值显式传成 `null`（`audioUrl: null`），只写 optional 会被
             *    校验挡下来 → 400「audioUrl：Expected string, received null」。
             *    这是端到端测试当场抓到的回归（真机上就是"提交不了"）。
             */
            audioUrl: z.string().nullish().openapi({ description: '带签名的下载地址（可选，可为 null）' }),
            attemptId: z.string().nullish().openapi({ description: '幂等键（32 位十六进制）' }),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { 'application/json': { schema: SubmissionStatusResponseSchema } },
      description: '幂等命中（这段录音已经受理过，直接给当前状态）',
    },
    202: {
      content: {
        'application/json': {
          schema: SubmissionStatusResponseSchema,
        },
      },
      description: '已受理（status=scoring，打分在后台跑）',
    },
    400: errorResponse('参数不合法（缺 articleId/audioKey，或 attemptId 格式错）'),
    403: errorResponse('audioKey 不属于当前用户'),
    404: errorResponse('句子不存在'),
    429: errorResponse('能量不够（code=ENERGY_EXHAUSTED，附 energy 余额）'),
    500: errorResponse('落库失败（请重试）'),
  },
})

submissionsRoutes.openapi(submitRoute, async (c) => {
  const userId = c.get('userId')
  const user = c.get('user')

  const body = await c.req.json<{
    articleId?: string
    audioKey?: string
    audioUrl?: string
    attemptId?: string
  }>()
  const articleId = body.articleId
  const audioKey = body.audioKey
  const audioUrl = body.audioUrl
  const attemptId = body.attemptId
  // ⚠️ 缺省必须是 false（与 DB 默认值一致）—— 公开是用户**自己打开开关**的结果，
  //    不是默认。没传就是私密，由结果页那个「允许公众收听」开关改成 true。
  if (!articleId || !audioKey) {
    return c.json({ ok: false, error: '缺少 articleId 或 audioKey' }, 400)
  }
  /**
   * ⭐⭐ 幂等键（见 db/schema.ts 的 attemptId）：格式固定 32 位十六进制。
   *
   * ⚠️⚠️ **没带时不再 400，而是退回按 audioKey 判重**（2026-09 改，部署前发现的真实风险）：
   *    线上可能还有**已发布的旧小程序**，它提交时不带这个字段 ——
   *    硬要 400 的话，那些客户端会在**没有任何预告**的情况下"提交不了"，
   *    而用户看到的是"提交失败"，服务端日志里只有一条 400，谁也不知道是协议变了。
   *    ⇒ 兼容策略：带 `attemptId` 走新判据（重试换 key 也不会重复扣费）；
   *      没带就退回 `(userId, audioKey)` —— 与**旧行为的幂等能力持平**（不比以前差），
   *      并打一条日志方便观察旧客户端还剩多少。
   * ⚠️ 格式**非法**（带了但不是 32 hex）仍然 400：那是客户端有 bug，不能静默放过
   *    （否则它会进对象存储路径，可能带 `/` 或穿越）。
   */
  if (attemptId !== undefined && attemptId !== '' && !/^[a-f0-9]{32}$/.test(attemptId)) {
    return c.json({ ok: false, error: 'attemptId 不合法（需要 32 位十六进制）' }, 400)
  }
  /**
   * ⚠️⚠️ **全 0 的 attemptId 明确拒绝** —— 形状合法、语义必然出错。
   *
   *    真实事故（2026-09）：客户端的 `wx.getRandomValues` 被传了 `Uint8Array`
   *    （微信要 ArrayBuffer）⇒ **静默不回填** ⇒ attemptId 恒为 `000…0` ⇒
   *    每一次提交都被幂等命中成"同一次" ⇒ **永远返回第一次那条成绩**，
   *    而服务端日志里只有一句"幂等命中"，看起来完全正常。
   *    ⇒ 这种键**早失败**比"静默返回旧结果"好得多（客户端一眼能看出是键的问题）。
   */
  if (attemptId === '0'.repeat(32)) {
    console.warn('[submissions] 拒绝全 0 的 attemptId（客户端随机源失效？）user=' + userId)
    return c.json(
      { ok: false, error: 'attemptId 全为 0（客户端随机源失效）—— 请重新录一遍再提交' },
      400,
    )
  }
  if (!attemptId) {
    console.warn('[submissions] 这次提交没带 attemptId（旧客户端？）—— 按 audioKey 判重 user=' + userId)
  }

  // ---- 0. 挑战日期 ----
  /**
   * ⭐ **这次挑战算哪一天 —— 服务端说了算**（2026-09 删掉客户端声明）。
   *
   * ⚠️ 以前这里是 `resolveScheduleDate(body.scheduleDate)`：收一个客户端声明的日期，
   *    再校验「格式真实 / 不能未来 / ≤30 天」。那套东西存在的唯一理由是
   *    「回到某一天再挑战」要归到那一天 —— 而那个场景已经不需要了。
   *    ⇒ 现在一律用服务端的今天；`submissions.schedule_date` 这一列保留，
   *      但它的值从此**只由服务端产生**（不再有客户端输入）。
   * ⚠️ 连战天数本来就不看它（settle.ts 用的是 `dayKey(createdAt)`），
   *    竞技口径也全部按 article_id —— 所以这与成绩无关。
   */
  const scheduleDate = today()

  // ---- 1. ⚠️ 安全边界：路径必须属于当前用户 ----
  // ⚠️ 两步的顺序不能反：先确认 audioKey 属于本人，再确认 audioUrl 指的就是那个 key。
  try {
    assertAudioKeyOwnedBy(audioKey, userId, articleId)
  } catch (err) {
    console.warn('[submissions] 拒绝非法音频路径 user=' + userId + ' key=' + audioKey)
    return c.json({ ok: false, error: (err as Error).message }, 403)
  }
  if (audioUrl) {
    try {
      assertAudioUrlMatchesKey({
        audioUrl,
        audioKey,
        bucket: env.COS_BUCKET ?? '',
        region: env.COS_REGION ?? '',
      })
    } catch (err) {
      console.warn('[submissions] 拒绝不匹配的下载地址 user=' + userId + ' url=' + audioUrl.slice(0, 80))
      return c.json({ ok: false, error: (err as Error).message }, 403)
    }
  }

  // ---- 2. ⭐ 幂等：同一段录音只算一次 ----
  //
  // ⚠️ 按 (userId, audioKey) 查，不能只挑 scored：客户端在网络重发、
  //    或用户重复点「提交检测」时会再 POST 一次同一段音频。
  //    查不到 scoring 就会**再开一个打分任务**（重复计费），
  //    而且第二次 INSERT 会撞 submissions_user_audio_idx 唯一键。
  //
  // ⭐ 幂等命中时返回的是**同一个 submissionId** —— 客户端接着轮询就行，
  //    完全不需要知道「这是重发」。
  /**
   * ⚠️⚠️ 判据是 **(userId, attemptId)** —— 不是 audioKey。
   *
   * 真实事故：**当年** audioKey 里含上传时间戳，客户端每次重试都会重新上传 ⇒ 换了 key，
   * 按它判重必然落空（用户按提示重试 → 第二条成绩 + 第二次扣能量）。
   * ⚠️ 现在两条索引并存、分工不同（见 db/schema.ts）：
   *    · `(userId, attemptId)` 挡"同一段录音被用户**重试**"（真实发生过的那条路）；
   *    · `(userId, audioKey)` 挡"同一次上传被**并发**提交两次"。
   *    ⚠️ 这两者的对象都挂在 attemptId 上（路径第三段 = attemptId，不再是时间戳）——
   *      所以重试既覆盖同一个音频对象，也命中同一行。
   */
  const [dupe] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(
      and(
        eq(submissions.userId, userId),
        /**
         * ⚠️ 判据二选一：**带了 attemptId 就只认它**（那是这一次尝试的稳定 id），
         *    没带（旧客户端）才退回 audioKey。
         * ⚠️ 不能写成"or(…, attemptId) "：`attemptId` 为 undefined 时那个条件会退化成
         *    `attempt_id = NULL`（在 SQL 里恒不成立），看起来无害；
         *    但用 `or` 把两条并起来，一旦以后有人给 audioKey 换了语义就会误命中 —— 分开写更清楚。
         */
        attemptId ? eq(submissions.attemptId, attemptId) : eq(submissions.audioKey, audioKey),
      ),
    )
    .limit(1)
  if (dupe) {
    const status = await describe(userId, dupe.id)
    if (status) {
      console.log('[submissions] 幂等命中 user=' + userId + ' key=' + audioKey + ' → ' + status.status)
      // ⚠️ failed 也返回 200 + 明确状态，而不是 400：
      //    客户端只需要读 status 一条路径，分支越少越不容易漏。
      // ⚠️ 用**两个显式分支**而不是三元表达式：OpenAPI 的强类型要求每个出口都是
      //    已声明的响应之一，三元式在类型层对不上（行为逐字一致：scoring→202，其余→200）。
      if (status.status === 'scoring') return c.json({ ok: true, data: status }, 202)
      return c.json({ ok: true, data: status }, 200)
    }
  }

  // ---- 3. （旧的「每天 N 次」门禁已删除：额度整体换成了能量点数，
  //          而且能量锁需要先知道 submissionId，所以挪到了下面第 5 步）----

  const [article] = await db
    .select({ id: articles.id })
    .from(articles)
    .where(eq(articles.id, articleId))
    .limit(1)
  if (!article) return c.json({ ok: false, error: '文章不存在' }, 404)

  /**
   * ⚠️ 这里原来会 `ensureSchedules([scheduleDate])` —— 给这一天补一行**排期**
   *    （"哪一天读哪一句"是提前排好的数据）。2026-09 排期表整体删除：
   *    句子的归属由 `/api/articles/today?uid=` 的 24 小时窗口决定（匿名那一支没有窗口），
   *    不再需要"这一天必须先有一条排期行"。
   * ⚠️ `submissions.schedule_date` 这一列**留着**，但值由服务端给（见上面 `today()`）；
   *    端侧已经不再传它。
   */

  // ---- 4. （原来的"分配序列号"已删除）----
  //
  // ⚠️⚠️ "这一句上的第几次"**不再存列、也不在这里分配**（2026-09 改）：
  //    它由 `attemptNoOf()` 在**读的时候现算**（列表按行序、s5 按统计），
  //    于是不需要分配器、不需要唯一索引、也不需要撞号重试 ——
  //    那个分配器**真的把进程搞崩过**（并发撞唯一键 + 异常逃逸）。
  //    序号不再进库，所以下面落行时也没有它。
  /**
   * ⚠️⚠️ **行 id 不再依赖序号**（2026-09 改，根治"第 4 次跳到第 6 次"）：
   *    原来 `submissionId = hash(userId, articleId, seq)` ⇒ **必须先分配序号才能建行**，
   *    而序号一旦分配就被"没触达"的行白占掉、留下永久空洞。
   *    现在 id 从 `attemptId`（客户端一次尝试的稳定 id）派生 ⇒ 受理时就能算出，
   *    而**序号改到"有结论"时才分配**（见 services/scoring.ts）。
   */
  /**
  /**
   * ⚠️⚠️ **`attemptId` 现在是必需的**（2026-09）—— 因为**行 id 从它派生**
   *    （见上面那段说明：id 必须能在"分配序号之前"算出来）。
   *    ⚠️ 代价说清楚：不带它的老客户端会拿到 400。
   *    判断依据是客户端的 `uploadAudio` **本来就要求合法 attemptId**（32 hex），
   *    并用它做上传路径的第三段 —— 所以能上传成功的客户端一定带得出来。
   */
  if (!attemptId || !/^[a-f0-9]{32}$/.test(attemptId)) {
    return c.json({ ok: false, error: 'attemptId 必须提供（32 位十六进制）' }, 400)
  }
  const submissionId = makeSubmissionId(attemptId)

  /**
   * ⭐⭐ **先算分，再决定要不要落库**（用户 2026-12-04 定）。
   *
   * 旧链路是「先写一行 `scoring` → 异步打分 → 判无效再删」。用户指出这不对：
   * **无效的提交不能成为成绩**。于是顺序改成：
   *
   *     读音频 → 归一化 → 讯飞 → 算成绩单 → 判合法性
   *                                          ├─ 不合法 / 引擎拒收 → 400 + code；只写一条 failed 幂等回执（不给分、不上榜、不参与统计）
   *                                          └─ 合法 → 才锁能量 + 落行（已经是 scored）
   *
   * ⚠️ 实测引擎只要 0.4–0.6 秒（2.6s 与 6s 音频都是），整条链路 1–2 秒，
   *    远低于 `callContainer` 的 15 秒上限 —— 同步是可行的。
   *    （旧注释里「引擎要 10–20 秒」是**帧按实时节奏喂**那个版本的结论，早已不成立。）
   * ⚠️ 先读一次能量余额（只读，极小开销）再调讯飞：否则「没能量的人」也能白嫖一次
   *    讯飞评测 —— 每调一次都是真花钱。
   * ⚠️ 用完**不再扣**：能量是在下面的事务里才真正锁住的，这里只是「够不够」的快照；
   *    并发下仍以事务里的 `holdChallengeEnergyIn` 为准。
   */
  /**
   * ⭐⭐ **能量：只有「拿到引擎结果」才扣**（用户 2026-12-04 定的最终口径）。
   *
   * ```
   * 本地/服务端预检 → 调讯飞 → 拿到结果（有效 or 无效）→ **扣能量** → 出成绩单 or 错误码
   *                           └─ 调用本身失败（网络/读音频/归一化）→ **不扣**，让用户重试
   * ```
   *
   * 所以「无效」也是要扣的：我们确实调了讯飞、也拿到了它的一次评测结果。
   * （这条顺手解决了「无效免费无限刷」—— 不需要再另设「一天 N 次」的闸门。）
   *
   * ⚠️ 先做一次**只读**的余额预检：否则「没能量的人」也能白嫖一次讯飞评测。
   *    真正的扣在拿到引擎结果之后（下面的 `holdChallengeEnergy`）。
   * ⚠️ 能量账本按 `submissionId` 记，而它由 `attemptId` 派生、**落行之前就存在** ——
   *    所以「扣了能量但没有 submissions 行」是合法状态（无效提交正是这种）。
   * ⚠️ 余额不够 ⇒ **429 + ENERGY_EXHAUSTED**（业务规则，不是「请求写错了」）。
   */
  const energyState = await readEnergyState(userId)
  /**
   * ⚠️⚠️ **无限能量生效期不看余额**（prd §7.7）：余额可以是 0，但提交不受影响。
   *    这里只挡"没有无限能量且余额为 0"这一种。
   */
  if (!energyState.infinite && energyState.energy <= 0) {
    return c.json(
      {
        ok: false,
        code: 'ENERGY_EXHAUSTED',
        energy: energyState.energy,
        error: '能量消耗完了 —— 看一段广告就能恢复',
      },
      429,
    )
  }

  /**
   * ⭐ **先算分**（只读，不写库）：读音频 → 归一化 → 讯飞 → 算成绩单 → 判合法性。
   * 两种失败在这里分开：
   *   · `EngineRejectedError` —— 引擎**答了**（判这段音频无效）⇒ 仍然要扣能量
   *   · 其它（infra）        —— **没拿到评测结果** ⇒ 不扣，让用户重试
   */
  let computed: Awaited<ReturnType<typeof computeSubmission>> | null = null
  let engineRejected: { code: string; message: string } | null = null
  /** ASR 对不上原文：在调讯飞前就拒绝（省掉评测费），同样按 invalid 留 failed 回执 */
  let contentRejected: { code: string; message: string } | null = null
  try {
    computed = await computeSubmission({ articleId, audioKey, audioUrl: audioUrl ?? null })
  } catch (err) {
    if (err instanceof ReadingMismatchError) {
      contentRejected = { code: err.code, message: err.message }
    } else if (err instanceof EngineRejectedError) {
      engineRejected = { code: err.code, message: err.message }
    } else {
      console.error('[submissions] 检测失败 id=' + submissionId + '：' + (err as Error).message)
      return c.json({ ok: false, error: '提交失败，请重试' }, 500)
    }
  }

  /**
   * ⭐⭐ **扣能量**（引擎答了才算）—— 有效、无效都扣。
   * ⚠️ 这一步放在引擎之后，所以「能量掉了但检测失败」不会再出现；
   *    失败（余额在预检之后被并发用掉）时只能回 429，用户重试即可。
   */
  const charged = await holdChallengeEnergy(userId, submissionId)
  if (charged === 'insufficient') {
    return c.json(
      {
        ok: false,
        code: 'ENERGY_EXHAUSTED',
        energy: (await readEnergyState(userId)).energy,
        error: '能量消耗完了 —— 看一段广告就能恢复',
      },
      429,
    )
  }

  const chargedState = charged === 'infinite' ? 'infinite' : 'charged'
  if (contentRejected) {
    /** ASR 对不上 ⇒ 不调讯飞；留一条 failed 幂等回执后直接 400 */
    await rememberInvalidSubmission({
      submissionId, userId, articleId, audioKey, audioUrl: audioUrl ?? null, attemptId,
      scheduleDate, energyState: chargedState, code: contentRejected.code, error: contentRejected.message,
    })
    return c.json({ ok: false, code: contentRejected.code, error: contentRejected.message }, 400)
  }
  if (engineRejected) {
    /** 留一条 failed 回执：同 attemptId 再提交直接回原错，不再重跑付费流程 */
    await rememberInvalidSubmission({
      submissionId, userId, articleId, audioKey, audioUrl: audioUrl ?? null, attemptId,
      scheduleDate, energyState: chargedState, code: engineRejected.code, error: engineRejected.message,
    })
    return c.json({ ok: false, code: engineRejected.code, error: engineRejected.message }, 400)
  }
  if (!computed) return c.json({ ok: false, error: '提交失败，请重试' }, 500)
  if (computed.invalid) {
    const error = invalidMessageOf(computed.invalid)
    await rememberInvalidSubmission({
      submissionId, userId, articleId, audioKey, audioUrl: audioUrl ?? null, attemptId,
      scheduleDate, energyState: chargedState, code: computed.invalid, error,
    })
    return c.json({ ok: false, code: computed.invalid, error }, 400)
  }

  /**
   * ⭐ **落行 + 建参与行 = 一个事务**。
   *
   * ⚠️ 能量**不在这里**：它已经在上面「拿到引擎结果」那一步扣过了（且不可回滚）。
   *    这里之所以还要事务，是因为「submissions 行」与「participations 的 pending 行」
   *    必须一起出现 —— 只有一条会画出"有战绩但没有记录"或反之的半截状态。
   * ⚠️ 落行失败时要**退能量**（引擎已经扣过了）—— 见下面的 catch。
   */
  let inserted: unknown = null
  try {
    inserted = await db.transaction(async (tx) => {
      return tx
        .insert(submissions)
        .values({
          id: submissionId,
          userId,
          articleId,
          /**
           * ⭐ 这一条属于哪一行参与 —— **插入时就算好**，不看参与行在不在：
           *    participationIdOf 是 (userId, articleId) 的纯函数，而参与行要等**出分结算**
           *    才由 syncParticipation 建，所以不能靠 join、更不能加外键（见 db/schema.ts 的说明）。
           */
          participationId: participationIdOf(userId, articleId),
          audioKey,
          // ⚠️ 签名地址必须存下来：打分在**后台**跑，那时已经没有请求上下文了。
          //    不存它就只能走「开放接口服务」——那条路在本项目 dev 环境实测没通。
          audioUrl: audioUrl ?? null,
          engine: env.ENGINE,
          // ⭐ 幂等键落库（见 db/schema.ts）—— 打分过程会改写 audioKey，但这一列永不变
          attemptId,
          /**
           * ⭐⭐ **落行即出分**（2026-12-04 定）：分数在事务之前就算好了，
           *    所以这一行一出生就是 `scored` —— 没有 `scoring` 这个中间态，
           *    也就没有「先建行后判定」那个洞。
           */
          status: 'scored',
          /** ⭐ 'infinite' = 无限能量包生效期：这一把没扣能量、也没有流水 */
          energyState: charged === 'infinite' ? 'infinite' : 'charged',
          score: computed.score.toFixed(5),
          audioBytes: computed.audioBytes,
          audioDurationMs: computed.audioDurationMs,
          wordScores: computed.result.words ? JSON.stringify(computed.result.words) : null,
          dimensions: computed.result.dimensions ? JSON.stringify(computed.result.dimensions) : null,
          scoreParts: computed.breakdown ? JSON.stringify(computed.breakdown) : null,
          /**
           * ⭐ 引擎的**原始返回**（整份 XML）—— 结果页「全量反馈」的唯一来源。
           * ⚠️ 解析失败的形状不进这里：能走到这一行说明已经解析成功、有分了。
           */
          engineRaw: computed.result.raw ?? null,
          scoredAt: new Date(),
          attempts: 1,
          scheduleDate,
        })
        /**
         * ⚠️ 幂等自赋值（**不改任何业务列**）：只为了拿到**可靠的 affectedRows**。
         *    写 `id = id` 而不是 `status = status` —— 后者会触发 mysql2 的
         *    "同值更新算 0 行"行为，让 2 变成 0，又把判据搞坏。
         */
        .onDuplicateKeyUpdate({ set: { id: sql`id` } })

    /**
     * ⭐⭐ **参与行从这里开始存在**（用户 2026-12-03 定）：
     *    第一次提交就建行、标 `status='pending'` + `pendingSubmissionId`，
     *    这样前端三态（未参与 / 已参与 / 战绩待确认）只读一条参与记录即可。
     *    ⚠️ 交给 participations.ts 的唯一写入方（所有权规则，见 domain-write-guard）。
     */
    await ensurePendingParticipation(tx as unknown as typeof db, userId, articleId as string, submissionId)

    // ---- 5. ⭐ 落「打分中」的行，然后**不等它** ----
    //
    /**
     * ⚠️⚠️ **不能用 `insert().ignore()`** —— 这是个实测出来的陷阱（2026-09）：
     *    mysql2 + drizzle 下，`insert().ignore()` 返回的 `affectedRows` **永远是 0**，
     *    无论插入真的成功还是被忽略：
     *      · 首次插入（成功）   → [{"affectedRows":0,…}]
     *      · 再次插入（被忽略） → [{"affectedRows":0,…}]   ← 两种情况一模一样
     *    ⇒ 于是任何"按 affectedRows 判断插入是否生效"的写法都必然误判
     *      （我上一版就据此把**每一次正常提交**报成了"录音重复"）。
     *
     * ⚠️ 改用 `onDuplicateKeyUpdate`（幂等自赋值）：它的 `affectedRows` 可靠 ——
     *    · 1 = 新插入（正常路径）
     *    · 2 = 命中了已存在的那一行（并发重发 / 同一 attemptId 已落库）
     *    ⇒ 两种都算"这一行成立"，只有 **0** 才是真出问题。
     *    ⚠️ 并发重发时两个请求都走到这里，前者插入、后者命中的是**同一行**
     *      （同一个 submissionId），所以两边回答一致，不会 500。
     */
    })
  } catch (err) {
    console.error('[submissions] 受理事务失败 id=' + submissionId + '：' + (err as Error).message)
    /**
     * ⚠️ 事务已经回滚 ⇒ 那笔预扣本来就不存在了，这里再退一次是**无害的兜底**
     *    （`releaseChallengeEnergy` 有守卫：没有 hold 行就不退，见 services/energy.ts）。
     *    ⚠️ 留着它，是因为"回滚到底生效没有"不该靠调用方假设。
     */
    await releaseChallengeEnergy(userId, submissionId).catch(() => {})
    return c.json({ ok: false, error: '提交没能落库，请再试一次' }, 500)
  }

      /**
       * ⚠️ `affectedRows`：**1 = 新插入**，**2 = 命中已存在的那一行**（并发重发）。
       *    两者都表示"这一行成立"，只有 0 才是真的没写进去。
       *    ⚠️ 别再退回 `insert().ignore()` —— 它的 affectedRows 恒为 0（见上面的说明）。
       */
      const affected = (inserted as unknown as Array<{ affectedRows?: number }>)?.[0]?.affectedRows
      if (!affected) {
        console.error('[submissions] 落库失败（affectedRows=0）id=' + submissionId)
        // ⚠️ 能量得退回：受理时已经锁了 2 点，而这一行没落成
        await releaseChallengeEnergy(userId, submissionId).catch(() => {})
        return c.json({ ok: false, error: '提交没能落库，请再试一次' }, 500)
      }

  /**
   * ⭐ 参与记录 / 存档 / 结算 —— 与异步链路共用同一个入口。
   * ⚠️ 整块 try 住：这些是**派生**动作，失败不该让一条已经成立的成绩变成失败
   *    （对账 / 重建能补回来），所以只 warn。
   */
  try {
    await finalizeScored({
      userId,
      articleId,
      submissionId,
      audioKey,
      pcmForArchive: computed.pcmForArchive,
    })
  } catch (err) {
    console.warn('[submissions] 收尾失败（成绩已成立）id=' + submissionId + '：' + (err as Error).message)
  }

  console.log(
    '[submissions] 已出分 id=' + submissionId + ' user=' + userId + ' article=' + articleId + ' score=' + computed.score,
  )
  /**
   * ⭐ 直接返回**成绩单**（不再 202 + 轮询）：客户端拿到 `status='scored'` 就能落面板。
   * ⚠️ 用 `describe()` 拼响应，和轮询那支**同一份**形状 —— 客户端只有一条读法。
   */
  const status = await describe(userId, submissionId)
  return c.json({ ok: true, data: status ?? { submissionId, status: 'failed' as const, confirmed: false } }, 200)
})

/**
 * 轮询打分状态 —— 客户端拿到 submissionId 后反复调它，直到 scored / failed。
 *
 * ⚠️ 这个端点还承担**故障恢复**：如果跑打分的进程死了（心跳停），
 *    是这里把它认领回来重跑的。没有这一步，容器一重启那条音频就永远停在 scoring。
 */
/**
 * ⭐ 路由声明（GET /api/user/submissions/:id）—— 客户端**轮询**它直到 status 定型。
 * ⚠️ 它是幂等的只读接口：轮询会反复调用，任何副作用都不许有。
 */
const submissionStatusRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['挑战提交'],
  summary: '查一次提交的状态（轮询用；scoring / scored / failed）',
  description:
    '⚠️ 这是**公开性可控的本人接口**（要登录，且只能查自己的提交）。\n\n' +
    '⚠️ 服务端在这里还负责**救活悬空的打分**：心跳停了的行会被重新认领' +
    '（见 services/scoring.ts 的 claimStaleScoring），所以"卡住"的提交再问一次往往就好了。',
  security: [{ userToken: [] }],
  request: { params: z.object({ id: z.string().openapi({ description: '提交 id（16 位十六进制）' }) }) },
  responses: {
    200: {
      content: { 'application/json': { schema: SubmissionStatusResponseSchema } },
      description: '当前状态（result 只在 scored 时给，error 只在 failed 时给）',
    },
    404: errorResponse('提交记录不存在（或不属于当前用户）'),
  },
})

submissionsRoutes.openapi(submissionStatusRoute, async (c) => {
  const userId = c.get('userId')
  const id = c.req.param('id')

  const [row] = await db.select().from(submissions).where(eq(submissions.id, id)).limit(1)
  // ⚠️ 不属于本人一律当作不存在 —— 不要区分 403/404，那会泄露「这个 id 存在」
  if (!row || row.userId !== userId) {
    return c.json({ ok: false, error: '提交记录不存在' }, 404)
  }

  if (row.status !== 'scoring') {
    const done = await describe(userId, id)
    /**
     * ⭐ 出分这一支附上"这一句我一共攒了多少"（用户 2026-10 定）——
     *    朗读页本来就在轮询这个接口，多开一个请求只为了一个数字不划算。
     * ⚠️ 只在**已出分**时算：没出分时它没有意义，也算不出来（账本里还没有这笔）。
     */
    const data = done ?? { submissionId: id, status: 'failed' as const, confirmed: false }
    const sentenceCookies = await sentenceCookiesOf(userId, row.articleId)
    return c.json({ ok: true, data: { ...data, sentenceCookies } }, 200)
  }

  // ---- 还在打分：先看心跳 ----
  const alive =
    row.heartbeatAt !== null &&
    Date.now() - new Date(row.heartbeatAt).getTime() < HEARTBEAT_TIMEOUT_MS
  if (alive) {
    return c.json({ ok: true, data: { submissionId: id, status: 'scoring' as const, confirmed: false } }, 200)
  }

  // ---- 心跳停了 ----
  if (row.attempts >= MAX_SCORING_ATTEMPTS) {
    // 已经跑满重跑次数，不会再有人接手 —— 判失败让用户重录，而不是让他无限等
    console.warn('[submissions] 打分重试次数用尽 id=' + id + '（' + row.attempts + ' 次）')
    await markScoringFailed(id, '打分多次中断，请重录一次')
    const dead = await describe(userId, id)
    return c.json({ ok: true, data: dead ?? { submissionId: id, status: 'failed' as const, confirmed: false } }, 200)
  }

  // ⭐ 原子认领。⚠️ 认领成功后**在原地把它跑完**（await），而不是又丢回后台：
  //    请求没返回，容器就不会被回收，这次重跑才真的跑得完。
  //    它可能超过 callContainer 的 15 秒 —— 没关系，客户端下一轮轮询就能拿到结果。
  const claimed = await claimStaleScoring(id)
  if (!claimed) {
    // 被并发的另一次轮询抢走了，让它跑
    return c.json({ ok: true, data: { submissionId: id, status: 'scoring' as const, confirmed: false } }, 200)
  }
  console.log('[submissions] 接管停跳的打分任务 id=' + id + '（第 ' + (row.attempts + 1) + ' 次）')
  await runScoring(id)
  const recovered = await describe(userId, id)
  return c.json({ ok: true, data: recovered ?? { submissionId: id, status: 'scoring' as const, confirmed: false } }, 200)
})

/**
 * ⭐ 改这段录音的可见性 —— **提交之后才问用户**。
 *
 * ⚠️ 为什么不在提交前问：提交是这一页唯一的主线动作，
 *    在它前面横一个开关，等于让每个用户先做一个与「读好这句」无关的决定。
 *    而「别人能不能听到」这件事，用户听完自己的分数再决定反而更有依据。
 *
 * ⚠️ 用 POST 子路径而不是 PATCH：callContainer 的类型里**根本没有 PATCH**
 *    （微信网关只保证转发它列出的那几个方法）。为一个开关去赌网关支不支持，
 *    赌输的表现是「真机上点了没反应」，而模拟器里一切正常。
 *
 * ⚠️ 只允许本人改：不校验归属的话，任何人就能把别人的录音设成公开 ——
 *    那是一次真实的隐私事故，不是一个越权小 bug。
 */
/**
 * ⭐ 路由声明（POST /api/user/submissions/:id/visibility）——
 *    结果页那个「允许公众收听」开关。
 *
 * ⚠️ 提交时**不问**用户（默认私密），只在这里改 —— 语音是生物特征，默认不公开，
 *    公开是用户自己打开的结果。
 */
/**
 * ⭐⭐ **领取这一把的饼干**（用户 2026-10 定：改成"点了结果那颗钮才发放"）。
 *
 * ⚠️ 为什么要有这个接口，而不是在结算时直接发：
 *    饼干是"攻克"的奖赏，而**攻克要被看见才算数** —— 用户点下那颗状态胶囊
 *    = "我看到了，这一把结束"，那一刻才入账 ✓
 *
 * ⚠️⚠️ 调用方（朗读页）在**"结果被收起来"的每一条路上**都要调它，不只是点击那一次：
 *    另一条路是"直接开始下一次录音"（那会清掉结果缓存）——
 *    只在点击时发放的话，走那条路的人**永远拿不到** ✗
 *    （他确实攻克了、规则也判了，只是没点那颗钮 —— 那是最糟的失败方式。）
 *
 * ⚠️ 幂等：服务层靠账本的唯一键 + affectedRows 保证重复调用**不会多发** ✓
 *    ⇒ 两条路都调、或者连点两下，都只会发一次 ✓
 */
const submissionConfirmRoute = createRoute({
  method: 'post',
  path: '/{id}/confirm',
  tags: ['挑战提交'],
  summary: '⭐ 确认这一把 —— 拿这份成绩单去更新竞技档案（唯一真正的结算）',
  description:
    '⭐⭐ **用户按下面板上那个「更新战绩」时调它**（prd §7.2，2026-10 定）。\n\n' +
    '`submissions` 是**临时成绩单**（只增不改、不参与竞技），`participations` 是**竞技档案**；\n' +
    '这次调用就是"拿成绩单去更新档案"那一步，一次做四件事：\n' +
    '  ① 把结算时算好的饼干入账（**幂等**，重复调用不会再发）；\n' +
    '  ② 写 `submissions.confirmed_at` —— 档案**只由已确认的提交撑起来**，\n' +
    '     所以"出分但没确认"的那把**不进战绩、不进榜单**；\n' +
    '  ③ **更新档案**：分 ≥ 前高 ⇒ **采纳**（分数/明细/录音换成这一份）；\n' +
    '     分 < 前高 ⇒ 这三样**保留**。⚠️ **两条路都**累计挑战次数、累加薄弱词汇；\n' +
    '  ④ 清掉除"档案里那一份"以外的语音（**永不确认 ⇒ 永不清理**）。\n\n' +
    '⭐ 确认结算同时按 `得分 × 难度系数` 入账**积分**（prd §7.6a：只增不减、不能花；每把确认都给，重复确认不重复发）——\n' +
    '响应里的 `points.earned` 是这一把的快照、`points.total` 是当前积分总数。\n\n' +
    '⚠️ 出分之后**不自动确认** —— 用户可以忽略面板甚至关掉小程序，\n' +
    '   所以"这把算不算数"必须由这一次调用说了算。\n' +
    '⚠️ **不调用任何模型**：分数/次数/薄弱词在 ③ 就已经定下来了，确认本身是纯数据库操作。\n' +
    '⚠️ 重复调用安全：不重复记账、不刷新确认时间。',
  security: [{ userToken: [] }],
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      content: { 'application/json': { schema: ClaimCookiesResponseSchema } },
      description:
        '成功（重复确认也回 200，金额不会再涨）。`adopted` = 这一把的分有没有被采纳（≥ 前高）',
    },
    404: errorResponse('提交记录不存在（或不属于当前用户）'),
  },
})
const submissionClaimRoute = submissionConfirmRoute

submissionsRoutes.openapi(submissionClaimRoute, async (c) => {
  const userId = c.get('userId')
  const r = await confirmSubmission(userId, c.req.param('id'))
  // ⚠️ 不属于本人一律当作不存在（与状态接口同一条：不区分 403/404，那会泄露 id 是否存在）
  if (!r) return c.json({ ok: false, error: '提交记录不存在' }, 404)
  return c.json(
    {
      ok: true as const,
      data: {
        claimed: r.claimed,
        adopted: r.adopted,
        cookies: r.cookies,
        points: r.points,
        streak: r.streak,
        rank: r.rank,
        participantCount: r.participantCount,
      },
    },
    200,
  )
})

// ⚠️ describe() 已经搬到 services/submission-view.ts ——
//    因为分享页（GET /api/challenge/:sid，任何人可看）要用**同一份**结果，
//    两处各写一份的话，「本人看到的」和「分享出去看到的」迟早不一致。
