/**
 * ⭐⭐ **首页 feed 的"刷过哪些句子"记录**（用户 2026-12-04 定）。
 *
 * ## 为什么要有它
 *
 * feed 是无限流，而首页把**所有**滑过的句子都渲染在 swiper 里 ——
 * 为了不把内存吃满，超过窗口上限会从队首丢弃（见 `MAX_CARDS`）。
 * 丢弃本身没问题，但**"哪些句子已经刷过"这件事不能跟着丢**，否则：
 *   · 下次进页面 / 续页拉数据时，刷过的句子会被当成"没看过"又插进来；
 *   · 将来要做"未读优先"的推荐排序时，端侧没有依据。
 *
 * ## 口径
 *
 * · **看** ≠ **参与**：这里只记"停在那一屏上过"，不产生 participation；
 * · 只记 `articleId`（16 位哈希），500 条 ≈ 8KB，放 storage 足够；
 * · **按时间淘汰**：超过上限丢「最近一次看到」最早的那条（不是按首次写入顺序）；
 * · 写入节流：滑屏时每屏都写 storage 太贵，这里 debounce 到 1.5s 一次。
 *
 * ⚠️ 这是**端侧**记录（本机、本用户）。登录用户的跨设备"看过"仍走
 *    `POST /api/user/article-views`；未注册用户则由请求参数 `seenIds` 带最近
 *    浏览过的 id（见 prd §7.1c / `recentSeenArticleIds`），服务端只读、不写曝光表。
 */
const KEY = 'jushuo.feed.seen.v1'
/** 上限：约 500 个 id，够覆盖很多天的浏览，又不至于把 storage 写大 */
const MAX_IDS = 500
/** 写入节流：滑屏时不要每屏都落盘 */
const WRITE_DEBOUNCE_MS = 1500

interface SeenState {
  /** articleId → 最近一次看到的时间戳（ms） */
  ids: Record<string, number>
  /** 最后一次停留的 articleId（将来用于"从上次位置继续"） */
  lastArticleId: string
}

function load(): SeenState {
  try {
    const raw = wx.getStorageSync(KEY) as Partial<SeenState> | string | undefined
    if (!raw) return { ids: {}, lastArticleId: '' }
    const s = typeof raw === 'string' ? (JSON.parse(raw) as Partial<SeenState>) : raw
    return {
      ids: s && typeof s.ids === 'object' && s.ids ? s.ids : {},
      lastArticleId: typeof s?.lastArticleId === 'string' ? s.lastArticleId : '',
    }
  } catch {
    return { ids: {}, lastArticleId: '' }
  }
}

let state: SeenState | null = null
let timer: ReturnType<typeof setTimeout> | null = null

function flush(): void {
  timer = null
  if (!state) return
  try {
    wx.setStorageSync(KEY, JSON.stringify(state))
  } catch {
    /* 存储满了不该影响浏览 */
  }
}

/** 本次会话里见过的 id（用于 appendCards 去重；页面初始化时灌进去） */
export function seenArticleIds(): Record<string, true> {
  const s = state ?? (state = load())
  return Object.keys(s.ids).reduce<Record<string, true>>((acc, id) => {
    acc[id] = true
    return acc
  }, {})
}

/** ⭐ 记一句"看过了"（更新最近时间；超上限按最近时间丢最旧的） */
export function markArticleSeen(articleId: string): void {
  if (!articleId) return
  const s = state ?? (state = load())
  s.ids[articleId] = Date.now()
  const keys = Object.keys(s.ids)
  if (keys.length > MAX_IDS) {
    const oldest = keys.sort((a, b) => (Number(s.ids[a]) || 0) - (Number(s.ids[b]) || 0))
    for (const id of oldest.slice(0, keys.length - MAX_IDS)) delete s.ids[id]
  }
  s.lastArticleId = articleId
  if (timer === null) timer = setTimeout(flush, WRITE_DEBOUNCE_MS)
}

/**
 * 最近浏览过的 id（按最近一次看到的时间倒序，最多 limit 条）。
 * 未注册用户的播放列表请求把它拼成 `seenIds=id1,id2,...` 带给服务端做降权；
 * 服务端只使用、不写 `article_views`（登录用户忽略这个参数）。
 */
export function recentSeenArticleIds(limit: number = 50): string[] {
  const s = state ?? (state = load())
  const n = Math.max(0, Math.floor(limit))
  if (n === 0) return []
  return Object.entries(s.ids)
    .sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0))
    .slice(0, n)
    .map(([id]) => id)
}

/** 页面卸载时把挂起的写入落地 */
export function flushSeen(): void {
  if (timer !== null) {
    clearTimeout(timer)
    flush()
  }
}

/** 上次停在哪一句（可空串）—— 将来做"继续上次"用 */
export function lastSeenArticleId(): string {
  const s = state ?? (state = load())
  return s.lastArticleId
}
