import { listVocab } from '../../../lib/api/client'
import { navPadTop } from '../../../lib/nav'
import { ROUTES, go } from '../../../lib/route'
import { buildVocabDeco, type DecoRow } from '../../../lib/vocab-deco'

/**
 * ⭐ 生词本首页（用户 2026-12-14 设计稿的 pages/me/words/index）：
 *   · 中间：「N 个待复习生词」+「复习生词」；
 *   · 底部：「已添加 N 个生词 >」→ 生词列表；掌握 / 待掌握统计；
 *   · 整个背景装饰层：随机 10–20 个生词、4 行错位横向循环滚动、径向渐变遮罩中心透明
 *     （见 lib/vocab-deco.ts；纯装饰，pointer-events-none）。
 * 具体生词列表在 pages/me/vocab-list；复习在 vocab-review。
 */

Page({
  data: {
    navTop: 0,
    loading: true,
    error: '',
    total: 0,
    dueCount: 0,
    masteredCount: 0,
    starting: false,
    /** 装饰背景的行（每行已复制两份做无缝循环） */
    decoRows: [] as DecoRow[],
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  onShow() {
    if (!this.data.loading) void this.load()
  },

  async onPullDownRefresh() {
    await this.load()
    wx.stopPullDownRefresh()
  },

  async load() {
    this.setData({ error: '' })
    try {
      const list = await listVocab()
      this.setData({
        loading: false,
        total: list.total,
        dueCount: list.dueCount,
        masteredCount: list.masteredCount,
        decoRows: buildVocabDeco(list.items.map((i) => i.word)),
      })
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || '加载失败' })
    }
  },

  onRetry() {
    void this.load()
  },

  /** 中间按钮：有到期先复习到期的；没有到期时由复习页给「随便复习」兜底 */
  onStart() {
    if (this.data.starting || this.data.total === 0) return
    const mode = this.data.dueCount > 0 ? 'due' : 'extra'
    this.setData({ starting: true })
    void go(ROUTES.vocabReview.url + '?mode=' + mode).finally(() => {
      this.setData({ starting: false })
    })
  },

  /** 底部「已添加 N 个生词」→ 生词列表 */
  onOpenList() {
    void go(ROUTES.vocabList.url)
  },
})
