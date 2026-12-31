import type { FavoriteItem } from '@jushuo/shared'

import { listFavorites, setFavorite } from '../../../lib/api/client'
import { AUTH_RETRY_HINT, ensureAuthed } from '../../../lib/auth'
import { navPadTop } from '../../../lib/nav'
import { noteMyFavoriteToggle } from '../../../lib/stats'
import { backToHome } from '../../../lib/route'
import { rowsFromFavorites, type SentenceRow } from '../../../lib/sentence-list'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 「我的收藏」—— 我收过的句子，最近收的排前面。
 *
 * ⚠️ 一条 = **一句**（收的是这句话本身，与读没读过无关）。
 * ⚠️ 卡片上只有「主题底色 + 原文 + 译文 + 右上角取消收藏」，**没有「我的战绩」**：
 *    战绩与榜单都在首页的弹层里 —— 点卡片 = 回首页并定位到这一句。
 * ⚠️ 收藏接口里虽然带了 `bestScore` / `attempts`，卡片刻意不读它：
 *    战绩的唯一来源是 `GET /api/user/participation/{articleId}`（写进**全局 store**，
 *    见 lib/participation）—— 两处各算一遍就会出现"收藏页说 80、首页说 83"。
 * ⚠️ 本页卡片不读个人战绩，因此**不逐条预取参与状态**；点卡片回首页后，
 *    首页只为当前句拉参与记录，避免「收藏有多少条就先发多少个请求」。
 *
 * ⭐ **列表（滚动 / 首屏加载 / 空态 / 错误态 / 卡片视觉）全部交给
 *    `components/sentence-list`** —— 与「标签浏览页」共用同一份实现；
 *    本页只剩数据加载与两个动作（点卡 / 取消收藏）。
 *
 * ⚠️ 列表的滚动在组件里的 `scroll-view` 内（页面本身不滚）⇒ 这一页**不配**
 *    `enablePullDownRefresh`：整页下拉手势会被列表吃掉。
 *    刷新入口 = 本页 `onShow` 重拉 + 组件错误态的「重试」。
 */
Page({
  data: {
    /** 页面内容上沿（自绘导航栏让出来的那块） */
    copy: COPY.pages.meCollection,
    navTop: 0,
    loading: true,
    error: '',
    /** 归一化后的展示行（组件 properties.rows 的形状） */
    rows: [] as SentenceRow[],
  },

  /** 服务端给的原始列表 —— 本页的真相；`rows` 只是它的展示形态 */
  raw: [] as FavoriteItem[],

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  /** ⚠️ 每次回到这一页都重拉：刚在首页取消/新增收藏，回来必须是新的 */
  onShow() {
    if (!this.data.loading) void this.load()
  },

  async load() {
    this.setData({ error: '', loading: this.data.rows.length === 0 })
    try {
      const res = await listFavorites()
      this.raw = res.items
      this.render()
    } catch (err) {
      // ⚠️ 失败时保留已有列表 —— 拉不到新的不该把已经看到的内容也清掉
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.common.loadFailed })
    }
  },

  /** 服务端列表 → 展示行（唯一渲染入口） */
  render() {
    // ⚠️ 刻意**不在这里清 error**：别的路径 setData 时顺手清掉 error 会把"这次加载失败"的红字抹掉
    this.setData({ loading: false, rows: rowsFromFavorites(this.raw) })
  },

  onRetry() {
    void this.load()
  },

  /**
   * 点一张卡 → ⭐ **回首页并锁到那一句**（用户 2026-12 定）。
   *
   * ⚠️ 战绩与榜单都在首页的弹层里，收藏页不再压一层独立页面 —— 不然从收藏点进去、
   *    返回时回到收藏，用户还得再滑回首页那一句，路径是反的。
   * ⚠️ 首页不一定要从「我的」进来：`backToHome` 会自己找栈里的首页，找不到就 reLaunch。
   */
  onOpen(e: WechatMiniprogram.CustomEvent) {
    const articleId = String((e.detail as { articleId?: string } | undefined)?.articleId ?? '')
    if (!articleId) return
    backToHome(articleId)
  },

  /**
   * ⭐ 取消收藏（卡片右上角）。
   *
   * ⚠️ 收的句子**直接从列表里拿掉**（这一页就是收藏列表，留着它没有意义）；
   *    失败则**整页还原**—— 本页的真相是服务端那一份，不在这里自己猜。
   * ⚠️ 按 `articleId` 定位而不是下标：组件抛上来的下标是它自己的行号，
   *    与服务端原始列表可能差一位（将来若在中间插行就会错杀别的句子）。
   */
  async onRemove(e: WechatMiniprogram.CustomEvent) {
    const articleId = String((e.detail as { articleId?: string } | undefined)?.articleId ?? '')
    if (!articleId) return
    /** ⭐ 动作级门禁：页面入口守卫之外，写操作再做一次身份检查（与首页收藏一致） */
    const auth = await ensureAuthed()
    if (auth !== 'joined') {
      if (auth === 'unknown') wx.showToast({ title: AUTH_RETRY_HINT, icon: 'none' })
      return
    }
    const prevRows = this.data.rows
    const prevRaw = this.raw
    this.setData({ rows: prevRows.filter((r) => r.articleId !== articleId) })
    this.raw = prevRaw.filter((r) => r.articleId !== articleId)
    try {
      await setFavorite(articleId, false)
      // ⭐ 收藏总量跟着减一（store 是全局的：别的页面读到的也是这个数）
      noteMyFavoriteToggle(articleId, false)
      wx.showToast({ title: COPY.messages.common.unfavorited, icon: 'none', duration: 1200 })
    } catch (err) {
      this.setData({ rows: prevRows })
      this.raw = prevRaw
      wx.showToast({ title: (err as Error).message || COPY.messages.common.operationFailed, icon: 'none', duration: 2000 })
    }
  },
})
