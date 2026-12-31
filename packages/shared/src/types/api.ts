import type { GoodsKind } from '../constants'
import type { ScoreParts } from '../scoring'
import type { ArticleLevel, ArticleTheme, ArticleTips, ArticleWordItem, AudioRef } from './content'
import type { LangTag } from '../lang'
import type { NotificationKind, NotificationTargetType } from '../notifications'
import type { RepairPlan } from '../repair'
import type { AdErrorStage } from '../ad-energy'

/**
 * 引擎输出的词级结果。
 * ⚠️ 与内容的 ArticleWord 是两回事：
 *   WordScore = **运行时的评分结果**（这次这个词读得怎么样）
 *   ArticleWord = **内容侧的词级数据**（音标 / 释义 / 示范音频）
 * 客户端按 position 把两者拼起来渲染。
 */
export interface WordScore {
  word: string
  /** 讯飞 word.total_score（v9 词均直接使用；不由我们按音节/音素重算） */
  score: number
  /** IPA（有道返回；讯飞没有） */
  ipa?: string
  dp: 'normal' | 'omission' | 'insertion' | 'repetition' | 'mispronunciation'
  startMs: number
  endMs: number
  /**
   * ⭐ **读不准的音素**（讯飞 `phone.gwpp < -4` 的那些）。
   * ⚠️ 只有引擎真的检出错音时才有这个字段；没有 = 没检出，**不是**"全对"。
   * 结果页的「错在哪」就靠它：/θ/、/s/ 这类具体音素。
   */
  badPhones?: string[]
  /**
   * ⭐ **音节全量明细**（讯飞 `syll[]`）—— 结果页「这个词为什么低分」靠它：
   *    分数挂在音节上，不是挂在音素上。
   * ⚠️ 没有这个字段 = 引擎没返回音节（老数据 / mock），**不是**"音节都对"。
   */
  sylls?: WordSyllableDetail[]
  /**
   * ⭐ **音素全量明细**（含读对的）—— 结果页画「✓ 对 / ✗ 错」要的是全量，
   *    而 `badPhones` 只是筛出来的错音。
   */
  phones?: WordPhoneDetail[]
}

/** 一个音节（讯飞 syll 节点，原样） */
export interface WordSyllableDetail {
  /** 音节串，如 `"dh ax"` */
  text: string
  /** 0–100 */
  score: number
  /** 重读检错（实测恒为 3，不携带对错信息，只留档） */
  accent: number
  /** 0 正确 / 1 读错 / 2048 需重读未重读 / 2049 音节+重音皆错（仅诊断；不参与 v9 词分） */
  err: number
  /** 本音节的音素明细（带 gwpp / dp；仅诊断 / 预留）。缺省 = 引擎未给本音节音素 */
  phones?: WordPhoneDetail[]
}

/** 一个音素（讯飞 phone 节点，原样） */
export interface WordPhoneDetail {
  /** 音素符号（讯飞内部音标；有道是 IPA） */
  text: string
  /** 讯飞音素发音质量：实测约 -10.4~0，越负越差；<-4 仅作“明显偏弱”诊断线，不进总分；有道没有 */
  gwpp?: number
  /** 0 正常 / 16 漏读 / 32 增读 / 64 回读 / 128 替换 */
  dp: number
  /** 有道：音素准确度 0–100 */
  score?: number
  /** 有道：这个音素对不对 */
  judge?: boolean
  /** 有道：读错时提示读成了什么 */
  calibration?: string
  /** 有道：重音强度 0–1 */
  prominence?: number
  /** 有道：参考是否该重读 */
  stressRef?: boolean
  /** 有道：实际有没有重读 */
  stressDetect?: boolean
  /** 有道：音素起止（毫秒） */
  startMs?: number
  endMs?: number
}

/**
 * ⭐ 讯飞 ISE 的四个**句级原始维度**（需要 extra_ability: multi_dimension 才会返回）。
 *
 * ⚠️ 下面先记引擎原始 total 的推导；**这不是我们产品的总分口径**。
 *    产品 v9 用 基础分 = 0.55×standard + 0.40×fluency + 0.05×accuracy，
 *    最终分 = min(0.80×基础分 + 0.20×词均, 基础分×(完整度/100))（词均 = 讯飞 word.total_score 平均；integrity 只作总分上限，不拦分），
 *    见 `packages/shared/src/scoring.ts`。
 *
 * ⚠️ 掌握它们的真实关系，否则界面上很容易把话说过头：
 *
 *     total = (0.6×accuracy + 0.3×fluency + 0.1×standard) × integrity
 *
 *   ⚠️⚠️ 权重是 **0.6 / 0.3 / 0.1**，不是文档里那个 0.5 / 0.3 / 0.2 ——
 *      这是拿真实返回**算出来的**，不是抄来的：
 *        真实录音：acc 88.81818 / flu 74.44706 / std 54.59834 / integrity 91.66666
 *                  → 0.6/0.3/0.1 得 74.327783，实际 74.327800（Δ = 0.000017）
 *                  → 0.5/0.3/0.2 得 71.190964（差 3.1 分，明显不对）
 *        分句节点同样只对得上 0.6/0.3/0.1。
 *      原因：**我们这一路返回的节点名是 <read_chapter>，走的是篇章权重**，
 *      即使请求里 category 传的是 read_sentence（见 engines/xfyun.ts 的实测记录）。
 *
 *   完整度（integrity）是**乘性因子** —— 读得再准，漏读会把总分按比例整体拉低。
 *   所以「总分低」有两种完全不同的解释：发音不准（准确度低），或者没读完（完整度低）。
 *   界面上必须把这两件事分开说，否则用户不知道该练什么。
 *
 * 字段来源：rec_paper 下的 <read_chapter> 节点（**即使题型是 read_sentence**，节点名也叫 read_chapter）。
 * 实测结构见 apps/server/scripts/dump-ise-xml.ts。
 */
export interface ScoreDimensions {
  /** 准确度（引擎原始句级；基础分中占 5%） */
  accuracy: number
  /** 流利度（引擎原始句级；基础分中占 40%） */
  fluency: number
  /** 标准度（引擎原始句级；发音是否地道，含口音/连读/重读/节奏/情感；基础分中占 55%） */
  standard: number
  /** 完整度（v9：不再拦分；用于总分上限 `基础分×完整度/100`） */
  integrity: number
}

/** 统一响应包装 */
export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string }

/* ---------- 提交检测（核心） ---------- */

export interface SubmitRequest {
  articleId: string
  /** 音频在对象存储里的 key：audio/{articleId}/{userId}/{ts}.pcm */
  audioKey: string
  /**
   * 可选：该音频的**带签名下载地址**（小程序 wx.cloud.getTempFileURL 拿到的）。
   *
   * ⚠️ 为什么需要它：服务端自己读对象存储要靠「开放接口服务」取临时密钥，
   *    而该服务在本项目 dev 环境实测**始终没有旁加载到实例**
   *    （容器内 api.weixin.qq.com 解析到公网 IP、响应头无 x-openapi-seqid）。
   *    给了这个地址，服务端就不必依赖那个服务。
   *
   * ⚠️ 服务端会严格校验它：host 必须是我们自己的桶，且路径解出来必须**等于 audioKey**。
   *    详见 services/audio-key.ts 的 assertAudioUrlMatchesKey。
   */
  audioUrl?: string
  /**
   * ⭐ 是否**公开这次录音** —— 决定「卡片之外的入口」能不能听到这段声音。默认 false。
   *
   * ⚠️ 它不是「能不能上榜」：无论公开与否，成绩都进榜、音频都存在对象存储里。
   *    区别只是**别人能不能听到**。
   * ⚠️ 它也不是「分享卡片能不能听」：从挑战详情的分享卡片（群聊 / 个人聊天 /
   *    通知）进来的任何人都能听，不受这一位影响（链接即凭据）。
   *    语音是生物特征 —— 默认必须是不公开，公开由用户自己打开开关。
   */
}

/**
 * ⭐ 提交的**受理**结果 —— 不是打分结果。
 *
 * ⚠️⚠️ 为什么提交与打分要在协议上分开：
 *    一次讯飞评测要 10–20 秒，而云托管 callContainer 单次超时上限只有 15 秒。
 *    一个请求**装不下**一次打分 —— 所以后端受理后立刻返回 submissionId，
 *    客户端轮询 SubmissionStatusResponse，直到 status 变成 scored / failed。
 *
 *    这样链路上**没有任何「打分最多能跑多久」的假设**：
 *    唯一的判据是服务端的心跳，句子再长也只是多轮询几次。
 */
export interface SubmissionStatusResponse {
  submissionId: string
  status: 'scoring' | 'scored' | 'failed'
  /**
   * ⭐⭐ **这一把"确认"了吗**（prd §7.2，2026-10 定）。
   *
   * ⚠️⚠️ `status === 'scored'` 只说"**出分了**"，**不说"算数了"** ——
   *    出分之后用户可以忽略那个面板（甚至关掉小程序）。
   *    参与记录 / 榜单**只认已确认的**（判据在服务端 participations.ts 的 scoredOf）。
   *
   * ⇒ 客户端靠它把两态分开：
   *    `scored`（已出分、**未确认** ⇒ 显示分数 + 点开面板）
   *    `retry` （**已确认** ⇒ 战绩已更新，显示战绩分 + 麦克风）
   */
  confirmed: boolean
  /**
   * ⚠️ 只在 status === 'scored' 时存在。
   *    POST 受理时如果这段音频**早就打过分**（幂等命中），也会直接带上它 ——
   *    客户端看到 scored 就不必再轮询了。
   */
  result?: SubmitResponse
  /** ⚠️ 只在 status === 'failed' 时存在 */
  error?: string
  /**
   * 失败性质（只在 status === 'failed' 时存在）：
   *   · `invalid` = 引擎判无效（音频里没读出有效语音）⇒ 端侧直接回句子浏览态
   *   · `infra`   = 我们这边的问题（读音频/网络/解析）⇒ 端侧退回「已录」让用户重试
   */
  failKind?: 'invalid' | 'infra'
  /**
   * ⭐ 细分错误码（只在 `failKind === 'invalid'` 时可能有）：
   *   `VOICE_NOT_DETECTED` / `AUDIO_QUALITY_LOW` / `CONTENT_MISMATCH` / `INCOMPLETE_READING` / `PRONUNCIATION_ERROR` / `READING_MISMATCH`
   * ⚠️ 端侧按它给**不同的提示**（环境太吵 / 没听清 / 没检测到朗读），
   *    不要拿 error 文案去匹配。
   */
  code?: string
  /**
   * ⭐ **这一句（article）我一共攒了多少饼干**（用户 2026-10 定）。
   *
   * ⚠️ 口径是「这一句」不是「这一局」：同一句话会在**不同的参与**里被反复挑战，
   *    而用户想问的是"这句我总共练出来多少" ⇒ 按 article 汇总。
   * ⚠️ 只算**已领取**的（账本里有行）：还没点结果那颗钮的还在
   *    `submissions.cookies_earned` 里躺着，不算"攒到" ✓
   * ⚠️ 附在轮询响应上而不是另开一个接口：朗读页本来就在轮询它，
   *    多一个请求只为了一个数字不划算。
   */
  sentenceCookies?: number
}

export interface SubmitResponse {
  /** 云端权威分 0–100 */
  score: number
  /**
   * ⭐ 这一把实际调用的评测引擎。
   * 结果页的「评测明细」要显示真实模型名；老数据可能为 null。
   */
  engine?: 'xfyun' | 'youdao' | 'mock' | null
  /**
   * ⭐ **我们自己那套打分的分项明细** —— 结果页的「评分详情」显示的就是它。
   *
   * ⚠️ 不要拿引擎那四维（accuracy/fluency/standard/integrity）当详情：
   *    总分已经不按它们等权算了，摆在一起用户对不上（「我准确度 91，为什么总分 85」）。
   *    这里给的正是总分的五个组成部分，加起来就是那个分。
   */
  parts?: ScoreParts
  /**
   * ⭐ 这次读的**参考原文**（服务端一并给出）。
   *
   * ⚠️ 为什么要它：详情/分享页要把句子逐词上色，而逐词结果的第 i 项
   *    对应的是**这一句**的第 i 个词 —— 客户端自己再去拉一次正文，
   *    等于同一份数据两条路，哪天正文改了版本就对不上了。
   */
  text?: string
  /** ⭐ 这段录音有多长（毫秒）—— 结果页显示在播放按钮旁边 */
  durationMs?: number
  /**
   * ⭐ 这次挑战属于哪一天（YYYY-MM-DD）—— 结果页的排名卡点进竞技场要用它。
   * ⚠️ 不能拿端侧日期凑：历史挑战点进去要看的是**当时那一轮**的榜单。
   */
  scheduleDate?: string
  /**
   * ⭐ 这一把**提交的时间**（ISO）—— confirm 卡片展开的「提交信息」显示它。
   * ⚠️ 可选：老数据 / 异常路径可能没有。
   */
  createdAt?: string
  rank: number
  participantCount: number
  /** 距上一名还差多少分；null 表示已是第一 */
  gapToPrev: number | null
  /** 击败人数（= participantCount - rank） */
  beatenCount: number
  /** 是否超过个人前高；是否有饼干入账看 `cookies.earned`（新句低分可能超过前高但没有饼干） */
  isPersonalBest: boolean
  /**
   * ⭐ 这次提交读的是**哪一句**（服务端认定的）。
   *
   * ⚠️⚠️ 客户端拿它当「我在这句上的战绩」的键 —— 竞技数据跟着句子走，与日期无关。
   *    必须由服务端回传：终端自己从 URL 里取的话，取错了就是
   *    「提交完参与状态不刷新」，而每一处代码单独看都是对的。
   */
  articleId: string
  /**
   * ⭐ 这段录音当前的可见性（别人能不能听到）。
   *
   * ⚠️ 提交时**不再问**用户，统一按默认值落库，结果页再给开关 ——
   *    所以这里必须回传**权威值**，不能让客户端自己猜一个：
   *    用户可能已经改过，而结果页会被反复拉到。
   */
  /** ⭐ 这一句的视觉主题 —— 结果卡用它上色；老内容为 null ⇒ 品牌色兜底 */
  theme: ArticleTheme | null
  /** 上一次成绩，用于「🎉 62 → 87」 */
  previousBest: number | null
  /**
   * ⭐ 这一把是**这句**的第几次提交（从 1 开始）—— s5 副标题「第 K 次挑战」用的就是它。
   *
   * ⚠️⚠️ **可空**（2026-09 改）：序号**只在"有结论"时才分配**（见 db/schema.ts），
   *    与「我在这句打过几次分」（参与记录的 attempts）不是同一个数 —— 后者只数 scored。
   *    端侧原来拿 store 的缓存猜、还夹了下限 2：缓存里没有这句的旧战绩时会猜成
   *    「第 2 次」，而 previousBest 又是 null（首次）—— 两个字段自相矛盾。
   * ⚠️ 「是不是首次」仍由 previousBest === null 判，不用它：首次失败过的用户
   *    第二次出分时 previousBest 还是 null，那时该显示「首次挑战」。
   */
  attempts?: number
  /**
   * ⭐ 这一把的**饼干快照** —— 结果页那一行的 +N 就是它。
   *
   * ⚠️ 为什么可选：结算（services/settle.ts）与「status 置为 scored」不在同一个事务里，
   *    轮询恰好卡在两者之间时会读到 null；老数据也可能没结算过。
   *    端侧拿不到就**整块不渲染**（不是摆一个 +0 🍪）。
   */
  cookies?: CookieAwardView
  /** 榜单中心 5 条 */
  leaderboard: LeaderboardRow[]
  /** 词级结果（可选增强；缺失时端侧兜底） */
  words?: WordScore[]
  /**
   * ⭐ **引擎的原始返回**（讯飞是整份 XML）—— 结果页尾部的「全量反馈」。
   *
   * ⚠️ 它的用途只有一个：**看清楚引擎到底给了什么**（含我们没解析的字段）。
   *    界面永远不该从它里面取分数字段来判断业务 —— 那是 `words` / `parts` 的事。
   * ⚠️ 非讯飞引擎（mock）与历史数据没有这个字段。
   */
  engineRaw?: string
  /**
   * 句级四维得分（可选增强）。
   * ⚠️ 缺失时界面必须能优雅退化 —— mock 引擎与历史数据都可能没有。
   */
  dimensions?: ScoreDimensions
  /**
   * ⭐ 这次打分带来的 streak 变化。
   * ⚠️ 只有**真正打分成功**的那一次才有 —— 幂等重放不带它，
   *    因为重放不是一次新的「今天来读了」。
   */
  streak?: StreakDelta
}

export interface LeaderboardRow {
  rank: number
  /** 这一行是谁 */
  userId: number
  /**
   * ⭐⭐ **这一行参与记录的地址** —— 从榜单点进去看详情就是 `GET /api/participation/{participationId}`。
   *    它等于 `participations.id = sha256(userId + ':' + articleId)` 前 24 位（见 db/schema.ts）。
   */
  participationId: string
  nickname: string
  /**
   * 头像 —— ⚠️ 是**云存储 fileID**（cloud://…），不是 http 地址：
   *    客户端必须用 lib/cloud-file.ts 的 resolveCloudFileUrl 换成临时地址才能进 <image src>。
   * 没设头像 / 用户行不存在时为 null（界面退回本地占位图）。
   */
  avatarUrl: string | null
  score: number
  isMe: boolean
}

/* ---------- Streak（连续天数） ---------- */

/**
 * Streak 的**展示视图** —— 服务端算好、客户端只负责显示。
 *
 * ⚠️ 客户端不重算「今天读没读」：手机时钟可以随便改，
 *    让客户端来判断只会出现「本地显示已打卡、服务端根本不记」的错位。
 *    日期一律来自服务端的 day.ts。
 */
export interface StreakView {
  /** 当前连续天数 */
  streakDays: number
  /**
   * 历史最长连续天数 —— **只增不减**。
   * ⚠️ 等级徽章已整体废除，它现在只剩展示用途（我的主页上的「历史最长」）。
   */
  streakBest: number
  /** 今天是否已经读过（读过再读不叠加） */
  readToday: boolean
  /**
   * ⭐ **补签的当前状态** —— 断档之后花饼干把当前缺口填上（prd §7.8）。
   * ⚠️ 它是解冻卡那三项的替代：同样回答"断档了我能做什么"，
   *    但答案从"手上几张卡"变成了"补得上吗、要花几点"。
   */
  makeup: MakeupState
}

/**
 * ⭐ 「连战记录」—— 一个月里哪天读了。
 *
 * ⚠️ 日历排版要的三个数（首日/天数/首日是周几）**全由服务端给**：
 *    端侧拿 'YYYY-MM-01' 去 new Date() 会按 UTC 解析，星期几有可能差一天，
 *    而那种错在界面上只表现为"整个月的格子整体错位"，很难看出来。
 */
export interface StreakRecordDay {
  date: string
  /**
   * read = 确认朗读日 / 补签补回的天
   * repaired = 整段修复补回的天
   * missed = 落在某个可修复整段遗漏里的漏读日（可点，进入整段修复）
   */
  kind: 'read' | 'repaired' | 'missed'
}

export interface StreakRecordResponse {
  /** 'YYYY-MM' */
  month: string
  firstDay: string
  daysInMonth: number
  /** 1 号是周几（0 = 周日） */
  weekdayOfFirst: number
  /** 服务端的今天 */
  today: string
  streakDays: number
  streakBest: number
  days: StreakRecordDay[]
  /**
   * ⭐ 整段修复方案（从近到远）。当前连战向前回溯，连接上一段连续朗读需要补的
   *    全部遗漏日期（累计）；没有可修复历史时为空数组。
   */
  repairPlans: RepairPlan[]
  /**
   * ⭐ **补签的当前状态** —— 与 `StreakView.makeup` 同一份口径。
   * ⚠️ 补签入口在首页录音按钮；这里保留只是与 /me 同一份口径。
   */
  makeup: MakeupState
}

/* ------------------------------------------------------------------ */
/* ⭐ 能量 / 商店（见 docs/design/payment-and-purchase.md）              */
/* ------------------------------------------------------------------ */

/**
 * 能量流水的一条。
 *
 * ⚠️ 服务端只给 `reason` **原文**（purchase / daily_topup / challenge_hold …），
 *    文案由端侧映射 —— 这样加一个 reason 不用改接口，而端侧也不会去猜业务。
 */
export interface EnergyLedgerItem {
  id: number
  /** 正数入账、负数出账，单位「点」 */
  delta: number
  /** 服务端的 reason 原文 */
  reason: string
  /** submission | day | purchase | ad | exchange | admin 等（见 services/energy.ts） */
  refType: string
  refId: string
  /** ISO 时间串 */
  createdAt: string
}

/** me/energy 页的数据：余额 + 流水（分页） */
export interface EnergyResponse {
  /** 当前余额。⚠️ 服务端已经顺带做过「每日补足」，端侧拿到的就是真实可用点数 */
  energy: number
  /**
   * ⭐ 无限能量包的截止时间（ISO）；null = 没有无限能量。
   * ⚠️ **以它为准**判断是否生效：`energy` 仍然是余额，生效期内不该拿余额拦提交。
   */
  energyInfiniteUntil: string | null
  /** 每次挑战消耗多少点 —— ⚠️ 端侧别自己写死 2 */
  perChallenge: number
  /** 每天补足到的下限 */
  dailyFloor: number
  items: EnergyLedgerItem[]
  /** 下一页游标（把最后一条的 id 当 before 传回来）；null = 没有更多了 */
  nextBefore: number | null
}

/**
 * ⭐⭐ **补签的结果**（`POST /api/user/makeup`）—— 规格：prd §7.8。
 *
 * ⚠️⚠️ 补不成**也返回 200**（`ok: false` 是正常业务结果，不是请求错误）——
 *    返回 4xx 会让端侧的通用错误处理弹一句无用的"网络异常"。
 *
 * ⚠️⚠️ `reason` **必须区分成四种**，因为用户要做的事完全不同：
 *    · already-read-today ⇒ 今天已经读过了（缺口要在读**之前**补）
 *    · no-gap             ⇒ 没断档，不用补
 *    · too-long           ⇒ 断太久，**说成"重新开始"而不是失败**
 *    · not-enough-cookies  ⇒ 配合 `shortfall` 指向"去获取饼干"
 *    混成一句"补签失败"等于什么都没告诉用户。
 */
export interface MakeupResponse {
  /** 补成了没有 */
  ok: boolean
  /** 缺口几天（0 = 没断档） */
  gapDays: number
  /** 补签本身要花多少饼干（100 饼干/天） */
  cost: number
  /**
   * ⭐ 补签总价（字段保留；与 cost 相同）。
   * ⚠️ 补签只花饼干；今天读一句不再叠加在补签价里。
   */
  totalCost: number
  /**
   * ⭐ **还差多少饼干**（只在 `not-enough-cookies` 时有意义）。
   * ⚠️ 没有它，用户只知道"不够"，不知道"还差多少" → 也没法决定要去获取多少饼干。
   */
  shortfall: number
  /** 补完之后的连战视图 */
  streak: StreakView
  /** 补不了的原因（⚠️ 只可能是这四个值，schema 里是 enum） */
  reason?: MakeupFailureReason
}

/**
 * ⭐ **补签的当前状态** —— 服务端用 `shared/makeup.ts` 的纯函数算好、随连战视图下发。
 *
 * ⚠️⚠️ 为什么由服务端算：端侧**根本算不出来** —— 缺口要看 `lastReadDate`，
 *    而那个字段不下发（只发 `streakDays / streakBest / readToday`）。
 *    要端侧算就得把 `lastReadDate` 也发出去，那等于把"今天算哪天"这个判断
 *    又交回给一台时钟可以被随便改的手机。
 *    ⇒ 与「readToday 由服务端判定」同一条原则。
 *
 * ⚠️ 它**不含** `newLastReadDate`（补完该落到哪天）—— 那是服务端写库的内部细节，
 *    发出去只会让人以为客户端可以自己改连战。
 */
export interface MakeupState {
  /** 现在能不能补 */
  ok: boolean
  /** 缺口几天（0 = 没断档） */
  gapDays: number
  /** 补签本身要花多少饼干（100 饼干/天） */
  cost: number
  /** 补签总价（与 cost 相同；保留字段兼容旧接口） */
  totalCost: number
  /** 缺口对应的日期（升序 'YYYY-MM-DD'）；不可补时为空数组 */
  gapDates: string[]
  /** ok=false 时说明为什么 */
  reason?: MakeupFailureReason
}

/**
 * ⭐ **整段修复的结果**（`POST /api/user/repair`）。
 *
 * ⚠️ 与补签同一约定：修不成也返回 200（`ok:false` 是业务结果），靠 `reason` 区分；
 *    不提供单日修复，`dates` 必须正好对应服务端当前算出的某个完整方案。
 */
export interface RepairResponse {
  ok: boolean
  /** 本次修复要补回的遗漏日期（升序） */
  dates: string[]
  /** 修复天数 = dates.length */
  days: number
  /** 要花多少饼干（天数 × 200） */
  cost: number
  /** 还差多少饼干（只在 not-enough-cookies 时有意义） */
  shortfall: number
  /** 修复后的当前连战天数（成功时） */
  restoredStreak: number
  /** 修复后的连战视图（服务端权威） */
  streak: StreakView
  /** 修不成的原因 */
  reason?: RepairFailureReason
}

export type RepairFailureReason =
  /** 饼干不够 */
  | 'not-enough-cookies'
  /** 方案已失效 / 不是当前可修复的整段遗漏（含已被买过、日期并发变化） */
  | 'invalid-plan'

/**
 * ⭐ **饼干换能量的结果**（`POST /api/user/exchange`）。
 *
 * ⚠️ 与补签一样，换不成**也返回 200**（`ok: false` 是业务结果）——
 *    返回 4xx 只会让端侧弹一句无用的"网络异常"。
 */
export interface ExchangeResponse {
  ok: boolean
  /** 换到几点能量（ok=false 时是 0） */
  energyGained: number
  /** 用掉多少饼干（ok=false 时是 0） */
  cookiesSpent: number
  /** 换完之后的两个数 —— ⚠️ 端侧别自己加减，以服务端回的为准 */
  cookies: CookieView
  /** 换完之后的能量余额 */
  energy: number
  /** 换不成的原因 */
  reason?: ExchangeFailureReason
}

/** 换不成的原因 */
export type ExchangeFailureReason =
  /** 饼干不够把能量补满（要补满到 100%，缺多少块就换不了） */
  | 'not-enough-cookies'
  /** 能量已经满了，没什么可补的 */
  | 'energy-full'

/**
 * ⭐ **看激励视频补能量的结果**（`POST /api/user/ad-energy`）。
 *
 * ⚠️ 与补签 / 兑换同一约定：发不成**也返回 200**（`ok: false` 是业务结果）——
 *    返回 4xx 只会让端侧弹一句无用的"网络异常"。
 *
 * ⚠️⚠️ 三种「成功」要分清（端侧文案全靠它）：
 *    · `energyGained > 0`            —— 真发了；
 *    · `ok && energyGained === 0`    —— ⭐ **重放**（同一个 requestId 又来了：
 *      响应丢了客户端重试、或连点两下）。**能量没变**，所以**不能**再提示一次增长；
 *    · `ok === false`                —— 没发（原因见 `reason`）。
 *
 * ⚠️ 我们**没有**自己的日限（2026-10 用户定）：能看几次由微信广告系统决定
 *    （官方口径「每个用户每天可观看激励式视频广告的次数有限」，数字未公布），
 *    端侧表现为 `onError` / 拉取失败。服务端只有一个「最小间隔」挡脚本。
 */
export interface AdEnergyResponse {
  ok: boolean
  /** 这一次真发出去的百分比增量（重放 / 失败时是 0） */
  energyGained: number
  /** 发完（或重放）之后的能量余额（0–100）—— ⚠️ 端侧别自己加减 */
  energy: number
  /**
   * 已受理但还没发（距上一次发放太近）：服务端记下了这笔待补，稍后自动补发，
   * 到账后在通知中心发一条系统通知。端侧按「到账处理中」提示。
   */
  pending?: boolean
  /** 发不成的原因 */
  reason?: AdEnergyFailureReason
}

/** 发不成的原因 */
export type AdEnergyFailureReason =
  /** 距上一次发放太近 —— 历史 / 兼容分支；现在服务端遇到它会把请求受理为 pending 并稍后自动补发 */
  | 'too-soon'
  /** 用户行不存在 —— ⚠️ 防御性分支：`/api/user/*` 的鉴权本该先 403 掉，理论上到不了 */
  | 'unavailable'

/** 端侧上报的一条激励视频失败事件（prd §7.7） */
export interface AdEventInput {
  stage: AdErrorStage
  /** 微信 onError 的 errCode；客户端自己判定的失败（网络 / 超时）没有 */
  errCode?: number
  /** 微信 errMsg / 客户端错误信息（服务端截断到 255） */
  errMsg?: string
}

/** `POST /api/user/ad-events` 的响应 */
export interface AdEventReportResponse {
  recorded: boolean
}

/** 补签补不了的原因 —— 与 `shared/makeup.ts` 的 `MakeupBlockReason` + 饼干那条合起来 */
export type MakeupFailureReason =
  | 'already-read-today'
  | 'no-gap'
  | 'too-long'
  | 'not-enough-cookies'

/**
 * ⭐ **领取这一把饼干的响应**（用户 2026-10 定：点开结果之后才入账）。
 *
 * ⚠️ 重复领取也回 200，但 `claimed` 只会是**第一次**那个金额
 *    （幂等由账本的唯一键 + affectedRows 保证，见服务端 claimCookies）。
 */
export interface ClaimCookiesResponse {
  /** 这一次实际到账的饼干；0 = 本来就没攻克，或者之前已经领过了 */
  claimed: number
  /**
   * ⭐ 积分（只增不减的参与累积，prd §7.6a）。
   * `earned` = 这一把提交快照里记的积分（重复确认不会变多）；`total` = 当前积分总数。
   */
  points: PointsAwardView
  /**
   * ⭐ **这一把的分被采纳了吗**（≥ 前高即为采纳）。
   * ⚠️ 采纳才换竞技档案上的**分数 / 明细 / 录音**；不采纳只累计次数与薄弱词（prd §7.2）。
   */
  adopted: boolean
  /** 领取之后的余额（用它刷新界面，别在端侧自己加） */
  cookies: CookieView
  /** ⭐ 确认后的最新连战状态（服务端权威；端侧只做展示对齐） */
  streak: StreakView
  /**
   * ⭐ 确认之后的当前名次（1-based，getRank 同口径）。
   * 0 = 还没有可信的参与记录 / 名次取不到（端侧不造名次提示）。
   */
  rank: number
  /** 同句参与人数；0 = 取不到（端侧不得写成 0 展示） */
  participantCount: number
}

/**
 * ⭐ **饼干流水的一条** —— 与 `EnergyLedgerItem` 同形（两张流水表结构一样，
 *    见 schema 里 cookie_ledger 的注释：为什么它们是两张表而不是一张）。
 *
 * ⚠️ `reason` 是给端侧做文案映射用的（`conquer` → 「攻克句子」…），
 *    端侧认不出来的一律叫「奖励」—— 加一种 reason 不该逼着端侧发版。
 */
export interface CookieLedgerItem {
  id: number
  /** 正数入账（攻克）、负数出账（换能量） */
  delta: number
  /** conquer | exchange | admin */
  reason: string
  refType: string
  refId: string
  /** **入账**时刻（ISO）—— 记账发生的时间 */
  createdAt: string
  /**
   * ⭐⭐ **成就发生的时刻**（ISO；只有 `conquer` 有）。
   *
   * ⚠️⚠️ 为什么它与 `createdAt` 是两个数：**兜底清扫会补跑结算** ——
   *    一条 9 月 28 日的提交可能在 10 月 6 日才被补上（进程死在写分数与结算之间）。
   *    那时 `createdAt` 是"刚刚"，而用户读到的是「**我什么时候做到的**」⇒
   *    他会以为"我刚才那次 54 分居然给了 10 块"，进而以为规则算错了。
   *    ⇒ **流水行要显示 `achievedAt`**（缺了才退回 `createdAt`）。
   */
  achievedAt?: string
  /** ⭐ 那一次的得分（只有 `conquer` 有）—— 摆出来，用户能自己核对"为什么给了" */
  score?: number
  /** ⭐ 这一句的难度（只有 `conquer` 有）—— 流水行显示「挑战新句 · A2」 */
  difficulty?: ArticleLevel
  /** ⭐ 这一把是不是**这句上的第一次**成绩（新句 / 重读） */
  isNew?: boolean
}

/** ⭐ 饼干页的数据：两个位置的余额 + 流水（分页） */
export interface CookiesResponse {
  /** 累计获得（只增）+ 可用（可花）—— 见 CookieView */
  cookies: CookieView
  items: CookieLedgerItem[]
  /** 下一页游标（把最后一条的 id 当 before 传回来）；null = 没有更多了 */
  nextBefore: number | null
}

/**
 * ⭐ **积分流水的一条**（prd §7.6a）—— 积分只增不减、不可花，所以 delta 恒为正数。
 *
 * ⚠️ `reason` 是给端侧做文案映射用的（`read_confirm` → 朗读挑战、`vocab_review` → 背单词复习）；
 *    端侧认不出来的一律叫「积分奖励」—— 加一种 reason 不该逼着端侧发版。
 */
export interface PointLedgerItem {
  id: number
  /** 恒为正数（积分只增不减） */
  delta: number
  /** read_confirm | vocab_review */
  reason: string
  refType: string
  refId: string
  /** **入账**时刻（ISO）—— 记账发生的时间 */
  createdAt: string
  /**
   * ⭐ **成就发生的时刻**（ISO；朗读确认有，取 submissions.created_at）。
   * 兜底清扫补跑结算时 `createdAt` 会比真正做题时间晚，流水行显示它（缺了退回 createdAt）。
   */
  achievedAt?: string
  /** ⭐ 这一句的难度（只有朗读积分有）—— 流水行显示「朗读挑战 · A2」 */
  difficulty?: ArticleLevel
}

/** ⭐ 积分页的数据：当前积分总数 + 流水（分页） */
export interface PointsResponse {
  /** 当前积分总数（只增不减，从 point_ledger 汇总） */
  points: number
  items: PointLedgerItem[]
  /** 下一页游标（把最后一条的 id 当 before 传回来）；null = 没有更多了 */
  nextBefore: number | null
}

/**
 * ⭐ 单词统计（prd §7.15）—— 一个用户在所有已确认朗读里"读过的词"。
 *    词形是英语缩写展开后的语法词 key（小写、保留词内撇号/连字符、保留屈折形）：
 *    `it's` 贡献 `it` 和 `is`，`its` 是另一个词；`O'Brien` 不被拆。
 */
export interface WordStatItem {
  word: string
  /** 累计读过的次数（同一提交里出现两次算两次；漏读不计） */
  count: number
  /** 平均得分（0–100，保留一位小数） */
  averageScore: number
}

/** `GET /api/user/word-stats` 的响应（不分页：词量级与生词本列表相当） */
export interface WordStatsResponse {
  /** 读过的不同单词数 */
  totalWords: number
  /** 所有单词的累计次数之和 */
  totalReads: number
  /** 全部词，按平均分从低到高（并列次数多在前，再按词形升序） */
  items: WordStatItem[]
}

/** 商店里的一件商品（价格由服务端给，端侧不写死） */
export interface ShopGoodsItem {
  code: string
  /**
   * ⭐ 商品种类 —— 决定端侧怎么渲染与下单成功后怎么说：
   *    · `energy`          一次性买点数（现已下线，历史商品仍可能出现）
   *    · `infiniteEnergy`  无限能量包（`amount` = 生效天数）
   * ⚠️ 端侧**不能**按 code 猜种类：加一档商品不该逼客户端发版。
   */
  kind: GoodsKind
  /** 发多少：能量包 = 百分比点数；无限能量包 = **生效天数** */
  amount: number
  /** 售价，单位**分** */
  priceFen: number
  title: string
  subtitle: string
  badge: string | null
  /**
   * ⭐ 现在能不能买（在售 + 已配道具 ID）。
   * ⚠️ 端侧据此**置灰**，而不是让用户点了才失败 ——
   *    「点了没反应」和「按不了」在体验上差很远。
   */
  sellable: boolean
}

export interface ShopGoodsResponse {
  items: ShopGoodsItem[]
  /** 0 = 现网 / 1 = 沙箱 —— 端侧在界面上标一下，免得测试时以为花的是真钱 */
  payEnv: number
}

/** wx.requestVirtualPayment 的参数 —— 由服务端签好名，端侧**原样展开**传进去 */
export interface VirtualPayData {
  /**
   * ⚠️ 用**联合类型**而不是 string：基础库的入参就是这两个字面量，
   *    写成 string 的话端侧传给 wx.requestVirtualPayment 会直接类型不通过。
   *    我们只用 short_series_goods（道具直购）。
   */
  mode: 'short_series_goods' | 'short_series_coin'
  /** ⚠️ 是**字符串**（基础库要求 string 形式），不是对象 */
  signData: string
  paySig: string
  signature: string
}

/** 下单结果 */
export interface ShopOrderResponse {
  outTradeNo: string
  amountFen: number
  /** 商品种类 —— 端侧据此决定「等到账」的判断与成功文案（点数 / 无限能量包 / 饼干充值） */
  kind: GoodsKind
  /** 下单快照里的 amount：能量包 = 点数；无限能量包 = 生效天数；饼干充值 = 饼干数 */
  points: number
  /** ⭐ true = mock 通道已经「付掉了」，端侧**不要**再拉起支付 */
  mockPaid: boolean
  payData: VirtualPayData
}

/** 订单状态（payments.status 的对外取值） */
export type UserOrderStatus = 'pending' | 'paid' | 'refunded' | 'failed' | 'closed'

/** 订单中心里的一条订单（`GET /api/user/orders`） */
export interface UserOrderItem {
  outTradeNo: string
  goodsCode: string
  kind: GoodsKind
  /** 下单时快照：无限能量包 = 天数；饼干 = 饼干数 */
  goodsAmount: number
  amountFen: number
  status: UserOrderStatus
  createdAt: string
  paidAt: string | null
  deliveredAt: string | null
}

/** 订单中心列表（按 id 倒序游标分页） */
export interface UserOrdersResponse {
  items: UserOrderItem[]
  /** 下一页游标：本页最后一条的 id；null = 没有更多 */
  nextBefore: number | null
}

/**
 * ⭐ **用户目录**里的一行（`GET /api/users`）。
 *
 * ⚠️⚠️ **这条接口是公开的，而且含 `energy`** —— 这是 2026-09 用户**明确要求**的口径
 *    （"这个公开，含 energy"）。
 *    ⚠️ 它**不等于**"能量可以公开"成为通则：`/api/profile/:id`（个人主页）与
 *      `/api/user/me` 那条边界**没变** —— 能量是账号余额，主页仍然只给本人。
 *      ⇒ 别拿这里当先例往别的公开接口上加 energy。
 */
export interface UserSummary {
  /** 用户 id（本库自增主键，业务处处用它） */
  id: number
  /** 昵称；null = 还没起过名字（端侧显示占位，不在服务端编） */
  nickname: string | null
  /** 头像 —— 云存储 fileID（cloud://…），端侧先换址才能进 <image src> */
  avatarUrl: string | null
  /** ⭐ 能量余额（公开，见上面的说明） */
  energy: number
  /** 加入时间（ISO） */
  createdAt: string
  /**
   * ⭐ **参与次数** = 参与场次（**一句 = 一场**，只数已确认的）。
   * ⚠️ 与 `/api/profile/:id` 的 `conqueredCount`、`challengeStats.challengedCount`
   *    是**同一个数**（三条口径都是"已确认的句子数"），所以共用这个名字。
   */
  conqueredCount: number
  /** ⭐ **挑战回合** —— 已确认的出分提交次数（同一句重读 N 次算 N 回）。 */
  challengedRounds: number
  /** ⭐ **连战天数** —— 取自 `users.streak_days`（与 `readStreakView().streakDays` 同一个值）。 */
  streakDays: number
  /**
   * ⭐ **饼干** —— 累计获得 + 可用（见 CookieView 的说明）。
   * ⚠️ 与个人主页、用户面板同源。
   */
  cookies: CookieView
}

/** `GET /api/users` 的响应 */
export interface UserListResponse {
  items: UserSummary[]
}

/** 一次提交给 streak 带来的具体变化 —— 结果页要逐条讲清楚 */
export interface StreakDelta {
  streakDays: number
  streakBest: number
  /** 这次读有没有被计入（false = 今天已经读过） */
  counted: boolean
  /** streak 变化量 */
  delta: number
}

/* ---------- 每日挑战 ---------- */

/**
 * 首页列表里的一张挑战卡。
 *
 * ⚠️⚠️ **竞技数据属于句子，不属于日期。**',
 *    句子就是竞技场：所有人读同一段文本、比同一个分数。
 *    日期只是首页这张列表上的一个格子 —— 它指向哪个句子，就进哪个竞技场。
 *
 *    所以下面这几个字段（参与人数 / 最高分 / 我的成绩 / 挑战次数）是
 *    **那个句子**的数据。同一句被排在多天时，那几张卡片会显示同一份数字 ——
 *    这是对的：它们本来就是同一个竞技场。
 *
 *    ⚠️ 连续天数（streak）不在公开列表接口里 —— 它在 `/api/user/me` 上（按自然日算）。
 */
/**
 * ⭐ 卡片上的标准音。
 *
 * ⚠️ full / kind 的含义由 kind 决定（同 content.ts 的 AudioRef）：
 *    · cloud → 云存储 fileID，要用 wx.cloud.getTempFileURL 换地址
 *    · http  → 服务端路径，加 BASE_URL 前缀直接用
 * ⚠️ durationMs 可能是 null（算不出来）—— 那时端侧只显示按钮、不显示时长。
 */
export interface StandardAudio extends AudioRef {
  durationMs: number | null
}

/**
 * ⭐ 详情里的标准音：音频引用 + 时长 + **逐词时间戳 / 响度包络**。
 *
 * ⚠️ 时间戳**并入详情**（用户 2026-12-03 定）：它和正文同生命周期、体积很小
 *    （一句话约 0.5–1.2KB），没必要再开一条接口多跑一次往返。
 *    `timing` 为 null = 老内容还没生成对齐文件（客户端退回按时长估算高亮）。
 */
export interface ArticleAudioDetail extends StandardAudio {
  timing: ArticleTimingResponse | null
}


/**
 * ⭐ 详情里那一段标准音 —— 比卡片上的 StandardAudio 多一份**逐词音频地址**。
 *
 * ⚠️ 以前这里多一个 words: 逐词音频地址的数组（下标对应 plainWordsOf）——
 *    已经删除：点词播放改走微信 TTS，正文与接口都不再存逐词音频。
 */
/**
 * ⭐ 句库**详情**（全量）—— GET /api/articles/:id，阅读页要的那一份。
 *
 * ⚠️⚠️ **这里就是「公不公开」的那一处定义** —— 列在这里的字段才会下发给客户端。
 *    以前这个接口写的是 `{ ...content }`（展开正文 JSON），那等于
 *    「正文里有什么就漏什么」，**不是决定而是事故**。
 *    ⇒ 以后往正文 JSON 加字段时，必须回到这里想一遍：它该不该给客户端。
 *
 * ⚠️ 它是「**静态 JSON + 两个运行期字段**」的合成体：
 *    · 其余字段来自 `content/articles/<id>.json`（见 ArticleContent）；
 *    · audio / theme 由服务端**按当前环境**拼出来 ——
 *      fileID 里带环境 ID 与桶名，绝不能写进仓库里的那份 JSON。
 * ⚠️ 没有标准音时 audio 是 **null**（不是给一个 full=null 的壳）——
 *    与 StandardAudio / SubmissionAudioResponse.audio 同一个约定。
 * ⚠️ 难度、challenge 与 advice 用 `| null`：正文里没写（老 JSON）就是 null，**不补默认值**。
 */
/**
 * ⭐ **标准音的逐词时间戳**（毫秒，与 `plainWordsOf(text)` 一一对应）——
 *   原声播放时按它逐词高亮（发音对齐来自 FishAudio 合成时返回的 alignment）。
 */
export interface ArticleTiming {
  startMs: number
  endMs: number
}

/** `GET /api/article/{id}/timing` 的响应 */
export interface ArticleTimingResponse {
  items: ArticleTiming[]
  /**
   * ⭐ 响度包络：每 `frameMs` 毫秒一格，0–1（按 95 分位归一化）。
   *    原声播放时底部的多色渐变光按它明暗。
   */
  frameMs?: number
  levels?: number[]
}

/**
 * ⭐ **句子封面**（`GET /api/article/{id}` / 卡片）—— 已解析成客户端可用的地址。
 * ⚠️ `kind='cloud'` 时 `url` 是云存储 fileID（端侧用 getTempFileURL 换址）；
 *    `kind='http'` 时是 `/media/covers/...` 公开路径。
 */
export interface ArticleCover {
  url: string
  thumbUrl: string
  kind: 'cloud' | 'http'
  width: number
  height: number
  color: string
  alt: string
  pageUrl: string
  photographer: { name: string; url: string }
  source: 'pixabay' | 'pexels' | 'manual'
  /** ⭐ 图片缓存的失效键（key + 更新时间）；变了就要重新下载 */
  cacheKey: string
}

export interface ArticleDetail {
  id: string
  text: string
  /** ⭐ 这句话是谁说的；null = 没有署名 */
  author: string | null
  translation: string
  words: ArticleWordItem[]
  /** ⭐ 词间连读标注（与 words 一一对应；`links[i]` 描述 words[i] 与 words[i+1] 之间；"" = 不连） */
  links: string[]
  /** ⭐ 语言（ISO 639-1） */
  lang: LangTag
  /** ⭐ 难度标签（A1..C2；由 LLM 直接定档） */
  difficulty: ArticleLevel | null
  /**
   * ⭐ **给用户看的第一句：挑战宣言** —— 判决 + 依据（如「这句是真硬，母语者都读不顺」）。
   *    ⚠️ 它同时是**分享卡标题**的正文：客户端会拼成「朗读挑战:」+ challenge。
   */
  challenge: string | null
  /** ⭐ 学习建议：新句为结构化知识点对象；存量老句为旧数组；空数组 = 没有建议 */
  tips: ArticleTips
  tags: string[]
  /**
   * ⭐ 标准音 —— 阅读页顶行要显示 `▶ 00:23`，所以**时长跟着一起来**。
   * ⚠️ 用 StandardAudio（= AudioRef + durationMs）而不是 AudioRef：
   *    同一个事实（"这段音频多长"）在列表接口、详情接口、结果页三处
   *    必须是**同一种表达**，否则客户端要按接口各写一套解析。
   * ⚠️ durationMs 可能是 null（算不出来）—— 那时端侧**只显示按钮、不显示时长**，
   *    不能显示 00:00（那看着像音频坏了）。
   */
  audio: ArticleAudioDetail | null
  theme: ArticleTheme | null
  /** ⭐ 背景封面（我们自己的静态存储）；null = 没有，回退主题色 */
  cover: ArticleCover | null
}

/**
 * ⭐ 收藏列表里的一条 —— GET /api/user/favorites（**鉴权**）。
 * ⚠️ 与参与记录分开：那个回答"我在这句上打得怎么样"，这个回答
 *    "我收了哪几句话"（正文 + 难度/标签 + 收藏时间 + 顺带带上我的战绩）。
 */
export interface FavoriteItem {
  articleId: string
  text: string
  translation: string
  difficulty: ArticleLevel | null
  tags: string[]
  theme: ArticleTheme | null
  /** 收藏时间（ISO）—— 列表按它倒序 */
  favoritedAt: string
  /** 我的最好成绩；没参与过为 null（收藏与参与是两件事） */
  bestScore: number | null
  /** 我在这句打过几次分 */
  attempts: number
}

/** GET /api/user/favorites 的响应 */
export interface FavoritesResponse {
  items: FavoriteItem[]
}

/**
 * ⭐ **"这一句我收藏了吗"** —— `GET /api/user/favorited?articleId=`（鉴权）。
 *
 * ⚠️ 独立的一条查询（用户 2026-09 定）：**不掺进** participation 的响应，也不依附
 *    已删的 `arena-records`。收藏与"参与"是两件事 —— **没读过也能收藏**，
 *    混在一起就会出现"只收藏没读过 ⇒ 按钮变空心"那种 bug。
 */
export interface FavoritedResponse {
  favorited: boolean
}

/**
 * ⭐ **某一句被多少人收藏**（`GET /api/stats/favorite-count?ids=` 的一项，**公开**）。
 *
 * ⚠️ 它是 `favorites`（一人一句一行）的**现算聚合**，不是冗余计数列 ——
 *    所以永远准、不需要 ±1、也就不需要重建与对账。
 *    （对比 `submissions.like_count`：那一列是为了**排序**才存的；收藏不参与排序。）
 * ⚠️ 与「我收藏了吗」（`/api/user/favorited`）是两件事：
 *    那个答"我"，这个答"大家" —— 前者要身份、后者谁都能问。
 * ⚠️ 与参与统计（`ArticleStats`）**同形**：都是按句的公开聚合、都按 ids 零值补齐，
 *    只是一个数参与、一个数收藏 —— 所以它们并排放在 `/api/stats` 下。
 */
export interface ArticleFavoriteCount {
  articleId: string
  /** 多少人收藏了这一句；没人收藏是 0（**不是 null** —— "零"就是这个数的答案） */
  favoriteCount: number
}

/** `GET /api/stats/favorite-count` 的响应（按请求的 ids 零值补齐） */
export interface ArticleFavoriteCountsResponse {
  items: ArticleFavoriteCount[]
}

/**
 * ⭐ **某一句的播放行为**（`GET /api/stats/play?ids=` 的一项，**公开**）。
 *
 * ⚠️ 两个数来自**事件表**（`article_events`），不是"刷到"：
 *    · `playCount`：真的出声了几次（**不去重**，连播两遍算两次）；
 *    · `completeCount`：其中播到结束了几次；
 *    · `rate`：`completeCount / playCount`，**分母为 0 时是 null**
 *      —— "还没有人播过" ≠ "完播率 0%"，端侧必须分开显示。
 */
export interface ArticlePlayStats {
  articleId: string
  playCount: number
  completeCount: number
  /** 完播率 0–1（保留三位小数）；没人播过 = null */
  rate: number | null
}

/** `GET /api/stats/play` 的响应（按请求的 ids 零值补齐） */
export interface ArticlePlayStatsResponse {
  items: ArticlePlayStats[]
}

/**
 * ⭐ 我在**某一句**上的历史挑战（逐次）—— `GET /api/user/participation/{articleId}/submissions`。
 *
 * ⚠️ 路径就是「参与」这个资源本身：一次参与 = (我, 这一句)，它的**子资源**才是逐次提交。
 *    （2026-09 改：原来挂在 `/api/user/article-records?article=` 上 —— 那是"按句子查提交"，
 *    与"我的参与记录"是两个入口，现在统一从 participation 进去。）
 * ⚠️ 粒度是**一次提交**，与「参与场次」不同：那边一句一行（一人一句一行的派生索引），
 *    这边要的是"我在这一句上读过几次、每次多少分" —— 朗读页下方那一段历史用它。
 * ⚠️ 只给**有结论的**（status = scored / failed）：检测中的那次没有结论，
 *    混进来会让列表出现一条"没有结论的历史"。
 */
export interface ParticipationSubmissionItem {
  submissionId: string
  /**
   * ⚠️ `scored` = 有分；`failed` = **检测跑到了但没出分**（未检测到有效语音）。
   *    后者也**要显示在列表里**（按「未出分」渲染）—— 只显示有分的会让序号断档
   *    （用户 2026-09 看到「第 4 次 → 第 6 次」就是这个原因）。
   */
  status: 'scored' | 'failed'
  /** 云端权威分 0–100；`failed` 时是 null（**不是 0**，0 分是合法成绩） */
  score: number | null
  /** 这一把是**第几次**读这句（从 1 开始）—— 列表里显示"第 3 次" */
  seq: number
  /** 提交时间（ISO） */
  createdAt: string
  /** 这次挑战属于哪一天（点进竞技场要用；老记录可能没有） */
  scheduleDate: string | null
  /**
   * ⭐ 这一把**还有没有录音**（音频被清掉 / 老数据没有 key ⇒ false）。
   *    ⚠️ 客户端据此决定要不要去取音频地址 —— 没录音还去取，接口会 404（控制台红一片）。
   */
  hasAudio: boolean
  /**
   * ⭐ 这一把的四个分项（与总分同一套口径，见 `lib/score-parts.ts` 的 PART_META）。
   *    「最佳战绩」页每张逐次卡上的四个环用它。
   * ⚠️ 可能为 null（老数据 / 那一把没写 parts）：端侧画**空环**，**不补 0**
   *    —— 0 分是合法成绩，补 0 会把"没记"说成"读得差"。
   */
  parts: ScoreParts | null
}

/** `GET /api/user/participation/{articleId}/submissions` 的响应 */
export interface ParticipationSubmissionsResponse {
  items: ParticipationSubmissionItem[]
  /** 我在这句上的最好成绩；一次都没读过为 null */
  bestScore: number | null
  /** 我在这句上出过分几次 */
  attempts: number
  /**
   * ⭐ 我在这句上的**名次**（跨用户算）；没出过分是 null。
   * ⚠️ 端侧算不出这个数（要别人的成绩）⇒ 必须服务端给（与竞技场榜单同一处实现）。
   */
  rank: number | null
  /** 这一句的参与人数；没人参与是 0 */
  participantCount: number
  /**
   * ⭐ 全场**最低分**（同一个人只算最好那次，与最高分同口径）；没人参与是 null。
   * ⚠️ 朗读页那张「我的参与」摘要卡要用它（与「我的挑战」列表的四个数同一套）。
   */
  lowestScore: number | null
}

/**
 * ⭐ 首页/列表上的一张竞技场卡片 —— **纯句子数据**。
 *
 * ⚠️⚠️ 它**不含任何"哪一天 / 是不是今天"**（2026-09 清掉）：
 *    · `date` / `isScheduled` / `isToday` 曾经都在这里，但它们回答的是
 *      「这次挑战记哪一天 / 是不是今天 / 是不是运营排的」——那是**请求上下文**，
 *      不是句子的属性（同一句在谁眼里、哪一天，都是另一回事）。
 *    · 句子列表/播放列表的响应也**不带日期**；成绩归属由服务端在受理提交时决定
 *      （`POST /api/user/submissions`），端侧一律按 articleId 寻址。
 *    ⇒ 点进竞技场一律按 **articleId** 寻址，不用日期。
 *
 * ⚠️⚠️ **参与统计（人数 / 最高 / 最低）不在卡片上**（用户 2026-09 定：L1 解耦）：
 *    卡片是"句子内容"，统计是 `participations` 的**聚合派生值**，两者生命周期不同
 *    （内容稳定可缓存、统计每次现算）。要显示"N 人参与"，端侧拿这一屏的 id 去调
 *    **批量统计接口** `GET /api/participations/stats?ids=a,b,c` 合并。
 */
export interface ArticleCard {
  articleId: string
  /** 句子原文 */
  text: string
  /** ⭐ 这句话是谁说的；null = 没有署名 */
  author: string | null
  translation: string
  /** ⭐ 语言（ISO 639-1） */
  lang: LangTag
  /** ⭐ 朗读难度标签（A1..C2，见 shared/level.ts） */
  difficulty: ArticleLevel | null
  /** ⭐ 标签（服务端已规范化；空数组 = 这一句没有标签） */
  tags: string[]
  /**
   * ⭐ 卡片上的标准音（可播引用 + 时长）—— 用来在卡片上放「圆形播放按钮」。
   *
   * ⚠️ 这里原来**刻意没有**这个字段，理由是「卡片整张是『点进详情』的 tap 目标，
   *    再塞一个音频控件必然互相误触」。现在按产品要求加上，误触是这么处理的：
   *      · 播放按钮是**独立的一小块**，用 catchtap 吃掉事件（不冒泡到卡片）
   *      · 手点不到的地方（圆点以外）仍然是「点进详情」
   *    ⇒ 代价与收益都摆在明面上：多了一个更小的独立热区。
   *
   * ⚠️ 为 null = 这句没有标准音 ⇒ 端侧**不渲染播放入口**
   *    （渲染一个点了 404 的按钮比不渲染更糟）。
   */
  audio: StandardAudio | null
  /** ⭐ 视觉主题（背景/前景/配图）；老内容为 null ⇒ 端侧用品牌色兜底 */
  theme: ArticleTheme | null
}



/**
 * ⭐⭐ **一句的参与统计**（`GET /api/participations/stats?ids=a,b,c`，公开）。
 *
 * ⚠️⚠️ 用户 2026-09 定的结构（L1 解耦）：统计是 `participations` 的**聚合派生值**，
 *    **不挂在 article / ArticleCard / ArticleDetail 上** —— 那三个是"句子内容"
 *    （稳定、可缓存），而这三个数每次现算（有人提交就变）。
 *    挂在内容结构上会出现两种坏结果：缓存把人数冻住；以及"内容一删，统计跟着没"。
 *
 * ⚠️ 于是它与句子的**生命周期无关**：`articleId` 只是个 key，句子行不在了
 *    （下架 / 内容换版）这一条照样能查到 —— 参与记录自带 words/links 快照。
 *
 * ⚠️ 没人参与时 `topScore` / `lowestScore` 是 **null**（不是 0：0 会被读成"有人拿了 0 分"），
 *    且两者一定同时有值或同时为 null（服务端同一条 SQL 取出来的）。
 */
export interface ArticleStats {
  articleId: string
  /** 参与人数（按句子去重的用户数） */
  participantCount: number
  /** 全场最高分；无人参与为 null */
  topScore: number | null
  /** 全场最低分（同一人只算最好那次）；无人参与为 null */
  lowestScore: number | null
}

/** `GET /api/participations/stats?ids=…` 的响应（**按请求的 ids 零值补齐**） */
export interface ArticleStatsResponse {
  items: ArticleStats[]
}

/**
 * ⭐ 关注的人里跟读过这一句的人（`GET /api/user/followee-readers?ids=…`，**按观看者算**）。
 * ⚠️ 与公开的 `ArticleStats` 分开：这是"我关注的人"的社交信息，只在鉴权接口下发；
 *    公开统计保持"对所有人都一样"。
 */
export interface FolloweeReadersItem {
  articleId: string
  /**
   * 我关注的人里**已确认跟读**过这一句的昵称，最多 2 个；最近首次跟读（`participations.firstAt`）在前，
   * 同名去重（避免"飞、飞"）。匿名 / 没关注任何人 / 没有 = []。
   */
  followeeNames: string[]
}

/** `GET /api/user/followee-readers?ids=…` 的响应（按请求的 ids 零值补齐） */
export interface FolloweeReadersResponse {
  items: FolloweeReadersItem[]
}

/**
 * ⭐⭐ 这一句的**参与记录**（`GET /api/participations?articleId=…`，公开）。
 *
 * 用户 2026-09 定：竞技场那一条"大而全"的接口（`/api/arenas/{articleId}`）拆掉，
 * 句子数据、参与者/榜单、参与统计各自一条 —— 这个类型是"参与者"那一条的行。
 *
 * ⚠️⚠️ 它挂在**参与资源**下（`/api/participations`），**不要求句子还在**：
 *    参与数据是用户资产，不能因为内容被下架/换版就查不到。
 *
 * 参数口径（服务端实现见 services/article-participations.ts）：
 *   · `sort=time`（默认，按最新参与时间倒序）| `sort=score`（按最高分倒序 = 榜单）
 *   · `limit`（1..100，默认 20）、`offset`（默认 0）
 *
 * ⚠️ `rank` **与 sort 无关**：它永远是按最高分算的全局名次 ——
 *    按时间排的时候，"他是第几名"依然是有用的信息。
 * ⚠️ 没有 `isMe`：这一条是公开接口，认不出看的人是谁；
 *    端侧拿 `userId` 跟自己的 id 比即可（见 store 的 userInfo.id）。
 */
/** ⭐ 排行榜卡片逐词上色所需的**精简**词分（只 word + score；不含音素明细） */
export interface ParticipationWordScore {
  word: string
  score: number
}

export interface ArticleParticipationRow {
  /** ⭐ 名次（按最高分全序算；同分按"谁先拿到"再按 uid，与榜单口径一致） */
  rank: number
  /**
   * ⭐⭐ **这一行参与记录的地址**（`participations.id`）—— 点这一行看 TA 的参与详情用它：
   *    `GET /api/participation/{participationId}`（见那个接口的说明）。
   */
  participationId: string
  /** ⭐ 用户 id（本库自增主键）—— 端侧拿它跟自己的 id 比，也是个人主页的地址 */
  userId: number
  nickname: string
  /** 头像 —— ⚠️ 云存储 fileID（cloud://…），端侧要先换址（见 lib/cloud-file.ts） */
  avatarUrl: string | null
  /** ⭐ 这个人在这一句上**出过分**几次 */
  attempts: number
  /** ⭐ 最高分 —— 排名的依据 */
  bestScore: number
  /** ⭐ 最新一次参与时间（ISO） */
  lastAt: string
  /**
   * ⭐ **上榜时间**（达到当前最高分的时刻，ISO）= `participations.reachedAt`
   *    —— 卡片上的「5天前上榜」。不是 lastAt（最后一次参与）。
   */
  reachedAt: string
  /**
    * ⭐ 被采纳那一份的分数明细（标准 / 精确 / 流利；老数据 / 没有明细 ⇒ null）。
   *    ⚠️ 端侧走 `renderParts` 展示三项，缺项不补 0。
   */
  scoreParts: ScoreParts | null
  /** ⭐ 被采纳那一份的逐词分（精简，只 word+score）；没有 / 老数据 ⇒ null */
  wordScores: ParticipationWordScore[] | null
  /** ⭐ 被采纳那份提交的 id（没有时是空串） */
  bestSubmissionId: string
  /** ⭐ 被采纳录音的时长（毫秒；0 = 没有） */
  bestDurationMs: number
  /** ⭐ 这条参与记录的点赞数（公开聚合值） */
  likeCount: number
  /** ⭐ 这条参与的录音是否允许别人在榜单收听（false ⇒ 点击提示未开放；入口仍显示） */
  showRecording: boolean
}

/** `GET /api/articles/{id}/participations` 的响应 */
export interface ArticleParticipationsResponse {
  items: ArticleParticipationRow[]
  /** 该句参与者总数（分页判据：`offset + items.length < total` 就还有下一页） */
  total: number
}

/**
 * ⭐ **参与点赞**（2026-12-18）—— 赞的是**参与记录**（`participations` 一人一句一行），
 * 不是某次 submission。`PUT` 点赞 / `DELETE` 取消，都是幂等的；`likeCount` 是公开聚合值。
 * `GET /api/user/participation-likes?articleId=…` 只回**我**在这一句点赞过的参与记录 id。
 */
export interface ParticipationLikeResponse {
  participationId: string
  /** 这次请求之后我赞没赞（PUT 恒 true / DELETE 恒 false） */
  liked: boolean
  /** 这次请求之后的点赞数（权威值） */
  likeCount: number
}

/** `GET /api/user/participation-likes?articleId=…` 的响应（只含我点过赞的参与记录 id） */
export interface MyParticipationLikesResponse {
  ids: string[]
}


/* ---------- 其他 ---------- */

/**
 * ⭐ **句库通用查询的信封**（`GET /api/articles`）—— **没有 `date`**。
 *
 * 参数口径：`tags` / `difficulty` 逗号分隔**任一命中**，`sort=date|participants`，
 * `limit` 默认 50（1..100）。
 *
 * ⚠️⚠️ 它**不带 date**：这条回答的是「句库里有哪些句子」，与"今天"无关。
 *    成绩归属由服务端在受理提交时决定（`POST /api/user/submissions`），
 *    端侧只按 articleId 寻址。
 */
/**
 * ⭐⭐ **播放列表的一段**（`GET /api/playlist`）—— 首页"下一首刷什么"。
 *
 * ⚠️ 与 `ArticleListResponse` 的区别：这里的分页地址是**游标**（`nextCursor`），不是 offset。
 *    游标里带着"快照时间"，所以同一个 seed 内翻页**不会串页**（新上线的句子不会挤进来）。
 * ⚠️ `nextCursor === null` = 这一类/这个分类**已经到底**（分类浏览下的"读完了"）。
 */
export interface PlaylistResponse {
  items: ArticleCard[]
  /** 快照标识：同一个 seed 内顺序可复现；端侧缓存队列时存它 */
  seed: string
  /** 本批的最后位置（下次带上它） */
  cursor: string
  /** null = 到底 */
  nextCursor: string | null
  /** 这一轮候选池的总数（用于判断"还有多少"） */
  total: number
}

/**
 * ⭐ **行为事件**（`POST /api/user/article-events`）—— 播放行为的唯一上报形态。
 *
 * `kind`：
 *   · `play`     —— 开始播放（**播放量的唯一来源**）
 *   · `complete` —— 播到结尾（完播率的分子）
 *   · `pause`    —— 用户手动暂停（`ms` = 这一段播了多久）
 *   · `skip`     —— 翻屏离开（`ms` = 在这一屏停留了多久）
 */
export interface ArticleEventItem {
  articleId: string
  kind: 'play' | 'complete' | 'pause' | 'skip'
  /** 这一段行为的时长（毫秒）；play/complete 可不带 */
  ms?: number
}

/** `POST /api/user/article-views` 的响应 —— 只回写入条数 */
export interface ViewReportResponse {
  recorded: number
}

export interface ArticleListResponse {
  /** 命中的句子（正文读不到的已剔除；顺序由请求的 `sort` 决定） */
  items: ArticleCard[]
  /**
   * ⭐ **命中总数**（标签 / 难度 / 搜索筛完之后、分页之前）—— 无限滚动靠它判断"还有没有下一页"：
   *    `offset + items.length < total` 就还有。⚠️ 不含"正文读不到被剔除"的那些。
   */
  total: number
}

/**
 * ⭐ **一个标签 + 它被多少篇文章用着**（`GET /api/tags`）。
 * ⚠️ 数与列表接口**同一口径**：只算已上线且正文读得到的文章 ——
 *    否则会出现"标签上写 3 篇、点进去只看到 1 篇"。
 */
export interface TagCount {
  tag: string
  /** ⭐ 分类面板上的固定 emoji（由接口下发，前端不维护第二份） */
  emoji: string
  count: number
}

/**
 * ⭐ **全部标签**（`GET /api/tags`）—— tags 页要的那一份。
 * ⚠️ 固定返回 12 个共鸣标签（不是句库里出现过的标签），顺序由服务端定死；
 *    `emoji` 也由接口下发，端侧不维护第二份。
 * ⚠️ `count` 为 0 的标签也返回（分类是固定的）。
 */
export interface TagsResponse {
  items: TagCount[]
}

export interface TokenResponse {
  token: string
  /**
   * ⚠️⚠️ **登录 ≠ 注册**（2026-09 定）：还没加入句拼的人也能拿到 token，
   *    但那时 `user` 是 **null** —— 端侧据此画「加入」，不是当成登录失败。
   */
  user: { id: number; nickname: string | null } | null
}

/**
 * ⭐ 「我是谁」—— 全局用户面板（头像 / 昵称 / 战绩）的**唯一数据源**。
 *
 * ⚠️ 它就是 GET /api/user/me 的返回体，客户端**不再自己拼**：
 *    头像和昵称将来可能来自微信授权，任意时刻都可能变；
 *    端侧再存一份自己拼的副本，就是第二份真相。
 *    这里的字段全部原样用服务端的。
 *
 * ⚠️ streak 也在这份响应里 —— 它和 schedules 响应里的那份是同一个视图，
 *    两条路都写进全局 store，谁后到谁生效（服务端是唯一真相）。
 */
/**
 * ⭐ **饼干的两个位置**（规格：prd §7.6）—— 累计获得 + 可用。
 *
 * ⚠️⚠️ 为什么是**两个数**而不是一个：一个数不能同时当"进度"和"钱包" ——
 *    花掉它时看起来像退步（损失厌恶）。「累计获得」才是那条只增的进步线。
 *    两个数**共用同一个 🍪 符号**（界面上是"累计 1,240 / 可用 320"）。
 */
export interface CookieView {
  /** 累计获得 —— 只增不减（= 流水里所有正数之和） */
  total: number
  /** 可用余额（可花；换能量会减少它） */
  balance: number
}

/**
 * ⭐ **这一把赚到的饼干** —— 结果页那一行。
 *
 * ⚠️ 与 `CookieView` 分工不同：这个回答「**这一次**赚了多少」，
 *    那个回答「我一共多少」。
 * ⚠️ 用户 2026-12-30 定：`基础 = round(本次句子得分 × 0.1 × 难度系数)`，
 *    `最终 = 基础 × (本次是最佳战绩 ? 1 : 0)`；新句首次 / 重读严格超过前高才算最佳战绩。
 *    ⚠️ 难度系数按 shared/difficulty-factor（缺失按 A1=0.55）；连战 / 排名 / 单词数不参与；`base` 是 0–10。
 */
export interface CookieAwardView {
  /** 这一把赚到的饼干（0 = 没有新增） */
  earned: number
  /** 基础（是否最佳战绩之前） = round(本次句子得分 × 0.1 × 难度系数)，0–10 */
  base: number
  /** 本次是否是最佳战绩（新句首次 / 严格超过自己的前高） */
  isBest: boolean
}

/**
 * ⭐ **这一把确认得到的积分**（`POST /api/user/submissions/:id/confirm` 的响应）。
 *
 * ⚠️ 积分只增不减、不可花（prd §7.6a）：`earned` 是这一把提交的快照值，
 *    重复确认不会让它再涨；`total` 是服务端算的当前积分总数（端侧别自己加）。
 */
export interface PointsAwardView {
  /** 这一把确认的积分（0 = 0 分 / 结算还没算到它） */
  earned: number
  /** 当前积分总数（从积分账本汇总） */
  total: number
}

/** ⭐ 性别 —— 只认这两个值；null = 未填 */
export type Gender = 'male' | 'female'

/**
 * ⭐ 保存资料的表单 —— POST /api/user/profile 的请求体。
 *
 * ⚠️ 三态语义：**键不存在 = 这次不改这一格；显式 null / 空串 = 清空；有值 = 设置**。
 *    头像特殊：avatarUrl 只在真的换了头像时才传，不传就保持库里那张
 *    （见 routes/user.ts 的说明）。
 */
export interface ProfileUpdate {
  nickname: string
  avatarUrl?: string
  gender?: Gender | null
  age?: number | null
  bio?: string | null
}

/** POST /api/user/profile 的返回 —— **落库后的真相**，客户端直接拿它更新全局 state */
export interface ProfileUpdateResponse {
  nickname: string | null
  avatarUrl: string | null
  gender: Gender | null
  age: number | null
  bio: string | null
}

/** `POST /api/user/participation/{articleId}/recording-visibility` 的响应（写入后的权威值） */
export interface RecordingVisibilityResponse {
  /** 是否允许别人在榜单收听这条被采纳的录音；默认 true */
  showRecording: boolean
}

export interface MeResponse {
  id: number
  /**
   * 加入时间（ISO，用户行创建时刻）—— 修改资料页的「加入于…」用它。
   * ⚠️ 服务端时间，不是设备本地时钟。
   */
  createdAt: string
  nickname: string | null
  avatarUrl: string | null
  /** 性别：'male' | 'female'；null = 未填 */
  gender: Gender | null
  /** 年龄（岁，6–120）；null = 未填 */
  age: number | null
  /** 简介（≤200 字）；null = 未填 */
  bio: string | null
  /** 'active' / 'banned'；界面目前只区分「能不能用」 */
  status: string
  /**
   * ⭐ **能量余额**（百分比 0–100）。
   * ⚠️ 每次挑战消耗 20%、每日补足到 100%；端侧只做展示，不自己算余额。
   */
  energy: number
  /**
   * ⭐ 无限能量包的截止时间（ISO）；null = 没有无限能量。
   * ⚠️ 生效期内端侧显示 ♾️（截止 …），且**不能**用 `energy` 拦提交。
   */
  energyInfiniteUntil: string | null
  /** ⭐ 已确认挑战过**几句**（去重句子数，全时段累计）—— 首页状态卡的「挑战场次」 */
  challengedCount: number
  /** ⭐ 一共确认了**几回**（已确认的已出分提交数，全时段累计）—— 首页状态卡的「挑战回合」 */
  challengedRounds: number
  /** 攻克金句数：**已确认**的已出分去重句子数（未确认不算挑战） */
  conqueredCount: number
  /** ⭐ 饼干：累计获得 + 可用 */
  cookies: CookieView
  /** ⭐ 积分：只增不减的参与累积（prd §7.6a；不可花） */
  points: number
  streak: StreakView
}

/**
 * ⭐ 一个 CEFR 等级的金句参与统计（prd §7.10）。
 *
 * ⚠️ 只统计**已确认**的参与；`minScore/maxScore` 是这些句子的**已确认最佳分**的
 *    min / max（不是历次提交的极值）。没有参与的档也返回：count=0、两个分数都是 null。
 */
export interface ProfileLevelStat {
  level: ArticleLevel
  count: number
  minScore: number | null
  maxScore: number | null
}

/**
 * ⭐ 个人主页「近 7 日表现」的折线数据。
 *
 * 7 个北京时间自然日（旧→新，最后一天是今天）；数值是当天获得的积分。
 * ⚠️ `viewer` 只有「看的人已加入且不是本人」时才有；匿名 / 看自己时为 null ——
 *    null 与 `[0,…]` 不同：前者是不该画第二条线，后者是画一条贴着 0 的线。
 */
export interface ProfileWeekly {
  days: string[]
  owner: number[]
  viewer: number[] | null
}

/**
 * ⭐⭐ 「个人主页」的数据 —— 按**用户 id** 取一份（GET /api/profile/:id，公开）。
 *
 * ⚠️ 内容对所有人都一样；只有三样按「看的人」变化：`isSelf`、`isFollowing`、
 *    `weekly.viewer`。`isFollowing` 对本人 / 匿名恒 false；viewer 序列绝不含别人的分数。
 * ⚠️ 这是**公开数据**：能量、账号状态、openid 这些不给；饼干可用余额随概要统计卡公开
 *    （2026-12-29 用户定：与用户面板三张统计卡一致）。
 */
export interface UserProfileResponse {
  /** 用户 id —— 拼分享路径用：/pages/profile/profile?u=<id> */
  id: number
  nickname: string | null
  avatarUrl: string | null
  /** ⭐ 个人简介（users.bio；null = 没填 / 已清空；页面只在其非空时展示） */
  bio: string | null
  /** 连续朗读天数（服务端现算的视图，不是库里那一列） */
  streakDays: number
  /** 朗读金句数：已确认的已出分去重句子数 */
  conqueredCount: number
  /** ⭐ 积分：只增不减的参与累积（prd §7.6a；不可花） */
  points: number
  /** ⭐ 饼干：累计获得 / 可用余额（与用户面板统计卡同一份口径） */
  cookies: CookieView
  /** 我关注了多少人（主页主人的关注数） */
  followingCount: number
  /** 多少人关注了主页主人 */
  followerCount: number
  /** 看的人有没有关注主页主人（本人 / 匿名恒 false） */
  isFollowing: boolean
  /** 看的人是不是主页主人（匿名恒 false） */
  isSelf: boolean
  weekly: ProfileWeekly
  /** A1→C2 固定六档 */
  levelStats: ProfileLevelStat[]
}

/** ⭐ PUT / DELETE /api/user/follows/{userId} 的响应（幂等；计数为请求之后的权威值） */
export interface FollowStateResponse {
  userId: number
  following: boolean
  followerCount: number
}

/* ---------- ⭐ 站内通知（prd §7.13，2026-12-27 定） ---------- */

/** 做出动作的人（列表展示头像 / 昵称；avatarUrl 仍是云 fileID，端侧换址） */
export interface NotificationActor {
  id: number
  nickname: string | null
  avatarUrl: string | null
}

/**
 * 通知的点击去向 —— 端侧只按 `type` 拼路由，不按 `kind` 写分支。
 * `profile` 去通知发出者的主页（用户就是 actor）；`article` 去句子详情；
 * `leaderboard` 去本句排行榜；`home` 回首页并锁定到该句；`energy` 去能量页。
 * `articleId` 只有 article / leaderboard / home 有。
 */
export interface NotificationLink {
  type: NotificationTargetType
  articleId: string | null
}

/** ⭐ 通知中心的一条（`GET /api/user/notifications`） */
export interface NotificationItem {
  id: number
  /** 类型 key，来自 shared 的 `NOTIFICATION_TYPES` 目录（当前 like / follow / read / overtake / energy） */
  kind: NotificationKind
  /**
   * 主文案后缀（服务端按目录解析，端侧只拼在昵称后）。
   * 端侧**不自带**一份文案映射：新增类型不用发版，只要用通用字段渲染。
   * 含动态名次的类型（如 `overtake`）已由服务端按事件时快照填好。
   */
  actionText: string
  /** 点击去向（服务端按目录解析） */
  link: NotificationLink
  /** 系统通知（如能量补发到账）没有发出者：actor 为 null，端侧不显示头像 / 昵称 */
  system: boolean
  actor: NotificationActor | null
  /** 关联句子（follow 没有） */
  articleId: string | null
  /** 句子原文（follow 没有；句子下架后仍给原文） */
  articleText: string | null
  /** 被赞的参与记录（只有 like 有） */
  participationId: string | null
  /** 通知产生的时刻（ISO） */
  createdAt: string
  /** 收件人读没读（与 kind='read' 的「读了句子」无关） */
  read: boolean
}

/** 通知列表 + 未读数（倒序游标分页：cursor = 上一条的 id） */
export interface NotificationListResponse {
  items: NotificationItem[]
  /** 下一页游标：把最后一条 id 当 cursor 传回；null = 到底了 */
  nextCursor: number | null
  unreadCount: number
}

/** `GET /api/user/notifications/unread-count` 的响应 */
export interface NotificationUnreadResponse {
  unreadCount: number
}

/** `POST /api/user/notifications/read` 的响应（这次标记之后的权威未读数） */
export interface NotificationReadResponse {
  unreadCount: number
}

/**
 * ⭐ 「我的挑战」列表里的一条（GET /api/user/challenges）。
 *
 * ⚠️ 它**不是** SubmitResponse：列表只要够认出「这是哪一次」+ 一眼看到分数，
 *    把榜单、逐词明细也带上会让响应大好几倍，而列表根本不用。
 */


/**
 * ⭐ 一段**用户录音**的可播地址 —— 与 AudioRef 同构，只是字段名叫 src 而不是 full。
 *
 * ⚠️ 两条通道各有一套，客户端那侧只有一处分支（lib/audio/standard.ts 已处理）：
 *      · 'cloud' —— 云存储 fileID，客户端用 wx.cloud.getTempFileURL 换地址。
 *        云开发通道**不需要配 downloadFile 合法域名**，真机正式版才播得响。
 *      · 'http'  —— 服务端路径（本机联调，客户端自己拼 BASE_URL）。
 * ⚠️ 地址从**开放接口**发出来（GET /api/challenge/:sid 与 /:sid/audio）：
 *    音频可见性由**入口**决定，不再分「本人接口 / 公开接口」两条路。
 *    分享卡片（群聊 / 个人聊天 / 通知）的链接本身就是凭据（sid 是 SUBMISSION_ID_LENGTH 位 hash）。
 */
export interface SubmissionAudioRef {
  kind: 'cloud' | 'http'
  src: string
}

/** GET /api/challenge/:sid/audio —— 拿一段录音的可播地址（audio 为 null = 音频不在了） */
export interface SubmissionAudioResponse {
  audio: SubmissionAudioRef | null
}

/**
 * ⭐ 「参与场次」里的一条 —— **一句 = 一个竞技场 = 一场**。
 *
 * ⚠️ 一条记录对应「我对这一句的全部战绩」，不是一次提交：
 *    同一句读十次，这里仍然只是一条（次数在 attempts 里）。
 */
/**
 * ⭐ **一个薄弱词**（竞技档案上**累计**的结构化事实）。
 *
 * ⚠️⚠️ 这是**事实** —— 由 submissions 的逐词分聚合而来（确定性、可重算）。
 */
export interface WeakPoint {
  /** 词（含标点，与 `words[].text` 同一套切法） */
  word: string
  /** 在这句上累计被记了几次 */
  count: number
  /** 见过的**最低分**（分越低越差） */
  lowest: number
  /** 最近一次的错法（`漏读` / `读错` / `多读了` / `回读`；正常就不给） */
  dp?: string
}

export interface ParticipationRecord {
  /**
   * ⭐ **这一行的地址** = `sha256(userId + ':' + articleId)` 前 24 位十六进制（见 db/schema.ts）。
   * ⚠️ 它是**派生值**，所以整表重建后不变 —— 分享出去的链接不会指到别人身上。
   */
  id: string
  /**
   * ⭐ **这一行是谁**（用户 id）—— 分享出去的战绩要回查昵称 / 头像（`GET /api/profile/{id}`）。
   * ⚠️ 它本来就公开（榜单 / 参与者列表都给 userId），不是新的隐私面。
   */
  userId: number
  articleId: string
  /**
   * ⭐⭐ **这一句累计赚到的饼干**（与 `users.cookies` 同一套口径）。
   *
   * ⚠️ 它是这条参与下**已出分** submissions 的 `cookies_earned` 之和（口径与 `attempts` 一致）。
   * ⚠️ 公开接口也带着它：饼干本来就是公开数据（个人主页就展示）。
   */
  cookies: number
  /**
   * ⭐⭐ **词表快照**（与 `ArticleDetail.words` 同形：原词含标点 + 音标 / 重音 / 音节 / 释义 / 技巧）。
   *
   * ⚠️⚠️ 它**同时就是原文**：`words[].text` 含标点，用空格拼起来就是那句话 ——
   *    所以这里**没有 `text` 字段**（2026-09 改）：原文是派生值，
   *    端侧要显示句子就 `words.map(w => w.text).join(' ')`。
   *    服务端也不再存 `text` 列（同一件事两份数据，还闹出过"空数组 ⇒ 词数显示 0"的 bug）。
   * ⚠️ 这是**当时那一份**的快照：句子改过 / 下线，历史卡片照样自足。
   */
  words: ArticleWordItem[]
  /** ⭐ **连读标注快照**：`links[i]` 描述 `words[i]` 与 `words[i+1]` 之间；空串 = 不连。 */
  links: string[]
  /** 我在这一句上已确认挑战了几次（未确认不算；同句多次确认会累计） */
  attempts: number
  /** 最高分 / 最低分（都是拿到分的那些提交） */
  bestScore: number
  worstScore: number
  /** 我在这一句上的名次与参与人数（按最高分排） */
  rank: number
  participantCount: number
  /** 最近一次挑战的时间（ISO）—— 列表按它倒序 */
  lastAt: string
  /**
   * ⭐ **达到当前最高分的时刻**（ISO）—— 战绩卡上的「X前上榜」。
   *    ⚠️ 不是 lastAt（最近一次参与）；老数据缺 reached_at 时服务端退 lastAt。
   */
  reachedAt: string
  /** ⭐ 这条参与记录被点赞的次数（公开聚合值；与排行榜行的 likeCount 同一口径） */
  likeCount: number
  /**
   * ⭐ 这条参与的录音是否允许别人在榜单收听（`participations.show_recording`）。
   * 只影响榜单点听；带语音分享的 audio=true 回流不受影响；本人接口不受影响。
   */
  showRecording: boolean
  /**
   * ⭐ **兜底原文** —— **只在词表快照为空时才有这个字段**（内容缺口）。
   *
   * ⚠️⚠️ 正常行**没有它**：句子由端侧从 `words` 拼
   *    （`words.map(w => w.text).join(' ')`），服务端**不再存 text 列**。
   *    但确实有内容的 `articles.words` 是空数组 —— 那种行端侧拼不出任何字，
   *    于是读取时现取一次 `articles.text` 带上（**不落库**）。
   * ⚠️ 端侧判据：`text ?? words.map(...).join(' ')`。
   */
  text?: string
  /** ⭐ 视觉主题（保留字段，本页暂不消费） */
  theme: ArticleTheme | null

  // ── ⭐⭐ 竞技档案（2026-10-15 起它不再是"纯派生索引"，见 prd §7.2）────────
  /**
   * ⭐⭐ **被采纳的那份录音**（= 这句上读得最好那一次的语音）。
   *
   * ⚠️ 全站只留这一份：没被采纳的成绩单，它的语音在确认那一刻就删了。
   * ⚠️ 分享详情只在显式带 `audio=true` 时下发 audio；榜单音频接口另受该条参与的
   *    `showRecording` 开关控制，关闭后返回空音频。带语音分享回流直接用详情下发的 URL 播放，
   *    不受该开关影响。本人看自己的走 `/api/user/*`，那里不受该开关限制。
   *    公开详情在 `audio=false`（默认）时也不下发，避免无授权扩散。
   */
  audio: { url: string; durationMs: number } | null
  /** ⭐ 五维明细（被采纳那一份的；与 `SubmitResponse.parts` 同形） */
  scoreParts: ScoreParts | null
  /** ⭐ 四维明细（准确/流利/标准/完整；被采纳那一份的，老数据没有就是 null） */
  dimensions: ScoreDimensions | null
  /** ⭐ 被采纳那份提交的 id —— 列表里的播放钮按它取音（recording-player） */
  bestSubmissionId: string
  /** ⭐ 被采纳那份的逐词分（卡片逐词上色用；老数据没有就是 null） */
  wordScores: WordScore[] | null
  /** ⭐ 被采纳录音的时长（毫秒；0 = 没有）。本地存储没有 audio.url，但时长有 */
  bestDurationMs: number
  /** ⭐ 累计薄弱词汇（**结构化事实**，由 submissions 聚合；不是 AI 说的） */
  weakPoints: WeakPoint[]
  /**
   * ⭐⭐ 这一句上**待确认**的那份成绩单（没有就是 null）。
   *
   * ⚠️⚠️ 判据就是**参与行上的 `pending_submission_id` 指针**：有值 = 这一句有待确认的
   *    成绩单（指针指向的那条提交），为空 = 没有待确认。每次提交出分把这一条的 ID
   *    写进指针；用户点「更新最佳」或「保留最佳」确认后清空指针。
   *    **不是**从 submissions 里挑「最近的未确认」—— 那会确认掉指针那条后，
   *    又把历史上别的未确认提交重新翻出来。
   */
  pendingSubmissionId: string | null
  /** ⭐ 待确认那一把的分数（null = 没有 / 还没出分） */
  pendingScore: number | null
}

export interface ParticipationsResponse {
  items: ParticipationRecord[]
  /** 我的参与记录总数（分页前）—— 端侧据此判断还有没有下一页 */
  total: number
}

/**
 * ⭐ **参与战绩卡的小程序码**（`GET /api/participation/{id}/wxacode`，公开）。
 *
 * ⚠️ 服务端拿 `wxacode.get` 现场生成（path 固定为
 *    `pages/index/index?participation=<id>`（带语音时 `&audio=true`）），返回图片 base64（`is_hyaline:true` 时是透明底 PNG）：
 *    客户端要写成本地临时文件才能进 canvas（小程序 canvas 不认 data URI）。
 * ⚠️ 按参与 id 缓存（微信这个接口有总量上限，重复分享不该再生成一张）。
 */
export interface WxacodeResponse {
  /** 图片的 base64（不带 data URI 前缀） */
  base64: string
}

/* ------------------------------------------------------------------ */
/* ⭐ 词典（`GET /api/dict/:word`）与生词本（prd §7.12）                 */
/* ------------------------------------------------------------------ */

/** 英美音标（不带斜杠，词典原样） */
export interface DictPhonetic {
  us: string
  uk: string
}

/** 词形变体：`复数 → opportunities` / `比较级 → more resilient` */
export interface DictVariant {
  name: string
  value: string
}

/** 一条双语例句 */
export interface DictExample {
  en: string
  zh: string
}

/** 词典发音（英美两条；`null` = 还没存到我们的存储里） */
export interface DictAudioRefs {
  us: AudioRef | null
  uk: AudioRef | null
}

/**
 * ⭐ **一个词的词典视图** —— 服务端已解析、端上直接渲染的形状。
 *
 * ⚠️ 它不是"有道响应的镜像"：只留展示需要的字段（原始响应 30–200KB/词，
 *    存下来没有意义）。字段可能为空（词典不给）—— 空就是空，不补默认值。
 */
export interface DictEntryView {
  /** 用户查的词（小写；屈折形按用户看到的形保存） */
  word: string
  /** 词典归并后的原形（`seashells` → `seashell`；查不到就是 word） */
  headword: string
  phonetic: DictPhonetic
  /** 全部义项（已按「；」拆条） */
  senses: string[]
  variants: DictVariant[]
  /** 双语例句（最多 3 条） */
  examples: DictExample[]
  /** 助记（谐音 / 词根，最多 2 条；词典没有就是空数组） */
  mnemonics: string[]
  /** AI 释义（纯文本；没有就是空串） */
  aiDefinition: string
  /**
   * ⭐ 英美发音（我们自己的静态存储；`null` = 这条还没存）。
   * ⚠️ 新增词条时服务端会从有道拉一次并存进对象存储，之后不再依赖有道。
   */
  audio: DictAudioRefs
  /** 抓取时间（ms） */
  fetchedAt: number
}

/** 查词结果 —— `entry: null` 是"词典里没有"，不是失败 */
export interface DictLookupResponse {
  entry: DictEntryView | null
}

/** 生词本里的一行 */
export interface VocabItem {
  word: string
  headword: string
  phonetic: DictPhonetic
  /** 第一条义项（列表只展示这一条；完整义项在词卡/复习卡里） */
  meaning: string
  mastered: boolean
  /** 下次复习的精确时刻（ms） */
  dueAt: number
  intervalDays: number
  repetitions: number
  lapses: number
  createdAt: number
}

export interface VocabListResponse {
  items: VocabItem[]
  total: number
  /** 按 SM-2 此刻已到期的词数（= 首页待复习数 / 复习入口可复习的词数） */
  dueCount: number
  masteredCount: number
}

/** 用户面板/生词本页顶部要的几个数（不拉整个列表） */
export interface VocabSummaryResponse {
  total: number
  dueCount: number
  masteredCount: number
}

/** 「这个词在不在我生词本里」 */
export interface VocabStatusResponse {
  word: string
  added: boolean
  mastered: boolean
}

/** 加入 / 移出 */
export interface VocabToggleResponse {
  word: string
  added: boolean
}

export interface VocabRemoveResponse {
  word: string
  removed: boolean
}

export interface VocabMasterResponse {
  word: string
  mastered: boolean
}

/**
 * 一张复习卡。
 *
 * ⚠️ 正面只给 `senses`（中文释义）与 `options`（4 个英文词），
 *    `word` 是答案 —— 端侧**必须等用户选完再揭示**。
 * ⚠️ 选项由服务端生成（不让端侧各挑各的），顺序已打乱。
 */
export interface VocabReviewCard {
  word: string
  headword: string
  phonetic: DictPhonetic
  senses: string[]
  variants: DictVariant[]
  examples: DictExample[]
  mnemonics: string[]
  /** 英美发音（静态存储；null = 没存到，端侧回退直连/TTS） */
  audio: DictAudioRefs
  /** 4 个英文词（含正确答案；池子不够时可能少于 4 个） */
  options: string[]
}

export interface VocabReviewSessionResponse {
  /** ⭐ 服务端签发的场次 id；提交答案与整场结算都必须带它 */
  sessionId: string
  /** 已到期的未掌握生词里按 dueAt 最早取出的前 20 个 */
  cards: VocabReviewCard[]
}

/** 提交一次答题后的结果（服务端是正确答案与奖励的唯一权威） */
export interface VocabReviewResult {
  word: string
  correct: boolean
  nextDueAt: number
  intervalDays: number
  ease: number
  repetitions: number
  lapses: number
  /** 答完这一题后还剩多少到期词（结算页/进度用） */
  dueRemaining: number
}

/**
 * ⭐ **一次复习会话的结算结果**（`POST /api/user/vocab/review/settle`）。
 *
 * ⚠️ 复习只发**积分**、不发饼干（用户 2026-12-23 定，prd §7.6a / §7.12）；
 *    积分是**整场复习完成后一次性结算**的，不是每答一题发一次 —— 所以这个类型只在结算接口出现。
 * ⚠️ 规则：每个**答对**的词 `POINTS_PER_CORRECT_WORD`（2）分、答错 0；
 *    按词数算，不按正确率、不设上限；任何复习模式都按同一规则；
 *    同一场重复结算幂等（不会重复发）。
 */
export interface VocabSessionSettleResult {
  /** 这一场拿到的积分（0 = 全错 / 没题） */
  pointsEarned: number
  /** 结算后的当前积分总数（服务端账本汇总；积分 Flash 文案「您的总积分已更新为{总额}」用） */
  pointsTotal: number
  /** 这一场答对的词数（用于总结） */
  correctWords: number
  /** 这一场一共答了多少词 */
  totalWords: number
  /** 每个答对的词多少积分（2） */
  pointsPerCorrectWord: number
}
