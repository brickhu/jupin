
/**
 * ⭐ 一段标准音的引用。
 *
 * ⚠️⚠️ 字段含义**由 kind 决定**，客户端必须按它解释：
 *    · 'cloud' → 云存储 fileID，要用 wx.cloud.getTempFileURL 换地址
 *    · 'http'  → 服务端路径，客户端加 BASE_URL 前缀直接用
 *
 * ⚠️ 两种形态都要活着，因为它们对应两种运行环境：
 *    · 'cloud' —— 云托管（真机 / 体验版 / 正式版），音频在对象存储里
 *    · 'http'  —— 本机 Docker，没有云存储，由服务端读 content/ 回吐
 *    只留一种，另一种环境就永远测不到这个功能 —— 而「真机上才发现播不出来」
 *    正是这类功能最典型的死法。
 *
 * ⚠️ 它**不是**「音频地址」，也不该被当成地址用：服务端存的是对象存储的 key，
 *    直接塞给 InnerAudioContext 就是一个 404 的相对路径。
 */
import type { LangTag } from '../lang'
import type { ArticleKnowledge, ReadingSoundType } from '../knowledge'
import type { ArticleStudy } from '../study'

export interface AudioRef {
  full: string
  kind: 'cloud' | 'http'
}

/**
 * 内容静态资源结构。
 * ⚠️ 内容不走后端 API 查库，全部由 CDN 分发。
 *    正文的位置**由 id 推导**（`content/articles/<id>.json`，见 services/content.ts
 *    的 contentPathOf）—— 库里**不存路径**（曾经那列 \`content_json\` 已删除，
 *    因为它是同一件事的第二个真相）；standardAudio 那一列仍存对象存储的 key。
 */

/**
 * ⭐ 句子难度 —— **朗读难度**，CEFR 六档标签：A1 / A2 / B1 / B2 / C1 / C2。
 *
 * ⚠️ 数据里存的就是**标签字符串**，不再有"三个判据分 + 代码加权"那一层：
 *    档位由 LLM 直接给（判断思路写进提示词），代码只做校验与排序（见 level.ts）。
 * ⚠️ 多语言时标签随语言的刻度变（英语 A1–C2 / 日语将来 N5–N1）——
 *    所以禁止把它当数字存。
 */
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type ArticleLevel = (typeof CEFR_LEVELS)[number]

/**
 * ⭐ **旧版学习建议**（`articles.tips` 数组形状）—— 2026-12-24 前生成的内容仍是它。
 *
 * ⚠️ 新生成句的 `tips` 就是**一个字符串**（老师写给学习者的整篇建议）；
 *    读取方也认更老的：数组 = 旧文案（reading / grammar），`schemaVersion: 1` 对象 = 旧结构化知识点。
 * ⚠️ 旧数组只保留兼容，不再由新提示词生成；写新形状时不要混入数组条目。
 */
export type StudyTipKind = 'reading' | 'grammar'
export interface StudyTip {
  kind: StudyTipKind
  text: string
}
/** `articles.tips` 的合法形状：新单字段建议文本 / 旧扁平数组 / 旧结构化知识点 */
export type ArticleTips = string | StudyTip[] | ArticleKnowledge | ArticleStudy

/**
 * 学习建议的收口：只认两个 kind、丢掉空文本、**每类最多 5 条**（共 10 条，**不编内容**）。
 * ⭐ 用户 2026-12-18：朗读技巧 / 语法理解各 3–5 条（按句子复杂度）。
 * ⚠️ 服务端写入与内容生产侧共用这一份，避免两处对"什么算合法建议"各说各话。
 */
export function normalizeTips(v: unknown): StudyTip[] {
  if (!Array.isArray(v)) return []
  const out: StudyTip[] = []
  const counts = { reading: 0, grammar: 0 }
  for (const item of v) {
    const x = (item ?? {}) as { kind?: unknown; text?: unknown }
    const kind = x.kind === 'grammar' ? 'grammar' : x.kind === 'reading' ? 'reading' : null
    const text = typeof x.text === 'string' ? x.text.trim() : ''
    if (!kind || !text || counts[kind] >= 5) continue
    counts[kind]++
    out.push({ kind, text })
  }
  return out
}

/**
 * ⭐ **一个可播文件**（`articles.audios` 数组的一项）。
 *
 * ⚠️⚠️ 逐词时间戳与响度包络都挂在这里 ——「谁在念，就用谁的时间戳」。
 *    `voice` 是 **TTS 引擎音色 id**（如 `Donna_v3.1`），不是口音标签。
 */
export interface AudioTiming {
  items: { startMs: number; endMs: number }[]
  frameMs?: number
  levels?: number[]
}
export interface ArticleAudioRecord {
  /** TTS 引擎音色 id（合法值见 shared 的 VOICES 目录） */
  voice: string
  /** 对象存储 key（规则与盘上路径一致：content/audio/<id>[.uk].mp3） */
  key: string
  durationMs: number | null
  timing: AudioTiming | null
}

/**
 * ⭐ 句子的**视觉主题** —— 卡片配图与配色：{ image, background, foreground }。
 *
 * ⚠️ 三个字段都是「怎么画」：
 *    · image      —— 配图（静态资源路径 / 云存储引用）
 *    · background —— 背景色
 *    · foreground —— 前景（文字）色
 * ⚠️ 整份 theme 可以为空（老内容没有），端侧据此退回默认配色。
 */
export interface ArticleTheme {
  /** 配图；暂时留 null（见 theme.ts 的说明） */
  image: string | null
  background: string
  foreground: string
}

/**
 * ⭐ **句子封面**（`articles.cover`）—— 我们自己的静态存储记录。
 *
 * ⚠️ 存的是**我们桶里的 key**，不是第三方图床 URL：图库（Pixabay / Pexels）的图
 *    在本地生产时下载、转存，运行时不依赖外部图源。
 * ⚠️ 署名信息一起存：图库许可要求标来源，前端要显示。
 */
export type CoverSource = 'pixabay' | 'pexels' | 'manual'

export interface ArticleCoverRecord {
  source: CoverSource
  /** 原图 key（如 content/cover/<id>.jpg） */
  key: string
  /** 缩略图 key（列表/预览用） */
  thumbKey: string
  width: number
  height: number
  /** 主色（加载底色） */
  color: string
  alt: string
  /** 图库照片页 */
  pageUrl: string
  photographer: { name: string; url: string }
  /** 许可标识（pixabay-content-license / pexels-license） */
  license: string
  /** 生产时用的检索词，便于追溯/换图 */
  query: string
  /** ⭐ 记录更新时间（毫秒）—— 客户端图片缓存的失效钥匙；老记录没有 = 0 */
  updatedAt?: number
}

/** 文章正文静态 JSON —— 路径由文章 id 推导：content/articles/<id>.json */
export interface ArticleContent {
  /**
   * ⭐ 文章 id = **内容 hash**（sha256(正文 trim 后) 的十六进制**前 16 位**，
   *    长度定义在 shared 的 constants:ARTICLE_ID_LENGTH）。
   *
   * ⚠️ 三处必须**同一个值**：文件名、这份 JSON 的 id、articles.id。
   *    内容一改就是新文章（老提交/排期仍指向老正文）。
   *    口径的唯一定义在 tools/pipeline/src/lib/article-id.ts（articleIdOf）。
   */
  id: string  /** 句子原文 —— 评分的参考文本 */
  text: string
  /**
   * ⭐ **这句话是谁说的**（`articles.author`）—— 可空，可留空
   *    （不知道 / 没有署名 = null）；按原文署名拆出，不拼回正文。
   */
  author?: string | null
  translation: string
  /**
   * ⭐ **词表**（朗读页逐词显示与点按的全部数据）—— 见 ArticleWordItem。
   * ⚠️ 不是"音频切片表"：点词播放走微信 TTS，正文里**不再存时间戳/切片地址**。
   */
  words: ArticleWordItem[]
  /**
   * ⭐ **词与词之间的连读标注**，与 words 一一对应：
   *    `links[i]` 描述 `words[i]` 与 `words[i+1]` 之间；**空字符串 = 这里不连**。
   *
   * ⚠️ 长度必须是 `words.length - 1`（最后一个词后面没有边界）。
   * ⚠️ 值是一句**给用户看的技巧文案**（"frown 的 /n/ 直接滑到 at 的 /æ/，中间不断开"），
   *    不是符号、不是类型枚举 —— 画什么符号、什么颜色由客户端决定（数据里不存样式）。
   * ⚠️ 老正文没有这个字段 ⇒ 客户端按「没有 links」走旧路径。
   */
  links?: string[]
  /**
   * ⭐ **朗读难度**（CEFR 六档：0 A1 / 1 A2 / 2 B1 / 3 B2 / 4 C1 / 5 C2）—— **对外只有这一个档位**。
   *
   * ⚠️⚠️ 定它的时候**分三个判据想**（词汇及句式 ×5 / 发音 ×3 / 长度 ×2），
   *    由**代码**按公式合成为一个值（公式与权重在 shared/level.ts，
   *    锚点样本在 tools/pipeline/src/lib/article-meta.ts 的 SYSTEM）。
   *
   *    ⚠️ 判据分**不是用户要的量**（用户 2026-09 纠正）：用户看到的是一枚徽章
   *       + 一句「难在哪」。但它们会随 scores 一起记进这份 JSON —— 好让**代码能验算**
   *       （模型自己算加权常有算错的；见 scores）。
   *
   * ⚠️ 可选，**这不是省事、是必须的**：正文在静态资源 / CDN 上，可能比代码旧 ——
   *    老 JSON 里没有这个字段。所以一律 fail-soft，并且**不许**补一个默认档位。
   */
  difficulty?: ArticleLevel
  /** ⭐ 语言（ISO 639-1）；缺省 = `en`（老内容没有这个字段） */
  lang?: LangTag
  /** ⭐ 学习建议：新句是结构化知识点对象；存量可能是旧扁平数组；空数组 = 没有建议 */
  tips?: ArticleTips
  /**
   * ⭐ **给用户看的第一句：挑战宣言** —— 判决 + 依据，**不超过 18 字**。
   *
   * ⚠️⚠️ 它有两个用途，那个字数上限就是为第二个用途定的：
   *    · 竞技场页面：它是那一段文案的第一句，后面接 tips 里的建议；
   *    · **小程序分享卡标题**：客户端会拼成「朗读挑战:」+ challenge ——
   *      卡片标题约 25 字封顶（两行），**18 字是给前缀留的余量**。
   *      ⇒ 所以它必须能独立看懂、**不带末尾标点**（标题带句号很难看）。
   *
   * ⚠️ 依据必须与 difficulty 一致：A1–B1 的句子写"母语者都读不顺"就是吹（会被分数打脸）。
   * ⚠️ 与 difficulty / scores **同源**：同一次 LLM 调用产出，一起写、一起重跑。
   */
  challenge?: string
  /**
   * ⭐ **这句该怎么念** —— 给 TTS 的自然语言指令（≤200 字符；新句由标签风格+强调词拼装）。
   *
   * ⚠️ 它描述的是**念法**，不是文案：只喂 TTS，不展示给用户，也不进公开接口
   *    （规则与黑名单见 shared/instruction.ts）。
   * ⚠️ 可选且**不补默认值**：空 / 不合法 = 不加指令（中性朗读），不会把内容"念坏"。
   * ⚠️ 改它**允许原地更新**（附属列，与 challenge / tips 同类），
   *    改完要**重新合成这句的标准音**才听得出来。
   */
  instruction?: string
  /**
   * ⭐ 主题 / 朗读特征标签（自由文本，顺序即重要程度）。
   *
   * ⚠️ 与难度一样是**可选**的，理由同上。
   * ⚠️ 读到的值不必假设干净：入库前一律走 normalizeTags（去空 / 去重 / 限个数）。
   * ⚠️ tags **会**被物化进 article_tags（和 difficulty 一起，见 services/article-index.ts）：
   *    那份索引只为「按标签/档位筛选」能走 SQL 而存在，**真相永远是这份 JSON**。
   *    规矩只有一条：索引只由 syncArticleIndex 写，随时可从 JSON 全量重建。
   * ⚠️ 顺序有意义（第一个最重要），而 article_tags 是**集合**语义、丢了顺序 ——
   *    要展示顺序就读这份 JSON（详情接口就是这么做的）。
   */
  tags?: string[]
  /**
   * ⚠️ 这里**曾经有一个 `audio?: ArticleAudio`**，已删除。
   *
   *    它是**放错了类型**的字段：这个接口描述的是仓库里那份**静态 JSON**
   *    （`content/articles/<id>.json`），而 audio 从来不在文件里 ——
   *    它是服务端在**返回时**按当前环境拼出来的（fileID 带环境 ID 与桶名，
   *    写进文件就会让同一份内容只能指向某一个环境的桶）。
   *    更糟的是它声明的形状**和服务端实际返回的也不是一回事**
   *    （声明说 `full: string`、`words: (string|null)[]`；实际是 `full: string|null`、
   *      `words: string[]` —— 见 api.ts 的 ArticleDetailAudio）。
   *
   *    ⇒ 响应体裁归 api.ts：详情用 **ArticleDetail**（= ArticleContent + audio + theme），
   *      这份类型只管**文件里真有的东西**。
   */
}

/**
 * ⚠️ 这里**曾经有 ArticleTips / ReadingTip / TipType**（朗读技巧的整套类型），已删除。
 *
 *    它们对应的那条流水线从来没有建过：全仓库没有一处 import、没有一处读写，
 *    articles.tips_json 那一列也一起删了（迁移 0033）。
 *    类型不是「先放着不碍事」—— 它会让下一个读代码的人以为技巧已经做了一半，
 *    于是去猜「数据从哪来」。真要做的时候再定义，那时才知道它该长什么样。
 */
export interface ArticleWordItem {
  /**
   * 原词，**含标点**（`"days,"` / `"count."`）。
   *
   * ⚠️⚠️ 不合并、不拆分、不剥标点 —— 下标必须与 plainWordsOf(text) 一致，
   *    因为**评分引擎的逐词分数**就是按这个下标给的，错一位就会「点这个词、看那个词的诊断」。
   */
  text: string
  /**
   * ⭐ **这个词在这句话里的强弱**（句重音）：`1` 重读 / `0` 普通 / `-1` 弱读。
   *
   * ⚠️ 这是**句子层面**的量（谁该重读），不是词内部的音节重音 ——
   *    音节重音在 ipa 的重音符号里（见下）。
   * ⚠️ 由句子读法的老师判断给出，**不再**按「最后一个实词」/ 功能词表规则算。
   */
  stress: ArticleWordStress
  /**
   * ⭐ 这个词读完要停一下（意群边界）：`short` 短停 / `long` 长停；不写 = 不停。
   * 连续读到带 `pauseAfter` 的词就是一个意群，不再另存 chunks 数组。
   */
  pauseAfter?: 'short' | 'long'
  /**
   * ⭐ 这个词与下一个词之间的音变（旧 `links[i]` 融合在词上）：
   *    `type` 取 link / unreleased / flap / assimilation / elision。
   *    与 `pauseAfter` 不能同时出现；最后一个词没有 after。
   */
  after?: { type: ReadingSoundType }
  /**
   * ⭐ 默认标准音（Donna，美音）里这个词的起止毫秒 —— 浏览态点这个词时，
   * 前端把播放器跳到 startMs、或只播 [startMs, endMs] 这段原声。
   */
  startMs?: number
  endMs?: number
  /**
   * ⭐ **拼写分拍**：`["so","phis","ti","ca","tion"]`。
   *
   * ⚠️ 按**拼写惯例**切（interesting → in-ter-est-ing），**不是**按发音拍切 ——
   *    所以它的块数**可能**和 ipa 的音节数不同（interesting 4 块 / 发音 3 拍）。
   *    块数一致时才能把"哪一拍重"标到具体块上；不一致时只分块、不标重音。
   * ⚠️ 不变量：`syllables.join('') === text`（标点附在最后一拍）。
   * ⚠️ 切不出来（短词、连字符规则不覆盖）时给 `[text]` —— 即"整词一拍"，不硬切。
   */
  syllables?: string[]
  /**
   * ⭐ **这个词的发音音节数**（积分公式的唯一来源）。
   *
   * ⚠️ 与上面的 `syllables`（拼写分拍，`interesting` 4 块）是两件事：这里是实际发音的
   *    音节核数（`interesting` 3）。由内容流水线按发音词典固化，不再从评分引擎的
   *    `sylls.length` 推断 —— 同一句话不能因 mock / 讯飞 / 有道而积分不同。
   * ⚠️ 老内容 / 词典未收录的词可能缺失；读取方只能确定性兜底（按 1 个音节）并报告数据缺口，
   *    不能退回拼写分拍或信任引擎。新生成 / 编辑的内容应尽量补齐。
   */
  pronunciationSyllableCount?: number
  /**
   * ⭐ **标准写法的国际音标**（整词一段，**不标音节点**）：`/səˌfɪstəˈkeɪʃən/`。
   *
   * ⚠️ 就是词典里那个写法，别塞音节点/音节分隔符 —— 逐拍信息不在这条字符串里
   *    （用户 2026-09 的决定：宁可少一层数据，也不要自创记法）。
   * ⚠️ 功能词要记**句中读音**（`and → /ən/`、`at → /ət/`），不是词典引用形 ——
   *    否则音标会和 stress（这个词是弱读）自相矛盾。
   * ⚠️ 查不到就空字符串（不硬凑、不用 ECDICT 那套非 IPA 记法顶上）。
   */
  ipa?: string
  /** ⭐ 该词**在这句话里**的中文释义（从 ECDICT 义项里挑，不是自己编的） */
  meaning?: string
  /** ⭐ 该词在这句里的发音技巧（给用户看的一句话，含"重音在哪一拍"） */
  tip?: string
}

/**
 * ⭐ 句重音的三档 —— `1` 重读 / `0` 普通 / `-1` 弱读。
 *
 * ⚠️ 三档不是随手定的：`-1` 是**功能词在句中弱读**（and → /ən/），
 *    `1` 是**这句话的句重音落点**（英语默认落在最后一个实词上），
 *    其余实词是 `0`。只有两档的话，"这句话的重心在哪"就表达不出来。
 * ⚠️ 它只覆盖**中性句重音**；对比焦点（"**我**没干"）表达不了 —— 那要交给 LLM，暂不做。
 */
export type ArticleWordStress = -1 | 0 | 1
