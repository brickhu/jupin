/**
 * ⭐⭐ **`<player>` v2 的数据契约**（用户 2026-12-06 定）。
 *
 * 组件是**受控功能件**：它不拉数据，只渲染"外面喂进来的这一句"。
 * 这个文件就是"外面喂进来的"那个形状 —— 类型 + 一个纯映射函数，
 * 谁（页面 / 控制器 / 测试）都能用它把「一句话的数据」拼成组件要的东西。
 *
 * ⚠️ 这里**只做形状转换**，不读 store、不发请求、不碰 `wx`：
 *    数据怎么来是调用方的事（`lib/play-item.ts` 的 `loadPlayItemInfo` 负责取）。
 *
 * ## 契约之外的两个可选块（**都有明确的"为什么非它不可"**）
 *
 * 文档 §2.1 的字段只覆盖"浏览态"要画的东西。实际界面上还有两块**只有外部知道**的内容，
 * 而组件**没有第二根属性**能送进来（用户 2026-12-06：属性只能有 `playItemInfo` / `state`）：
 *
 * | 可选块 | 谁要 | 为什么不能由组件自己取 |
 * |---|---|---|
 * | `check` | confirm 态的分数卡 / 逐词上色 / 点评 / 录音地址 | 提交结果是数据层（组件禁止 import） |
 * | `recording` | 已录态 / 检测中那一颗"听我这一遍" | 本机录音路径从组件上传给外部后，外部才是它的所有者 |
 *
 * 另外 `title` 是 `onThemeChange.title` 的来源（导航标题 = 分类名 / 品牌名）——
 * 分类属于外部（数据加载按分类过滤），组件无从得知。
 *
 * ⚠️ 这些字段**全部可选**：不传时组件按"没有这块界面"渲染（而不是猜一个默认值）。
 */

/** 句子封面（URL 已解析成可放进 image 的地址） */
export interface PlayItemCover {
  url: string
  credit: string
  color: string
}

/** 一句的主题（由内容 id 推导或服务端给出） */
export interface PlayItemTheme {
  bg: string
  fg: string
}

/** 逐词时间戳 + 响度包络（null = 没有，组件按等分估算） */
export interface PlayItemTiming {
  starts: number[]
  frameMs: number
  levels: number[]
}

/** 我在这一句上的参与状态 */
export interface PlayItemMine {
  joined: boolean
  bestScore: number | null
  rank: number | null
  /** 待确认的测评（分数） */
  pending: { score: number } | null
}

/** 这一句的统计（null = 还不知道，不是 0） */
export interface PlayItemStats {
  participants: number | null
  favorites: number | null
  /** ⭐ 我关注的人里跟读者昵称（按观看者；最多 2 个，最近首次跟读在前）—— 文案点名用 */
  followeeNames: string[]
}

/** 分数卡的一项（**外部已经渲染成可显示的值**，组件只摆位置） */
export interface PlayItemScoreDim {
  key: string
  label: string
  value: string
  pct: number
}

/**
 * ⭐⭐ **confirm（出分待确认）那块界面的数据** —— 外部从**这一把的提交结果**里拼好。
 *
 * 版式见设计稿 `1. pages/index/confirm`：顶部这一把录音（`durationMs` / `audioSrc`）、
 * 逐词上色（`wordClasses`）、分数卡（`scoreText` + `dims`）、👍 点评（`tipText`）、
 * 底部对比行（`prevText` / `isUpdate` / `firstEver`）+ 大按钮（`btnText`）。
 *
 * ⚠️ 逐词上色 / 分项 / 文案都**预渲染**成字符串/类名/数字：
 *    组件不 import `renderParts` / `renderWordColors` / `check-view`（那属于"这数据长什么样"），
 *    它只负责"把这份数据摆到句子上"。
 * ⚠️ 这里**没有**"最佳战绩"那种 `bestScore / rankText`：confirm 只讲"这一把"，
 *    名次 / 位列是「最佳战绩」页的事。
 */
export interface PlayItemCheck {
  scoreText: string
  dims: PlayItemScoreDim[]
  /** 与 `words` 一一对应的逐词类名（`lib/word-colors` 的产物） */
  wordClasses: string[]
  /** 这一把录音的时长（毫秒） */
  durationMs: number
  /** 这一把录音的可播地址（空 = 没有） */
  audioSrc: string
  /**
   * ⭐ **这一把 submission 的 id** —— 播放录音时用它向服务端要"当前可播地址"，
   *    比信任落库的 `audioSrc` 可靠（云端临时地址会过期，文件也可能已被清理）。
   */
  submissionId?: string
  /** 前高（一位小数；首次挑战为空串） */
  prevText: string
  /** 本次是否超过前高（决定对比行的箭头方向 / 勾在哪边） */
  isUpdate: boolean
  /** 这一句的第一次有分挑战（对比行只显示一个数） */
  firstEver: boolean
  /** 大按钮文案（点它就是确认） */
  btnText: string
  /** 这一把是这句的第几次挑战（从 1 开始；0/缺失 = 不显示） */
  attemptNo?: number
  /**
   * ⭐ 出分确认页的音效（按总分十档，`lib/score-sound.ts`）：
   *    从 checking 出分、从「待确认战绩」胶囊进 confirm 都会带；同一次提交同页只播一遍。
   *    空串 / 缺省 = 没有可用总分，不播（不能冒充 0 分档）。
   */
  scoreSoundSrc?: string
  /** 替换 confirm 顶部「👍 第N次挑战」的提示（空 = 缺维分，回退旧文案） */
  praiseEmoji?: string
  praiseText?: string
  /** 👍 点评行（空 = 整行不渲染） */
  tipText: string
  /** 展开的提交信息（提交时间 / 引擎 / 第几次 / 时长） */
  infoRows: { label: string; value: string }[]
}

/** 本机录音的可播信息（已录 / 检测中播放用） */
export interface PlayItemRecording {
  src: string
  durationMs: number
}

/**
 * ⭐ **当前这一句的完整信息** —— `<player playItemInfo>` 的唯一形态。
 *
 * 五份数据（详情 / 音频 / 参与 / 统计 / 主题）在这里汇成**一个对象**：
 * 它们必须是"同一句"的，分开传就会错位（这正是 v1 里元素一个个跳出来的根因之一）。
 */
export interface PlayItemInfo {
  articleId: string
  /** 正文（整句，含标点） */
  text: string
  /** 逐词切好的形式（点词、高亮都用它） */
  words: string[]
  translation: string
  /**
   * ⭐ 这句话是谁说的（`articles.author`）—— 空串 = 没有署名。
   *    有值时显示在译文尾部（`译文 — 名字`）；不参与正文 / 词块。
   */
  author: string
  theme: PlayItemTheme
  /** ⭐ 背景封面；null = 没有，退回主题色 */
  cover?: PlayItemCover | null
  /** 音频：本地可播地址 + 时长；null = 这一句没有标准音 */
  audio: { src: string; durationMs: number; kind: 'us' | 'uk' } | null
  timing: PlayItemTiming | null
  mine: PlayItemMine
  /**
   * ⭐ 参与记录是否已经有结论（store 里 loaded）。
   *    false = 还不知道「我参没参与」—— 底部必须保持骨架，不能拿 joined=false 画未参与 CTA。
   *    缺省（老调用方 / 测试手写对象）按已知处理；withLiveData 会显式写。
   */
  participationReady?: boolean
  /**
   * ⭐ 账号是否已加入句拼（users 表有这一行）—— 决定首页浏览态底部是未读通知入口
   *    还是操作提示。缺省（老调用方 / 测试手写对象）按已加入处理。
   */
  accountJoined?: boolean
  stats: PlayItemStats
  /** 参与人头像（最多 4 个；槽位预留由组件自己做） */
  avatars: string[]
  /** 我收藏过吗 */
  fav: boolean
  /** 字号（rpx）—— 由正文长度分档算好传进来，组件不自己算 */
  fontRpx: number
  /** `onThemeChange.title` 的来源（分类名 / 品牌名）；'' = 不更新标题 */
  title?: string
  /**
   * ⭐ **挑战宣言**（句库里的 `challenge`）—— 分享卡标题用它
   *    （用户 2026-12-07：「分享标题改成句库信息中的挑战宣言」）。
   *    `null` / 缺省 = 老句子没写，退回正文当标题。
   */
  challenge?: string | null
  /** 逐词音标（与 `words` 一一对应；词表 / 词典用，缺省 = 无音标数据；录音态不显示 IPA） */
  wordIpas?: string[]
  /** ⭐ 逐词音节分块（与 `words` 一一对应；录音面板按音节显示用，缺省 = 整词一块） */
  wordSyllables?: string[][]
  /** ⭐ 词间连读（与 `words` 一一对应，长度 = words-1；空串 = 不连） */
  links?: string[]
  /** ⭐ study v2 读法（与 words 一一对应）：1 重读 / -1 弱读 / 0 普通 */
  wordStress?: number[]
  /** ⭐ study v2 读法：词后停顿 '' | 'short' | 'long'（意群边界） */
  wordPauseAfter?: string[]
  /** ⭐ study v2 读法：词间音变 '' | 'link' | 'unreleased' | ... */
  wordAfter?: string[]
  /** ⭐ 默认标准音逐词起止（点词播原声段；`-1` = 没有） */
  wordStartMs?: number[]
  wordEndMs?: number[]
  /** confirm（出分待确认）界面数据 —— 只有 `state='confirm'` 时用 */
  check?: PlayItemCheck | null
  /** 本机录音（已录 / 检测中播放用） */
  recording?: PlayItemRecording | null
  /**
   * ⭐ **这一句"数据加载失败"的人话原因**（用户 2026-12-07）。
   *    有值时组件在中间画「加载失败 + 重试」，并**松开滑屏锁**让用户能滑走。
   *    （音频失败走另一条：`statechange kind='error' stage='audio'`）
   */
  loadError?: string
  /**
   * ⭐ **已经是最后一条了（服务端 `nextCursor === null` 且这是最后一张卡）**。
   *    组件据此在"用户试图继续往下滑"的**手势阶段**就抛出 `end` 事件，
   *    不用等 swiper 落位（用户 2026-12-07：toast 要在劫持手势的那一刻弹）。
   */
  noMore?: boolean
  /**
   * ⭐ **这一屏揭开后要不要自动起播**（缺省 true）。
   *
   * 唯一的 `false` 来源：带 `participation` 的分享链接 ——
   * 首页照常加载推荐列表，但**不自动出声**；用户点「取消」时才播当前推荐句
   * （prd §7.11a）。⚠️ 用户手动滑到新的一句仍然按 true 走。
   */
  autoPlay?: boolean
}

/** 构造 `PlayItemInfo` 的入参（缺省值在这里补齐，避免各处各写一份默认） */
export interface PlayItemInput {
  articleId: string
  text: string
  words: string[]
  translation?: string
  /** 作者署名（缺省 / null / 空串 = 没有署名） */
  author?: string | null
  theme: PlayItemTheme
  cover?: PlayItemCover | null
  audio?: PlayItemInfo['audio']
  timing?: PlayItemTiming | null
  mine?: Partial<PlayItemMine> | null
  /** ⭐ 账号是否已加入句拼（缺省 true，见 PlayItemInfo.accountJoined） */
  accountJoined?: boolean
  stats?: Partial<PlayItemStats> | null
  avatars?: string[]
  fav?: boolean
  fontRpx?: number
  title?: string
  /** ⭐ 分享卡标题用的"挑战宣言"（见 PlayItemInfo.challenge） */
  challenge?: string | null
  wordIpas?: string[]
  wordSyllables?: string[][]
  /** ⭐ 词间连读（空串 = 不连） */
  links?: string[]
  wordStress?: number[]
  wordPauseAfter?: string[]
  wordAfter?: string[]
  wordStartMs?: number[]
  wordEndMs?: number[]
  check?: PlayItemCheck | null
  recording?: PlayItemRecording | null
  /** ⭐ 揭开后是否自动起播（缺省 true，见 PlayItemInfo.autoPlay） */
  autoPlay?: boolean
}

/**
 * ⭐ **把"零散的一句数据"拼成组件契约**（纯函数）。
 *
 * ⚠️ `mine` / `stats` 的 `null` 语义必须保住：
 *    · `stats.participants === null` = **还不知道**（界面留空，不写 0）；
 *    · `mine` 不传 = 还没问到（组件画骨架），`joined:false` = 明确没参与。
 */
export function buildPlayItemInfo(input: PlayItemInput): PlayItemInfo {
  const mine = input.mine ?? {}
  const stats = input.stats ?? {}
  return {
    articleId: input.articleId,
    text: input.text,
    words: input.words,
    translation: input.translation ?? '',
    author: typeof input.author === 'string' ? input.author.trim() : '',
    theme: input.theme,
    cover: input.cover ?? null,
    audio: input.audio ?? null,
    timing: input.timing ?? null,
    mine: {
      joined: mine.joined === true,
      bestScore: typeof mine.bestScore === 'number' ? mine.bestScore : null,
      rank: typeof mine.rank === 'number' ? mine.rank : null,
      pending: mine.pending ?? null,
    },
    accountJoined: input.accountJoined !== false,
    stats: {
      participants: typeof stats.participants === 'number' ? stats.participants : null,
      favorites: typeof stats.favorites === 'number' ? stats.favorites : null,
      followeeNames: Array.isArray(stats.followeeNames) ? stats.followeeNames.slice(0, 2) : [],
    },
    avatars: Array.isArray(input.avatars) ? input.avatars.slice(0, 4) : [],
    fav: input.fav === true,
    fontRpx: typeof input.fontRpx === 'number' ? input.fontRpx : 0,
    title: typeof input.title === 'string' ? input.title : '',
    wordIpas: Array.isArray(input.wordIpas) ? input.wordIpas.slice() : [],
    wordSyllables: Array.isArray(input.wordSyllables) ? input.wordSyllables.map((x) => x.slice()) : [],
    links: Array.isArray(input.links) ? input.links.slice() : [],
    wordStress: Array.isArray(input.wordStress) ? input.wordStress.map((n) => Number(n) || 0) : [],
    wordPauseAfter: Array.isArray(input.wordPauseAfter) ? input.wordPauseAfter.map((x) => String(x ?? '')) : [],
    wordAfter: Array.isArray(input.wordAfter) ? input.wordAfter.map((x) => String(x ?? '')) : [],
    wordStartMs: Array.isArray(input.wordStartMs) ? input.wordStartMs.map((n) => Number(n)) : [],
    wordEndMs: Array.isArray(input.wordEndMs) ? input.wordEndMs.map((n) => Number(n)) : [],
    check: input.check ?? null,
    recording: input.recording ?? null,
    autoPlay: input.autoPlay !== false,
  }
}

/**
 * 六态（组件 props.state 的取值，与事件里的 state 同一套字符串）。
 * ⚠️ 出分后是 **`confirm`**（原 `personalBest`）：结果整屏**原地**展示，
 *    不再压一层结果页；「最佳战绩」是另一个二级页，不在这个状态机里。
 */
export type PlayerState =
  | 'loading'
  | 'browsing'
  | 'recording'
  | 'recorded'
  | 'checking'
  | 'confirm'

/** 这一句的数据齐了吗（调用方据此在 `loading` / `browsing` 之间切） */
export function isPlayItemReady(info: PlayItemInfo | null | undefined): boolean {
  if (!info || !info.articleId) return false
  if (!info.text) return false
  if (info.audio && !info.audio.src) return false
  return true
}
