/**
 * ⭐⭐ **播放行为上报**（用户 2026-12-05 定）—— 播放量 / 完播率 / 停留时长的唯一出口。
 *
 * ## 为什么单独一层
 *
 * 播放器（`lib/player.ts`）知道"什么时候开始播、什么时候播完"，但**不该知道怎么上报**；
 * 页面知道"用户在某一屏停了多久"，也不该自己发请求。
 * ⇒ 两边都只喊一声，这里负责**攒批 + 发送 + 失败丢弃**。
 *
 * ## 口径（与 services/article-events.ts 一致）
 *
 * | kind | 何时 | 影响 |
 * |---|---|---|
 * | `play` | 真的出声（播放器进入 playing） | **播放量 +1（不去重）** |
 * | `complete` | 播到结尾 | 完播率的分子 |
 * | `pause` | 用户手动暂停 | 累计播放毫秒（`ms`） |
 * | `skip` | 翻屏离开这一句 | 累计停留毫秒（`ms`） |
 *
 * ⚠️ **不攒就会打爆**：一屏一次 play + 一次 complete，滑二十屏就是四十个请求。
 * ⚠️ 未登录（没有 userId）时**直接丢弃**：服务端也不会写（没有"这个人"）。
 */
import type { ArticleEventItem } from '@jushuo/shared'

import { getUserId } from './api/client'
import { reportArticleEvents } from './api/client'

/** 攒到这么多条就发 */
const FLUSH_AT = 6
/** 或者最多等这么久（毫秒） */
const FLUSH_AFTER_MS = 5000

let queue: ArticleEventItem[] = []
let timer: ReturnType<typeof setTimeout> | null = null

function scheduleFlush(): void {
  if (timer !== null) return
  timer = setTimeout(() => {
    timer = null
    void flushBehaviors()
  }, FLUSH_AFTER_MS)
}

function push(item: ArticleEventItem): void {
  /** ⚠️ 未登录不发：服务端也不会写，发了只是白跑一趟 */
  if (getUserId() <= 0) return
  queue.push(item)
  if (queue.length >= FLUSH_AT) void flushBehaviors()
  else scheduleFlush()
}

/** 开始播放（播放量的唯一来源） */
export function trackPlay(articleId: string): void {
  if (articleId) push({ articleId, kind: 'play' })
}

/** 播到结尾 */
export function trackComplete(articleId: string): void {
  if (articleId) push({ articleId, kind: 'complete' })
}

/** 用户手动暂停（带这一段播了多久） */
export function trackPause(articleId: string, ms: number): void {
  if (articleId) push({ articleId, kind: 'pause', ms: Math.max(0, Math.round(ms)) })
}

/** 翻屏离开（带在这一屏停留了多久） */
export function trackSkip(articleId: string, ms: number): void {
  if (articleId) push({ articleId, kind: 'skip', ms: Math.max(0, Math.round(ms)) })
}

/** 立刻发出去（切页 / 卸载时调） */
export async function flushBehaviors(): Promise<void> {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  if (queue.length === 0) return
  const batch = queue
  queue = []
  try {
    await reportArticleEvents(batch)
  } catch {
    /** 失败就丢掉：这是统计，不是用户可见的东西，重试只会堆请求 */
  }
}
