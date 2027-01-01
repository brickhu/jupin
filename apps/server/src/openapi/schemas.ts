import { z } from '@hono/zod-openapi'

import type {
  ArticleCard,
  ArticleListResponse,
  ArticleDetail,
  ArticleKnowledge,
  ArticleStudy,
  ArticleTips,
  ArticleStats,
  ArticleStatsResponse,
  FolloweeReadersItem,
  FolloweeReadersResponse,
  ArticleParticipationRow,
  ArticleParticipationsResponse,
  ParticipationWordScore,
  ParticipationLikeResponse,
  MyParticipationLikesResponse,
  TagCount,
  TagsResponse,
  ParticipationSubmissionItem,
  ParticipationSubmissionsResponse,
  ArticleWordItem,
  SubmissionAudioResponse,
  EnergyLedgerItem,
  EnergyResponse,
  MakeupResponse,
  ExchangeResponse,
  CookieLedgerItem,
  CookiesResponse,
  PointLedgerItem,
  PointsResponse,
  WordStatItem,
  WordStatsResponse,
  ClaimCookiesResponse,
  AdEnergyResponse,
  AdEventReportResponse,
  MakeupState,
  FavoriteItem,
  FavoritesResponse,
  FavoritedResponse,
  ArticleFavoriteCount,
  ArticleFavoriteCountsResponse,
  ArticlePlayStats,
  ArticlePlayStatsResponse,
  Gender,
  MeResponse,
  ProfileUpdateResponse,
  RecordingVisibilityResponse,
  ProfileLevelStat,
  ProfileWeekly,
  UserProfileResponse,
  FollowStateResponse,
  NotificationActor,
  NotificationLink,
  NotificationItem,
  NotificationListResponse,
  NotificationReadResponse,
  NotificationUnreadResponse,
  ParticipationRecord,
  ParticipationsResponse,
  WxacodeResponse,
  LeaderboardRow,
  ScoreDimensions,
  ScoreParts,
  StreakDelta,
  StreakRecordDay,
  StreakRecordResponse,
  RepairPlan,
  RepairResponse,
  ShopGoodsItem,
  ShopGoodsResponse,
  ShopOrderResponse,
  UserOrderItem,
  UserOrdersResponse,
  StreakView,
  SubmissionStatusResponse,
  SubmitResponse,
  TokenResponse,
  UserListResponse,
  UserSummary,
  VirtualPayData,
  WordScore,
  DictEntryView,
  DictAudioRefs,
  DictLookupResponse,
  DictPhonetic,
  DictVariant,
  DictExample,
  VocabItem,
  VocabListResponse,
  VocabSummaryResponse,
  VocabStatusResponse,
  VocabToggleResponse,
  VocabRemoveResponse,
  VocabMasterResponse,
  VocabReviewCard,
  VocabReviewSessionResponse,
  VocabReviewResult,
  VocabSessionSettleResult,
} from '@jushuo/shared'
import { NOTIFICATION_KINDS, NOTIFICATION_TARGET_TYPES } from '@jushuo/shared'

/**
 * ⭐⭐ **OpenAPI 的 schema 真相**（服务端这一侧）。
 *
 * ⚠️⚠️ 与 `packages/shared/src/types/api.ts` 的关系（**这是本轮最要紧的设计决定**）：
 *
 *    · 端侧现在按 `@jushuo/shared` 的 **TS 类型**写代码；把 schema 直接搬进 shared
 *      会连带把 `zod` 打进小程序包（体积），所以这一轮 schema 先住服务端。
 *    · 于是同一个契约存在两份表达（TS 类型 / Zod schema）⇒ **必须机器盯着**，
 *      否则就是"抄第二份真相"（项目元规则：重复即错误）。
 *      盯法在文件末尾：`Equal<>` 双向结构比对 —— **任一侧改歪都会 `tsc` 报错**。
 *    · 下一步（等接口全迁完、端侧再动）可以把 schema 变成唯一源、用 `z.infer` 出类型，
 *      那时候这份 `Equal` 比对就可以删掉 —— 但**不能提前**，因为端侧还在读老类型。
 *
 * ⚠️ 所有 schema 都用 `@hono/zod-openapi` 的 `z`（它给 Zod 打了 `.openapi()` 补丁），
 *    用原生 `zod` 的 `z` 会导致 `.openapi is not a function`。
 */

/* ---------- 基础 ---------- */

/** 难度 CEFR 六档标签（见 shared/level.ts） */
export const ArticleLevelSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']).openapi('ArticleLevel')

/** 语言（ISO 639-1）—— 现在只有 en；加语言时这里同步 */
export const LangSchema = z.enum(['en']).openapi('Lang')

/** 学习建议（朗读 / 语法…） */
export const StudyTipSchema = z
  .object({ kind: z.enum(['reading', 'grammar']), text: z.string() })
  .openapi('StudyTip')

const GrammarPartSchema = z.object({
  role: z.enum(['S', 'V', 'O', 'C', 'IO', 'DO', 'OC']),
  text: z.string(),
  keyword: z.string(),
  note: z.string(),
})

const GrammarModifierSchema = z.object({
  role: z.enum(['ADV', 'ADJ', 'PREP', 'CLAUSE', 'OTHER']),
  text: z.string(),
  modifies: z.string(),
  note: z.string(),
})

const GrammarClauseSchema = z.object({
  text: z.string(),
  pattern: z.enum(['SV', 'SVO', 'SVC', 'SVOO', 'SVOC']),
  connector: z.string().nullable(),
  parts: z.array(GrammarPartSchema),
  modifiers: z.array(GrammarModifierSchema),
})

const ReadingWeakSchema = z.object({ text: z.string(), say: z.string() })

const ReadingSoundSchema = z.object({
  type: z.enum(['link', 'unreleased', 'flap', 'assimilation', 'elision']),
  between: z.tuple([z.string(), z.string()]),
  say: z.string(),
  note: z.string(),
})

export const ReadingChunkSchema = z.object({
  text: z.string(),
  meaning: z.string(),
  stress: z.array(z.string()),
  weak: z.array(ReadingWeakSchema),
  sound: z.array(ReadingSoundSchema),
})

export const LexisItemSchema = z.object({
  kind: z.enum(['word', 'phrase']),
  text: z.string(),
  inSentence: z.string(),
  meaning: z.string(),
  usage: z.string(),
  pattern: z.string().nullable(),
})

/** 结构化学习建议（新句）：句型 / 朗读 / 词汇短语 */
export const ArticleKnowledgeSchema = z
  .object({
    schemaVersion: z.literal(1),
    grammar: z.object({ clauses: z.array(GrammarClauseSchema) }),
    reading: z.object({ chunks: z.array(ReadingChunkSchema) }),
    lexis: z.array(LexisItemSchema),
  })
  .openapi('ArticleKnowledge')

/** 句子知识点 v2：读法在 words 上；这里只有 pronunciation / grammar / lexis 三个 string[] */
export const ArticleStudySchema = z
  .object({
    schemaVersion: z.literal(2),
    pronunciation: z.array(z.string()),
    grammar: z.array(z.string()),
    lexis: z.array(z.string()),
  })
  .openapi('ArticleStudy')

/** 学习建议：现行 study v2 / 旧单字符串 / 存量旧结构 / 更老数组（四种都合法，不混用） */
export const ArticleTipsSchema = z
  .union([z.string(), z.array(StudyTipSchema), ArticleKnowledgeSchema, ArticleStudySchema])
  .openapi('ArticleTips')

/** 一条可播文件的内部记录（管理台详情透出，公开接口只给选中那条） */
export const ArticleAudioRecordSchema = z
  .object({
    voice: z.string(),
    key: z.string(),
    durationMs: z.number().nullable(),
    timing: z
      .object({
        items: z.array(z.object({ startMs: z.number(), endMs: z.number() })),
        frameMs: z.number().optional(),
        levels: z.array(z.number()).optional(),
      })
      .nullable(),
  })
  .openapi('ArticleAudioRecord')

/** 视觉主题（背景/前景/配图）；老内容为 null ⇒ 端侧按 id 复算 */
export const ArticleThemeSchema = z
  .object({
    image: z.string().nullable(),
    background: z.string(),
    foreground: z.string(),
  })
  .openapi('ArticleTheme')

/** 可播引用：`kind` 决定 `full` 的含义（cloud = 云存储 fileID / http = 直接地址） */
export const AudioRefSchema = z
  .object({
    full: z.string(),
    kind: z.enum(['cloud', 'http']),
  })
  .openapi('AudioRef')

/** 标准音：AudioRef + 时长（算不出来是 null ⇒ 端侧只画按钮不画时长） */
export const StandardAudioSchema = AudioRefSchema.extend({
  durationMs: z.number().nullable(),
}).openapi('StandardAudio')

/**
 * ⭐ 首页卡片（「今天挑战」与「最新上线」**共用同一个形状**）。
 * ⚠️ 服务端返回它时一律带上**竞技统计**（参与人数 / 最高 / 最低）。
 * ⚠️ **纯句子数据**：日期 / isToday 这类"哪一天"的字段**全站都不再随句子返回**
 *    （2026-09 统一；日期由服务端在提交时决定）。
 */
export const ArticleCardSchema = z
  .object({
    articleId: z.string(),
    text: z.string(),
    author: z.string().nullable(),
    translation: z.string(),
    lang: LangSchema,
    difficulty: ArticleLevelSchema.nullable(),
    tags: z.array(z.string()),
    audio: StandardAudioSchema.nullable(),
    theme: ArticleThemeSchema.nullable(),
  })
  .openapi('ArticleCard')

/* ---------- 响应包（统一信封 { ok: true, data }） ---------- */

/** 成功信封的工厂 —— 每个接口的 200 都是它的一个实例 */
export const okEnvelope = <T extends z.ZodTypeAny>(data: T) =>
  z.object({ ok: z.literal(true), data })

/** 失败信封（全站统一：`{ ok: false, error }`，可选 `code` 给端侧分支用） */
export const ErrorSchema = z
  .object({
    ok: z.literal(false),
    error: z.string(),
    /** 端侧据此分支（如 `ENERGY_EXHAUSTED` / `INVALID_REQUEST`） */
    code: z.string().optional(),
    /**
     * ⚠️ 能量不够时**额外带当前余额**（429 ENERGY_EXHAUSTED）——
     *    端侧直接显示「还差几点」而不是自己减一遍（见 reading.ts 的提示语）。
     */
    energy: z.number().int().optional(),
    /**
     * ⚠️ 业务分支的原因码（如 `UNFREEZE_FAILED` 的 `already-read-today` / `not-enough`）——
     *    端侧据此说更具体的话，而不是把原始错误码摆给用户。
     */
    reason: z.string().optional(),
  })
  .openapi('Error')

/** 常见失败响应：400 参数错 / 401 未登录 / 404 不存在 / 503 依赖不可用 */
export const errorResponse = (description: string) => ({
  content: { 'application/json': { schema: ErrorSchema } },
  description,
})

/**
 * ⭐ **句库通用查询的信封**（`GET /api/articles`）—— **没有 `date`**：
 *    这条回答"句库里有哪些句子"，与"今天"无关。
 * ⚠️ 句子类列表响应不带 `date`（「今天」不是句子的属性，成绩归属由服务端在受理提交时决定）。
 */
export const ArticleListResponseSchema = okEnvelope(
  z
    .object({
      items: z.array(ArticleCardSchema),
      /** ⭐ 命中总数（分页之前）—— 无限滚动的判据 */
      total: z.number().int(),
    })
    .openapi('ArticleListResponse'),
)

/**
 * ⭐ **一个标签 + 文章数**（`GET /api/tags`）。
 * ⚠️ 与 `GET /api/articles` 同一口径：只算已上线且正文读得到的文章。
 */
export const TagCountSchema = z
  .object({
    tag: z.string(),
    /** ⭐ 固定 emoji（分类面板直接显示，前端不维护第二份） */
    emoji: z.string(),
    count: z.number().int(),
  })
  .openapi('TagCount')

export const TagsResponseSchema = okEnvelope(
  z.object({ items: z.array(TagCountSchema) }).openapi('TagsResponse'),
)

/* ---------- 我的：挑战记录 / 参与场次 / 能量 ---------- */

/** 用户录音的可播地址（与 AudioRef 同构，字段名叫 src） */
export const SubmissionAudioRefSchema = z
  .object({ kind: z.enum(['cloud', 'http']), src: z.string() })
  .openapi('SubmissionAudioRef')

/**
 * 词级数据（音标 / 释义 / 音节）—— 与运行时的 WordScore 是两回事。
 *
 * ⚠️ 定义在这里（而不是跟 ArticleDetail 放一起）是因为 `ParticipationRecordSchema`
 *    也要用它 —— `const` 有 TDZ：引用一个**后面**才定义的 schema 会在模块加载时直接抛。
 */
/** 词重音三档：-1 轻读 / 0 普通 / 1 句重音落点 */
export const ArticleWordStressSchema = z
  .union([z.literal(-1), z.literal(0), z.literal(1)])
  .openapi('ArticleWordStress')

export const ArticleWordItemSchema = z
  .object({
    text: z.string(),
    stress: ArticleWordStressSchema,
    syllables: z.array(z.string()).optional(),
    pronunciationSyllableCount: z.number().int().min(1).optional(),
    ipa: z.string().optional(),
    meaning: z.string().optional(),
    tip: z.string().optional(),
    /** 意群边界 / 停顿（v2：读法并入词表） */
    pauseAfter: z.enum(['short', 'long']).optional(),
    /** 与下一个词之间的音变（v2：旧 links[i] 并入词表） */
    after: z.object({ type: z.enum(['link', 'unreleased', 'flap', 'assimilation', 'elision']) }).optional(),
    /** 默认标准音里这个词的起止毫秒（点词播原声） */
    startMs: z.number().optional(),
    endMs: z.number().optional(),
  })
  .openapi('ArticleWordItem')

/**
 * ⭐ 饼干的两个位置（累计获得 / 可用）—— 见 prd §7.6。
 * ⚠️ 是两个数不是三个：它们**共用同一个 🍪 符号**（"累计 1,240 / 可用 320"）。
 */
export const CookieViewSchema = z
  .object({ total: z.number().int(), balance: z.number().int() })
  .openapi('CookieView')

/**
 * ⭐ 这一把赚到的饼干 —— 结果页那一行。
 * ⚠️ 没有「85 分攻克线」：用户 2026-12-30 定 `基础 = round(本次句子得分 × 0.1 × 难度系数)`，
 *    `最终 = 基础 × (本次是最佳战绩 ? 1 : 0)`；连战 / 单次封顶 20 已取消。
 */
export const CookieAwardViewSchema = z
  .object({
    earned: z.number().int(),
    base: z.number().int(),
    isBest: z.boolean(),
  })
  .openapi('CookieAwardView')

/**
 * ⭐ 积分：只增不减的参与累积（prd §7.6a）。
 * `earned` = 这一把提交的积分快照（重复确认不变多）；`total` = 当前积分总数。
 */
export const PointsAwardViewSchema = z
  .object({
    earned: z.number().int().min(0),
    total: z.number().int().min(0),
  })
  .openapi('PointsAwardView')

export const ScorePartsSchema = z
  .object({
    /** 2026-12-23 v9：min(基础分 55/40/05 × 0.80 + 词均 × 0.20, 基础分×完整度/100) */
    standard: z.number(),
    accuracy: z.number(),
    fluency: z.number(),
    wordMean: z.number(),
    syllableMean: z.number(),
    pitch: z.number(),
    vocabulary: z.number(),
    completeness: z.number(),
    version: z.enum(['v4', 'v5', 'v6', 'v7', 'v8', 'v9']).optional(),
    weakness: z.number(),
    /** ⭐ 读准率（绿词占比，0–100）—— 榜单并列排序用 */
    wordCorrect: z.number(),
    gates: z.array(z.string()),
  })
  .openapi('ScoreParts')

/** ⭐ 一个薄弱词（累计的结构化事实） */
export const WeakPointSchema = z
  .object({
    word: z.string(),
    count: z.number().int(),
    lowest: z.number(),
    dp: z.string().optional(),
  })
  .openapi('WeakPoint')

/** ⭐ 「参与场次」一条（一句一行 = 一个竞技场） */
export const ParticipationRecordSchema = z
  .object({
    /** ⭐ 这一行的地址（派生值：sha256(`userId:articleId`) 前 24 位） */
    id: z.string(),
    /** ⭐ 这一行是谁（分享回流时用它回查昵称 / 头像；与榜单同一公开面） */
    userId: z.number().int(),
    articleId: z.string(),
    /** ⭐ 这条参与累计赚到的饼干（已出分 submissions 的 cookies_earned 之和） */
    cookies: z.number().int(),
    /**
     * ⭐⭐ 词表快照（与 ArticleDetail.words 同形）—— **它同时就是原文**：
     *    `words[].text` 含标点，拼起来即原句。所以这里**没有 text 字段**（2026-09 删）。
     */
    words: z.array(ArticleWordItemSchema),
    /** ⭐ 连读标注快照：links[i] 描述 words[i] 与 words[i+1] 之间；空串 = 不连 */
    links: z.array(z.string()),
    attempts: z.number().int(),
    bestScore: z.number(),
    worstScore: z.number(),
    rank: z.number().int(),
    participantCount: z.number().int(),
    lastAt: z.string(),
    /** ⭐ 达到当前最高分的时刻（战绩卡「X前上榜」；老数据退 lastAt） */
    reachedAt: z.string(),
    /** ⭐ 这条参与记录被点赞的次数（公开聚合值，与排行榜行同一口径） */
    likeCount: z.number().int(),
    /** ⭐ 这条参与的录音是否允许别人在榜单收听（false 时榜单点听提示未开放） */
    showRecording: z.boolean(),
    /**
     * ⭐ 兜底原文 —— **只在词表快照为空（内容缺口）时出现**；正常行没有它，
     *    端侧自己从 words 拼句子（见 shared 的 ParticipationRecord）。
     */
    text: z.string().optional(),
    theme: ArticleThemeSchema.nullable(),
    // ── ⭐⭐ 竞技档案（2026-10-15，见 prd §7.2）──────────────────────────
    audio: z
      .object({ url: z.string(), durationMs: z.number().int() })
      .nullable()
      .openapi({ description: '被采纳的那份录音（分享链接显式 audio=true 时下发；榜单点听另看 showRecording）；没有就是 null' }),
    scoreParts: ScorePartsSchema.nullable(),
    /** ⭐ 四维（被采纳那一份；老数据 / 引擎没给就是 null） */
    dimensions: z
      .object({
        accuracy: z.number(),
        fluency: z.number(),
        standard: z.number(),
        integrity: z.number(),
      })
      .nullable(),
    /** ⭐ 被采纳那份提交的 id（播放钮取音用） */
    bestSubmissionId: z.string(),
    /** ⭐ 被采纳录音的时长（毫秒；0 = 没有） */
    bestDurationMs: z.number().int(),
    /** ⭐ 被采纳那份的逐词分（卡片逐词上色用） */
    wordScores: z
      .array(
        z.object({
          word: z.string(),
          score: z.number(),
          dp: z.enum(['normal', 'omission', 'insertion', 'repetition', 'mispronunciation']),
          startMs: z.number(),
          endMs: z.number(),
        }),
      )
      .nullable(),
    weakPoints: z.array(WeakPointSchema).openapi({
      description: '累计薄弱词汇 —— **结构化事实**（由 submissions 聚合），不是 AI 说的',
    }),
    pendingSubmissionId: z
      .string()
      .nullable()
      .openapi({ description: '这一句上待确认的那份成绩单（放服务端 ⇒ 换设备也能看见）' }),
    pendingScore: z
      .number()
      .nullable()
      .openapi({ description: '待确认那一把的分数（null = 没有 / 还没出分）' }),
  })
  .openapi('ParticipationRecord')

export const ParticipationRecordListSchema = okEnvelope(
  z.object({
    items: z.array(ParticipationRecordSchema),
    total: z.number().int().min(0).openapi({ description: '我的参与记录总数（分页前）' }),
  }).openapi('ParticipationsResponse'),
)

/**
 * ⭐ 单取一条参与记录（`GET /api/user/participation/{articleId}`）。
 *
 * ⚠️ 没参与过时 **data 为 null**（不是 404、也不是一条全 0 的假记录）——
 *    客户端据此显示「还没挑战过」，而不是把 0 分当成成绩。
 */
export const ParticipationRecordResponseSchema = okEnvelope(
  ParticipationRecordSchema.nullable(),
).openapi('ParticipationRecordResponse')

/**
 * ⭐ 参与战绩卡的小程序码（`GET /api/participation/{id}/wxacode`）。
 *
 * ⚠️ 返回 **base64 图片**（不是图片流；`is_hyaline:true` 时是透明底 PNG）：客户端要写临时文件才能进 canvas，
 *    而 callContainer 通道下拿二进制要做一层桥 —— base64 是两边都最省事的形式。
 */
export const WxacodeResponseSchema = okEnvelope(
  z.object({
    base64: z.string().openapi({ description: '图片的 base64（不带 data URI 前缀）' }),
  }),
).openapi('WxacodeResponse')

/** ⭐ 「我在某一句上的历史挑战」一条（逐次；`score` 为 null = 那次没出分） */
export const ParticipationSubmissionItemSchema = z
  .object({
    submissionId: z.string(),
    status: z.enum(['scored', 'failed']),
    score: z.number().nullable(),
    /** 第几次（**服务端现算**，不是库里的列 —— 见 services/submission.ts 的 attemptNoOf） */
    seq: z.number().int(),
    createdAt: z.string(),
    scheduleDate: z.string().nullable(),
    hasAudio: z.boolean(),
    /** ⭐ 四个分项（与总分同一套口径；老数据 / 没写 parts 的为 null ⇒ 端侧画空环） */
    parts: ScorePartsSchema.nullable(),
  })
  .openapi('ParticipationSubmissionItem')

export const ParticipationSubmissionsResponseSchema = okEnvelope(
  z
    .object({
      items: z.array(ParticipationSubmissionItemSchema),
      bestScore: z.number().nullable(),
      attempts: z.number().int(),
      rank: z.number().int().nullable(),
      participantCount: z.number().int(),
      lowestScore: z.number().nullable(),
    })
    .openapi('ParticipationSubmissionsResponse'),
)

/** 能量流水一条 */
export const EnergyLedgerItemSchema = z
  .object({
    id: z.number().int(),
    delta: z.number().int(),
    reason: z.string(),
    refType: z.string(),
    refId: z.string(),
    createdAt: z.string(),
  })
  .openapi('EnergyLedgerItem')

export const EnergyResponseSchema = okEnvelope(
  z
    .object({
      energy: z.number(),
      energyInfiniteUntil: z.string().nullable().openapi({
        description: '无限能量包截止时间（ISO）；null = 没有。端侧据此显示 ♾️（截止 …）',
      }),
      perChallenge: z.number(),
      dailyFloor: z.number(),
      items: z.array(EnergyLedgerItemSchema),
      nextBefore: z.number().nullable(),
    })
    .openapi('EnergyResponse'),
)

/* ---------- 提交检测（核心链路） ---------- */

/** 一个音素（讯飞 phone / 有道音素共用的公共形状） */
const WordPhoneSchema = z.object({
  text: z.string(),
  gwpp: z.number().optional(),
  dp: z.number(),
  score: z.number().optional(),
  judge: z.boolean().optional(),
  calibration: z.string().optional(),
  prominence: z.number().optional(),
  stressRef: z.boolean().optional(),
  stressDetect: z.boolean().optional(),
  startMs: z.number().optional(),
  endMs: z.number().optional(),
})

/** 引擎输出的词级结果（这次这个词读得怎么样） */
export const WordScoreSchema = z
  .object({
    word: z.string(),
    score: z.number(),
    ipa: z.string().optional(),
    dp: z.enum(['normal', 'omission', 'insertion', 'repetition', 'mispronunciation']),
    startMs: z.number(),
    endMs: z.number(),
    /** ⭐ 读不准的具体音素（引擎检出时才有） */
    badPhones: z.array(z.string()).optional(),
    /** ⭐ 音节全量明细（讯飞 syll；缺失 = 引擎没返回，不是"都对"）；phones 为本音节音素（仅诊断/预留，v9 不参与打分） */
    sylls: z
      .array(
        z.object({
          text: z.string(),
          score: z.number(),
          accent: z.number(),
          err: z.number(),
          phones: z.array(WordPhoneSchema).optional(),
        }),
      )
      .optional(),
    /** ⭐ 音素全量明细（含读对的；badPhones 只是筛出来的错音） */
    phones: z.array(WordPhoneSchema).optional(),
  })
  .openapi('WordScore')

/** 讯飞四维（句级）—— mock / 历史数据可能没有 ⇒ 上层可选 */
export const ScoreDimensionsSchema = z
  .object({
    accuracy: z.number(),
    fluency: z.number(),
    standard: z.number(),
    integrity: z.number(),
  })
  .openapi('ScoreDimensions')

/** 我们自己那套分项明细（结果页「评分详情」）—— 加起来就是总分 */
/** streak 变化（只有真正打分成功的那一次才有） */
export const StreakDeltaSchema = z
  .object({
    streakDays: z.number().int(),
    streakBest: z.number().int(),
    counted: z.boolean(),
    delta: z.number().int(),
  })
  .openapi('StreakDelta')

/* ---------- 我的：连战与个人资料 ---------- */

/**
 * ⭐ **补签的当前状态** —— 随连战视图下发（服务端用 shared 的纯函数算好）。
 * ⚠️ 端侧算不出来：缺口要看 lastReadDate，而那个字段不下发
 *    （发了就等于把"今天算哪天"交回给一台时钟可以被随便改的手机）。
 */
export const MakeupStateSchema = z
  .object({
    ok: z.boolean().openapi({ description: '现在能不能补' }),
    gapDays: z.number().int().openapi({ description: '缺口几天（0 = 没断档）' }),
    cost: z.number().int().openapi({ description: '补签要花多少饼干（100 饼干/天）' }),
    totalCost: z.number().int().openapi({ description: '补签总价（字段保留；与 cost 相同）' }),
    gapDates: z
      .array(z.string())
      .openapi({ description: '缺口日期（升序 YYYY-MM-DD）；不可补时为空数组' }),
    reason: z
      .enum(['already-read-today', 'no-gap', 'too-long', 'not-enough-cookies'])
      .optional()
      .openapi({ description: 'ok=false 时说明为什么（⚠️ 只有这四个值）' }),
  })
  .openapi('MakeupState')

/** ⭐ 连战展示视图（服务端算好、端侧只显示 —— 不让端侧重算"今天读没读"） */
export const StreakViewSchema = z
  .object({
    streakDays: z.number().int(),
    streakBest: z.number().int(),
    readToday: z.boolean(),
    makeup: MakeupStateSchema,
  })
  .openapi('StreakView')

/** 性别（只认两个值；null = 未填） */
export const GenderSchema = z.enum(['male', 'female']).openapi('Gender')

/** ⭐ 「我是谁」—— 状态卡上那几个累计数与连战都在这儿 */
export const MeResponseSchema = okEnvelope(
  z
    .object({
      id: z.number().int(),
      createdAt: z.string().openapi({
        description: '加入时间（ISO，用户行创建时刻）',
      }),
      nickname: z.string().nullable(),
      /** ⚠️ 云存储 fileID（cloud://…），端侧要换址 */
      avatarUrl: z.string().nullable(),
      gender: GenderSchema.nullable(),
      age: z.number().int().nullable(),
      bio: z.string().nullable(),
      status: z.string(),
      energy: z.number(),
      energyInfiniteUntil: z.string().nullable().openapi({
        description: '无限能量包截止时间（ISO）；null = 没有',
      }),
      challengedCount: z.number().int(),
      challengedRounds: z.number().int(),
      conqueredCount: z.number().int(),
      cookies: CookieViewSchema,
      /** ⭐ 积分：只增不减的参与累积（prd §7.6a；不可花） */
      points: z.number().int().min(0),
      streak: StreakViewSchema,
    })
    .openapi('MeResponse'),
)

/** 榜单一行（中心 5 条 + 竞技场榜单共用） */
export const LeaderboardRowSchema = z
  .object({
    rank: z.number().int(),
    userId: z.number().int(),
    /** ⭐ 点进参与详情要它（`GET /api/participation/{participationId}`） */
    participationId: z.string(),
    nickname: z.string(),
    /** ⚠️ 云存储 fileID（cloud://…），端侧要换址后才能进 <image src> */
    avatarUrl: z.string().nullable(),
    score: z.number(),
    isMe: z.boolean(),
  })
  .openapi('LeaderboardRow')

/**
 * ⭐⭐ **一次挑战的完整结果**（打分成功后才有）。
 * ⚠️ 字段多且大多可选：`parts`/`words`/`dimensions` 是增强项，缺失时端侧必须能优雅退化。
 */
export const SubmitResponseSchema = z
  .object({
    score: z.number(),
    engine: z.enum(['xfyun', 'youdao', 'mock']).nullable().optional(),
    parts: ScorePartsSchema.optional(),
    text: z.string().optional(),
    durationMs: z.number().optional(),
    scheduleDate: z.string().optional(),
    /** ⭐ 这一把提交的时间（ISO）—— confirm 的提交信息用它 */
    createdAt: z.string().optional(),
    rank: z.number().int(),
    participantCount: z.number().int(),
    gapToPrev: z.number().nullable(),
    beatenCount: z.number().int(),
    isPersonalBest: z.boolean(),
    articleId: z.string(),
    theme: ArticleThemeSchema.nullable(),
    previousBest: z.number().nullable(),
    /** 这一把是这句的第几次（可空：序号只在"有结论"时才分配） */
    attempts: z.number().int().optional(),
    cookies: CookieAwardViewSchema.optional(),
    leaderboard: z.array(LeaderboardRowSchema),
    words: z.array(WordScoreSchema).optional(),
    /** ⭐ 引擎原始返回（整份 XML）—— 结果页「全量反馈」 */
    engineRaw: z.string().optional(),
    dimensions: ScoreDimensionsSchema.optional(),
    streak: StreakDeltaSchema.optional(),
  })
  .openapi('SubmitResponse')

/**
 * ⭐⭐ **提交状态**（`GET /api/user/submissions/:id`）—— 客户端轮询它直到 status 定型。
 * ⚠️ 这也是 `POST /api/user/submissions` 幂等命中时的 200 响应体。
 */
export const SubmissionStatusResponseSchema = okEnvelope(
  z
    .object({
      submissionId: z.string(),
      status: z.enum(['scoring', 'scored', 'failed']),
      /** ⭐ 这一把"确认"了吗 —— scored 只说"出分了"，confirmed 才说"算数了"（prd §7.2） */
      confirmed: z.boolean().openapi({
        description: '这一把是否已被用户确认；参与记录/榜单只认已确认的',
      }),
      /** 只在 scored 时存在 */
      result: SubmitResponseSchema.optional(),
      /** 只在 failed 时存在 */
      error: z.string().optional(),
      /** 失败性质：invalid = 引擎判无效；infra = 我们这边的问题 */
      failKind: z.enum(['invalid', 'infra']).optional(),
      /**
       * ⭐ 细分错误码（只在 failed 且 failKind='invalid' 时可能有）：
       * VOICE_NOT_DETECTED（is_rejected=true 且总分<40 的极端无效朗读）/ AUDIO_QUALITY_LOW（旧版音质码，已不再新发）/
       * CONTENT_MISMATCH（空词级）/ INCOMPLETE_READING（旧版完整度门槛，已不出新码）/ PRONUNCIATION_ERROR（旧版词级/音节门槛，已不出新码）/ READING_MISMATCH（Qwen ASR 转写与原文不一致）。端侧按它给不同标题/提示。
       */
      code: z.string().optional(),

    sentenceCookies: z.number().int().optional().openapi({ description: '⭐ 这一句总共攒了多少饼干（只算已领取的）' }),
    })
    .openapi('SubmissionStatusResponse'),
)

/**
 * ⭐ **上传成功的返回**（`POST /api/user/uploads`）。
 *
 * ⚠️ 它**没有**对应的共享 TS 类型：端侧只用 `audioKey` 拼提交参数
 *    （见 miniprogram/src/lib/api/upload.ts 的 UploadResult，那是端侧自己的形状）。
 *    所以这里不做双向比对 —— 但字段名必须与端侧读的一致（`audioKey`）。
 */
export const UploadResponseSchema = okEnvelope(
  z
    .object({
      /** 落库/对象存储里的 key（= `audio/{句子}/{用户}/{attemptId}.mp3`） */
      audioKey: z.string(),
      /** 实际写入字节数（排查用；端侧不消费） */
      bytes: z.number().int(),
    })
    .openapi('UploadResponse'),
)

/**
 * 连战日历里的一天：
 *   read = 确认朗读日 / 补签补回的天；repaired = 整段修复补回的天；
 *   missed = 可修复整段遗漏中的漏读日（可点，选中整段）
 */
export const StreakRecordDaySchema = z
  .object({ date: z.string(), kind: z.enum(['read', 'repaired', 'missed']) })
  .openapi('StreakRecordDay')

/** ⭐ 整段修复方案（修复必须整段补齐，不存在单日修复） */
export const RepairPlanSchema = z
  .object({
    dates: z.array(z.string()).openapi({ description: '要补的遗漏日期（升序、累计）' }),
    days: z.number().int().openapi({ description: '要补的天数 = dates.length' }),
    cost: z.number().int().openapi({ description: '总价 = 天数 × 200 饼干' }),
    restoredStreak: z.number().int().openapi({ description: '修复后的当前连战天数' }),
  })
  .openapi('RepairPlan')

/** ⭐ 连战日历（一个月）—— 端侧只负责画格子 */
export const StreakRecordResponseSchema = okEnvelope(
  z
    .object({
      month: z.string(),
      firstDay: z.string(),
      daysInMonth: z.number().int(),
      /** 1 号是周几（0 = 周日） */
      weekdayOfFirst: z.number().int(),
      today: z.string(),
      streakDays: z.number().int(),
      streakBest: z.number().int(),
      days: z.array(StreakRecordDaySchema),
      repairPlans: z
        .array(RepairPlanSchema)
        .openapi({ description: '整段修复方案（从近到远；无方案时为空数组）' }),
      makeup: MakeupStateSchema,
    })
    .openapi('StreakRecordResponse'),
)

/**
 * ⭐ 补签的结果（`POST /api/user/makeup`）。
 *
 * ⚠️ `reason` 与 `shortfall` 都必须回给端侧 —— 它们决定用户看到的是
 *    「先补再读」「断太久了，重新开始」还是「还差 2 点能量（吃饼干 / 充值）」。
 *    只回一个 `ok: false` 等于什么都没说。
 */
export const MakeupResponseSchema = okEnvelope(
  z
    .object({
      /** 补成了没有（⚠️ 与外层的 ok 不同层：外层是"这个请求成不成"） */
      ok: z.boolean(),
      /** 缺口几天（0 = 没断档） */
      gapDays: z.number().int(),
      /** 补签本身要花多少饼干（100 饼干/天） */
      cost: z.number().int(),
      /** 当天总共要几点（补签 + 还要读的那一句） */
      totalCost: z.number().int(),
      /** 还差几点能量（只在 not-enough-cookies 时有意义） */
      shortfall: z.number().int(),
      streak: StreakViewSchema,
      /**
       * ⚠️ 用 **enum** 而不是 string：这样 OpenAPI 文档里会**列出全部四个可能值**，
       *    端侧也能对它做穷尽判断 —— 一个只写 `string` 的字段等于没文档。
       */
      reason: z
        .enum(['already-read-today', 'no-gap', 'too-long', 'not-enough-cookies'])
        .optional(),
    })
    .openapi('MakeupResponse'),
)

/** ⭐ 整段修复的结果（`POST /api/user/repair`）—— 修不成也返回 200，靠 reason 区分 */
export const RepairResponseSchema = okEnvelope(
  z
    .object({
      ok: z.boolean(),
      dates: z.array(z.string()),
      days: z.number().int(),
      cost: z.number().int(),
      shortfall: z.number().int(),
      restoredStreak: z.number().int(),
      streak: StreakViewSchema,
      reason: z.enum(['invalid-plan', 'not-enough-cookies']).optional(),
    })
    .openapi('RepairResponse'),
)

/**
 * ⭐ **饼干换能量的结果**（`POST /api/user/exchange`）。
 *
 * ⚠️ 换不成也返回 200（`ok: false`）—— 返回 4xx 只会让端侧弹一句无用的"网络异常"。
 */
export const ExchangeResponseSchema = okEnvelope(
  z
    .object({
      ok: z.boolean(),
      energyGained: z.number().int().openapi({ description: '换到几点（ok=false 时是 0）' }),
      cookiesSpent: z.number().int().openapi({ description: '用掉多少饼干（ok=false 时是 0）' }),
      cookies: CookieViewSchema.openapi({ description: '换完之后的两个数（端侧别自己加减）' }),
      energy: z.number().int().openapi({ description: '换完之后的能量余额' }),
      reason: z
        .enum(['not-enough-cookies', 'energy-full'])
        .optional()
        .openapi({ description: '换不成的原因（ok=false 时才有）' }),
    })
    .openapi('ExchangeResponse'),
)

/**
 * ⭐ **看激励视频补能量的结果**（`POST /api/user/ad-energy`）—— 规格：prd §7.7。
 *
 * ⚠️ 三种「成功」要分清：真发了（`energyGained > 0`）/ **重放**（`ok: true` + `energyGained: 0`）/
 *    没发（`ok: false` + `reason`）。端侧文案全靠它。
 */
export const AdEnergyResponseSchema = okEnvelope(
  z
    .object({
      ok: z.boolean(),
      energyGained: z.number().int().openapi({ description: '这一次真发出去的百分比增量（重放 / 失败时是 0）' }),
      energy: z.number().int().openapi({ description: '发完之后（重放时是当前）的能量余额（0–100）' }),
      pending: z
        .boolean()
        .optional()
        .openapi({ description: '已受理但还没发（太近）：服务端记下待补，稍后自动补发并通知' }),
      reason: z
        .enum(['too-soon', 'unavailable'])
        .optional()
        .openapi({ description: '发不成的原因（ok=false 时才有）' }),
    })
    .openapi('AdEnergyResponse'),
)

/** 客户端上报激励视频失败事件（`POST /api/user/ad-events`） */
export const AdEventReportResponseSchema = okEnvelope(
  z
    .object({
      recorded: z.boolean().openapi({ description: '已落库（服务端按错误码分类）' }),
    })
    .openapi('AdEventReportResponse'),
)

/** 保存资料之后回传的权威值（`POST /api/user/profile`） */
export const ProfileUpdateResponseSchema = okEnvelope(
  z
    .object({
      nickname: z.string().nullable(),
      avatarUrl: z.string().nullable(),
      gender: GenderSchema.nullable(),
      age: z.number().int().nullable(),
      bio: z.string().nullable(),
    })
    .openapi('ProfileUpdateResponse'),
)

/** `POST /api/user/participation/{articleId}/recording-visibility` —— 写入后的权威值 */
export const RecordingVisibilityResponseSchema = okEnvelope(
  z
    .object({
      showRecording: z.boolean(),
    })
    .openapi('RecordingVisibilityResponse'),
)


/* ---------- 句库详情 / 参与记录 ---------- */

/** ⭐ 句子详情（**全量**）—— 阅读页要的那一份（含词级数据） */
/** 详情里的标准音：引用 + 时长 + 逐词时间戳（可空 = 老内容还没对齐） */
export const ArticleAudioDetailSchema = StandardAudioSchema.extend({
  timing: z
    .object({
      items: z.array(z.object({ startMs: z.number(), endMs: z.number() })),
      frameMs: z.number().optional(),
      levels: z.array(z.number()).optional(),
    })
    .nullable(),
}).openapi('ArticleAudioDetail')

/** ⭐ 句子封面（已解析成客户端可用的地址） */
export const ArticleCoverSchema = z
  .object({
    url: z.string(),
    thumbUrl: z.string(),
    kind: z.enum(['cloud', 'http']),
    width: z.number().int(),
    height: z.number().int(),
    color: z.string(),
    alt: z.string(),
    pageUrl: z.string(),
    photographer: z.object({ name: z.string(), url: z.string() }),
    source: z.enum(['pixabay', 'pexels', 'manual']),
    cacheKey: z.string(),
  })
  .openapi('ArticleCover')

export const ArticleDetailSchema = okEnvelope(
  z
    .object({
      id: z.string(),
      text: z.string(),
      author: z.string().nullable(),
      translation: z.string(),
      words: z.array(ArticleWordItemSchema),
      links: z.array(z.string()),
      lang: LangSchema,
      difficulty: ArticleLevelSchema.nullable(),
      challenge: z.string().nullable(),
      tips: ArticleTipsSchema,
      tags: z.array(z.string()),
      audio: ArticleAudioDetailSchema.nullable(),
      theme: ArticleThemeSchema.nullable(),
      cover: ArticleCoverSchema.nullable(),
    })
    .openapi('ArticleDetail'),
)

/**
 * ⭐⭐ **一句的参与统计**（`GET /api/participations/stats?ids=a,b,c`，公开）。
 *
 * ⚠️ 用户 2026-09 定的结构（L1 解耦）：统计**不挂在 article / ArticleCard /
 *    ArticleDetail 上** —— 那三个是"句子内容"（稳定、可缓存），统计每次现算。
 *    它与句子的生命周期无关：`articleId` 只是 key，句子行不在了也照样能查到。
 */
export const ArticleStatsSchema = z
  .object({
    articleId: z.string(),
    participantCount: z.number().int(),
    topScore: z.number().nullable(),
    lowestScore: z.number().nullable(),
  })
  .openapi('ArticleStats')

/** `GET /api/participations/stats?ids=…` 的响应（按请求的 ids 零值补齐） */
export const ArticleStatsResponseSchema = okEnvelope(
  z.object({ items: z.array(ArticleStatsSchema) }).openapi('ArticleStatsResponse'),
)

/** ⭐ 关注的人跟读（`GET /api/user/followee-readers?ids=…`，鉴权、按观看者算） */
export const FolloweeReadersItemSchema = z
  .object({
    articleId: z.string(),
    /** 最多 1 个、最后一次参与在前、同名去重；没人 = [] */
    followeeNames: z.array(z.string()),
  })
  .openapi('FolloweeReadersItem')

export const FolloweeReadersResponseSchema = okEnvelope(
  z.object({ items: z.array(FolloweeReadersItemSchema) }).openapi('FolloweeReadersResponse'),
)

/**
 * ⭐⭐ 这一句的**参与记录**（`GET /api/articles/{id}/participations`，公开）。
 *
 * ⚠️ 它替代了原来那条"大而全"的 `/api/arenas/{articleId}`（2026-09 拆掉）：
 *    句子数据走 `/api/articles/{id}`、榜单/参与者走这一条、我的参与走
 *    `/api/user/participation/{articleId}`、收藏走 `/api/user/favorited`。
 */
/** 排行榜卡片逐词上色只需要 word + score（不含音素明细） */
export const ParticipationWordScoreSchema = z
  .object({ word: z.string(), score: z.number() })
  .openapi('ParticipationWordScore')

export const ArticleParticipationRowSchema = z
  .object({
    /** 名次：按最高分全序算，与 `sort` 无关 */
    rank: z.number().int(),
    /** ⭐ 参与记录的地址（`participations.id`）—— 点这一行看详情 */
    participationId: z.string(),
    userId: z.number().int(),
    nickname: z.string(),
    avatarUrl: z.string().nullable(),
    attempts: z.number().int(),
    bestScore: z.number(),
    lastAt: z.string(),
    /** 达到当前最高分的时刻（卡片上的「X前上榜」） */
    reachedAt: z.string(),
    scoreParts: ScorePartsSchema.nullable(),
    wordScores: z.array(ParticipationWordScoreSchema).nullable(),
    bestSubmissionId: z.string(),
    bestDurationMs: z.number().int(),
    likeCount: z.number().int(),
    showRecording: z.boolean().openapi({ description: '是否允许别人在榜单收听这条录音（单条参与，默认 true）' }),
  })
  .openapi('ArticleParticipationRow')

/** `GET /api/articles/{id}/participations` 的响应（`total` 用于分页判据） */
export const ArticleParticipationsResponseSchema = okEnvelope(
  z
    .object({
      items: z.array(ArticleParticipationRowSchema),
      total: z.number().int(),
    })
    .openapi('ArticleParticipationsResponse'),
)

/** 参与点赞的响应 —— PUT 赞 / DELETE 取消（都幂等），带这次请求之后的权威点赞数 */
export const ParticipationLikeResponseSchema = okEnvelope(
  z
    .object({
      participationId: z.string(),
      liked: z.boolean(),
      likeCount: z.number().int(),
    })
    .openapi('ParticipationLikeResponse'),
)

/** `GET /api/user/participation-likes?articleId=…` —— 我在这一句点过赞的参与记录 id */
export const MyParticipationLikesResponseSchema = okEnvelope(
  z.object({ ids: z.array(z.string()) }).openapi('MyParticipationLikesResponse'),
)


/* ---------- 内容管理（admin 工具专用） ----------
 *
 * ⚠️ 这几条**没有** `@jushuo/shared` 的对应类型：它们只给 `tools/admin` 用，
 *    端侧不消费。所以**不做双向比对**，但要与 routes/admin.ts 的返回逐字段对齐。
 */

/** 句子行（`articles` 表原样透出）—— 管理台的列表与详情共用 */
export const AdminArticleRowSchema = z
  .object({
    id: z.string(),
    text: z.string().nullable(),
    author: z.string().nullable(),
    translation: z.string().nullable(),
    lang: LangSchema,
    challenge: z.string().nullable(),
    tips: ArticleTipsSchema,
    /**
     * ⭐ 念法指令（一句自然语言，≤200 字符，见 shared 的 instruction.ts）——
     * **只喂 TTS**，不展示给用户，所以公开接口（ArticleDetail / ArticleCard）不带它。
     */
    instruction: z.string().nullable(),
    tags: z.array(z.string()).nullable(),
    words: z.array(ArticleWordItemSchema).nullable(),
    links: z.array(z.string()).nullable(),
    /** 上线状态（下架 = false，句子仍在、成绩仍在） */
    isActive: z.boolean(),
    /** ISO 时间串（DB 是 datetime，序列化后是字符串） */
    publishedAt: z.string().nullable(),
    /** 这一句的全部音频（一个音色一条；管理台据此展示/重传） */
    audios: z.array(ArticleAudioRecordSchema),
    theme: ArticleThemeSchema.nullable(),
    createdAt: z.string(),
    /** 难度标签（A1..C2），内容生产期写下 */
    difficulty: ArticleLevelSchema.nullable(),
  })
  .openapi('AdminArticleRow')

export const AdminArticleListResponseSchema = okEnvelope(
  z.object({ items: z.array(AdminArticleRowSchema) }).openapi('AdminArticleListResponse'),
)

/** 句库列表查询：active=1 已发布，active=0 未发布，不传为全部。 */
export const AdminArticleListQuerySchema = z.object({
  q: z.string().optional(),
  active: z.enum(['0', '1']).optional(),
  ids: z.string().optional(),
})

/** 推荐权重配置：global 不传 date / 传 null；daily 必须带北京时间 YYYY-MM-DD */
export const PlaylistWeightScopeSchema = z.enum(['global', 'daily']).openapi('PlaylistWeightScope')

export const AdminPlaylistWeightSchema = z
  .object({
    scope: PlaylistWeightScopeSchema,
    date: z.string().nullable(),
    articleId: z.string(),
    boost: z.number(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi('AdminPlaylistWeight')

export const AdminPlaylistWeightListQuerySchema = z.object({
  scope: PlaylistWeightScopeSchema.optional(),
  date: z.string().optional(),
  articleId: z.string().optional(),
})

export const AdminPlaylistWeightListResponseSchema = okEnvelope(
  z.object({ items: z.array(AdminPlaylistWeightSchema) }).openapi('AdminPlaylistWeightListResponse'),
)

export const AdminPlaylistWeightWriteBodySchema = z
  .object({
    scope: PlaylistWeightScopeSchema,
    date: z.string().nullable().optional(),
    articleId: z.string().min(1).max(64),
    boost: z.number().positive(),
  })
  .openapi('AdminPlaylistWeightWriteBody')

export const AdminPlaylistWeightWriteResponseSchema = okEnvelope(AdminPlaylistWeightSchema)

export const AdminPlaylistWeightDeleteQuerySchema = z.object({
  scope: PlaylistWeightScopeSchema,
  date: z.string().nullable().optional(),
  articleId: z.string().min(1).max(64),
})

export const AdminPlaylistWeightDeleteResponseSchema = okEnvelope(
  z
    .object({
      scope: PlaylistWeightScopeSchema,
      date: z.string().nullable(),
      articleId: z.string(),
      deleted: z.boolean(),
    })
    .openapi('AdminPlaylistWeightDeleteResponse'),
)

export const AdminArticleDetailResponseSchema = okEnvelope(AdminArticleRowSchema)

export const AdminArticleWriteResponseSchema = okEnvelope(
  z.object({ id: z.string(), created: z.boolean() }).openapi('AdminArticleWriteResponse'),
)

/** 引用了这一句的用户数据条数（删除前先看它） */
export const ArticleRefsSchema = z
  .object({
    submissions: z.number().int(),
    participations: z.number().int(),
    favorites: z.number().int(),
  })
  .openapi('ArticleRefs')

export const AdminArticleDeleteResponseSchema = okEnvelope(
  z.object({ id: z.string(), refs: ArticleRefsSchema }).openapi('AdminArticleDeleteResponse'),
)

/**
 * ⚠️ 409 的形状与全站信封**不完全一样**：它在 `data` 里带 `refs`
 *    （`{ ok:false, error, data }`）—— 界面要拿引用数说清"删不得"。
 */
export const AdminArticleDeleteConflictSchema = z
  .object({ ok: z.literal(false), error: z.string(), data: z.object({ refs: ArticleRefsSchema }) })
  .openapi('AdminArticleDeleteConflict')

export const AdminAudioUploadResponseSchema = okEnvelope(
  z
    .object({ id: z.string(), audioKey: z.string(), bytes: z.number().int() })
    .openapi('AdminAudioUploadResponse'),
)

/** ⭐ 上传封面的结果（返回已解析的地址，管理台可直接预览） */
export const AdminCoverUploadResponseSchema = okEnvelope(
  z
    .object({ id: z.string(), cover: ArticleCoverSchema })
    .openapi('AdminCoverUploadResponse'),
)

/** ⭐ 重算响度包络的结果（回填脚本据 `frames > 0` 判断真的写进去了） */
export const AdminEnvelopeResponseSchema = okEnvelope(
  z
    .object({
      id: z.string(),
      accent: z.enum(['us', 'uk']),
      frameMs: z.number(),
      frames: z.number().int(),
    })
    .openapi('AdminEnvelopeResponse'),
)


/* ---------- 身份 / 收藏 / 成长榜 / 商店 / 公开分享页 ---------- */

/**
 * 登录换到的凭据（`POST /api/auth/login`）—— 云端容器通道下不用它（网关注入身份）。
 *
 * ⚠️⚠️ `user` **可为 null**：登录**不等于**注册（2026-09 定）。
 *    还没加入句拼的人也能拿到 token（里面带的是凭据），但他没有账号可回 ——
 *    端侧拿 `user === null` 就该去画「加入」，而不是当成登录失败。
 */
export const TokenResponseSchema = okEnvelope(
  z
    .object({
      token: z.string(),
      user: z.object({ id: z.number().int(), nickname: z.string().nullable() }).nullable(),
    })
    .openapi('TokenResponse'),
)

/** 收藏开关的结果（PUT / DELETE /api/user/favorites/:articleId） */
export const FavoriteToggleResponseSchema = okEnvelope(
  z.object({ articleId: z.string(), favorited: z.boolean() }).openapi('FavoriteToggleResponse'),
)

/**
 * ⭐ **"这一句我收藏了吗"**（`GET /api/user/favorited`）—— 独立的一次查询。
 * ⚠️ 只有 `favorited` 一个字段：它只回答这一个问题（见 routes/favorites.ts 的说明）。
 */
export const FavoritedResponseSchema = okEnvelope(
  z.object({ favorited: z.boolean() }).openapi('FavoritedResponse'),
)

/** ⭐ 某一句的收藏总量（`GET /api/stats/favorite-count` 的一项） */
export const ArticleFavoriteCountSchema = z
  .object({
    articleId: z.string(),
    favoriteCount: z.number().int(),
  })
  .openapi('ArticleFavoriteCount')

/**
 * ⭐ **"这些句子各被多少人收藏"**（`GET /api/stats/favorite-count?ids=`，**公开**）。
 * ⚠️ 与参与统计（`ArticleStatsResponse`）同形：按请求的 ids **零值补齐**。
 */
export const ArticleFavoriteCountsResponseSchema = okEnvelope(
  z.object({ items: z.array(ArticleFavoriteCountSchema) }).openapi('ArticleFavoriteCountsResponse'),
)

/** ⭐ 某一句的播放行为（`GET /api/stats/play` 的一项） */
export const ArticlePlayStatsSchema = z
  .object({
    articleId: z.string(),
    playCount: z.number().int(),
    completeCount: z.number().int(),
    /** 完播率 0–1；没人播过 = null（"没播过" ≠ "0%"） */
    rate: z.number().nullable(),
  })
  .openapi('ArticlePlayStats')

export const ArticlePlayStatsResponseSchema = okEnvelope(
  z.object({ items: z.array(ArticlePlayStatsSchema) }).openapi('ArticlePlayStatsResponse'),
)

/** 收藏列表里的一条（带句子正文与我的战绩） */
export const FavoriteItemSchema = z
  .object({
    articleId: z.string(),
    text: z.string(),
    translation: z.string(),
    difficulty: ArticleLevelSchema.nullable(),
    tags: z.array(z.string()),
    theme: ArticleThemeSchema.nullable(),
    favoritedAt: z.string(),
    bestScore: z.number().nullable(),
    attempts: z.number().int(),
  })
  .openapi('FavoriteItem')

export const FavoriteListResponseSchema = okEnvelope(
  z.object({ items: z.array(FavoriteItemSchema) }).openapi('FavoritesResponse'),
)

/**
 * ⭐ **用户目录**（`GET /api/users`）里的一行。
 * ⚠️ 这条接口是**公开**的且**含 energy**（用户 2026-09 明确要求）——
 *    它不改变 `/api/profile/:id` 那条「能量只给本人」的边界，别当先例。
 */
export const UserSummarySchema = z
  .object({
    id: z.number().int(),
    nickname: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    energy: z.number().int(),
    createdAt: z.string(),
    /** 参与次数 = 参与场次（一句 = 一场，只数已确认的）—— 同 /api/profile 的 conqueredCount */
    conqueredCount: z.number().int(),
    /** 挑战回合（已确认的出分提交次数） */
    challengedRounds: z.number().int(),
    /** 连战天数 */
    streakDays: z.number().int(),
    /** 饼干：累计获得 + 可用 */
    cookies: CookieViewSchema,
  })
  .openapi('UserSummary')

export const UserListResponseSchema = okEnvelope(
  z.object({ items: z.array(UserSummarySchema) }).openapi('UserListResponse'),
)

/** 商店商品一项 */
export const ClaimCookiesResponseSchema = okEnvelope(
  z
    .object({
      claimed: z.number().int().openapi({ description: '这一次实际到账的饼干；0 = 没攻克或已领过' }),
      /** ⭐ 这一把的分有没有被采纳（≥ 前高）—— 采纳才换档案上的分数/明细/录音 */
      adopted: z.boolean().openapi({ description: '分 ≥ 前高即为采纳；false = 只累计次数与薄弱词' }),
      cookies: CookieViewSchema,
      /** ⭐ 这一把确认得到的积分 + 当前积分总数（prd §7.6a） */
      points: PointsAwardViewSchema,
      streak: StreakViewSchema,
      /** ⭐ 确认后的当前名次（getRank 口径，1-based）；0 = 没有可信的参与记录 */
      rank: z.number().int().min(0).openapi({ description: '确认后的名次；0 = 名次取不到' }),
      /** ⭐ 同句参与人数；0 = 取不到（端侧不得写成 0 展示） */
      participantCount: z
        .number()
        .int()
        .min(0)
        .openapi({ description: '同句参与人数；0 = 取不到' }),
    })
    .openapi('ClaimCookiesResponse'),
)

/** ⭐ 饼干流水的一条（与 EnergyLedgerItem 同形） */
export const CookieLedgerItemSchema = z
  .object({
    id: z.number().int(),
    delta: z.number().int().openapi({ description: '正数入账（攻克）、负数出账（换能量）' }),
    reason: z.string().openapi({ description: 'conquer | exchange | admin' }),
    refType: z.string(),
    refId: z.string(),
    createdAt: z.string().openapi({ description: '入账时刻' }),
    achievedAt: z
      .string()
      .optional()
      .openapi({ description: '⭐ 成就发生的时刻（只有 conquer 有）—— 补跑结算时会与 createdAt 差很远' }),
    score: z.number().optional().openapi({ description: '⭐ 那一次的得分（只有 conquer 有）' }),
    difficulty: ArticleLevelSchema.optional().openapi({ description: '⭐ 这一句的难度（只有 conquer 有）' }),
    isNew: z.boolean().optional().openapi({ description: '⭐ 新句 / 重读（只有 conquer 有）' }),
  })
  .openapi('CookieLedgerItem')

/** ⭐ 饼干页：两个位置 + 流水（分页） */
export const CookiesResponseSchema = okEnvelope(
  z
    .object({
      cookies: CookieViewSchema,
      items: z.array(CookieLedgerItemSchema),
      nextBefore: z.number().int().nullable().openapi({ description: '下一页游标；null = 到底了' }),
    })
    .openapi('CookiesResponse'),
)

/** ⭐ 积分流水的一条（prd §7.6a；只增不减，delta 恒为正） */
export const PointLedgerItemSchema = z
  .object({
    id: z.number().int(),
    delta: z.number().int().openapi({ description: '恒为正数（积分只增不减）' }),
    reason: z.string().openapi({ description: 'read_confirm | vocab_review' }),
    refType: z.string(),
    refId: z.string(),
    createdAt: z.string().openapi({ description: '入账时刻' }),
    achievedAt: z
      .string()
      .optional()
      .openapi({ description: '⭐ 成就发生的时刻（朗读确认有）—— 补跑结算时会与 createdAt 差很远' }),
    difficulty: ArticleLevelSchema.optional().openapi({ description: '⭐ 这一句的难度（只有朗读积分有）' }),
  })
  .openapi('PointLedgerItem')

/** ⭐ 积分页：当前总数 + 流水（分页） */
export const PointsResponseSchema = okEnvelope(
  z
    .object({
      points: z.number().int().min(0).openapi({ description: '当前积分总数（只增不减）' }),
      items: z.array(PointLedgerItemSchema),
      nextBefore: z.number().int().nullable().openapi({ description: '下一页游标；null = 到底了' }),
    })
    .openapi('PointsResponse'),
)

/* ---------- 单词统计（prd §7.15） ---------- */

export const WordStatItemSchema = z
  .object({
    word: z
      .string()
      .openapi({ description: '缩写展开后的语法词（小写、保留词内撇号/连字符与屈折形；it’s 分成 it 与 is）' }),
    count: z.number().int().min(0).openapi({ description: '累计读过的次数' }),
    averageScore: z.number().openapi({ description: '平均得分（0–100，保留一位小数）' }),
  })
  .openapi('WordStatItem')

export const WordStatsResponseSchema = okEnvelope(
  z
    .object({
      totalWords: z.number().int().min(0).openapi({ description: '读过的不同语法词数' }),
      totalReads: z.number().int().min(0).openapi({ description: '所有语法词累计次数之和（缩写按展开词计）' }),
      items: z.array(WordStatItemSchema).openapi({ description: '按平均分从低到高' }),
    })
    .openapi('WordStatsResponse'),
)

export const ShopGoodsItemSchema = z
  .object({
    code: z.string(),
    /**
     * ⭐ energy = 一次性点数包（已下线）；infinite_energy = 无限能量包（amount = 天数）；
     * cookies = 饼干充值（amount = 饼干数）
     */
    kind: z.enum(['energy', 'infinite_energy', 'cookies', 'unfreeze']),
    amount: z.number().int(),
    priceFen: z.number().int(),
    title: z.string(),
    subtitle: z.string(),
    badge: z.string().nullable(),
    sellable: z.boolean(),
  })
  .openapi('ShopGoodsItem')

export const ShopGoodsResponseSchema = okEnvelope(
  z
    .object({ items: z.array(ShopGoodsItemSchema), payEnv: z.number().int() })
    .openapi('ShopGoodsResponse'),
)

/** 虚拟支付的签名数据（端侧把它交给 wx.requestVirtualPayment） */
export const VirtualPayDataSchema = z
  .object({
    mode: z.enum(['short_series_goods', 'short_series_coin']),
    signData: z.string(),
    paySig: z.string(),
    signature: z.string(),
  })
  .openapi('VirtualPayData')

export const ShopOrderResponseSchema = okEnvelope(
  z
    .object({
      outTradeNo: z.string(),
      amountFen: z.number().int(),
      /** ⭐ 与商品列表同一口径：无限能量包的 points 是**天数**，饼干的 points 是**饼干数** */
      kind: z.enum(['energy', 'infinite_energy', 'cookies', 'unfreeze']),
      points: z.number().int(),
      mockPaid: z.boolean(),
      payData: VirtualPayDataSchema,
    })
    .openapi('ShopOrderResponse'),
)

/** 订单中心的一条订单（`GET /api/user/orders`） */
export const UserOrderItemSchema = z
  .object({
    outTradeNo: z.string(),
    goodsCode: z.string(),
    kind: z.enum(['energy', 'infinite_energy', 'cookies', 'unfreeze']),
    goodsAmount: z.number().int(),
    amountFen: z.number().int(),
    status: z.enum(['pending', 'paid', 'refunded', 'failed', 'closed']),
    createdAt: z.string(),
    paidAt: z.string().nullable(),
    deliveredAt: z.string().nullable(),
  })
  .openapi('UserOrderItem')

export const UserOrdersResponseSchema = okEnvelope(
  z
    .object({
      items: z.array(UserOrderItemSchema),
      nextBefore: z.number().int().nullable(),
    })
    .openapi('UserOrdersResponse'),
)

/** ⭐ 单取一段录音的可播地址（`GET /api/challenge/:sid/audio`）—— audio 为 null = 音频不在了 */
export const SubmissionAudioResponseSchema = okEnvelope(
  z.object({ audio: SubmissionAudioRefSchema.nullable() }).openapi('SubmissionAudioResponse'),
)

/** 一个 CEFR 等级的金句参与统计（prd §7.10） */
export const ProfileLevelStatSchema = z
  .object({
    level: ArticleLevelSchema,
    count: z.number().int().min(0),
    minScore: z.number().nullable(),
    maxScore: z.number().nullable(),
  })
  .openapi('ProfileLevelStat')

/** 个人主页「近 7 日表现」：7 个北京时间日；viewer 未登录 / 看自己时为 null */
export const ProfileWeeklySchema = z
  .object({
    days: z.array(z.string()),
    owner: z.array(z.number()),
    viewer: z.array(z.number()).nullable(),
  })
  .openapi('ProfileWeekly')

/** 单人主页（`GET /api/profile/:id`）—— 公开，按 viewer 只多给 isFollowing / isSelf / weekly.viewer */
export const PublicProfileResponseSchema = okEnvelope(
  z
    .object({
      id: z.number().int(),
      nickname: z.string().nullable(),
      avatarUrl: z.string().nullable(),
      /** ⭐ 个人简介（users.bio；null = 没填；主页尾部只在有内容时展示） */
      bio: z.string().nullable(),
      streakDays: z.number().int(),
      conqueredCount: z.number().int(),
      /** ⭐ 积分：只增不减的参与累积（prd §7.6a；不可花） */
      points: z.number().int().min(0),
      /** ⭐ 饼干：累计获得 / 可用余额（与用户面板统计卡同一份口径） */
      cookies: CookieViewSchema,
      followingCount: z.number().int().min(0),
      followerCount: z.number().int().min(0),
      isFollowing: z.boolean(),
      isSelf: z.boolean(),
      weekly: ProfileWeeklySchema,
      levelStats: z.array(ProfileLevelStatSchema),
    })
    .openapi('PublicProfileResponse'),
)

/** `PUT / DELETE /api/user/follows/{userId}` 的响应（幂等；计数为写完后的权威值） */
export const FollowStateResponseSchema = okEnvelope(
  z
    .object({
      userId: z.number().int(),
      following: z.boolean(),
      followerCount: z.number().int().min(0),
    })
    .openapi('FollowStateResponse'),
)

/* ---------- ⭐ 站内通知（prd §7.13） ---------- */

/** 做出动作的人（头像仍是云 fileID，端侧换址） */
export const NotificationActorSchema = z
  .object({
    id: z.number().int(),
    nickname: z.string().nullable(),
    avatarUrl: z.string().nullable(),
  })
  .openapi('NotificationActor')

/** 点击去向：端侧只按 type 拼路由（profile = 发出者主页；article / leaderboard 用 articleId） */
export const NotificationLinkSchema = z
  .object({
    type: z.enum(NOTIFICATION_TARGET_TYPES),
    articleId: z.string().nullable(),
  })
  .openapi('NotificationLink')

/** 通知中心的一条：所有 kind（like / follow / read / overtake / energy）共用这一种形状 */
export const NotificationItemSchema = z
  .object({
    id: z.number().int(),
    /** 枚举由 shared 的 NOTIFICATION_TYPES 目录推导 —— 加类型不用改这里 */
    kind: z.enum(NOTIFICATION_KINDS),
    /** 主文案后缀 + 点击去向（服务端按目录解析，端侧不按 kind 分支） */
    actionText: z.string(),
    link: NotificationLinkSchema,
    /** 系统通知（如能量补发到账）没有发出者：actor 为 null，端侧不显示头像 / 昵称 */
    system: z.boolean(),
    actor: NotificationActorSchema.nullable(),
    articleId: z.string().nullable(),
    articleText: z.string().nullable(),
    participationId: z.string().nullable(),
    createdAt: z.string(),
    read: z.boolean(),
  })
  .openapi('NotificationItem')

/** `GET /api/user/notifications` —— 倒序列表 + 未读数 + 游标 */
export const NotificationListResponseSchema = okEnvelope(
  z
    .object({
      items: z.array(NotificationItemSchema),
      nextCursor: z.number().int().nullable(),
      unreadCount: z.number().int().min(0),
    })
    .openapi('NotificationListResponse'),
)

/** `GET /api/user/notifications/unread-count` */
export const NotificationUnreadResponseSchema = okEnvelope(
  z.object({ unreadCount: z.number().int().min(0) }).openapi('NotificationUnreadResponse'),
)

/** `POST /api/user/notifications/read` —— 标记之后的权威未读数 */
export const NotificationReadResponseSchema = okEnvelope(
  z.object({ unreadCount: z.number().int().min(0) }).openapi('NotificationReadResponse'),
)

/* ---------- ⭐ 词典与生词本（prd §7.12） ---------- */

export const DictPhoneticSchema = z
  .object({ us: z.string(), uk: z.string() })
  .openapi('DictPhonetic')

export const DictVariantSchema = z
  .object({ name: z.string(), value: z.string() })
  .openapi('DictVariant')

export const DictExampleSchema = z
  .object({ en: z.string(), zh: z.string() })
  .openapi('DictExample')

export const DictAudioRefsSchema = z
  .object({
    us: AudioRefSchema.nullable(),
    uk: AudioRefSchema.nullable(),
  })
  .openapi('DictAudioRefs')

export const DictEntrySchema = z
  .object({
    word: z.string(),
    headword: z.string(),
    phonetic: DictPhoneticSchema,
    senses: z.array(z.string()),
    variants: z.array(DictVariantSchema),
    examples: z.array(DictExampleSchema),
    mnemonics: z.array(z.string()),
    aiDefinition: z.string(),
    audio: DictAudioRefsSchema,
    fetchedAt: z.number().int(),
  })
  .openapi('DictEntry')

/** 查词结果：`entry: null` = 词典里没有（不是失败） */
export const DictLookupResponseSchema = okEnvelope(
  z.object({ entry: DictEntrySchema.nullable() }).openapi('DictLookupResponse'),
)

export const VocabItemSchema = z
  .object({
    word: z.string(),
    headword: z.string(),
    phonetic: DictPhoneticSchema,
    meaning: z.string(),
    mastered: z.boolean(),
    dueAt: z.number().int(),
    intervalDays: z.number().int(),
    repetitions: z.number().int(),
    lapses: z.number().int(),
    createdAt: z.number().int(),
  })
  .openapi('VocabItem')

export const VocabListResponseSchema = okEnvelope(
  z
    .object({
      items: z.array(VocabItemSchema),
      total: z.number().int(),
      dueCount: z.number().int(),
      masteredCount: z.number().int(),
    })
    .openapi('VocabListResponse'),
)

export const VocabSummaryResponseSchema = okEnvelope(
  z
    .object({
      total: z.number().int(),
      dueCount: z.number().int(),
      masteredCount: z.number().int(),
    })
    .openapi('VocabSummaryResponse'),
)

export const VocabStatusResponseSchema = okEnvelope(
  z
    .object({ word: z.string(), added: z.boolean(), mastered: z.boolean() })
    .openapi('VocabStatusResponse'),
)

export const VocabToggleResponseSchema = okEnvelope(
  z.object({ word: z.string(), added: z.boolean() }).openapi('VocabToggleResponse'),
)

export const VocabRemoveResponseSchema = okEnvelope(
  z.object({ word: z.string(), removed: z.boolean() }).openapi('VocabRemoveResponse'),
)

export const VocabMasterResponseSchema = okEnvelope(
  z.object({ word: z.string(), mastered: z.boolean() }).openapi('VocabMasterResponse'),
)

export const VocabReviewCardSchema = z
  .object({
    word: z.string(),
    headword: z.string(),
    phonetic: DictPhoneticSchema,
    senses: z.array(z.string()),
    variants: z.array(DictVariantSchema),
    examples: z.array(DictExampleSchema),
    mnemonics: z.array(z.string()),
    audio: DictAudioRefsSchema,
    options: z.array(z.string()),
  })
  .openapi('VocabReviewCard')

export const VocabReviewSessionResponseSchema = okEnvelope(
  z
    .object({
      /** ⭐ 服务端签发的场次 id；提交答案与整场结算都必须带它 */
      sessionId: z.string(),
      cards: z.array(VocabReviewCardSchema),
    })
    .openapi('VocabReviewSessionResponse'),
)

export const VocabReviewResultSchema = okEnvelope(
  z
    .object({
      word: z.string(),
      correct: z.boolean(),
      nextDueAt: z.number().int(),
      intervalDays: z.number().int(),
      ease: z.number(),
      repetitions: z.number().int(),
      lapses: z.number().int(),
      dueRemaining: z.number().int(),
    })
    .openapi('VocabReviewResult'),
)

/** ⭐ 一场复习结束后的结算（积分在这里一次性下发；复习不再发饼干，prd §7.6a / §7.12） */
export const VocabSessionSettleResponseSchema = okEnvelope(
  z
    .object({
      pointsEarned: z.number().int(),
      pointsTotal: z.number().int().min(0),
      correctWords: z.number().int(),
      totalWords: z.number().int(),
      pointsPerCorrectWord: z.number().int(),
    })
    .openapi('VocabSessionSettleResult'),
)

/* ---------- ⭐ 与共享 TS 类型的双向比对（漂移在这里报错） ---------- */

/**
 * 结构等价判定：两边互相可赋值才算相等。
 * ⚠️ 它**只在类型层**起作用（`tsc --noEmit` 时检查），运行期零开销。
 */
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

/** 每一对都得是 `true`；写成 `false` 时 TS 会在这里报错 */
type _CardParity = Equal<z.infer<typeof ArticleCardSchema>, ArticleCard>
type _TagCountParity = Equal<z.infer<typeof TagCountSchema>, TagCount>
type _TagsResponseParity = Equal<z.infer<typeof TagsResponseSchema>['data'], TagsResponse>
type _ArticleListParity = Equal<
  z.infer<typeof ArticleListResponseSchema>['data'],
  ArticleListResponse
>
type _ParticipationOneParity = Equal<
  z.infer<typeof ParticipationRecordResponseSchema>['data'],
  ParticipationRecord | null
>
type _SubmitParity = Equal<z.infer<typeof SubmitResponseSchema>, SubmitResponse>
type _StatusParity = Equal<
  z.infer<typeof SubmissionStatusResponseSchema>['data'],
  SubmissionStatusResponse
>
type _WordsParity = Equal<z.infer<typeof WordScoreSchema>, WordScore>
type _DimsParity = Equal<z.infer<typeof ScoreDimensionsSchema>, ScoreDimensions>
type _PartsParity = Equal<z.infer<typeof ScorePartsSchema>, ScoreParts>
type _StreakParity = Equal<z.infer<typeof StreakDeltaSchema>, StreakDelta>
type _RowParity = Equal<z.infer<typeof LeaderboardRowSchema>, LeaderboardRow>
type _ParticipationParity = Equal<z.infer<typeof ParticipationRecordSchema>, ParticipationRecord>
type _ParticipationsParity = Equal<
  z.infer<typeof ParticipationRecordListSchema>['data'],
  ParticipationsResponse
>
type _WxacodeParity = Equal<z.infer<typeof WxacodeResponseSchema>['data'], WxacodeResponse>
type _LedgerParity = Equal<z.infer<typeof EnergyLedgerItemSchema>, EnergyLedgerItem>
type _EnergyParity = Equal<z.infer<typeof EnergyResponseSchema>['data'], EnergyResponse>
type _MakeupParity = Equal<z.infer<typeof MakeupResponseSchema>['data'], MakeupResponse>
type _RepairParity = Equal<z.infer<typeof RepairResponseSchema>['data'], RepairResponse>
type _ExchangeParity = Equal<z.infer<typeof ExchangeResponseSchema>['data'], ExchangeResponse>
type _CookieLedgerParity = Equal<z.infer<typeof CookieLedgerItemSchema>, CookieLedgerItem>
type _CookiesParity = Equal<z.infer<typeof CookiesResponseSchema>['data'], CookiesResponse>
type _PointLedgerParity = Equal<z.infer<typeof PointLedgerItemSchema>, PointLedgerItem>
type _PointsParity = Equal<z.infer<typeof PointsResponseSchema>['data'], PointsResponse>
type _WordStatItemParity = Equal<z.infer<typeof WordStatItemSchema>, WordStatItem>
type _WordStatsParity = Equal<z.infer<typeof WordStatsResponseSchema>['data'], WordStatsResponse>
type _ClaimParity = Equal<z.infer<typeof ClaimCookiesResponseSchema>['data'], ClaimCookiesResponse>
type _AdEnergyParity = Equal<z.infer<typeof AdEnergyResponseSchema>['data'], AdEnergyResponse>
type _AdEventReportParity = Equal<z.infer<typeof AdEventReportResponseSchema>['data'], AdEventReportResponse>
type _MakeupStateParity = Equal<z.infer<typeof MakeupStateSchema>, MakeupState>
type _PartSubmissionParity = Equal<z.infer<typeof ParticipationSubmissionItemSchema>, ParticipationSubmissionItem>
type _ArtResParity = Equal<
  z.infer<typeof ParticipationSubmissionsResponseSchema>['data'],
  ParticipationSubmissionsResponse
>
type _StreakViewParity = Equal<z.infer<typeof StreakViewSchema>, StreakView>
type _MeParity = Equal<z.infer<typeof MeResponseSchema>['data'], MeResponse>
type _GenderParity = Equal<z.infer<typeof GenderSchema>, Gender>
type _StreakDayParity = Equal<z.infer<typeof StreakRecordDaySchema>, StreakRecordDay>
type _RepairPlanParity = Equal<z.infer<typeof RepairPlanSchema>, RepairPlan>
type _StreakRecParity = Equal<
  z.infer<typeof StreakRecordResponseSchema>['data'],
  StreakRecordResponse
>
type _ProfileParity = Equal<
  z.infer<typeof ProfileUpdateResponseSchema>['data'],
  ProfileUpdateResponse
>
type _RecordingVisibilityParity = Equal<
  z.infer<typeof RecordingVisibilityResponseSchema>['data'],
  RecordingVisibilityResponse
>
type _WordItemParity = Equal<z.infer<typeof ArticleWordItemSchema>, ArticleWordItem>
type _ArticleKnowledgeParity = Equal<z.infer<typeof ArticleKnowledgeSchema>, ArticleKnowledge>
type _ArticleStudyParity = Equal<z.infer<typeof ArticleStudySchema>, ArticleStudy>
type _ArticleTipsParity = Equal<z.infer<typeof ArticleTipsSchema>, ArticleTips>
type _ArticleDetailParity = Equal<
  z.infer<typeof ArticleDetailSchema>['data'],
  ArticleDetail
>
type _ArticleStatsParity = Equal<z.infer<typeof ArticleStatsSchema>, ArticleStats>
type _ArticleStatsResParity = Equal<
  z.infer<typeof ArticleStatsResponseSchema>['data'],
  ArticleStatsResponse
>
type _FolloweeReadersItemParity = Equal<z.infer<typeof FolloweeReadersItemSchema>, FolloweeReadersItem>
type _FolloweeReadersResParity = Equal<
  z.infer<typeof FolloweeReadersResponseSchema>['data'],
  FolloweeReadersResponse
>
type _ArticleParticipationRowParity = Equal<
  z.infer<typeof ArticleParticipationRowSchema>,
  ArticleParticipationRow
>
type _ParticipationWordScoreParity = Equal<
  z.infer<typeof ParticipationWordScoreSchema>,
  ParticipationWordScore
>
type _ArticleParticipationsParity = Equal<
  z.infer<typeof ArticleParticipationsResponseSchema>['data'],
  ArticleParticipationsResponse
>
type _ParticipationLikeParity = Equal<
  z.infer<typeof ParticipationLikeResponseSchema>['data'],
  ParticipationLikeResponse
>
type _MyParticipationLikesParity = Equal<
  z.infer<typeof MyParticipationLikesResponseSchema>['data'],
  MyParticipationLikesResponse
>
type _TokenParity = Equal<z.infer<typeof TokenResponseSchema>['data'], TokenResponse>
type _UserSummaryParity = Equal<z.infer<typeof UserSummarySchema>, UserSummary>
type _UserListParity = Equal<
  z.infer<typeof UserListResponseSchema>['data'],
  UserListResponse
>
type _GoodsItemParity = Equal<z.infer<typeof ShopGoodsItemSchema>, ShopGoodsItem>
type _GoodsResParity = Equal<z.infer<typeof ShopGoodsResponseSchema>['data'], ShopGoodsResponse>
type _PayDataParity = Equal<z.infer<typeof VirtualPayDataSchema>, VirtualPayData>
type _OrderParity = Equal<z.infer<typeof ShopOrderResponseSchema>['data'], ShopOrderResponse>
type _UserOrderItemParity = Equal<z.infer<typeof UserOrderItemSchema>, UserOrderItem>
type _UserOrdersParity = Equal<z.infer<typeof UserOrdersResponseSchema>['data'], UserOrdersResponse>
type _FavItemParity = Equal<z.infer<typeof FavoriteItemSchema>, FavoriteItem>
type _FavResParity = Equal<
  z.infer<typeof FavoriteListResponseSchema>['data'],
  FavoritesResponse
>
type _IsFavParity = Equal<
  z.infer<typeof FavoritedResponseSchema>['data'],
  FavoritedResponse
>
type _FavCountItemParity = Equal<z.infer<typeof ArticleFavoriteCountSchema>, ArticleFavoriteCount>
type _FavCountsParity = Equal<
  z.infer<typeof ArticleFavoriteCountsResponseSchema>['data'],
  ArticleFavoriteCountsResponse
>
type _PlayStatsItemParity = Equal<z.infer<typeof ArticlePlayStatsSchema>, ArticlePlayStats>
type _PlayStatsParity = Equal<
  z.infer<typeof ArticlePlayStatsResponseSchema>['data'],
  ArticlePlayStatsResponse
>
type _SubAudioParity = Equal<
  z.infer<typeof SubmissionAudioResponseSchema>['data'],
  SubmissionAudioResponse
>

type _UserProfileParity = Equal<z.infer<typeof PublicProfileResponseSchema>['data'], UserProfileResponse>
type _ProfileWeeklyParity = Equal<z.infer<typeof ProfileWeeklySchema>, ProfileWeekly>
type _ProfileLevelStatParity = Equal<z.infer<typeof ProfileLevelStatSchema>, ProfileLevelStat>
type _FollowStateParity = Equal<z.infer<typeof FollowStateResponseSchema>['data'], FollowStateResponse>
type _NotificationActorParity = Equal<z.infer<typeof NotificationActorSchema>, NotificationActor>
type _NotificationLinkParity = Equal<z.infer<typeof NotificationLinkSchema>, NotificationLink>
type _NotificationItemParity = Equal<z.infer<typeof NotificationItemSchema>, NotificationItem>
type _NotificationListParity = Equal<
  z.infer<typeof NotificationListResponseSchema>['data'],
  NotificationListResponse
>
type _NotificationUnreadParity = Equal<
  z.infer<typeof NotificationUnreadResponseSchema>['data'],
  NotificationUnreadResponse
>
type _NotificationReadParity = Equal<
  z.infer<typeof NotificationReadResponseSchema>['data'],
  NotificationReadResponse
>

// ⚠️ 这两个常量是为了让上面三个类型别名**不被 TS 当成未使用而忽略**（noUnusedLocals 场景）。
//    它们没有任何运行期意义，但删掉会让上面的漂移检查静默失效。
const _parityChecks: [
  _CardParity,
  _TagCountParity,
  _TagsResponseParity,
  _ArticleListParity,
  _ParticipationOneParity,
  _SubmitParity,
  _StatusParity,
  _WordsParity,
  _DimsParity,
  _PartsParity,
  _StreakParity,
  _RowParity,
  _ParticipationParity,
  _ParticipationsParity,
  _LedgerParity,
  _EnergyParity,
  _MakeupParity,
  _RepairParity,
  _ExchangeParity,
  _CookieLedgerParity,
  _CookiesParity,
  _ClaimParity,
  _AdEnergyParity,
  _MakeupStateParity,
  _PartSubmissionParity,
  _ArtResParity,
  _StreakViewParity,
  _MeParity,
  _GenderParity,
  _StreakDayParity,
  _RepairPlanParity,
  _StreakRecParity,
  _ProfileParity,
  _RecordingVisibilityParity,
  _WordItemParity,
  _ArticleDetailParity,
  _ArticleStatsParity,
  _ArticleStatsResParity,
  _FolloweeReadersItemParity,
  _FolloweeReadersResParity,
  _ArticleParticipationRowParity,
  _ParticipationWordScoreParity,
  _ArticleParticipationsParity,
  _ParticipationLikeParity,
  _MyParticipationLikesParity,
  _TokenParity,
  _UserSummaryParity,
  _UserListParity,
  _GoodsItemParity,
  _GoodsResParity,
  _PayDataParity,
  _OrderParity,
  _FavItemParity,
  _FavResParity,
  _IsFavParity,
  _FavCountItemParity,
  _FavCountsParity,
  _SubAudioParity,
  _UserProfileParity,
  _ProfileWeeklyParity,
  _ProfileLevelStatParity,
  _FollowStateParity,
  _NotificationActorParity,
  _NotificationLinkParity,
  _NotificationItemParity,
  _NotificationListParity,
  _NotificationUnreadParity,
  _NotificationReadParity,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true]
void _parityChecks

/**
 * ⭐ **播放列表**（`GET /api/playlist`）—— 个性化队列的一段。
 * `nextCursor` 为 null = 这个分类/池子已经到底（分类模式下的"读完了"）。
 */
export const PlaylistResponseSchema = okEnvelope(
  z.object({
    items: z.array(ArticleCardSchema),
    seed: z.string(),
    cursor: z.string(),
    nextCursor: z.string().nullable(),
    total: z.number(),
  }),
)

/** ⭐ 上报行为的响应（只回写入条数，不回内容） */
export const EventReportResponseSchema = okEnvelope(z.object({ recorded: z.number() }))

/** ⭐ 上报刷到/读完的响应（只回写入条数，不回内容） */
export const ViewReportResponseSchema = okEnvelope(z.object({ recorded: z.number() }))

/* ---------- ⭐ 词典 / 生词本的契约比对 ---------- */

type _DictPhoneticParity = Equal<z.infer<typeof DictPhoneticSchema>, DictPhonetic>
type _DictVariantParity = Equal<z.infer<typeof DictVariantSchema>, DictVariant>
type _DictExampleParity = Equal<z.infer<typeof DictExampleSchema>, DictExample>
type _DictAudioRefsParity = Equal<z.infer<typeof DictAudioRefsSchema>, DictAudioRefs>
type _DictEntryParity = Equal<z.infer<typeof DictEntrySchema>, DictEntryView>
type _DictLookupParity = Equal<
  z.infer<typeof DictLookupResponseSchema>['data'],
  DictLookupResponse
>
type _VocabItemParity = Equal<z.infer<typeof VocabItemSchema>, VocabItem>
type _VocabListParity = Equal<z.infer<typeof VocabListResponseSchema>['data'], VocabListResponse>
type _VocabSummaryParity = Equal<
  z.infer<typeof VocabSummaryResponseSchema>['data'],
  VocabSummaryResponse
>
type _VocabStatusParity = Equal<
  z.infer<typeof VocabStatusResponseSchema>['data'],
  VocabStatusResponse
>
type _VocabToggleParity = Equal<
  z.infer<typeof VocabToggleResponseSchema>['data'],
  VocabToggleResponse
>
type _VocabRemoveParity = Equal<
  z.infer<typeof VocabRemoveResponseSchema>['data'],
  VocabRemoveResponse
>
type _VocabMasterParity = Equal<
  z.infer<typeof VocabMasterResponseSchema>['data'],
  VocabMasterResponse
>
type _VocabCardParity = Equal<z.infer<typeof VocabReviewCardSchema>, VocabReviewCard>
type _VocabSessionParity = Equal<
  z.infer<typeof VocabReviewSessionResponseSchema>['data'],
  VocabReviewSessionResponse
>
type _VocabReviewResultParity = Equal<
  z.infer<typeof VocabReviewResultSchema>['data'],
  VocabReviewResult
>
type _VocabSessionSettleParity = Equal<
  z.infer<typeof VocabSessionSettleResponseSchema>['data'],
  VocabSessionSettleResult
>
