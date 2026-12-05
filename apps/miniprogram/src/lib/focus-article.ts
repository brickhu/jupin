/**
 * ⭐ 「回首页并锁定到这一句」的一次性投递箱。
 *
 * 场景（用户 2026-12 定）：在「我读过的句子」/「我收藏的句子」里点一条，
 * 应该是**回到首页**、并把首页竖向 swiper 锁到那一句 —— 而不是再压一层二级页。
 *
 * ⚠️ 为什么用**内存变量**而不是 storage：
 *    它是一次性的动作（消费即清），落 storage 会变成"下次冷启动也突然锁到某一句"。
 * ⚠️ 为什么不用页面参数：回退（navigateBack）没法给"上一页"传参 ——
 *    这正是一次性投递箱存在的理由。
 */
let pending: string | null = null

/** 记下"回到首页后要停在哪一句" */
export function setFocusArticle(articleId: string): void {
  pending = articleId || null
}

/**
 * ⭐ **看一眼但不取走** `onLoad` 用。
 *
 * ⚠️ 为什么需要它：`backToHome` 在"首页不在栈里"时会 `reLaunch` 一个新的首页，
 *    而新实例是 `onLoad`（会自己 `loadFirst`）→ `onShow`（才消费投递）。
 *    两条链路**并发**：`loadFirst` 的 `resetFeed()` 会把 `loadLocked` 刚铺好的卡片清掉，
 *    于是"点了收藏里的句子，回来却停在推荐流第一句"（用户 2026-12-05 报的）。
 *    ⇒ `onLoad` 先 peek：有投递就**不要自己加载**，把这一屏交给 `onShow`。
 */
export function peekFocusArticle(): string | null {
  return pending
}

/** 取走（并清空）—— 首页 onShow 里调；没有就是 null */
export function takeFocusArticle(): string | null {
  const id = pending
  pending = null
  return id
}
