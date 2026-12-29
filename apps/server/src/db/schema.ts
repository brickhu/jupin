import { sql } from 'drizzle-orm'
import {
  mysqlTable, int, bigint, varchar, boolean, datetime, decimal, double, text, json, index, uniqueIndex, primaryKey,
} from 'drizzle-orm/mysql-core'
import {
  ARTICLE_ID_LENGTH,
  PARTICIPATION_ID_LENGTH,
  SUBMISSION_ID_LENGTH,
  type ArticleTheme,
  type ArticleCoverRecord,
  type ArticleWordItem,
  DEFAULT_LANG,
  type ArticleAudioRecord,
  type ArticleLevel,
  type ArticleTips,
  type WeakPoint,
  type DictExample,
  type DictVariant,
} from '@jushuo/shared'

/**
 * 数据模型（与用户对齐后的最终版）。
 *
 * ⭐ 命名原则：**「竞技场」是抽象概念，不落到表名上**。
 *    朗读单元直接叫 articles；提交记录叫 submissions。
 *
 * ⭐ 内容不入库：articles 只是**索引**——正文 / 技巧 / 标准音都是静态资源引用，
 *    库里只留「能被索引和排序」的字段（排期 / 竞技统计）。
 *
 * ⚠️ 分类已经**整体下线**；难度作为**正文属性**重新加回来了
 *    （写在 content/articles/*.json 里，见 shared/level.ts）。
 *
 * ⭐ **难度只有一个档位**（difficulty）—— 但判的时候要分**三个判据**想：
 *    词汇及句式（×5）/ 发音（×3）/ 句子长度（×2），各 1–6 分（与 CEFR 六档对应）。
 *    判据是**判据**，不是字段（2026-09 用户纠正）：用户看到的是一枚徽章 + 一句「难在哪」。
 *    合成规则（**算术在代码里**，见 shared/level.ts）：
 *      score = (5×词汇 + 3×发音 + 2×长度) / 10（1–6）→ **四舍五入到整数**：
 *      1 A1 / 2 A2 / 3 B1 / 4 B2 / 5 C1 / 6 C2（切分点 1.5 / 2.5 / 3.5 / 4.5 / 5.5）
 *      ⚠️ 不是 [3,4) 就算 B2 —— 词汇只到 A2（2）的句子光靠发音顶多是 B1。
 *    ⚠️ 三个判据分记在正文 JSON 的 `scores` 里 —— 那是为了让档位**能被代码验算**，不进这一列。
 *
 * ⭐ 难度**另有一份派生索引**：articles.difficulty（标签的派生表已删，见下面那段说明）。
 *    · **真相永远是正文 JSON**；这两处只是「能被 SQL 筛选 / 排序」用的副本；
 *    · 由 services/article-index.ts 的 syncArticleIndex 从正文物化（幂等）；
 *    · 内容改了要重跑（CLI 的 reindex；导入 / 新增句会自动跑）。
 *    ⚠️ 不要手写这三处 —— 与正文不一致时，以正文为准重跑 reindex。
 *
 * 📌 注释里说的「正文 JSON」= content/articles/<id>.json；「档位」= 0 A1 / 1 A2 / 2 B1 / 3 B2 / 4 C1 / 5 C2。
 *    历史迁移 0003 / 0004 是当年分类那两列的删除过程。
 *
 * ⚠️ MySQL 的 DATETIME 不存时区 —— 全链路按 UTC 读写（见 db/index.ts 的 timezone 设置）。
 */

export const users = mysqlTable('users', {
  id: int('id').autoincrement().primaryKey(),
  openid: varchar('openid', { length: 64 }).notNull().unique(),
  unionid: varchar('unionid', { length: 64 }),
  nickname: varchar('nickname', { length: 64 }),
  avatarUrl: varchar('avatar_url', { length: 512 }),

  /** 性别：'male' | 'female'；null = 未填 */
  gender: varchar('gender', { length: 16 }),
  /** 年龄（岁）：6–120；null = 未填 */
  age: int('age'),
  /** 简介：最多 200 字；null = 未填 */
  bio: varchar('bio', { length: 200 }),


  /** 账号状态：normal | banned | deleted（防刷只有「当日暂停」是不够的，需要长期维度） */
  status: varchar('status', { length: 16 }).notNull().default('normal'),

  /**
   * ⭐⭐ **能力等级**（1=A1 … 6=C2）—— 播放列表做"难度匹配"的唯一输入。
   *
   * ⚠️ 由**真实成绩**推出来，不让用户选：取"该难度上平均分最接近 82"的那一档
   *    （见 services/user-level.ts）。样本不足时给 2（A2）。
   * ⚠️ 存成列而不是每次算：播放列表每次补货都要读它，join 一次 participations 太贵。
   */
  level: int('level').notNull().default(2),

  /** ⭐ 冗余会员到期时间 —— 「是不是会员」是热判断，不值得每次 join subscriptions */
  memberUntil: datetime('member_until', { mode: 'date', fsp: 3 }),

  // ⚠️ 这里原来有一列 next_free_at（24 小时滚动冷却的"下次可免费提交时间"）。
  //    冷却已下线，改成「**每句额度**（免费 1 次 / 付费 20 次）+ 固定间隔 2 分钟」——
  //    额度**从 submissions 现算**，不在 users 上存副本：
  //    存了就是第二份真相，而它必然和 submissions 漂移
  //    （补签、删记录、迁移，任何一次都会让两者对不上）。
  //    见 services/quota.ts 与迁移 0012。

  /** 无效提交计数（防刷） */
  invalidCount: int('invalid_count').notNull().default(0),
  invalidDate: varchar('invalid_date', { length: 10 }),

  // ----------------------------------------------------------------
  // ⭐ Streak（连续朗读天数）—— 做减法后的三条核心之一
  //
  // ⚠️ 这四个字段是**用户资产**，规则全部集中在 shared/streak.ts 的纯函数里，
  //    路由只负责「读出来 → 交给纯函数 → 写回去」。
  //    任何把跨天判断写进路由的改动都会让这套数字没法单测，也就没法信任。
  // ----------------------------------------------------------------
  /** 当前连续天数 */
  streakDays: int('streak_days').notNull().default(0),
  /**
   * 历史最长连续天数 —— **只增不减**。
   *
   * ⚠️ 等级徽章已整体废除（见 docs/design/growth-and-energy.md），
   *    它现在的用途只剩展示（我的主页上的「历史最长」）。
   * ⚠️ **坚持不懈用的是 streakDays 的跨档，不是它** —— 跨档是事件，只发生一次；
   *    拿 streakBest 判会变成「到过就永远算」，那是另一回事。
   */
  streakBest: int('streak_best').notNull().default(0),
  /** 最后一次计入 streak 的自然日 'YYYY-MM-DD'（北京时间）。never read 时为 null */
  lastReadDate: varchar('last_read_date', { length: 10 }),

  // ⚠️ 这里原来有一列 freeze_count（解冻卡的**计数器**）。
  //    现在删掉了，两个原因：
  //      ① 解冻卡要**有效期**，"手上还有几张"已经不是一个整数能表达的（每张卡有自己的到期日）
  //         ⇒ 当时改成了一张卡一行（unfreeze_cards）
  //    ⚠️ 2026-10 那张表也删了（解冻卡整体作废，改成花饼干补签 / 整段修复，prd §7.8）
  // ⚠️ 这里原来有一列 unfreeze_marker_streak（"上次发解冻卡时的 streakDays"）。
  //    2026-10 随解冻卡整体删除：断档不再用道具补，而是**花饼干补签 / 整段修复**（prd §7.8），
  //    于是"发卡事件"这个概念本身没了。

  // ----------------------------------------------------------------
  // ⭐ 饼干（🍪）—— 全站**唯一**的累计值（规格：prd §7.6）
  //
  // ⚠️ 结构与能量**完全一样**：余额是缓存，真相在 cookie_ledger 的流水里，
  //    两者必须**在同一个事务里**写（分开写一定会漂移，而"余额和流水对不上"
  //    是最难查的一类问题）。
  // ⚠️ 「累计获得」**不存列**：从流水里按 delta > 0 求和即可。
  //    它只在个人主页出现一次，SUM 的代价可以接受；多存一列就多一处会漂移的地方。
  // ----------------------------------------------------------------
  /** 可用饼干（可花；累计获得见 cookie_ledger） */
  cookies: int('cookies').notNull().default(0),

  // ----------------------------------------------------------------
  // ⭐ 能量值（替代"每天 N 次挑战机会"）
  //
  // ⚠️⚠️ 与旧的额度**最大的结构差别**：额度每天重置、可以从 submissions 现算；
  //    能量**跨天留存**（昨天剩的点数今天还在），所以必须落库。
  //    但余额是**缓存**，真相在 energy_ledger 的流水里，两者必须同事务写。
  // ----------------------------------------------------------------
  /** 能量余额（百分比 0–100；每次挑战 20%、每日补足到 100%） */
  energy: int('energy').notNull().default(0),
  /** 最后一次"补足"的日期 'YYYY-MM-DD'（惰性 + 幂等，见 growth-and-energy.md 2.3） */
  energyDate: varchar('energy_date', { length: 10 }),
  /**
   * ⭐ **无限能量包的截止时间**（null = 没有无限能量）。
   *
   * ⚠️⚠️ 它是**时间窗口**，不是"把 energy 加满"：截止前服务端不扣能量、不写流水
   *    （见 services/energy.ts 的 holdChallengeEnergy），到期后自动回到余额制。
   *    ⇒ 判据只有这一列，**不要**再从 energy 余额反推（余额在生效期内毫无意义）。
   * ⚠️ 叠加购买从**现有截止日**往后续（见 shared/energy-pass.ts 的 energyPassEndAt）。
   */
  energyInfiniteUntil: datetime('energy_infinite_until', { mode: 'date', fsp: 3 }),

  // ----------------------------------------------------------------
  // ⭐ 今日推荐窗口（2026-09 用户定的口径：**以用户为单位，每 24 小时换一次**）
  /**
   * ⭐ **「今日推荐」的两列已删除**（用户 2026-12-05 定）。
   *
   * 它们曾经是"一天一句"的窗口状态（`today_article_id` + `today_assigned_at`），
   * 而那个功能与"个性化播放列表"是两套推荐并存 ⇒ 整个删掉（迁移 0082）。
   * ⚠️ 别再把它加回来：需要"今天读哪句"的地方，表达成
   *    "按某个 seed 取播放列表的第一条"（见 services/playlist.ts）。
   */

  // ----------------------------------------------------------------
  // ⭐ 虚拟支付要用的登录态
  // ----------------------------------------------------------------
  /**
   * ⭐ 登录态 session_key —— 虚拟支付的**用户态签名**要用它。
   *
   * ⚠️ 它只能从 auth.code2Session 拿到。而线上主通道是 callContainer
   *    （openid 由网关注入）——**那条路上没有 session_key**。
   *    所以下单前允许端侧补一个 wx.login 的 code，服务端换一次再落库
   *    （见 routes/auth.ts 的 /session 与 routes/shop.ts 的提示）。
   *
   * ⚠️ 它是**敏感凭证**（等同于登录态）：只存库、绝不下发，
   *    也不要写进日志。
   * ⚠️ 会过期：微信侧报 -15007 时重新换一次即可。
   */
  sessionKey: varchar('session_key', { length: 64 }),
  /** session_key 的获取时间 —— 微信不给过期时间，只能按新鲜度自己估 */
  sessionKeyAt: datetime('session_key_at', { mode: 'date', fsp: 3 }),

  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [

  /**
   * ⭐⭐ **用户目录的两种排序**（`GET /api/users`）—— 与上面三个同理：
   *    没有索引时 `ORDER BY ... LIMIT 50` 是**全表扫 + filesort**。
   *
   *  · `sort=joined`（默认）：`ORDER BY created_at DESC, id DESC`
   *    ⇒ 升序索引 `(created_at, id)` **倒着扫**就是这两个 DESC，不需要降序索引。
   *  · `sort=energy`：`ORDER BY energy DESC, id ASC`（并列先来的在前）
   *    ⇒ 混合方向，必须**降序索引** `(energy DESC, id ASC)`。
   */
  index('users_created_at_idx').on(t.createdAt, t.id),
  index('users_energy_idx').on(sql`${t.energy} DESC`, t.id),
])

/** 朗读单元（文章 = 句子）。内容走静态资源，这里只放索引与竞技状态/统计 */
export const articles = mysqlTable('articles', {
  /**
   * ⭐ 文章 ID = **内容 hash**（`sha256(text)` 的十六进制**前 ARTICLE_ID_LENGTH 位**）。
   *    content-addressed：同一段文本在任何环境都是同一个 ID；
   *    内容一改就是**新文章**（老提交/排期仍指向老正文，逐词对齐不会被改后的正文带偏）。
   *    ⚠️ 长度是 16（64 bit）—— 取多少、为什么，写在 shared 的 constants。
   */
  id: varchar('id', { length: ARTICLE_ID_LENGTH }).primaryKey(),
/**
   * ⚠️⚠️ 这里**曾经有一列 `content_json`**（正文的静态路径），已删除。
   *
   *    它是**第二个真相**：两个写入方（后台发布 / 部署灌库）都写
   *    `'/content/articles/' + id + '.json'`，而这个式子里的 id 就是内容 hash ——
   *    路径**完全可推导**（见 services/content.ts 的 contentPathOf）。
   *    存下来的唯一后果是：它能跟 id 漂移，而没有任何东西检查两者一致。
   *
   *    当初加它的理由是「正文将来可能放 CDN 绝对地址」。但 CDN 会镜像同一套
   *    相对路径，变的只是**根**（STATIC_ROOT / CDN base），不是每条记录的路径 ——
   *    所以这个理由也不成立。
   */
  /**
   * ⚠️⚠️ 这里**曾经有一列 `tips_json`**（朗读技巧 JSON 地址），已删除。
   *
   *    它和 content_json 是同一种病：一个**没有任何写入方的声明**。
   *    技巧流水线一直没建，全仓库没有一处读、也没有一处写（spec.md 自己都标着
   *    「该流水线未建，全链路没人读写」）。JSON 地址又是 `content/tips/<id>.json`
   *    这种完全可推导的形状 —— 真做起来也该按 id 推导，不该存。
   *    ⇒ 与其留一列等人去猜「它是不是有用」，不如删掉；要用时按 id 推导即可。
   */
  /**
   * ⭐⭐⭐ **正文 —— 拆成列存在 articles 上**（2026-09 用户定：内容只走 admin，且一列 = 一个事实）。
   *
   * ⚠️⚠️ 这里**曾经是一整列 JSON `content`**，已拆散（迁移 0045）。为什么不继续用 JSON：
   *    · 一份 JSON 里混着"根数据"（text）与"派生值"（difficulty / tags）与"完全重复"（id）；
   *    · 数据库看不见里面的字段 —— 想按难度筛、想给译文建全文索引都做不到；
   *    · 改一个字段要整份读改写（并发下是丢更新的经典形态）。
   *    ⇒ 现在一列一个事实，下面每一列都标了"它是源还是派生"。
   *
   * ⚠️ 只把**结构化的列表**留成 JSON 列（words / links / scores / tags）：
   *    它们是与这一行**一对多、按顺序**的东西，拆成表要么丢掉下标语义、
   *    要么每次读都多一次 join，而实际查询从来只按 article_id 整取。
   */
  /**
   * ⭐ **句子原文** —— 这道题的根，评分时的参考文本。
   * ⚠️ 它是**一切派生值的源头**：词表由它切出、字数/判据由它算。
   */
  text: text('text'),
  /**
   * ⭐ **这句话是谁说的**（句尾署名，如 `— Rumi` 里的 `Rumi`）—— 可为空。
   *
   * ⚠️ 它是内容字段，**不参与 `articleId`**（id 仍只由 `text` 算）——改署名不算换句子。
   * ⚠️ 正文 `text` 里不再带句尾署名；老句 `author = null`，不回溯、不猜。
   */
  author: varchar('author', { length: 64 }),
  /** 译文（运营可改；与原文一样属于"内容本身"） */
  translation: text('translation'),
  /**
   * ⭐ **语言（ISO 639-1）** —— 这条句子是什么语言（`en`；将来 `ja`）。
   *
   * ⚠️ 入库后**不可改**：语言一变，切词 / 词表 / 难度刻度 / 音色 / 时间轴全要换，
   *    那等于另一条内容（同"改正文 = 新句"）。
   * ⚠️ 只存语言、不存地区（`en`，不是 `en-US`）：口音/音色属于**发音角色**，不是语言。
   */
  lang: varchar('lang', { length: 8 }).notNull().default(DEFAULT_LANG),

  /**
   * ⭐ **挑战宣言**（给用户看的第一句，≤18 字，不带末尾标点）。
   * ⚠️ 分享卡标题要用它（客户端拼「朗读挑战:」+ 它），所以字数上限是硬的。
   */
  challenge: varchar('challenge', { length: 64 }),
  /**
   * ⭐ **学习建议**：新句是 `schemaVersion: 1` 的结构化知识点（grammar / reading / lexis）；
   *    存量老句可能是 `{ kind, text }[]` 旧数组 —— 读取方按形状分支，写入方不再生旧形状。
   *
   * ⚠️ 派生内容（LLM 生成、可原地更新），只在详情下发；不进卡片、不参与评分。
   */
  tips: json('tips').$type<ArticleTips>(),
  /**
   * ⭐ **这句该怎么念** —— 一句自然语言指令（≤200 字符，规则见 shared/instruction.ts）。
   *
   * ⚠️ 它不是文案、不展示给用户：**只喂给 TTS**（合成时作为 `instruction` 参数），
   *    决定这句标准音是"平实地念"还是"带一点鼓励的笑意"。
   * ⚠️ 可空：老内容没有指令，也不补默认 —— 空着就是不加指令（中性朗读）。
   * ⚠️ 改它**不需要换句子**（附属列，和 challenge / advice 一样可原地更新），
   *    但要**重新合成这句的标准音**才听得出来。
   * ⚠️ 两个口音（英/美）**共用这一条指令**，差别只在音色（prd §8.2）。
   */
  instruction: varchar('instruction', { length: 200 }),
  /**
   * ⭐ **词表**（`ArticleWordItem[]`，朗读页逐词显示与点按的全部数据）——
   * 结构与顺序都属于内容：`words[i]` 与正文里第 i 个词对齐。
   */
  words: json('words').$type<ArticleWordItem[]>(),
  /**
   * ⭐ **词间连读标注**，与 words 一一对应（`links[i]` 描述 words[i] 与 words[i+1] 之间；
   * 空串 = 这里不连）。长度必须是 `words.length - 1`。
   */
  links: json('links').$type<string[]>(),
  /**
   * ⭐⭐ **这一句的全部可播文件**（`ArticleAudioRecord[]`）：
   *     `[{ voice, key, durationMs, timing }]`。
   *
   * ⚠️⚠️ **timing 跟着音频文件走**（2026-12-08 用户定）：谁在念，就用谁的那份
   *    逐词时间戳 + 响度包络；一个句子可以有多个音色（英音/美音/将来别的角色）。
   * ⚠️ 为什么是 JSON 列而不是子表：它天然是**同类集合**（与 words/tags 同理），
   *    读详情本来就只读一行；写入只有管理台（单线程）。
   *    将来真需要"按音色查全库"再升表。
   * ⚠️ 空数组 = 没有标准音（客户端据此隐藏播放入口）。
   */
  audios: json('audios').$type<ArticleAudioRecord[]>(),

  /**
   * ⭐ 视觉主题 —— { image, background, foreground }（见 shared 的 ArticleTheme）。
   * ⚠️ 整份可空：老内容没有主题，端侧退回默认配色。
   */
  theme: json('theme').$type<ArticleTheme>(),
  /**
   * ⭐ 句子封面 —— 我们自己的静态存储 key + 尺寸/主色/署名。
   * ⚠️ 整份可空：没有合适图时 `null`，端侧回退主题色。
   */
  cover: json('cover').$type<ArticleCoverRecord>(),
  /**
   * ⭐⭐ **播放量**（全站累计，**不去重**）—— 用户 2026-12-05 定。
   *
   * 口径：**点一次播放 = +1**（连播两遍算两次，与抖音/Spotify 一致）。
   * 与"刷到"（`article_views.impressions`）是两件事：刷到只是出现在眼前，播放是真的听了。
   *
   * ⚠️ 它是**冗余计数**（真相在 `article_events` 里）：计数只为了让播放列表的"热度"
   *    一路能在 SQL 里排序 —— 每次补货都对事件表做一次全表 GROUP BY 是撑不住的。
   * ⚠️ 与 `impressions` 一样会飘：以事件表为准，必要时按它重算。
   */
  playCount: int('play_count').notNull().default(0),
  /**
   * ⭐ **朗读难度** —— CEFR 标签（`A1` … `C2`），由 LLM 直接定档（2026-12-08 用户定）。
   *
   * ⚠️ 不再有"三个判据分 + 代码加权"那一层（`scores` 列已删）：
   *    判断思路写在提示词里，档位由模型落，代码只校验/排序（见 shared/level.ts）。
   * ⚠️ 存**标签字符串**而不是 0–5 数字：多语言时标签随语言刻度变（英语 CEFR / 日语 JLPT），
   *    数字含义会漂。排序用 `rankOf()`（运行期换算，不落库）。
   * ⚠️ 可空：没评过级就是 NULL —— **绝不填默认档位**。
   */
  difficulty: varchar('difficulty', { length: 8 }).$type<ArticleLevel>(),
  /**
   * ⭐ **标签**（`string[]`）—— 与正文里的 `tags` 同一份内容，做成列是为了**可查、可列表展示**。
   *
   * ⚠️ 为什么是"articles 上的一列"而不是一张 `article_tags(article_id, tag)` 关联表：
   *    关联表当初的理由是"独立成表才能按单个标签索引"，而那个用途**从未实现**，
   *    代价却是实打实的 —— 它 `(article_id, tag)` 的形状**丢掉顺序**（第一个标签最重要），
   *    admin 详情页因此得专门写一段"优先用正文、索引只兜底"来绕开它；
   *    而全仓库没有任何"按标签筛选"的查询。⇒ 2026-09 删表，改成这一列。
   *
   * ⚠️ 它**仍是派生值**（真相是 `articles.content.tags`）：由 `syncArticleIndex` 幂等物化，
   *    可随时全量重建。规矩与 `difficulty` 完全一样：**只由那一处写**。
   * ⚠️ 用 JSON 数组而不是逗号串：标签本身可能含空格/标点，逗号串要靠分隔符猜测边界。
   */
  tags: json('tags').$type<string[]>(),
  /**
   * ⭐⭐ **发布状态 —— 全仓库唯一的那个真相**（列名 is_active，语义是「已发布 / 在线」）。
   *
   * ⚠️⚠️ 这里**曾经有两列**：content_status 与 is_active，注释说它们「是两回事：
   *    内容先发布、再决定开不开竞技」。但那个区分**从来没有被实现过**：
   *      · 两个写入方（后台 upsertArticle / 部署灌库）永远把两列写成**同一个值**；
   *      · 产品侧（客户端、排期轮转、后台列表与详情）**只读 is_active**；
   *      · apps/server 的运行时**一次都没读过 content_status**。
   *    于是它只是一份同义的副本，代价却是实打实的：两列各有 DB 默认值，
   *    而默认值互相矛盾（content_status 默认 'draft'、is_active 默认 true）——
   *    灌库路径插出来的行就是「草稿但在线」，后台按 content_status 判会拒绝一条
   *    明明在线的句子（tools/admin 里踩过，见那里的注释）。
   *    ⇒ 删掉 content_status（迁移 0033）。将来真需要「发布」与「开竞技」分开，
   *      那是一个**新概念**，要带着它自己的语义与约束出现，而不是这个名字的副本。
   */
  isActive: boolean('is_active').notNull().default(true),
  /**
   * ⚠️⚠️ 这里**曾经有两列** `participant_count` / `conquered_count`
   *    （「参与人数」「攻克人数」的冗余计数），已删除（迁移 0034）。
   *
   *    它们**没有任何代码在读**：竞技口径一律**从 submissions 派生**
   *    （当时是 services/leaderboard.ts 的 `COUNT(DISTINCT user_id)`，
   *      routes 里所有 participantCount 都走它）。
   *    写入方却有两个：scoring 打分成功时自增、dev 种子脚本按 submissions 重算
   *    （那个脚本的注释自己就写着「这两列没有任何代码在读」）。
   *
   *    于是它们是一份**只写不读**的副本，唯一的下场是在库里慢慢和真相分叉 ——
   *    而且 scoring 里那次自增读的还是 submissions.is_conquered
   *    （一个全仓库别处都因为「老数据按已废除的 85 线写」而拒绝读的列）。
   *    ⇒ 「几个人参与 / 几个人攻克」只有一个**真相**：**submissions 表**。
   *
   *    ⚠️ 2026-09 这里又多了一张 **participations**（一人一行，见下面那张表）：
   *       它不是这两列的翻版 —— 那两列是**只写不读**的计数副本、有两个写入方；
   *       participations 有明确的读者、**唯一写入方**、而且能整表重建（迁移 0038）。
   */
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  /**
   * ⚠️ 这里**曾经有一列 `updated_at`**，已删除。
   *
   *    它没有 ON UPDATE 子句 —— 只有代码显式写才会变，而全仓库**没有一处写它**，
   *    于是每一行的 updated_at 恒等于 created_at：一列在**说谎**的时间戳。
   *    它也从没被读过（唯一的读者是这条注释）。下面 publishedAt 的注释里
   *    早就写着「为什么不用 updatedAt：它实际等于 createdAt」，那就是删除的理由。
   */
  /**
   * ⭐ **发布时间**（首次/最近一次从草稿变成已发布的那一刻）。
   *
   * ⚠️ 为什么不复用 createdAt：两者不是一回事 ——
   *    草稿可以在生成后很久才发布，而 createdAt 是「生成了这一句」的时间。
   *    内容管理台的列表要按「什么时候上的线」看，用 createdAt 会答非所问。
   * ⚠️ 为什么不用 updatedAt：它**没有** ON UPDATE 子句，只有代码显式写才会变，
   *    实际等于 createdAt，同样答非所问。
   * ⚠️ 下架（isActive=false）**不清空**它：它记录的是「最近一次上线的时刻」，
   *    草稿状态另有 content_status / is_active 两列表达。
   */
  publishedAt: datetime('published_at', { mode: 'date', fsp: 3 }),
})

/**
 * ⚠️⚠️ 这里**曾经有一张 `schedules` 表**（date / article_id / source / created_at），
 *    2026-09 删除（用户定：**删掉 schedules 表与接口，统一用 today 接口**）。
 *
 *    它编码的是"**哪一天读哪一句是提前排好的数据**"：按天号轮转 + 运营指定 + 预排两周。
 *    替代它的是 `/api/articles/today?uid=`：
 *      · **以 24 小时为单位**（`users.today_article_id` + `users.today_assigned_at`）
 *        —— 一个用户在一个窗口里固定读同一句；
 *      · **按这个用户的难度档**推荐（services/recommend.ts）；
 *      · uid **可省略 = 匿名**（A1 档里按参与人数加权随机，不写用户行）。
 *    ⇒ "日期"因此不再是内容的一部分，只是**归属信息**（这次提交算哪一天）
 *      —— `submissions.schedule_date` 那一列留着，但值现在**由服务端取今天**
 *      （2026-09 删掉了客户端声明；见 routes/submissions.ts）。
 *
 *    ⚠️ 被这张表一起带走的分支（别在别处再长回来）：
 *      预排两周（scheduleAhead）· 运营排期（admin 的排期面板）·
 *      "回到那一天看那一场"（GET /api/schedules/:date）· `isScheduled` 字段。
 */

/**
 * ⚠️⚠️ 这里**曾经有一张 `article_tags` 表**（(article_id, tag) 两列），2026-09 删除。
 *
 *    它只有一个写入方（services/article-index.ts 的 applyIndex）和**零个查询方**：
 *    · 服务端从不 select 它 —— 客户端与各路由的标签都从正文取（normalizeTags(content.tags)）；
 *    · 全仓库没有任何"按标签筛选/排序"的查询（只有一句注释设想将来会有）；
 *    · 它 `(article_id, tag)` 的形状还会**丢掉顺序**，而标签顺序有意义（第一个最重要）——
 *      admin 详情页因此专门写了一段"优先用正文、索引只兜底"来绕开它。
 *
 *    ⇒ 一个没人查的派生表 = 每次内容变更都要重建，还多一份可能与正文不一致的副本。
 *    ⚠️ 留下的对照：`articles.difficulty` **真被查询**（recommend.ts 的 where / order by），
 *      所以难度那一半保留。判断标准是"有没有查询方"，不是"看起来像不像索引"。
 */

/** 提交记录 —— 每次一条，永久保留 */
export const submissions = mysqlTable('submissions', {
  /**
   * submissionId = sha256(`jushuo:attempt:<attemptId>`) 的**前 SUBMISSION_ID_LENGTH 位**，
   * 由服务端算（services/audio-key.ts）。
   * ⚠️ 长度在 shared 的 constants 里定义一处：派生函数、这个列宽、
   *    以及路由里校验 sid 的正则都引用它（这三处曾经漂过：派生 24、列宽 40）。
   */
  id: varchar('id', { length: SUBMISSION_ID_LENGTH }).primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  /**
   * ⚠️ **不再 REFERENCES articles**（迁移 0047 去掉）：删句子时**留用户数据**，
   *    而外键约束与「留历史」互斥（`ERROR 1451`）。三条理由见 services/article-delete.ts：
   *    ① id 是内容哈希 ⇒ 同一句加回来历史自动接回；
   *    ② 指向已删句子的行**不会出现在界面上**（列表都走 innerJoin(articles)）；
   *    ③ 留历史比删用户的成绩安全得多。
   */
  articleId: varchar('article_id', { length: ARTICLE_ID_LENGTH }).notNull(),
  /**
   * ⭐⭐ **这一条属于哪一行参与**（`participations.id`）—— 用户 2026-09 要求加这个关联字段。
   *
   * ⚠️⚠️ **刻意不加外键**（与 `participations.article_id` 去掉外键同一个理由）：
   *    提交行是**先**建出来的（status = scoring），参与行要等**出分结算**时才由
   *    `syncParticipation` 写 —— 加外键会让"第一次挑战某一句"的插入直接失败（ERROR 1452）。
   *    约束松了，判据就写进代码：这一列由 `participationIdOf(userId, articleId)` 现算，
   *    不依赖参与行是否存在；`rebuildParticipations` 会按同一个式子核对并修复全表。
   * ⚠️ 它与 `participations.id` 是**同一个派生函数**的两个落点（shared 的 participationIdOf，
   *    全项目只允许一处实现），所以两边不可能漂。
   */
  participationId: varchar('participation_id', { length: PARTICIPATION_ID_LENGTH }).notNull(),
  /** 该用户在该文章的第几次提交，从 1 开始 */

  /**
   * ⭐ 这次提交是**针对哪一天的挑战**（'YYYY-MM-DD'，北京时间）。
   *
   * ⚠️⚠️ 为什么必须有这一列，而不是用 createdAt 现算：
   *
   *   ① 产品单位是「每日挑战」，而句子是**轮转**的 —— 只有 5 句，
   *      同一句每 5 天就会再出现一次。只按 articleId 统计的话，
   *      （现在竞技数据已经整体改成按 articleId 了，这一条只剩留痕的意义。）
   *   ② 提交与完成是**跨天**的：今天 23:59 提交、明天 00:00 才打完分，
   *      用 createdAt 会把它算到明天，而用户明明是在读今天那一句。
   *   ③ 用户可以对**往日的排期**点「重新朗读」，那一次是从哪一天进来的要留痕。
   *
   *   所以它是**客户端声明、服务端校验**的一个显式字段，不靠时间戳反推。
   *
   *   ⚠️⚠️ 它**不参与任何竞技口径** —— 排名、参与人数、最高分全部按 article_id 查。
   *      它只回答「这次是从哪一天的排期进来的」，是个活动记录。
   *      所以它叫 schedule_date（排期）而不是 challenge_date（挑战）：
   *      后者会让人以为「某一天的挑战」是个带成绩的东西，而这一列从来不是。
   */
  scheduleDate: varchar('schedule_date', { length: 10 }),


  /**
   * scoring = 已受理、正在打分；scored = 检测成功（音频永久保留）；failed = 检测失败（音频已删）。
   *
   * ⚠️⚠️ scoring 是一个**必须能查到的真实状态**，不是过渡态。
   *    打分要 10–20 秒，而云托管 callContainer 单次超时上限只有 15 秒 ——
   *    「请求先返回、打分在后台继续」是这条链路的**唯一正确形态**。
   *    客户端拿到 submissionId 后轮询本行，服务端按这个状态回答「还没好 / 好了 / 挂了」。
   */
  status: varchar('status', { length: 16 }).notNull(),

  /**
   * ⭐ 打分进程的**心跳** —— 由正在跑评测的那个请求每几秒刷新一次。
   *
   * ⚠️⚠️ 为什么是心跳，而不是「createdAt + 固定秒数」：
   *    固定秒数等于给打分**设了一个时长上限** —— 句子长一点、引擎慢一点，
   *    任务就会被误判成死掉并重跑，用户永远拿不到分。
   *    心跳证明的是「那个进程还活着」，与总分时长无关：
   *    跑 60 秒也行，只要它每 5 秒心跳一次。
   *    ⇒ 这里没有任何「打分最多能跑多久」的假设。
   */
  heartbeatAt: datetime('heartbeat_at', { mode: 'date', fsp: 3 }),

  /**
   * 这段音频被**尝试打分的次数**。
   * ⚠️ 它是防死循环的闸，不是时长上限：进程被杀 → 心跳超时 → 接管重跑，
   *    但同一条音频最多重跑 MAX_SCORING_ATTEMPTS 次，之后判 failed 并让用户重录。
   */
  attempts: int('attempts').notNull().default(0),
  /**
   * ⭐ 总分 0–100，**原始值保留 5 位小数**（展示时统一 1 位）。
   *
   * ⚠️⚠️ 为什么不用整数：这是个排行产品，整数分会让大量人卡在同一个分上，
   *    名次只能靠与朗读无关的顺序（谁先提交）决定 —— 而用户看到的是
   *    「我 78.12345 分第 9 名、他也 78.12345 分第 9 名」。5 位小数把并列砍掉一大半。
   * ⚠️ 用 DECIMAL 而不是 FLOAT：分数要参与比较与并列判定，
   *    浮点的表示误差会让"看起来相等"的两个分在某些位上不相等。
   * ⚠️ drizzle 读 DECIMAL 回来是**字符串**，用之前必须 Number() ——
   *    tsconfig 会逼着你处理（这也是选它的副作用，好处是不会静默当成数字用）。
   */
  score: decimal('score', { precision: 8, scale: 5 }),
  /**
   * ⚠️⚠️ 这里**曾经有一列 `is_conquered`**，已删除（迁移 0034）。
   *
   *    它的语义被改过两次，最后退化成 status 的同义词：
   *    攻克原本是「85 分以上」，那条线废除后改成「出分即可」——
   *    **能走到写 score 的地方就说明已经出分**，所以写入方一律写 true。
   *    但**老数据是按 85 线写的 false**，于是这一列对历史提交是错的。
   *
   *    全仓库其它地方早就改成按 `status === 'scored'` 判定了
   *    （submission-view / user.ts / conquest.ts 都留了「不要读那一列」的注释），
   *    只剩 scoring 里还在读它来数「是不是第一次攻克」——
   *    一个大家都声明不可信的列，不该还留着让人再去读一次。
   *    ⇒ 攻克的口径只有一条：**submissions.status = 'scored'**。
   */

  /**
   * ⭐⭐ **一次"提交尝试"的稳定 id**（客户端在录音落地那一刻生成，重试复用）。
   *
   * ⚠️⚠️ 为什么幂等键不能是 audioKey（2026-09 修的真实缺陷）：
   *    audioKey = `audio/{articleId}/{userId}/{Date.now()}.{ext}` —— 它是**上传时刻**的
   *    时间戳，而客户端每次重试都会**重新上传一次**（reading 页的退回 s3 → 用户再点 ✓）。
   *    ⇒ 同一次录音、两个不同的 key ⇒ 幂等查库必然落空
   *      ⇒ 第二条 submissions 行、**第二次扣 2 点能量**、第二次调引擎。
   *    而界面上明写着"再点一次即可…**不会重复计费**" —— 承诺与实现相反。
   *    更糟的是打分成功后会把这个列改写成 mp3 存档路径，**幂等键自己被改掉**。
   *    ⇒ 幂等键必须**与物理存储无关、且在一次尝试的整个生命周期里不变**。
   *
   * ⚠️ 可空是留给历史行的（那时还没有这个字段）；新写入一律由代码保证非空。
   */
  attemptId: varchar('attempt_id', { length: 32 }),

  /** 音频在对象存储里的 key：audio/{articleId}/{userId}/{ts|attemptId}.{aac|mp3|pcm}（永久保留）。失败时对象会删，但这里仍记 key 留痕 */
  audioKey: varchar('audio_key', { length: 255 }),

  /**
   * ⭐ 客户端给的**带签名下载地址**（wx.cloud.getTempFileURL 拿到的）。
   *
   * ⚠️ 为什么它必须落库、而不是像原来那样只在请求里传一次：
   *    打分现在是**异步**的 —— 受理请求立刻返回 submissionId，真正的评测在后台跑。
   *    服务端自己读对象存储要靠「开放接口服务」取临时密钥，而该服务在本项目
   *    dev 环境实测**始终没有旁加载到实例**（详见 services/audio-key.ts）。
   *    不把地址存下来，后台任务就只能走那条走不通的路。
   *
   * ⚠️ 签名地址会过期。所以读音频的顺序是「先试存下来的地址，失败再退回对象存储」，
   *    两条都不行才算 failed —— 见 services/scoring.ts。
   * ⚠️⚠️ 它指向的是**上传时那个原件**，而存档之后原件就被删了 ——
   *    所以存档那一步会把它置空（见 services/recording.ts 的 archiveRecording）。
   */
  audioUrl: varchar('audio_url', { length: 1024 }),
  /** 音频元信息 —— 音频永久保存，但库里得知道它多大、多长，否则排查「读不出来」会很瞎 */
  audioBytes: int('audio_bytes'),
  audioDurationMs: int('audio_duration_ms'),

  /**
   * ⭐ 这次录音是否**公开**（卡片之外的入口能不能听）。
   * ⚠️ 与「有没有上榜」是两回事 —— 成绩永远进榜，这只是**音频**的可见性。
   * ⚠️ 默认 false：公开必须是用户自己打开开关的结果。
   *    从挑战详情分享卡片进来的任何人本来就能听（链接即凭据），不受这一位影响。
   */

  /**
   * ⭐ 这次提交**继承自 articles.theme** 的视觉主题**快照**。
   *
   * ⚠️ 为什么留快照而不是每次 join 回 articles：主题是**内容**，
   *    内容改版后应该只影响之后的新卡；历史成绩卡片要保留当时的样子。
   * ⚠️ 可空：老提交没有主题，端侧退回默认配色。
   */
  theme: json('theme').$type<ArticleTheme>(),

  /** ① 点赞数（冗余计数 —— 要能排序，每次 COUNT 会随点赞变多而变慢） */

  /** 词级分数（JSON，随讯飞结果一次性写入） */
  wordScores: text('word_scores'),
  /**
   * 句级四维得分（JSON）：准确度 / 流利度 / 标准度 / 完整度。
   *
   * ⚠️ 单独一列、不塞进 wordScores：两者粒度不同（句级 vs 词级）。
   *    ⚠️ 更要紧的是**幂等重放**：同一段音频重试时会走 replay 分支，
   *       那一支是从库里读的 —— 不落库的话用户会看到「重试一次维度就没了」。
   */
  dimensions: text('dimensions'),

  /**
   * ⭐ 这次打分给 streak 带来的具体变化（StreakDelta 的 JSON）。
   *
   * ⚠️ 为什么必须落库：打分是异步的，结果由**轮询**取回，
   *    而轮询可能发生很多次。「+1 / 断档归 1」只在**结算那一刻**算得出来，
   *    不存下来的话，结果页就只剩一个光秃秃的天数。
   *    ⚠️ 需要**现算**的东西不进快照：断档的可补天数就是这么来的
   *       （它取决于"最后读到哪天"和"今天"，见 services/streak.ts）。
   */
  streakDelta: text('streak_delta'),

  // ----------------------------------------------------------------
  // ⭐ 饼干快照 —— 这一次攻克赚了多少
  //
  // ⚠️⚠️ 为什么必须落库，不能回看时现算：
  //    它依赖「提交那一刻的历史」（我在这句的历史最好分），
  //    而历史会变 —— 现算的话同一把可能今天发、明天不发，用户会认为是 bug。
  //    落库之后是**永久冻结的事实**，与 streakDelta 同一类东西。
  //
  // ⚠️ 这里存的是「算出来是多少」，不是「真相的副本」—— 不违反「不建第二份真相」。
  // ----------------------------------------------------------------
  /** 本次赚到的饼干（**0 = 没攻克**；端侧据此决定显示 +N 还是"还差 X 分"） */
  cookiesEarned: int('cookies_earned'),
  /**
   * 本次饼干的**记账依据**（JSON）：
   * { bestInSentence, base, isBest }
   * ⚠️ 结果页要能回答两件事，都靠它：
   *    · 「还差 X 分」—— 看 bestInSentence（个人前高）；
   *    · 「为什么是这个数」—— 需要 基础 base / 是否最佳战绩 isBest。
   *    光有结果没有依据，那两句话就说不出来。
   */
  cookieMeta: text('cookie_meta'),

  // ----------------------------------------------------------------
  // ⭐ 积分快照（prd §7.6a）—— 这一次确认得了多少积分
  //
  // ⚠️ 与饼干快照同一类：算的是**确认那一刻**的「逐词得分/10 × 音节数」，
  //    必须落库冻结，回看时不能拿今天调过的规则重算。
  //    真实入账在 point_ledger（只增不减），这里只是这一把的金额与依据。
  // ----------------------------------------------------------------
  /** 本次确认得到的积分（0 = 0 分；NULL = 还没结算过） */
  pointsEarned: int('points_earned'),
  /** 本次积分的记账依据（JSON）：{ wordCount, syllableCount } */
  pointsMeta: text('points_meta'),

  /**
   * ⭐ 这次挑战的能量状态 —— 两阶段的第二段。
   *
   *   held      = 受理时已锁住（还没结算）
   *   charged   = 打分成功，锁变成实扣
   *   released  = 失败/超时，锁已退回
   *   infinite  = ⭐ 无限能量包生效期：这一把**没扣**，所以也没有可退回的流水
   *
   * ⚠️ 为什么要落这一列而不是「看 status 推」：失败与超时是**两条路**
   *    （超时那条由回收任务处理），不记下来的话回收任务不知道哪些锁还没结。
   */
  energyState: varchar('energy_state', { length: 16 }),

  /** 评测引擎标识（mock / xfyun） */
  engine: varchar('engine', { length: 16 }),
  failReason: varchar('fail_reason', { length: 255 }),

  /**
   * ⭐ 我们自己那套打分的**分项明细**（JSON：五个分项 + 触发过的门槛）。
   *
   * ⚠️ 为什么必须落库、不能现算：
   *    结果页要显示「你这分是怎么来的」，而现算需要 `syllableErrorRate` 这类
   *    只在打分那一刻存在的中间量（引擎的返回早就不在了）。
   *    存下来还有一个好处：**分的口径改了以后，老成绩的口径不会跟着变** ——
   *    榜单上同一个分数，不能今天和明天的解释不一样。
   */
  scoreParts: text('score_parts'),

  /**
   * ⭐ **评测引擎的原始返回**（讯飞是整份 XML）—— 「全量反馈」的唯一来源。
   *
   * ⚠️ 为什么必须落库、不能"要看的时候再跑一遍"：引擎按次计费，重跑要**再扣一次钱**；
   *    而"这个字段到底返回了没有、返回的是什么"只有看原文才知道
   *    （实测靠它才发现 `syll_accent` 恒为 3、`word.property` 全 0）。
   * ⚠️ 与 `word_scores` / `dimensions` 不是重复：那两列是**解析后的子集**，
   *    这一列是**原样**（含我们没解析的 `score_pattern` / `property` / `pitch`）。
   *    解析规则以后改了，靠它重放同一份结果。
   * ⚠️ 大：一条 20 词的句子约 30–60KB。不参与算分，只给结果页的「全量反馈」看。
   */
  engineRaw: text('engine_raw'),

  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  scoredAt: datetime('scored_at', { mode: 'date', fsp: 3 }),

  /**
   * ⭐⭐ **用户确认这一把的时刻**（prd §7.2「确认 = 唯一真正的结算」，2026-10 定）。
   *
   * ⚠️⚠️ 为什么必须有这一列、而不是"出分即算数"：
   *    出分之后用户**可以忽略那个面板**（甚至关掉小程序）—— 那时这一把
   *    **不该算进战绩**。所以「出分」与「算数」必须是两个时刻。
   *
   * ⭐ 参与记录（`participations`）**只由已确认的提交撑起来** ——
   *    判据写在 `services/participations.ts` 的 `scoredOf()` 里（**一处**，别在别处再判一次）。
   *    ⇒ 于是 `rebuildParticipations()` 与增量路径天然一致：都只看这一列。
   *
   * ⚠️ 语义是「**确认**」不是「领取饼干」：饼干在结算时就已成快照（`cookies_earned`），
   *    确认只是把它入账 —— 两件事是同一个用户动作，但这一列只表达前者。
   * ⚠️ 幂等：重复确认**不覆盖**这个时间（第一次为准），与 `claim` 的重复领取同口径。
   */
  confirmedAt: datetime('confirmed_at', { mode: 'date', fsp: 3 }),
}, (t) => [
  /** ⭐ 按参与行取它的逐次提交（`submissions.participation_id` 的读者） */
  index('submissions_participation_idx').on(t.participationId),
  /**
   * ⭐ 幂等 + 防刷：一次录音只能产生一条提交。
   *    没有它的话：网络重试会多插一条重复记录（还白扣一次冷却），
   *    并发重试会撞 seq 唯一键直接 500；
   *    而且同一段好录音可以被反复提交刷分。
   */
  uniqueIndex('submissions_user_audio_idx').on(t.userId, t.audioKey),
  /**
   * ⭐⭐ 真正的幂等键（见 attemptId 的说明）。
   * ⚠️ 与 audioKey 那个索引并存：audioKey 挡的是"同一次上传被并发提交两次"，
   *    这个挡的是"同一次录音被用户重试"——后者才是真实发生过的那条路径。
   */
  uniqueIndex('submissions_user_attempt_idx').on(t.userId, t.attemptId),
  index('submissions_user_time_idx').on(t.userId, t.createdAt),
  /**
   * ⭐ **按句子的聚合仍然要它** —— 读者是「参与记录的生产者」和「饼干快照」，
   *    不再是榜单（榜单 2026-09 起读 participations，见下面那张表）：
   *      · services/participations.ts：算某个 (user, article) 的最高分/最低分/首末时间；
   *      · cookies 的榜单分位：算这一句所有参与者的最高分（算名次用）——
   *        它 WHERE article_id = ? AND status = scored 再 GROUP BY user_id。
   *
   * ⚠️⚠️ 这里原来挂的是 (schedule_date, score)，注释写着
   *    「每日挑战的统计与排行全部走这条索引」—— 那是**按天口径**时代留下的，
   *    现在是**死索引**：全仓库没有任何查询按 schedule_date 过滤或排序
   *    （那一列只用于显示「这次是从哪天的排期进来的」，见上面的注释）。
   *    ⇒ 换成按句子的索引（迁移 0037）。
   *
   * ⚠️ 列序 (article_id, status, user_id, score)：前两列圈定这一句的已出分提交，
   *    后两列让「按人取 MAX(score)」能**只走索引**。
   *    ⚠️ createdAt 故意不放进索引（只有「等于最高分」的那些行要看它），
   *       塞进来会让索引变宽而收益很小。
   */
  index('submissions_article_idx').on(t.articleId, t.status, t.userId, t.score),
])


/**
 * ⭐⭐ **参与记录** —— 一个人在**一个竞技场（句子）**里的那一次参与。
 *
 *    层级关系（用户 2026-09 定的，别混）：
 *      · 竞技场（一篇正文）  ⊃  参与记录（一人一行）  ⊃  挑战记录（= submissions，一次录音一行）
 *      · 「我的参与」= 我在这一句上的那个**身份**；每次挑战都更新它，但它只有一条。
 *      · **对比标准 = 我的最高分挑战**（bestSubmissionId）—— 榜单比的是参与，
 *        而参与拿什么去比，由它指向的那条挑战决定（并列时取先达到该分的那条，
 *        与 services/leaderboard.ts 的三键全序完全同源）。
 *
 * ⚠️⚠️ **它是派生索引，不是第二份真相** —— 与 articles.difficulty 同一类：
 *    · 真相永远在 submissions；这里的每一列都是 submissions 的函数；
 *    · **唯一写入方**是 services/participations.ts 的 syncParticipation（重算式，幂等）；
 *    · 随时可以整表重建（rebuildParticipations），重建前后必须一模一样 ——
 *      这是验收判据，也是它和 0034 删掉的那两列（participant_count / conquered_count）的区别：
 *      那两列是只写不读的计数副本，而且有两个写入方；这一张有明确的读者（榜单 / 参与场次 / 攻克数）。
 *
 * ⚠️ 口径与 conquest 一致：**只算 status = scored 的挑战** ——
 *    「音频读不出来 / 引擎判无效」那几次不算参与（否则会出现「你已挑战 3 次」却只有一条成绩）。
 */
/**
 * ⭐⭐ **行为事件**（只增不改）—— 「听了没 / 听完了没 / 停了多久」的唯一真相。
 *
 * 为什么单独一张表，而不是往 `article_views` 上再堆几列：
 *   · 聚合列（`article_views`）回答"这个人对这句怎么样"，**答不了**"哪一条行为发生在什么时候"；
 *   · 完播率（`complete / play`）必须是**事件比**，用聚合列算不出来；
 *   · 以后加 `share` / `favorite` / `skip` 只是多一个 `kind`，不用改表。
 *
 * `kind`：
 *   · `play`     —— 开始播放（**播放量的唯一来源**）
 *   · `complete` —— 播到结尾
 *   · `pause`    —— 用户手动暂停（`meta_ms` = 这一段播了多少）
 *   · `skip`     —— 翻屏离开（`meta_ms` = 在这一屏停留了多久）
 *
 * ⚠️ 只有**用户自己**的行为才有 `user_id`；匿名不写（没有"这个人"）。
 * ⚠️ 索引：`(article_id, at)` 用于按句子看行为；`(user_id, at)` 用于按人看行为。
 */
export const articleEvents = mysqlTable(
  'article_events',
  {
    id: int('id').autoincrement().primaryKey(),
    userId: int('user_id').notNull(),
    articleId: varchar('article_id', { length: ARTICLE_ID_LENGTH }).notNull(),
    /** play | complete | pause | skip */
    kind: varchar('kind', { length: 16 }).notNull(),
    at: datetime('at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    /** 这一段行为的时长（毫秒）；不需要时给 0 */
    metaMs: int('meta_ms').notNull().default(0),
  },
  (t) => [
    index('article_events_article_idx').on(t.articleId, t.at),
    index('article_events_user_idx').on(t.userId, t.at),
    index('article_events_kind_idx').on(t.articleId, t.kind),
  ],
)

/**
 * ⭐⭐ **「这个用户刷到过/读过这句」** —— 播放列表的个性化全靠它。
 *
 * 为什么单独一张表，而不是从 `submissions` 反推：
 *   · **刷到 ≠ 读过**：只看了一眼没录音也是一次曝光，而提交记录里没有这种；
 *   · 曝光次数是**新内容扶持**的依据（曝光多了就停止加成）；
 *   · 复习调度（艾宾浩斯）要独立的 `due_at`，它是派生值，不该混进业务表。
 *
 * ⚠️ 主键是 `(user_id, article_id)`：一个用户对一句只有一行，反复刷到就更新。
 * ⚠️ `(user_id, due_at)` 要有索引 —— 复习池按"到期"取。
 */
export const articleViews = mysqlTable(
  'article_views',
  {
    userId: int('user_id').notNull(),
    articleId: varchar('article_id', { length: ARTICLE_ID_LENGTH }).notNull(),
    /** ⭐ 第一次刷到的时刻 */
    firstSeenAt: datetime('first_seen_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    /** ⭐ 最近一次刷到（"30 天内刷过"的时间窗判据） */
    lastSeenAt: datetime('last_seen_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    /** ⭐ 曝光次数（新内容扶持衰减用） */
    impressions: int('impressions').notNull().default(0),
    /** ⭐ 读过几次（真的提交了，不只是刷到） */
    readCount: int('read_count').notNull().default(0),
    /** 最近一次成绩；-1 = 没读过 */
    lastScore: int('last_score').notNull().default(-1),
    bestScore: int('best_score').notNull().default(-1),
    /** ⭐ 当前复习间隔（天）与到期时刻 —— 艾宾浩斯的两个状态 */
    intervalDays: int('interval_days').notNull().default(1),
    dueAt: datetime('due_at', { mode: 'date', fsp: 3 }),
    /**
     * ⭐⭐ **我在这句上的行为**（用户 2026-12-05 定）—— 与"刷到"分开。
     *
     * · `playCount`：我听了几次（**不全局去重**：重复播放也是行为）；
     * · `playMs`   ：累计播放了多久（判断"是不是真听了"）；
     * · `dwellMs`  ：累计停留了多久（刷到但没听，也会有时间）；
     * · `lastPlayAt`：最近一次播放时刻（做"最近在听"这类统计要用）。
     * ⚠️ 都是累加值，由 `services/article-events.ts` 写；读的一方不要自己再累加。
     */
    playCount: int('play_count').notNull().default(0),
    playMs: int('play_ms').notNull().default(0),
    dwellMs: int('dwell_ms').notNull().default(0),
    lastPlayAt: datetime('last_play_at', { mode: 'date', fsp: 3 }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.articleId] }),
    index('article_views_due_idx').on(t.userId, t.dueAt),
    index('article_views_seen_idx').on(t.userId, t.lastSeenAt),
  ],
)

export const participations = mysqlTable('participations', {
  /**
   * ⭐⭐ **这一行的公开地址**：`id = sha256(userId + ':' + articleId)` 的前 24 位十六进制。
   *
   * ⚠️ 为什么要有它：这一行的**领域身份**是 `(user_id, article_id)`（下面那条复合主键），
   *    但对外需要一个"一个字段就能寻址"的地址（`GET /api/participation/{id}`）——
   *    榜单点一行进来、分享链接、日志排查都要它。
   *
   * ⚠️⚠️ **必须是派生值，不能是自增**：这张表是**重算式**的（rebuildParticipations 会整表重建），
   *    自增 id 一重建就换号 ⇒ 已经发出去的链接全部指向别人。哈希出来的是**同一个值**，
   *    重建前后逐行相等 —— 这正是"重建前后必须一模一样"那条验收判据要的。
   *
   * ⚠️ 输入用 `:` 分隔，别直接拼：`(12, '3x')` 与 `(123, 'x')` 拼起来会是同一个串。
   * ⚠️ SQL 侧的回填与 TS 侧必须**逐字符**一致：`LEFT(SHA2(CONCAT(user_id, ':', article_id), 256), 24)`
   *    见迁移 0057（24 位十六进制 = 96 bit，这个量级撞不上）。
   */
  id: varchar('id', { length: 24 }).notNull(),
  userId: int('user_id').notNull().references(() => users.id),
  /**
   * ⚠️ **不再 REFERENCES articles**（迁移 0047 去掉）：外键与「句子下线/内容变更后历史仍留得住」互斥
   *    （`ERROR 1451`）。⚠️ 但**去外键不等于允许硬删** —— 有用户数据时删除仍被拒绝，
   *    判据在 services/article-delete.ts（约束松了，判据就写进代码）。
   */
  articleId: varchar('article_id', { length: ARTICLE_ID_LENGTH }).notNull(),
  /**
   * ⭐⭐ **这一句的词表快照**（用户 2026-09 要求：「participation 应该快照的（是）words」）。
   *
   * ⚠️⚠️ 它**同时承载原文**：`words[].text` 含标点（`"days,"` / `"count."`），
   *    用空格拼起来就是原句 —— 所以 2026-09 把原来的 `text` 列**删掉了**：
   *    原文是 `words` 的派生值，再存一列就是第二份真相。
   *    ⚠️ 端侧要显示句子时，自己 `words.map(w => w.text).join(' ')`（见 ParticipationRecord）。
   *
   * ⚠️ 为什么连词表也要快照：参与列表显示的是「多少个词」、以及逐词信息，
   *    而那个数**原来靠回查**（`plainWordsOf(text).length`）—— 切词规则一改、或内容改了，
   *    历史卡片的词数跟着变，而用户当时读的是**旧的那一份**。存下来才算「历史」。
   * ⚠️ 写入方只有一个：`services/participations.ts` 重算时读一次 articles 落下来。
   *    形状与 `articles.words` 一致（词 / 音标 / 重音 / 音节 / 技巧 / 句中释义）。
   */
  words: json('words').$type<ArticleWordItem[]>(),
  /**
   * ⭐⭐ **词间连读标注快照**（与 `articles.links` 同形）：
   *    `links[i]` 描述 `words[i]` 与 `words[i+1]` 之间；**空字符串 = 这里不连**。
   *
   * ⚠️ 只有 words 没有 links 的话，历史里的「哪儿要连读」就丢了；
   *    而回查 `articles` 又会让历史不自足（内容改过之后，看到的不是当时那份）。
   * ⇒ 与 words 同源、同写入方、同一次读取（2026-09 加）。
   */
  links: json('links').$type<string[]>(),

  /** 已确认的已出分挑战次数（未确认的出分不算挑战） */
  attempts: int('attempts').notNull(),
  /** 我在这一句上的最高分 —— **进榜的那个数** */
  bestScore: decimal('best_score', { precision: 8, scale: 5 }).notNull(),
  /** 最低分（参与场次列表展示用） */
  worstScore: decimal('worst_score', { precision: 8, scale: 5 }).notNull(),

  /**
   * ⭐⭐ **这一句上累计赚到的饼干**（与 `users.cookies` 同一套口径）——
   *    同一条产品要求：「一次 participation 下可能有多次 submissions，
   *    每次都能赚一点，希望它们能累计到 participations 中」。
   *
   * ⚠️ 它是**派生聚合**，与 attempts / bestScore 同类（不是第二份真相）：
   *    它等于这条参与下**已出分** submissions 的 `cookies_earned` 之和
   *    （over 已确认的 `status = 'scored'`），写入方仍只有
   *    services/participations.ts 的 computeParticipation（重算式，可整表重建）。
   * ⚠️ 口径与 attempts 一致：**只算已确认的 scored**。没出分/没确认的那次本来就没赚饼干
   *    （饼干在 settle 时才写进 submissions），把它算进来会凭空多出 0 或旧值。
   * ⚠️ 于是有一个可验证的不变量（与它取代的成长值**同一条**）：对某个用户，
   *    `SUM(participations.cookies)` 应当等于 `users.cookies` 里"攻克赚来"的那部分
   *    （即 `SUM(cookie_ledger.delta) WHERE reason='conquer'`）。两处同源，可对账。
   */
  cookies: int('cookies').notNull(),
  /** 第一次 / 最近一次已出分提交的时刻（含待确认，用于列表排序；不是挑战次数） */
  firstAt: datetime('first_at', { mode: 'date', fsp: 3 }).notNull(),
  lastAt: datetime('last_at', { mode: 'date', fsp: 3 }).notNull(),
  // ⚠️ 这里原来有一列 last_schedule_date（"最近这次挑战是从哪天的排期进来的"）。
  //    2026-09 删除：它唯一的消费者是"参与记录页点卡片时把那天当 ?date= 传给朗读页"，
  //    而客户端声明日期整条已经删掉（提交时服务端一律取今天）⇒ 没有任何地方读它。
  //    它的值现在恒等于 dayKey(last_at)，是纯派生 —— 留着只会让人以为"按天"还有一层。

  // ── ⭐⭐ 竞技档案的状态（2026-10-15 起它不再是"纯派生索引"，见 prd §7.2）──────
  /**
   * ⭐ **被采纳那一份的五维明细**（与 `submissions.score_parts` 同形）。
   * ⚠️ 只有**被采纳**的成绩单才能写进来（分数/明细/录音是"只进不退"的）。
   */
  scoreParts: text('score_parts'),
  /**
   * ⭐⭐ **被采纳那份录音**（这句上读得最好那一次）。
   * ⚠️ 全站只留这一份：没被采纳的成绩单，语音在确认那一刻就删掉了（见 services/confirm.ts）。
   * ⚠️ 它是**展示**用的（默认不公开，仅本人可见）；`audio_key` 才是存储侧的地址。
   */
  audioKey: varchar('audio_key', { length: 512 }),
  audioUrl: varchar('audio_url', { length: 512 }),
  audioDurationMs: int('audio_duration_ms'),
  /**
   * ⭐⭐ **累计薄弱词汇** —— **结构化事实**，由 submissions 的逐词分聚合而来
   * （确定性、可重算；`WeakPoint[]` 见 shared）。
   * ⚠️ 每次确认都会合并一次：`新的 = 老的 + 这份成绩单的`（**合并不是覆盖**）。
   */
  weakPoints: json('weak_points').$type<WeakPoint[]>(),
  /**
   * ⭐⭐ **词汇积分表**（用户 2026-12-03 定）：按**词形**累计每一次确认的成绩单。
   *    `{ word: { sum, count } }` → 读到的是平均分 `sum / count`。
   *    ⚠️ 只做累加，不做覆盖：练得越多，平均值越可信。
   */
  wordStats: json('word_stats').$type<Record<string, { sum: number; count: number }>>(),
  /**
   * ⭐ **错误分布**：按**音素**累加读错次数（如 `{ "θ": 7, "s": 3 }`）。
   *    来源是每份成绩单的 `wordScores[].badPhones`；只加不减。
   */
  errorStats: json('error_stats').$type<Record<string, number>>(),
  /**
   * ⭐ 用户**确认那一刻**的名次与参与人数 —— 用来算「距上次参与，名次前进/后退多少」。
   *    ⚠️ 只留最近一次（用户 2026-12-03 定），不做历史快照。
   */
  lastRank: int('last_rank'),
  lastRankCount: int('last_rank_count'),
  /**
   * ⭐⭐ **参与状态**（用户 2026-12-03 定；2026-12-18 两阶段拆分）：
   *    · `pending`   —— 已出分、**还没确认**（不算战绩、不上榜、没有饼干）；
   *    · `confirmed` —— 用户已确认（结算最佳战绩 / 发饼干 / 连战）。
   *    ⚠️ 行在**第一次提交出分**时创建；确认时由 services/confirm.ts 切到 confirmed。
   */
  status: varchar('status', { length: 16 }).notNull().default('confirmed'),
  /**
   * ⭐ 待确认的 submission（提交时写、确认时清空）。
   *    ⚠️ 它就是「这一句有没有待确认成绩单」的唯一读口径：有值 = 有待确认，空 = 没有。
   *    提交时写入这条、确认（「更新最佳」或「保留最佳」）时清空。读接口不再自己
   *    从 submissions 里挑「最近一条未确认」（那会把旧的未确认提交重新翻出来）。
   */
  pendingSubmissionId: varchar('pending_submission_id', { length: SUBMISSION_ID_LENGTH }),
  /**
   * ⭐ **对比标准**：我的最高分挑战。
   * ⚠️ 并列时取**先达到该分数**的那条 —— 榜单的同分先后就是按它排的。
   */
  bestSubmissionId: varchar('best_submission_id', { length: SUBMISSION_ID_LENGTH }).references(
    () => submissions.id,
  ),
  /**
   * 首次达到 bestScore 的时刻（= bestSubmission 的 created_at）。
   * ⚠️ 冗余这一列是为了让它**能直接排序** —— 榜单的主查询因此不再需要 GROUP BY / join。
   *    不变量：reachedAt 必须等于 bestSubmissionId 那一条的 created_at（重建会保证）。
   */
  reachedAt: datetime('reached_at', { mode: 'date', fsp: 3 }),
}, (t) => [
  /** ⭐ 一人一场一行 —— 这条主键就是「参与记录」的定义 */
  primaryKey({ columns: [t.userId, t.articleId] }),
  /**
   * ⭐⭐ 榜单的主查询：按句子取全部参与，按**对比标准**排序。
   *    列序与 orderBy 一致（best_score desc, reached_at asc, user_id asc）——
   *    连「同分同刻再比 id」的兜底键都在里面，所以它同时是排序索引。
   */
  /** ⭐ 按地址取一行（公开接口 `/api/participation/{id}`）—— 派生值，所以唯一 */
  uniqueIndex('participations_id_idx').on(t.id),
  index('participations_arena_idx').on(t.articleId, t.bestScore, t.reachedAt, t.userId),
  /** 「我参与过哪些句子」——按最近参与倒序 */
  index('participations_user_time_idx').on(t.userId, t.lastAt),
  /** ⭐ 关注的人最近**首次跟读**（firstAt 窗口）的召回 / 特征聚合 */
  index('participations_user_first_idx').on(t.userId, t.firstAt),
])

/**
 * ⭐ **用户 × 单词的累计统计**（prd §7.15，用户 2026-12-29 定）—— 读过的单词、次数、平均分。
 *
 * ⚠️ 它是 `submissions.word_scores` 的**派生汇总**（不是第二份真相）：确认时按
 *    `wordStatDeltasOf` 增量累加，历史可用 `pnpm db:word-stats --apply` 重算回填。
 * ⚠️ 只统计已确认的朗读；每个原句发音单元先按 `lexicalWordsOf` 展开成语法词
 *    （`it's` → `it` + `is`、`I'm` → `i` + `am`、`don't` → `do` + `not`），
 *    再按 `wordStatKeyOf` 归一（小写、保留词内撇号与连字符、保留屈折形）：
 *    `Count.` / `count` 同一行；`its` 与 `it's` 不再合并；`O'Brien` 保留撇号。
 * ⚠️ 漏读（`dp = omission`）不计次数也不进 `scoreSum`；插入/多读词按原句词位对齐后忽略。
 *    平均分由 `score_sum / read_count` 现算——不存平均分，避免除出来两份真相。
 */
export const userWordStats = mysqlTable('user_word_stats', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  /** 归一化后的语法词（可含词内撇号 / 连字符；`it's` 会拆成 it 与 is 两行） */
  word: varchar('word', { length: 64 }).notNull(),
  /** 累计读过多少次（同一提交同词出现两次算两次） */
  readCount: int('read_count').notNull().default(0),
  /** 累计逐词分之和（0–100/次）—— 平均分从这里现算 */
  scoreSum: double('score_sum').notNull().default(0),
}, (t) => [
  /** ⭐ 一个人一个词一行：增量 upsert 的幂等键，也是列表查询的索引 */
  uniqueIndex('user_word_stats_user_word_idx').on(t.userId, t.word),
])

/**
 * ⭐⭐ **参与点赞**（2026-12-18 用户定）—— 赞的是**参与记录**（`participations` 一人一句一行），
 *    不是某一次 submission。
 *
 * ⚠️ 主键是 `(participation_id, user_id)`：一个人对同一条参与记录最多赞一次（一个开关，
 *    不是流水）；PUT/DELETE 都幂等，所以端侧可以乐观更新。
 * ⚠️ 点赞对象是参与记录（派生地址，重建前后不变）。`participationId` 直接指向 `participations.id`
 *    （外键 ON DELETE CASCADE：重建清掉孤儿参与行时，那些点赞跟着清掉，不留无主数据）。
 *    `userId` 是**点赞的人**（不是被赞参与记录的主人）——自己也可以给自己点。
 */
export const participationLikes = mysqlTable('participation_likes', {
  participationId: varchar('participation_id', { length: PARTICIPATION_ID_LENGTH })
    .notNull()
    .references(() => participations.id, { onDelete: 'cascade' }),
  /** 点赞的人 */
  userId: int('user_id').notNull().references(() => users.id),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  /** ⭐ 一条参与记录最多被同一个人赞一次（开关） */
  primaryKey({ columns: [t.participationId, t.userId] }),
  /** 「我在这一句赞过谁」/ 按人看我点过的赞 */
  index('participation_likes_user_time_idx').on(t.userId, t.createdAt),
])

/**
 * ⭐ **关注关系**（prd §7.10，2026-12-25 定）—— 单向关注，不是好友。
 *
 * ⚠️ 复合主键 `(follower_id, followee_id)` 同时保证「同一个人对同一个人最多一行」，
 *    所以 PUT / DELETE 都能幂等；关注自己由服务层挡住（不靠表约束）。
 * ⚠️ 关注 / 粉丝列表页还没做，这张表目前只服务主页的计数和 `isFollowing`。
 */
export const userFollows = mysqlTable('user_follows', {
  /** 点「关注」的人 */
  followerId: int('follower_id').notNull().references(() => users.id),
  /** 被关注的主页主人 */
  followeeId: int('followee_id').notNull().references(() => users.id),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  primaryKey({ columns: [t.followerId, t.followeeId] }),
  /** 数粉丝 / 按时间往后翻（列表页以后会用） */
  index('user_follows_followee_time_idx').on(t.followeeId, t.createdAt),
])

/**
 * ⭐⭐ **站内通知**（prd §7.13，2026-12-27 定）—— 全局只有这一张通知表。
 *
 * `kind` 三种（谁做了什么 → 发给谁）：
 *   · `like`   别人给你的已确认参与点了赞            → 参与记录的主人；`targetKey = participationId`
 *   · `follow` 别人关注了你                          → 被关注者；`targetKey = ''`
 *   · `read`   你关注的人第一次读完一句新句子         → 当时关注他的每个人；`targetKey = articleId`
 *
 * ⚠️ 唯一键 `(recipient_id, kind, actor_id, target_key)` 是**幂等去重**的底：
 *    重复点赞 / 关注（含取关后再关注）/ 同一句的首次读完只留一条。
 *    `target_key` 用空串（不是 NULL）表示「这份动作没有额外目标」——
 *    MySQL 唯一键里 NULL 互不相等，用 NULL 就去了个寂寞。
 * ⚠️ `article_id` / `participation_id` 只给打开通知时定位用（点击去向），
 *    不以它们为唯一键（一条通知可能来自一句话的不同参与，但去重以 `target_key` 为准）。
 * ⚠️ `read_at` 是**收件人**读没读；`read` 这个 kind 的「读」是「读了句子」，两回事。
 * ⚠️ 这句话下架了通知也不删：原文在 `articles.text`（不可修改），点开由句子页自己处理下架态。
 */
export const notifications = mysqlTable('notifications', {
  id: bigint('id', { mode: 'number' }).autoincrement().primaryKey(),
  /** 收到通知的人 */
  recipientId: int('recipient_id').notNull().references(() => users.id),
  /** 做出动作的人 */
  actorId: int('actor_id').notNull().references(() => users.id),
  /** like | follow | read */
  kind: varchar('kind', { length: 16 }).notNull(),
  /** 去重目标：like = participationId；read = articleId；follow = '' */
  targetKey: varchar('target_key', { length: 64 }).notNull().default(''),
  /** 关联句子（like / read 有；follow 为 null） */
  articleId: varchar('article_id', { length: ARTICLE_ID_LENGTH }),
  /** 被赞的参与记录（只有 like 有） */
  participationId: varchar('participation_id', { length: PARTICIPATION_ID_LENGTH }),
  /** 收件人什么时刻读的这条通知；null = 未读 */
  readAt: datetime('read_at', { mode: 'date', fsp: 3 }),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  /** ⭐ 幂等去重：同一动作只通知一次 */
  uniqueIndex('notifications_dedupe_idx').on(t.recipientId, t.kind, t.actorId, t.targetKey),
  /** 收件人的通知列表（倒序游标分页 = 比 id 小） */
  index('notifications_recipient_time_idx').on(t.recipientId, t.id),
  /** 未读数 */
  index('notifications_recipient_unread_idx').on(t.recipientId, t.readAt),
])

/**
 * ⭐ **打卡提醒发送记录**（prd §7.8.1 线 A）—— 订阅消息的「一人一天一条」幂等底。
 *
 * 主键 `(user_id, day)`：先 INSERT IGNORE 抢占这一天的名额，再调微信订阅消息接口，
 * 成功 / 失败都只改这一行的状态。重试、cron 重入、人工再次触发都不会重复发。
 * ⚠️ `day` 是北京时间自然日（与连战同一条 `today()` 口径），不是 UTC 日。
 * ⚠️ `status = 'sending'` 时进程若被杀，这一行会留在 sending —— 这是刻意的 at-most-once：
 *    宁可当天少发一条，也不在「不知道微信收没收到」时重复轰炸。
 * ⚠️ 写入方只有 services/checkin-reminder.ts。
 */
export const checkinReminders = mysqlTable('checkin_reminders', {
  userId: int('user_id').notNull().references(() => users.id),
  /** 'YYYY-MM-DD'（北京时间自然日） */
  day: varchar('day', { length: 10 }).notNull(),
  /** sending | sent | failed */
  status: varchar('status', { length: 16 }).notNull().default('sending'),
  /** 失败原因（微信 errmsg / 网络错误，截断到 255）；成功时为空 */
  error: varchar('error', { length: 255 }),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  /** 微信确认发送成功的时刻；失败 / 进行中为 null */
  sentAt: datetime('sent_at', { mode: 'date', fsp: 3 }),
}, (t) => [
  /** ⭐ 幂等：同一用户同一天最多一条 */
  primaryKey({ columns: [t.userId, t.day] }),
])

/** 订阅记录 */
export const subscriptions = mysqlTable('subscriptions', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  /** monthly | yearly */
  plan: varchar('plan', { length: 16 }).notNull(),
  /** active | expired | canceled */
  status: varchar('status', { length: 16 }).notNull(),
  /** payment | gift | promo —— 订阅可以不来自支付 */
  source: varchar('source', { length: 16 }).notNull().default('payment'),
  /** ⭐ 可空：赠送/活动的订阅没有支付，但付费订阅要能追溯到那笔钱 */
  paymentId: int('payment_id').references(() => payments.id),
  startAt: datetime('start_at', { mode: 'date', fsp: 3 }).notNull(),
  endAt: datetime('end_at', { mode: 'date', fsp: 3 }).notNull(),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [index('subscriptions_user_idx').on(t.userId, t.endAt)])

/**
 * ⭐ 商品目录（**可配置** —— 改价不用发版）。
 *
 * ⚠️ 为什么落库而不是写死在代码里：价格必须**和小程序里显示的一致**，
 *    而小程序审核要 1–3 天 —— 把价格绑在发版上，促销/调价就废了。
 *    与 reward_rules 是同一个判断：**能被运营改的东西不要写死在代码里**。
 *
 * ⚠️ 但**下单时必须快照**（见 payments 的 goods_code / goods_amount）：
 *    商品以后改了，历史订单必须还是当时那个商品 —— 改配置不追溯。
 *
 * ⚠️⚠️ price_fen 必须与**微信侧「道具管理」里的价格一致**：
 *    道具价格安卓 / iOS 双端通用，且发货推送会带 ActualPrice 供对账。
 *
 * ⚠️ 首档不能低于 ¥1.00（iOS 最低支付金额）—— 不变量由 shared 的单元测试守着。
 */
export const goods = mysqlTable('goods', {
  /** 商品码：energy_10 / energy_300 / energy_3000 …（下单时用它，不用自增 id） */
  code: varchar('code', { length: 32 }).notNull().primaryKey(),
  /** energy —— 决定发货加到哪儿（见 shared 的 GOODS_KIND）；解冻卡已作废 */
  kind: varchar('kind', { length: 16 }).notNull(),
  /** 发多少（点 / 张） */
  amount: int('amount').notNull(),
  /** 售价，单位**分**（2000 = ¥20.00）。⚠️ 必须是整元（微信道具只收整数元） */
  priceFen: int('price_fen').notNull(),
  /**
   * ⭐ 微信侧「道具管理」里的**道具 ID**。
   * ⚠️ 可空：开通虚拟支付、建好道具之前是空的（那时只有 mock 通道能下单）。
   */
  xpayProductId: varchar('xpay_product_id', { length: 64 }),
  title: varchar('title', { length: 32 }).notNull(),
  subtitle: varchar('subtitle', { length: 64 }).notNull().default(''),
  /** 角标文案（如「最划算」），可空 */
  badge: varchar('badge', { length: 16 }),
  sort: int('sort').notNull().default(0),
  enabled: boolean('enabled').notNull().default(true),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
})

/** 支付（财务凭证，独立于订阅） */
export const payments = mysqlTable('payments', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  /** 微信支付商户单号（**我们自己生成**的，也是发货的幂等键） */
  outTradeNo: varchar('out_trade_no', { length: 64 }).notNull().unique(),
  /**
   * ⭐ 商品码 —— **下单那一刻的快照**。
   * ⚠️ 它占的是原来 plan 列的位置（monthly | yearly，旧包月模型的遗留）——
   *    那一列在 0020 里删掉了。分两步走是因为 drizzle-kit 对「同时删一列加一列」
   *    会弹交互式 rename 提问，非 TTY 环境答不了。
   * ⚠️ 这一列占的是原来 plan 的位置（monthly | yearly，旧包月模型的遗留）。
   * ⚠️ 不 join goods 表：商品以后改价改名，历史订单必须还是当时那个商品。
   */
  goodsCode: varchar('goods_code', { length: 32 }).notNull().default(''),
  /** 商品种类快照（energy）—— 发货时按它分支 */
  goodsKind: varchar('goods_kind', { length: 16 }).notNull().default(''),
  /** 发多少点/张的快照 */
  goodsAmount: int('goods_amount').notNull().default(0),
  /** 金额，单位分（¥20 → 2000）。⚠️ 必须与微信侧道具价格一致，发货时对账 */
  amount: int('amount').notNull(),
  /** pending | paid | refunded | failed */
  status: varchar('status', { length: 16 }).notNull().default('pending'),
  /** 微信支付预支付会话 id —— 查单 / 关单要用 */
  prepayId: varchar('prepay_id', { length: 64 }),
  /**
   * ⭐ 虚拟支付平台返回的单号（文档里的 wx_order_id）。
   * ⚠️ 和 out_trade_no（我们自己生成的）是两个东西：查单、对账、退款都用它。
   */
  xpayOrderId: varchar('xpay_order_id', { length: 64 }),
  /** 支付环境：0 = 现网，1 = 沙箱。⚠️ 同一个单号在两边是两个世界 */
  payEnv: int('pay_env').notNull().default(0),
  /**
   * ⚠️ 微信支付订单号，**和 out_trade_no 是两个东西**。
   *    对账、退款全靠它；out_trade_no 是我们自己生成的商户单号。
   */
  transactionId: varchar('transaction_id', { length: 64 }),
  paidAt: datetime('paid_at', { mode: 'date', fsp: 3 }),
  /**
   * ⭐ 发货时间。
   * ⚠️ paid 是「钱到了」，delivered 是「货发了」—— 两件事，不合成一个：
   *    钱到了但发货失败（我们写库挂了）是**必须能被发现**的状态。
   * ⚠️ 发货有两条路（平台推送、主动查单），两条都要幂等地写这一个时间戳。
   */
  deliveredAt: datetime('delivered_at', { mode: 'date', fsp: 3 }),

  /** 退款是**独立的单**，不是把 status 改成 refunded 就完事 */
  refundNo: varchar('refund_no', { length: 64 }),
  refundAmount: int('refund_amount'),
  refundedAt: datetime('refunded_at', { mode: 'date', fsp: 3 }),

  /** ⭐ 支付回调原文 —— 对账出问题时这是唯一的救命稻草 */
  rawNotify: text('raw_notify'),

  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  // 微信订单号唯一（未支付时为 NULL，MySQL 的 UNIQUE 允许多个 NULL）
  uniqueIndex('payments_transaction_idx').on(t.transactionId),
  index('payments_user_time_idx').on(t.userId, t.createdAt),
])

/**
 * ⭐⭐ **收藏 —— 用户收藏了一个句子**（不是某一次提交）。
 *
 * ⚠️ 与 likes 的区别别混：likes 赞的是**一次挑战**（submission），
 *    收藏收的是**这个竞技场 / 这句话本身** —— 用户想「以后还能找到它」，
 *    与谁读得好、读了几次无关。
 *
 * ⚠️ 主键就是 (user_id, article_id)：收一次就够了，重复点不会产生第二行
 *    （收藏是**幂等**的开关，不是流水）。
 * ⚠️ 句子下架（isActive=false）**不清收藏**：收藏是用户的东西，
 *    句子还在（arena 路由也不校验 isActive），列表里照常看得到。
 */
export const favorites = mysqlTable('favorites', {
  userId: int('user_id').notNull().references(() => users.id),
  /**
   * ⚠️ **不再 REFERENCES articles**（迁移 0047 去掉）：删句子时**留用户数据**，
   *    而外键约束与「留历史」互斥（`ERROR 1451`）。三条理由见 services/article-delete.ts：
   *    ① id 是内容哈希 ⇒ 同一句加回来历史自动接回；
   *    ② 指向已删句子的行**不会出现在界面上**（列表都走 innerJoin(articles)）；
   *    ③ 留历史比删用户的成绩安全得多。
   */
  articleId: varchar('article_id', { length: ARTICLE_ID_LENGTH }).notNull(),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  /** ⭐ 一人一句一行 —— 收藏是个开关 */
  primaryKey({ columns: [t.userId, t.articleId] }),
  /** 「我的收藏」列表：按收藏时间倒序（最近收的排前面） */
  index('favorites_user_time_idx').on(t.userId, t.createdAt),
])

/** LLM 对某次提交的反馈 */
export const reviews = mysqlTable('reviews', {
  id: int('id').autoincrement().primaryKey(),
  submissionId: varchar('submission_id', { length: SUBMISSION_ID_LENGTH }).notNull().references(() => submissions.id),
  /**
   * ⚠️ 可空 —— LLM 反馈是异步的，pending 时还没有正文。
   *    参考文本也在这里：reviews 只是「对某次提交的反馈」，与讯飞的分无关。
   */
  content: text('content'),
  /** 哪个模型 / 版本 */
  model: varchar('model', { length: 32 }),

  /** pending | done | failed —— 调模型会失败、要重试，必须有状态机 */
  status: varchar('status', { length: 16 }).notNull().default('pending'),
  attempts: int('attempts').notNull().default(0),
  error: varchar('error', { length: 255 }),

  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  index('reviews_submission_idx').on(t.submissionId),
  // 异步 worker 靠这条捞「待处理」
  index('reviews_status_idx').on(t.status, t.createdAt),
])


/* ================================================================== */
/* ⭐ 解冻卡 / 奖励 / 能量流水                                           */
/*    规格：docs/design/reward-system.md 与 docs/design/growth-and-energy.md */
/* ================================================================== */



/**
 * ⭐ 奖励规则 —— **可配置**，于是运营改阈值不用发版。
 *
 * ⚠️ trigger 是**封闭枚举**（streak_milestone / sentence_top_exceed / daily_topup），
 *    不是自由表达式。加新触发点要发版，但不改求值器 ——
 *    自由表达式引擎没法测、也没法向用户解释，而「弹性可配置」要的是
 *    **阈值和数量**可配，不是**逻辑**可配。
 *
 * ⚠️ 改配置**不追溯**：规则只对 starts_at 之后的事件生效。
 *    改配置 = 停旧规则 + 起新规则（这也是「必须落库」的根本原因）。
 */
export const rewardRules = mysqlTable('reward_rules', {
  id: int('id').autoincrement().primaryKey(),
  /** 规则标识，唯一。grantReward 的幂等键里有它 */
  code: varchar('code', { length: 64 }).notNull().unique(),
  trigger: varchar('trigger', { length: 32 }).notNull(),
  /** 结构化参数（阈值 / N 等），JSON */
  params: text('params'),
  /** 只剩 energy —— unfreeze 那种商品 2026-10 已作废 */
  rewardKind: varchar('reward_kind', { length: 16 }).notNull(),
  rewardAmount: int('reward_amount').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  /** 生效时间 —— 只对之后的事件生效（不追溯） */
  startsAt: datetime('starts_at', { mode: 'date', fsp: 3 }),
  /** 上限：防正反馈失控（奖励发能量 ⇒ 多读 ⇒ 更多提交 ⇒ 更多奖励） */
  dailyCap: int('daily_cap'),
  lifetimeCap: int('lifetime_cap'),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
})

/**
 * ⭐ 奖励发放流水 —— **幂等键就在这里**。
 *
 * ⚠️⚠️ unique(rule_code, ref_type, ref_id, user_id) 是整套奖励系统的安全底：
 *    重放、补跑、并发、改配置，全靠它兜底。没有它，同一次挑战会被发好几次。
 *
 * ⚠️ ref_id 用 **submission_id**，不是 article_id：
 *    规则 B 是「每次破纪录都发」，用 article_id 做键会导致一个人在同一句上
 *    一辈子只发一次。
 *
 * ⚠️ reward_kind / reward_amount 存的是**快照** —— 规则后来改了，
 *    历史发放记录也不该跟着变。
 */
export const rewardGrants = mysqlTable('reward_grants', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  ruleCode: varchar('rule_code', { length: 64 }).notNull(),
  /** submission | day | purchase */
  refType: varchar('ref_type', { length: 16 }).notNull(),
  refId: varchar('ref_id', { length: 64 }).notNull(),
  rewardKind: varchar('reward_kind', { length: 16 }).notNull(),
  rewardAmount: int('reward_amount').notNull(),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  uniqueIndex('reward_grants_idem_idx').on(t.ruleCode, t.refType, t.refId, t.userId),
  index('reward_grants_user_idx').on(t.userId, t.createdAt),
])

/**
 * ⭐ 能量流水 —— **流水是真相，users.energy 是缓存**。
 *
 * ⚠️⚠️ 两者必须**在同一个事务里**写。分开写就一定会漂移，
 *    而「余额和流水对不上」是最难查的一类问题（没有任何东西看起来是坏的）。
 *
 * ⚠️⚠️ **它和 cookie_ledger 结构一模一样，但刻意是两张表** ——
 *    理由完整地写在 cookie_ledger 的注释里（别把它们合并，先看那段）。
 *
 * reason 取值：daily_topup / purchase / challenge_hold / challenge_release / admin /
 * 以及奖励规则的 code。
 *
 * ⚠️ unique(reason, ref_type, ref_id, user_id) 是**一次性发放**的幂等键：
 *    同一条 submission 的 hold 只会有一行、同一天的 topup 只会有一行。
 *    （hold 与 release 的 reason 不同，所以不会互相撞。）
 */
/**
 * ⭐ 饼干流水 —— **流水是真相，users.cookies 是缓存**（与能量同一套结构）。
 *
 * ⚠️⚠️ 两者必须**在同一个事务里**写（理由同能量：漂移没有任何东西看起来是坏的）。
 *
 * ## ⭐⭐ 为什么和 energy_ledger 是**两张表**，而不是一张带 currency 列的
 *
 * ⚠️ 它们的结构确实一样（delta / reason / ref_type / ref_id / 幂等键），
 *    所以"消除重复"的念头会反复出现。别那么做，理由有四条：
 *
 * ① **两种币的性质不同**：能量**可以花钱买**（purchase 那条 reason 是真钱），
 *    饼干只能赚。合成一张表之后，"这个月的充值收入是多少"要**按 reason 过滤**
 *    才敢算 —— 而收入口径不该藏在WHERE 子句里。
 * ② **审计问的是两个问题**："我充的钱去哪了" 与 "我赚的饼干去哪了"。
 *    两张表各自回答一个，不用每次都带上 `currency = ?`。
 * ③ **类型上防误发**：分开之后 `addEnergy` 在代码层面**碰不到饼干**
 *    （反之亦然）。合成一张表意味着"给能量记一笔"和"给饼干记一笔"
 *    是同一段代码，**错一个参数就发错币** —— 而那种错没有任何东西看起来是坏的。
 * ④ **幂等键的语义会变脏**：现在是 `unique(reason, ref_type, ref_id, user_id)`；
 *    合并之后必须变成 `unique(currency, reason, ref_type, ref_id, user_id)`，
 *    等于把"币种"混进业务键里。而这两张表的 reason 取值本来就不同
 *    （`challenge_hold` 只属于能量，`conquer` 只属于饼干）。
 *
 * ⚠️ 一句话：**它们长得像，但不是同一件事的两个副本，是两件事恰好形状相同。**
 *    重复的判据是"同一份真相有两处写法"，而这里的两份真相本来就是分开的。
 *
 * reason 取值：conquer（攻克入账）/ exchange（换能量出账）/ admin。
 *
 * ⚠️ 「累计获得」**从这张表现算**（`SUM(delta) WHERE delta > 0`），不另存一列 ——
 *    多存一列就多一处会漂移的地方，而它只在个人主页用一次。
 *
 * ⚠️ unique(reason, ref_type, ref_id, user_id) 是**一次性发放**的幂等键：
 *    同一条 submission 的攻克入账只会有一行。出账（exchange）的 ref 是兑换单号。
 */
export const cookieLedger = mysqlTable('cookie_ledger', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  /** 正数入账（攻克）、负数出账（换能量），单位「块」 */
  delta: int('delta').notNull(),
  reason: varchar('reason', { length: 64 }).notNull(),
  /** submission | exchange | admin */
  refType: varchar('ref_type', { length: 16 }).notNull(),
  refId: varchar('ref_id', { length: 64 }).notNull(),

  /**
   * ⭐ **这一笔属于哪一次参与**（用户 2026-10 定）—— 让"我在这一句上攒了多少"能直接汇总。
   *
   * ⚠️ 为什么记 participation 而不是 article：participation 是「一次挑战」
   *    （一句 + 局内所有人），它天然带着 article ✓；反过来只记 article 就拿不回局信息 ✗。
   *    两个维度最终都从这一列 + submissions 推得出来，不必各存一份。
   *
   * ⚠️ **可空**：换能量 / 运营调整那些行**不属于任何参与**（不是"读出来的"）。
   *    空就是空，**不是空串** —— 所以既不给 DEFAULT 也不 NOT NULL。
   *    （与 0057/0058 那条"非空列要先给 DEFAULT 再回填再 DROP DEFAULT"是两回事：
   *      那些是本来就必须有值的列。）
   */
  participationId: varchar('participation_id', { length: PARTICIPATION_ID_LENGTH }),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  uniqueIndex('cookie_ledger_idem_idx').on(t.reason, t.refType, t.refId, t.userId),
  /** ⭐ 按参与汇总（"这一局/这一句我攒了多少"）—— 没有它每次都要全表扫 */
  index('cookie_ledger_participation_idx').on(t.participationId),
  index('cookie_ledger_user_idx').on(t.userId, t.createdAt),
])

/**
 * ⭐⭐ **积分账本**（prd §7.6a）—— 只增不减的参与累积，**流水就是真相**。
 *
 * ⚠️ 与 cookie_ledger 的本质区别：这里**只有入账**，没有出账、没有余额缓存列。
 *    积分不能花、不能扣（用户 2026-12-23 定），总数 = `SUM(delta)`。
 * ⚠️ 唯一写入方是 services/points.ts 的 grantPoints；这里是「一次结算只记一次」的底账。
 * ⚠️ unique(reason, ref_type, ref_id, user_id) 是**一次性发放的幂等键**：
 *    · 朗读：reason='read_confirm'、refType='submission'、refId=submissionId；
 *    · 背单词：reason='vocab_review'、refType='vocab_session'、refId=sessionId。
 */
export const pointLedger = mysqlTable('point_ledger', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  /** 只入不出：恒为正（单位「积分」） */
  delta: int('delta').notNull(),
  reason: varchar('reason', { length: 64 }).notNull(),
  /** submission | vocab_session */
  refType: varchar('ref_type', { length: 16 }).notNull(),
  refId: varchar('ref_id', { length: 64 }).notNull(),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  uniqueIndex('point_ledger_idem_idx').on(t.reason, t.refType, t.refId, t.userId),
  index('point_ledger_user_idx').on(t.userId, t.createdAt),
])

export const energyLedger = mysqlTable('energy_ledger', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  /** 正数入账、负数出账，单位「点」 */
  delta: int('delta').notNull(),
  reason: varchar('reason', { length: 64 }).notNull(),
  /** submission | day | purchase | reward */
  refType: varchar('ref_type', { length: 16 }).notNull(),
  refId: varchar('ref_id', { length: 64 }).notNull(),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  uniqueIndex('energy_ledger_idem_idx').on(t.reason, t.refType, t.refId, t.userId),
  index('energy_ledger_user_idx').on(t.userId, t.createdAt),
])

/**
 * ⭐⭐ **连战覆盖日** —— 补签 / 整段修复补回的天（`kind = 'makeup' | 'repair'`）。
 *
 * ⚠️ 连战日 = 已确认的朗读（`submissions.confirmed_at` 非空）∪ 这张表。
 *    单靠 submissions 推不出「补回的天」：补签会把 lastReadDate 往前推，
 *    修复更是直接补历史空隙 —— 不落这张表，日历与下一次修复会与连战漂移。
 * ⚠️ 主键 `(user_id, date)`：同一天最多被补一次（补签/修复的幂等底线）。
 * ⚠️ 唯一写入方：services/streak.ts 的 `recordFilledDays`。
 */
export const streakFilledDays = mysqlTable('streak_filled_days', {
  userId: int('user_id').notNull().references(() => users.id),
  /** 'YYYY-MM-DD'（北京时间自然日） */
  date: varchar('date', { length: 10 }).notNull(),
  /** makeup = 补签补回的天；repair = 整段修复补回的天 */
  kind: varchar('kind', { length: 16 }).notNull(),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  primaryKey({ columns: [t.userId, t.date] }),
])

/* ------------------------------------------------------------------ */
/* ⭐ 生词本与词典（prd §7.12）                                         */
/* ------------------------------------------------------------------ */

/**
 * ⭐⭐ **词典词条** —— 全站共用的**词级缓存**，不是"用户查词流水"。
 *
 * 取数顺序（唯一实现见 services/dict.ts）：
 *   ① 这张表命中 ⇒ 直接返回（同一个词第二次查**不发外网**）；
 *   ② 未命中 ⇒ 拉有道 `dict.youdao.com/jsonapi` → 解析 → upsert 到这里 → 返回；
 *   ③ 有道拿不到 ⇒ 查词接口回 `entry: null`，**不拿正文兜底**（用户 2026-12-14 定）。
 *
 * ⚠️ 只存**解析后的展示字段**，不存原始 JSON：原始响应 30–200KB/词，
 *    存下来既没必要也放不下（这张表是"大家查过的词都会留一份"）。
 * ⚠️ 词典数据有版权边界：只存展示所需字段、标注来源；要下架某条直接删行即可。
 * ⚠️ `word` 是小写清洗后的词形（见 shared/vocab.ts 的 cleanVocabWord）——
 *    与 `vocab_words.word` 同一个口径，否则"查过"和"加过"会对不上。
 */
export const dictEntries = mysqlTable('dict_entries', {
  word: varchar('word', { length: 64 }).primaryKey(),
  /** 词典归并后的原形（seashells → seashell）；查不到原形时等于 word */
  headword: varchar('headword', { length: 64 }).notNull(),
  /** 英美音标（不带斜杠；词典不给就是空串） */
  phoneticUs: varchar('phonetic_us', { length: 64 }).notNull().default(''),
  phoneticUk: varchar('phonetic_uk', { length: 64 }).notNull().default(''),
  /** 全部义项（已按「；」拆条） */
  senses: json('senses').$type<string[]>().notNull(),
  /** 变体：复数 / 比较级 / 过去式…（有则存，多数词没有） */
  variants: json('variants').$type<DictVariant[]>().notNull(),
  /** 双语例句（最多 3 条） */
  examples: json('examples').$type<DictExample[]>().notNull(),
  /** 助记（谐音 / 词根；最多 2 条） */
  mnemonics: json('mnemonics').$type<string[]>().notNull(),
  /** AI 释义（已剥 HTML 的纯文本；词典没有就是空串） */
  aiDefinition: text('ai_definition').notNull(),
  /**
   * ⭐ **英美发音的对象存储 key**（`null` = 这条词还没存发音）。
   *
   * ⚠️ 用户 2026-12-14 定：发音要静态存储 —— 第一次查词时从有道拉一次、
   *    写进我们的对象存储；之后播我们的副本，有道挂了也不影响已存的词。
   * ⚠️ 存 key 而不是 URL：云端是 `cloud://` fileID、本机是 `/media/...`，
   *    由 `services/dict-audio.ts` 按 `STORAGE` 统一翻译（与标准音同一套）。
   */
  audioUsKey: varchar('audio_us_key', { length: 255 }),
  audioUkKey: varchar('audio_uk_key', { length: 255 }),
  /**
   * 来源（当前只有 `youdao`）。**接口不下发**，只作数据出处。
   * ⚠️ 历史值 `article` 是早期正文兜底写进来的残缺词条；查词时会被忽略并重新拉有道覆盖。
   */
  source: varchar('source', { length: 16 }).notNull().default('youdao'),
  /** 抓取时刻 —— 也是"这条有多旧"的唯一判据（本期不过期，留作以后刷新用） */
  fetchedAt: datetime('fetched_at', { mode: 'date', fsp: 3 }).notNull(),
}, (t) => [
  /** 按原形找同族词（"这个词家族还查过什么"）—— 生词本的干扰项也可能用到 */
  index('dict_entries_headword_idx').on(t.headword),
])

/**
 * ⭐⭐ **我的生词本**（一个用户一个词一行）。
 *
 * ⚠️ 只存**单词本身**，不存来源句子（用户 2026-12-14 定）：
 *    复习卡回答的是"这个词是什么意思"，不是"它出自哪句"。
 * ⚠️ `(user_id, word)` 唯一 ⇒ 重复加入是幂等的（与收藏同一个套路）。
 * ⚠️ 记忆曲线只存**当前状态**；每次答题的流水在 `vocab_reviews`（可重算、可解释）。
 */
export const vocabWords = mysqlTable('vocab_words', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  /** 小写清洗后的词形（用户长按看到的形） */
  word: varchar('word', { length: 64 }).notNull(),
  /** 词典原形（复习卡背面显示；与 word 不同时两个都显示） */
  headword: varchar('headword', { length: 64 }).notNull().default(''),
  /** ⭐ SM-2 难度因子 ×100（250 = 2.5）：存整数避免浮点在库/端之间抖 */
  ease: int('ease').notNull().default(250),
  /** 当前间隔（天）；0 = 还没复习过 */
  intervalDays: int('interval_days').notNull().default(0),
  /** 连续答对次数（答错归零） */
  repetitions: int('repetitions').notNull().default(0),
  /** 累计答错次数（只增） */
  lapses: int('lapses').notNull().default(0),
  /** SM-2 下次复习的**精确时刻**（不是自然日）；到期（`dueAt <= now`）才进入复习与首页待复习数（无额外 24h 小考冷却） */
  dueAt: datetime('due_at', { mode: 'date', fsp: 3 }).notNull(),
  lastReviewedAt: datetime('last_reviewed_at', { mode: 'date', fsp: 3 }),
  /** 已掌握 = 不再进复习（用户手动标，不由算法自动判） */
  mastered: boolean('mastered').notNull().default(false),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  uniqueIndex('vocab_words_user_word_idx').on(t.userId, t.word),
  /** 列表/复习都按「到期的排前面」查，这个索引兜住它 */
  index('vocab_words_user_due_idx').on(t.userId, t.mastered, t.dueAt),
])

/**
 * ⭐ **复习流水**（一次答题一行，只增不改）。
 *
 * ⚠️ 它是"记忆曲线怎么走过来的"的**证据**：间隔前后 / 质量分 / 用时 / 发了几块饼干。
 *    当前状态在 `vocab_words`，两者不要互相推导 —— 流水能回答"为什么今天到期"。
 * ⚠️ 删词时 `vocab_id` 级联删（用户的复习历史跟着词走）；`word` 留一份快照，
 *    即使以后改了清洗规则也看得懂这条历史考的是哪个词。
 */
export const vocabReviews = mysqlTable('vocab_reviews', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  vocabId: int('vocab_id').notNull().references(() => vocabWords.id, { onDelete: 'cascade' }),
  word: varchar('word', { length: 64 }).notNull(),
  /**
   * ⭐ **端侧生成的幂等键**（每张卡一个，重试复用同一个）。
   *
   * ⚠️ 为什么不是"5 秒内算重试"：那会把用户在 5 秒内对**同一个词**的第二次正常复习
   *    也当成重试（标记已掌握又取消、然后立刻复习，实测踩到）。
   *    重试的判据只能是"同一个动作 id" —— 与能量/饼干的 `ref_id` 同一套思路。
   * ⚠️ 可空：老客户端不带它时服务端自己生成一个，只是那种请求不具备重试幂等性。
   */
  attemptId: varchar('attempt_id', { length: 64 }),
  /**
   * ⭐ **这一场复习的 id**（服务端在取卡时签发，整场复用）——
   *    答题流水留一份作历史；积分结算以 `vocab_review_sessions` /
   *    `vocab_session_cards` 里的实际发卡与作答为准，不靠本列聚合。
   * ⚠️ 可空：历史客户端 / 旧行没有它；新答题必须带服务端场次。
   */
  sessionId: varchar('session_id', { length: 64 }),
  correct: boolean('correct').notNull(),
  /**
   * ⭐ 答这一题时**这个词是否真的到期** —— 只作历史留档；
   *    2026-12-29 起结算不再看它，也不再区分 due / extra 会话。
   */
  wasDue: boolean('was_due').notNull().default(false),
  /** SM-2 质量分 0–5 */
  quality: int('quality').notNull(),
  /** 答题用时（毫秒；端侧没给就是 null） */
  elapsedMs: int('elapsed_ms'),
  /** 这次复习前后的间隔（天）—— 曲线可解释 */
  intervalBefore: int('interval_before').notNull(),
  intervalAfter: int('interval_after').notNull(),
  /** 这次之后的难度因子 ×100 */
  easeAfter: int('ease_after').notNull(),
  /** 这次发了几块饼干 —— **结算时**写入（0 = 没发 / 还没结算） */
  reward: int('reward').notNull().default(0),
  reviewedAt: datetime('reviewed_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  /** ⭐ 同一张卡的重复提交只能落一行（幂等的底） */
  uniqueIndex('vocab_reviews_attempt_idx').on(t.userId, t.attemptId),
  /** 按场结算：把这一场的答题行一次捞出来 */
  index('vocab_reviews_session_idx').on(t.userId, t.sessionId),
  index('vocab_reviews_user_time_idx').on(t.userId, t.reviewedAt),
  index('vocab_reviews_vocab_idx').on(t.vocabId),
])

/**
 * ⭐ **一次复习的场次**（服务端签发）。
 *
 * ⚠️ `id` 只由 `services/vocab.ts` 的 `reviewSession` 生成，答题 / 结算必须引用
 *    同一个用户的有效场次；端侧不能再自造 `sessionId`。
 * ⚠️ 卡片清单在 `vocab_session_cards`；到期 / 已掌握 / 是否属于本场
 *    在答题时还会再验证一次，防止预先创建多场反复计分。
 */
export const vocabReviewSessions = mysqlTable('vocab_review_sessions', {
  id: varchar('id', { length: 64 }).primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  /** 场次有效期；过期后不能再用它提交新答案（已记下的答题仍可结算） */
  expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
  /** 整场结算时刻；非空后不再接受新答案（重复结算只回放同一结果） */
  settledAt: datetime('settled_at', { mode: 'date', fsp: 3 }),
  createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
}, (t) => [
  index('vocab_review_sessions_user_idx').on(t.userId, t.createdAt),
])

/**
 * ⭐ **场次发出去的每一张卡**（一场最多 20 张）。
 *
 * ⚠️ 同一场同一词只能有一条；`answered_at` 在首次合法答题时写入，
 *    之后的重复答题（不同 attemptId）会被拒绝，同 attemptId 的请求重试只回放结果。
 * ⚠️ 删除生词本里的词时卡片随 `vocab_id` 级联删除。
 */
export const vocabReviewSessionCards = mysqlTable('vocab_session_cards', {
  sessionId: varchar('session_id', { length: 64 })
    .notNull()
    .references(() => vocabReviewSessions.id, { onDelete: 'cascade' }),
  vocabId: int('vocab_id').notNull().references(() => vocabWords.id, { onDelete: 'cascade' }),
  /** 发卡时的词形快照（复习流水里也留一份） */
  word: varchar('word', { length: 64 }).notNull(),
  /** 这一场里的顺序（从 1 开始） */
  position: int('position').notNull(),
  answeredAt: datetime('answered_at', { mode: 'date', fsp: 3 }),
  /** 首次合法答题的对错快照；未答为 null */
  correct: boolean('correct'),
}, (t) => [
  primaryKey({ columns: [t.sessionId, t.vocabId] }),
  uniqueIndex('vocab_review_session_cards_pos_idx').on(t.sessionId, t.position),
  index('vocab_review_session_cards_vocab_idx').on(t.vocabId),
])

/**
 * ⚠️ **历史表：生词小考完成记录**（2026-12-14 定，2026-12-29 起不再写入）。
 *    小考周期 / 24h 倒计时已取消；表保留只为历史数据，不再被服务读取或写入。
 */
export const vocabExams = mysqlTable('vocab_exams', {
  id: int('id').autoincrement().primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  sessionId: varchar('session_id', { length: 64 }).notNull(),
  wordCount: int('word_count').notNull(),
  completedAt: datetime('completed_at', { mode: 'date', fsp: 3 }).notNull(),
  nextExamAt: datetime('next_exam_at', { mode: 'date', fsp: 3 }).notNull(),
}, (t) => [
  uniqueIndex('vocab_exams_session_idx').on(t.userId, t.sessionId),
  index('vocab_exams_user_time_idx').on(t.userId, t.completedAt),
])
