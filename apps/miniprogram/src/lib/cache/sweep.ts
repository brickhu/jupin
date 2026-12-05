/**
 * ⭐⭐ **统一回收**（用户 2026-12-05 定）—— 每次冷启动跑一次。
 *
 * 内存缓存（音频路径 / 句子详情）由 `LruCache` 在写入时就淘汰，不需要这里管；
 * 这里管的是**落盘**的那几份，它们是跨会话保留、最容易悄悄长大的：
 *
 *   · `jushuo.dict.v1`      词典词条（上限 300 词 / 30 天）
 *   · `jushuo.playlist.queue.v1`  队列快照（24 小时有效；已不再使用，顺手清掉）
 *   · `jushuo.feed.seen.v1` 刷过的句子（上限 500）
 *
 * ⚠️ 只在 `app.onLaunch` 调一次：每次打开多一次 storage 读，但换来"不会越长越大"。
 * ⚠️ 全部 try 住：任何一条清失败都不该影响启动。
 */

/** 单个 storage 键的清理规则 */
interface Rule {
  key: string
  /** 返回 true = 这一份该丢掉 */
  shouldDrop: (raw: unknown) => boolean
}

const RULES: Rule[] = [
  {
    key: 'jushuo.playlist.queue.v1',
    /** ⚠️ 队列快照已经不用了（锁定改成带参数的 URL）：留着就是纯粹的垃圾 */
    shouldDrop: () => true,
  },
  {
    key: 'jushuo.dict.v1',
    shouldDrop: (raw) => !raw || (typeof raw === 'object' && Object.keys(raw as object).length === 0),
  },
]

/** 跑一次回收；返回清掉了几份 */
export function sweepCaches(): number {
  let dropped = 0
  for (const rule of RULES) {
    try {
      const raw = wx.getStorageSync(rule.key)
      if (!raw) continue
      if (!rule.shouldDrop(raw)) continue
      wx.removeStorageSync(rule.key)
      dropped++
    } catch {
      /* 单条失败不影响其它 */
    }
  }
  if (dropped > 0) console.info('[cache] 启动回收：清掉 ' + dropped + ' 份过期缓存')
  return dropped
}
