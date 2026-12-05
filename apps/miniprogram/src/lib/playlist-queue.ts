/**
 * ⭐⭐ **队列快照（本机）** —— "上次刷到哪、队列里还有哪些"（用户 2026-12-05 定）。
 *
 * 为什么要它：主流播放器**不会每次打开都从远程拉**。打开先把上次的队列铺上
 * （零等待），后台再按新的 `seed` 追加一批新句 —— 而且**只追加、不替换**
 * （用户明确不接受"看到一半被换掉"）。
 *
 * 存什么：
 *   · `cards`：最近的一段队列（最多 40 条，够回看，也控体积）
 *   · `seed` / `cursor`：上次的会话标识与游标（新批次要换新 seed，cursor 只用于续页）
 *   · `at`：写入时间（超过 24h 就不恢复了 —— 那批内容已经旧了）
 *
 * ⚠️ 只存**卡片本身**（ArticleCard），不存播放位置：位置由页面实例自己掌握，
 *    冷启动落在新批次首条（用户 2026-12-05 定）。
 * ⚠️ 体积：40 条 ≈ 20KB，storage 完全放得下；读写都 try 住，失败就当没有。
 */
import type { ArticleCard } from '@jushuo/shared'

const KEY = 'jushuo.playlist.queue.v1'
/** 落盘上限：太多会把冷启动拖慢 */
const MAX_KEEP = 40
/**
 * ⭐⭐ **冷启动时只恢复"最后几条"当回看历史**（用户 2026-12-05：每次打开都是同一句）。
 *
 * ⚠️ 为什么不是整条恢复：`loadFirst` 的落点是"新批次的第一条"，
 *    而新批次要与已恢复的队列去重。整条恢复时，句库一旦被刷完（或本地只剩十几条），
 *    新批次**全被去重掉** ⇒ 落点越界 ⇒ 退回第一屏 ⇒ **每次都停在旧队列的第一句**。
 * ⇒ 只留一小截历史（够往上滑回看），其余交给新批次 —— 每次打开落点都落在真正的新内容上。
 */
const RESTORE_TAIL = 5
/** 超过这个时间就不恢复了（内容与推荐都旧了） */
const TTL_MS = 24 * 60 * 60 * 1000

export interface SavedQueue {
  cards: ArticleCard[]
  seed: string
  cursor: string
  at: number
}

export function saveQueue(q: { cards: ArticleCard[]; seed: string; cursor: string }): void {
  try {
    const payload: SavedQueue = {
      cards: q.cards.slice(-MAX_KEEP),
      seed: q.seed,
      cursor: q.cursor,
      at: Date.now(),
    }
    wx.setStorageSync(KEY, payload)
  } catch {
    /* 存不下不影响浏览 */
  }
}

export function loadQueue(): SavedQueue | null {
  try {
    const raw = wx.getStorageSync(KEY) as SavedQueue | string | null | undefined
    if (!raw) return null
    const q = typeof raw === 'string' ? (JSON.parse(raw) as SavedQueue) : raw
    if (!q || !Array.isArray(q.cards) || q.cards.length === 0) return null
    if (!q.at || Date.now() - q.at > TTL_MS) return null
    /**
     * ⚠️ 只返回**最后几条**：落盘的是整段队列（最多 40），但那不适合整段铺回来
     *    （见 RESTORE_TAIL）。这一截只用于"往上滑能回看刚才那句"。
     */
    return { ...q, cards: q.cards.slice(-RESTORE_TAIL) }
  } catch {
    return null
  }
}

/**
 * ⭐ **新一轮的 seed**：会话级（不是天级）。
 * 冷启动生成一次 → 整轮队列稳定可复现；下次冷启动换一个 → "每次打开是新的一批"。
 */
export function newSeed(): string {
  return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}
