/**
 * ⭐⭐ **`<player>` v2 的数据契约**（用户 2026-12-06 定）。
 *
 * 组件是**受控功能件**：它不拉数据，只渲染"外面喂进来的这一句"。
 * 这个文件就是"外面喂进来的"那个形状 —— 类型 + 一个纯映射函数，
 * 谁（页面 / 控制器 / 测试）都能用它把「一句话的数据」拼成组件要的东西。
 *
 * ⚠️ 这里**只做形状转换**，不读 store、不发请求、不碰 `wx`：
 *    数据怎么来是调用方的事（`lib/play-item.ts` 的 `loadPlayItemInfo` 负责取）。
 */

/** 一个字幕主题（由内容 id 推导或服务端给出） */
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
  theme: PlayItemTheme
  /** 音频：本地可播地址 + 时长；null = 这一句没有标准音 */
  audio: { src: string; durationMs: number; kind: 'us' | 'uk' } | null
  timing: PlayItemTiming | null
  mine: PlayItemMine
  stats: PlayItemStats
  /** 参与人头像（最多 4 个；槽位预留由组件自己做） */
  avatars: string[]
  /** 我收藏过吗 */
  fav: boolean
  /** 字号（rpx）—— 由正文长度分档算好传进来，组件不自己算 */
  fontRpx: number
}

/** 构造 `PlayItemInfo` 的入参（缺省值在这里补齐，避免各处各写一份默认） */
export interface PlayItemInput {
  articleId: string
  text: string
  words: string[]
  translation?: string
  theme: PlayItemTheme
  audio?: PlayItemInfo['audio']
  timing?: PlayItemTiming | null
  mine?: Partial<PlayItemMine> | null
  stats?: Partial<PlayItemStats> | null
  avatars?: string[]
  fav?: boolean
  fontRpx?: number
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
    theme: input.theme,
    audio: input.audio ?? null,
    timing: input.timing ?? null,
    mine: {
      joined: mine.joined === true,
      bestScore: typeof mine.bestScore === 'number' ? mine.bestScore : null,
      rank: typeof mine.rank === 'number' ? mine.rank : null,
      pending: mine.pending ?? null,
    },
    stats: {
      participants: typeof stats.participants === 'number' ? stats.participants : null,
      favorites: typeof stats.favorites === 'number' ? stats.favorites : null,
    },
    avatars: Array.isArray(input.avatars) ? input.avatars.slice(0, 4) : [],
    fav: input.fav === true,
    fontRpx: typeof input.fontRpx === 'number' ? input.fontRpx : 0,
  }
}

/** 六态（组件 props.state 的取值，与事件里的 state 同一套字符串） */
export type PlayerState =
  | 'loading'
  | 'browsing'
  | 'recording'
  | 'recorded'
  | 'checking'
  | 'personalBest'

/** 这一句的数据齐了吗（调用方据此在 `loading` / `browsing` 之间切） */
export function isPlayItemReady(info: PlayItemInfo | null | undefined): boolean {
  if (!info || !info.articleId) return false
  if (!info.text) return false
  if (info.audio && !info.audio.src) return false
  return true
}
