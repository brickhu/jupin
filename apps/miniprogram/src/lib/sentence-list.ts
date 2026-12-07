/**
 * ⭐ 句子列表的「展示行」归一化 —— 公共组件 `components/sentence-list` 的唯一数据形状。
 *
 * WXML 里**不能算**（没有函数、也不能写 rgba/主题推导），所以每张卡的
 * 底色 / 字色必须在页面侧先算好再 setData。这个文件就是那一步，只有纯函数：
 *
 *   · `toSentenceRow` / `rowsFromArticles` / `rowsFromFavorites` —— 接口数据 → 展示行；
 *   · `appendRowsUnique` —— 无限滚动追加一页并**按 articleId 去重**；
 *   · `hasMorePages` —— 用服务端 `total` 判还有没有下一页。
 *
 * ⚠️ 主题色一律走 shared 的 `resolveTheme(theme, articleId)`：
 *    库里那一列只是 id 的物化副本，副本缺失时要按 id 复算 ——
 *    同一句话在收藏页 / 标签页必须是**同一个颜色**。
 */
import { resolveTheme } from '@jushuo/shared'
import type { ArticleCard, FavoriteItem } from '@jushuo/shared'

/** 列表里一行（组件 properties.rows 的元素；WXML 里只读、不计算） */
export interface SentenceRow {
  articleId: string
  /** 句子原文 */
  text: string
  /** 译文；接口给 null 时归一化成空串（WXML 里用 wx:if 判空，不判 null） */
  translation: string
  /** ⭐ 主题底色 / 字色（设计稿：每张卡按句子主题着色） */
  bg: string
  fg: string
  /** 我有没有收藏这句（可选：只有拿得到收藏状态的列表才填） */
  fav?: boolean
}

/** 归一化输入里真正用到的那几列 —— ArticleCard / FavoriteItem 都满足 */
export interface SentenceSource {
  articleId: string
  text: string
  translation: string | null
  theme: ArticleCard['theme']
}

/** 一条接口数据 → 一行展示数据 */
export function toSentenceRow(src: SentenceSource): SentenceRow {
  const theme = resolveTheme(src.theme, src.articleId)
  return {
    articleId: src.articleId,
    text: src.text,
    translation: src.translation ?? '',
    bg: theme.background,
    fg: theme.foreground,
  }
}

/** `GET /api/articles`（标签浏览 / 句库查询）的一页 → 展示行 */
export function rowsFromArticles(items: ArticleCard[]): SentenceRow[] {
  return items.map(toSentenceRow)
}

/** `GET /api/user/favorites`（我的收藏）的一份 → 展示行 */
export function rowsFromFavorites(items: FavoriteItem[]): SentenceRow[] {
  return items.map(toSentenceRow)
}

/**
 * 追加一页并去重（无限滚动的追加入口）。
 *
 * ⚠️ 为什么服务端分页了还要端侧去重：翻页是两次独立请求，中间有人新发布 / 下架，
 *    同一条就可能在两页里都出现。出现两条相同的卡**不会报错**，但用户会以为见了鬼，
 *    `wx:key="articleId"` 也会因为重复 key 行为不确定。
 * ⚠️ 保留**先到的那一条**（顺序 = 用户看到的顺序），后来的同 id 直接丢弃。
 */
export function appendRowsUnique(current: SentenceRow[], incoming: SentenceRow[]): SentenceRow[] {
  const seen = new Set(current.map((row) => row.articleId))
  const out = current.slice()
  for (const row of incoming) {
    if (!row.articleId || seen.has(row.articleId)) continue
    seen.add(row.articleId)
    out.push(row)
  }
  return out
}

/**
 * 还有没有下一页：服务端 `total` 是**分页前**的命中总数（见 ArticleListResponse）。
 * ⚠️ 不是拿 `items.length === limit` 猜 —— 最后恰好一整页时那样会多要一次空请求。
 */
export function hasMorePages(total: number, loaded: number): boolean {
  return loaded < Number(total || 0)
}
