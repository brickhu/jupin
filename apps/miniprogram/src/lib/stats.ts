import type { ArticleStats } from '@jushuo/shared'

import { fetchArticleStats, fetchFavoriteCounts, fetchFolloweeReaders } from './api/client'
import * as me from './store'

/**
 * ⭐⭐ **句屏统计的唯一取数入口** —— 公开的 `/api/stats/*`（两个接口）+ 按需的
 * 「关注的人跟读者」（`/api/user/followee-readers`，鉴权、按观看者）一层封装。
 *
 * 用户 2026-09 定的结构：统计是**公开的聚合派生值**，与句子内容分开：
 *    · `GET /api/stats/participation?ids=a,b,c`  —— 人数 / 最高 / 最低
 *    · `GET /api/stats/favorite-count?ids=a,b,c` —— 每句被多少人收藏
 *    两条**形状一样**（`{items:[{articleId,…}]}`、按 ids 零值补齐）。
 *    · 关注的人跟读者（可选，只有句屏要）：`GET /api/user/followee-readers?ids=` ——
 *      按观看者返回最多一位昵称（最后参与）；**不是公开统计**，只给已加入用户（`me.hasJoined()`）拉。
 *
 * ⚠️⚠️ **取数走这里、存数进 store、读数也走 store**（这一层不自己留副本）：
 *    页面读 `statsOf(articleId)`（或 `me.getArticleStats` / `me.getFavoriteCount`），
 *    拉到之后由 store **广播** → 订阅了的页面自己重画（见各页的 `me.subscribe`）。
 *    ⇒ 这就是"全局响应式"：一处拉到，所有读它的地方一起更新，谁也不用各存一份。
 *
 * ⚠️ 与 [lib/participation.ts](./participation.ts) 的分工（别混）：
 *    · 那边 = 「**我**在这一句上的参与」（按用户、鉴权、**三态**：没拉过 / 明确没参与 / 有记录）；
 *    · 这边 = 「这一句**全场**的聚合」（公开、没有三态，只有"拉到了"和"没拉到"）；
 *      另加按观看者算的关注者点名（`followeeNames`，只在句屏用，会话级不落盘）。
 *
 * ⚠️⚠️ **每次都重新拉**，不做"已拉过就短路"：统计是活数 ——
 *    短路住它就会出现"概要说 12 人、榜单里 15 行"。只合并**正在飞**的 id，
 *    并把同一轮事件循环里到达的多批 id 合成一次批量请求；请求结束即放掉，下次照常量。
 * ⚠️ 失败时**保留旧值**（不写 0）：把"没问到"写成"没人参与 / 没人收藏"是错的。
 */

/** 接口单次最多接受的 id 数（与统计路由的分页上限一致） */
const MAX_STATS_IDS = 100
/** 同一次展示流程里可复用刚拉到结果的最长时间（不是取数 TTL，ensureStats 自己从不读它） */
const STATS_RECENT_MS = 5_000
const RECENT_MAX = 200

const participationFetchedAt = new Map<string, number>()
const favoriteFetchedAt = new Map<string, number>()
const followeeFetchedAt = new Map<string, number>()

function markFetched(map: Map<string, number>, ids: string[]): void {
  const now = Date.now()
  for (const id of ids) {
    map.delete(id)
    map.set(id, now)
  }
  while (map.size > RECENT_MAX) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

function fetchedRecently(map: Map<string, number>, id: string, now: number, maxAgeMs: number): boolean {
  const at = map.get(id)
  return typeof at === 'number' && now - at <= maxAgeMs
}

interface PendingStats {
  promise: Promise<boolean>
  resolve: (ok: boolean) => void
}

/**
 * ⭐ 一个统计来源的批量调度器：按 id 共享同一个 Promise。
 *
 * 并发调用必须等到真实结果才能知道成败；不能像旧 Set 实现那样看到 id 在飞就
 * 直接返回 true。同一 tick 到达的多批 id 在微任务里合并，服务端一次最多收 100 个。
 */
function createStatsBatcher<T>(
  load: (ids: string[]) => Promise<{ items: T[] }>,
  apply: (items: T[]) => void,
  onError: (err: unknown) => void,
  mark: (ids: string[]) => void,
): (articleIds: string[]) => Promise<boolean> {
  const inflight = new Map<string, Promise<boolean>>()
  const pending = new Map<string, PendingStats>()
  let scheduled = false

  function schedule(): void {
    if (scheduled || pending.size === 0) return
    scheduled = true
    void Promise.resolve().then(flush)
  }

  async function flush(): Promise<void> {
    scheduled = false
    if (pending.size === 0) return
    const batch = [...pending.entries()].slice(0, MAX_STATS_IDS)
    for (const [id] of batch) pending.delete(id)
    const ids = batch.map(([id]) => id)
    let ok = false
    try {
      const res = await load(ids)
      apply(res.items)
      mark(ids)
      ok = true
    } catch (err) {
      onError(err)
    } finally {
      for (const [id, entry] of batch) {
        entry.resolve(ok)
        if (inflight.get(id) === entry.promise) inflight.delete(id)
      }
    }
    if (pending.size > 0) schedule()
  }

  return (articleIds: string[]): Promise<boolean> => {
    const ids = [...new Set(articleIds.filter((id) => !!id))]
    if (ids.length === 0) return Promise.resolve(true)
    const waits = ids.map((id) => {
      const running = inflight.get(id)
      if (running) return running
      let resolve!: (ok: boolean) => void
      const promise = new Promise<boolean>((r) => {
        resolve = r
      })
      pending.set(id, { promise, resolve })
      inflight.set(id, promise)
      return promise
    })
    schedule()
    return Promise.all(waits).then((results) => results.every(Boolean))
  }
}

const ensureArticleStatsBatch = createStatsBatcher(
  fetchArticleStats,
  (items) => me.applyArticleStats(items),
  (err) =>
    console.warn('[stats] 参与统计拉取失败（保留旧值）：' + (err as Error).message),
  (ids) => markFetched(participationFetchedAt, ids),
)
const ensureFavoriteCountsBatch = createStatsBatcher(
  fetchFavoriteCounts,
  (items) => me.applyFavoriteCounts(items),
  (err) =>
    console.warn('[stats] 收藏统计拉取失败（保留旧值）：' + (err as Error).message),
  (ids) => markFetched(favoriteFetchedAt, ids),
)
const ensureFolloweeNamesBatch = createStatsBatcher(
  fetchFolloweeReaders,
  (items) => me.applyFolloweeNames(items),
  (err) =>
    console.warn('[stats] 关注者跟读信息拉取失败（保留旧值）：' + (err as Error).message),
  (ids) => markFetched(followeeFetchedAt, ids),
)

/** 最近一次真实请求覆盖到的统计来源（调用方只用于避免紧接着重复拉取）。 */
export interface StatsFreshness {
  participation: boolean
  favorite: boolean
  followeeNames: boolean
}

export function statsFreshnessOf(articleId: string, maxAgeMs = STATS_RECENT_MS): StatsFreshness {
  const now = Date.now()
  return {
    participation: fetchedRecently(participationFetchedAt, articleId, now, maxAgeMs),
    favorite: fetchedRecently(favoriteFetchedAt, articleId, now, maxAgeMs),
    followeeNames: fetchedRecently(followeeFetchedAt, articleId, now, maxAgeMs),
  }
}

/** 这一次批量取数，两块各自拿到了没有（调用方据此决定"显示数字"还是"显示错误"） */
export interface StatsFetchResult {
  participation: boolean
  favorite: boolean
  followeeNames: boolean
}

export interface StatsFetchOptions {
  /** ⭐ 同时拉「关注的人跟读者」（只有句屏需要；句子详情页只取公开统计） */
  withFolloweeNames?: boolean
}

/**
 * ⭐ 拉这几句的**全部统计**（参与 + 收藏），两块**并发**、各自独立成败。
 *
 * ⚠️ 一块失败**不影响**另一块：参与统计拿不到时收藏数照样该显示。
 * ⚠️ 句屏的点名数据（关注的人跟读者）按需并发拉（`withFolloweeNames`），
 *    句子详情页等不需要点名的地方不白花这一趟请求。
 */
export async function ensureStats(
  articleIds: string[],
  opts: StatsFetchOptions = {},
): Promise<StatsFetchResult> {
  const [participation, favorite, followeeNames] = await Promise.all([
    ensureArticleStats(articleIds),
    ensureFavoriteCounts(articleIds),
    opts.withFolloweeNames === true ? ensureFolloweeNames(articleIds) : Promise.resolve(true),
  ])
  return { participation, favorite, followeeNames }
}

/**
 * 参与统计（人数 / 最高 / 最低）→ `store.articleStats`。
 * @returns 是否**真的拿到了**（失败时**不写 store**，保留旧值）
 */
export async function ensureArticleStats(articleIds: string[]): Promise<boolean> {
  return ensureArticleStatsBatch(articleIds)
}

/**
 * 收藏总量 → `store.articleFavoriteCounts`。
 * @returns 是否**真的拿到了**（失败时不写：`0` 是"确实没人收藏"，不能拿它当兜底）
 */
export async function ensureFavoriteCounts(articleIds: string[]): Promise<boolean> {
  return ensureFavoriteCountsBatch(articleIds)
}

/**
 * ⭐ **关注的人里谁跟读过这几句**（`GET /api/user/followee-readers`）→ `store.followeeNames`。
 *
 * ⚠️ 只有**已加入**用户才调（未注册 / 匿名该接口 403）；匿名返回 true，等于没这回事。
 * ⚠️ 与参与统计**并行**（`ensureStats` 的 Promise.all），不串行多等一个往返；
 *    同一批 id 的并发去重与收藏统计同一套；失败只警告、保留旧值（不把它当 0）。
 * ⚠️ 不落盘：关注关系 / 昵称按观看者变化，会话内有效即可。
 */
export async function ensureFolloweeNames(articleIds: string[]): Promise<boolean> {
  if (!me.hasJoined()) return true
  return ensureFolloweeNamesBatch(articleIds)
}

/**
 * ⭐ **我刚收藏 / 取消收藏了这一句** —— 让收藏总量（那颗星右边的数字）**立刻跟着动**。
 *
 * ⚠️⚠️ 不这么做的话：数字要等下次进页面重新拉 `/api/stats/favorite-count` 才会变，
 *    用户刚点完星、数字却纹丝不动 —— 看起来就像收藏没生效。
 *
 * ⚠️ 分两种情况，**都不许猜**：
 *    · store 里**已经有这个数** ⇒ 按本次动作 ±1。这一次对服务端而言必然只差 1
 *      （收藏接口两头幂等，见 routes/favorites.ts），所以本地加减是准的；
 *    · store 里**没有这个数**（从没拉到过）⇒ **什么都不写**，改为拉一次让服务端回答。
 *      把"没拉到"顺手写成 0 或 1，就是本文件顶部那条规矩禁的事。
 *
 * ⚠️ 调用时机：**服务端确认之后**再调（与那颗星的乐观更新不同）——
 *    星是"我的意图"可以先翻，而收藏总量是全场聚合，得先知道服务端认没认。
 */
export function noteMyFavoriteToggle(articleId: string, favorited: boolean): void {
  if (!articleId) return
  const known = me.getFavoriteCount(articleId)
  if (known === null) {
    void ensureFavoriteCounts([articleId])
    return
  }
  // ⚠️ 不下穿 0：本地减到 0 就停住（真值以服务端下次拉的为准）
  me.applyFavoriteCounts([{ articleId, favoriteCount: Math.max(0, known + (favorited ? 1 : -1)) }])
}

/**
 * ⭐ **读统计的唯一入口** —— 两块一起给，页面不要在本地各存一份
 *    （两份迟早对不上，而 store 广播会帮你重画）。
 *
 * ⚠️ `null` = 还没拉到；`0` = 确实是 0 —— 两者必须分开。
 */
export function statsOf(articleId: string): {
  participation: ArticleStats | null
  favoriteCount: number | null
} {
  return {
    participation: me.getArticleStats(articleId),
    favoriteCount: me.getFavoriteCount(articleId),
  }
}
