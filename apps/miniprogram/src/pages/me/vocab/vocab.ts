import { listVocab } from '../../../lib/api/client'
import { navPadTop } from '../../../lib/nav'
import { ROUTES, go } from '../../../lib/route'
import { buildVocabDeco, type DecoRow } from '../lib/vocab-deco'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 生词本首页（prd §7.12，用户 2026-12-29 改）：
 *   · 中间只有一个「复习生词」入口：大数字 = 待复习生词数（未掌握词数），
 *     下面是一个按钮，点击直接进复习；**没有小考两态 / 24h 倒计时 / 随机抽查**；
 *   · 底部：「已添加 N 个生词 >」→ 生词列表；掌握 / 待掌握统计；
 *   · 整个背景装饰层：随机 10–20 个生词、4 行错位横向循环滚动、径向渐变遮罩中心透明
 *     （见 pages/me/lib/vocab-deco.ts；纯装饰，pointer-events-none）。
 * 具体生词列表在 pages/me/vocab-list；复习在 vocab-review。
 */

Page({
  data: {
    copy: COPY.pages.meVocab,
    navTop: 0,
    loading: true,
    /** 是否成功取到过一份生词本（之后 onShow 刷新不再盖住已显示的内容） */
    loaded: false,
    error: '',
    total: 0,
    masteredCount: 0,
    /** ⭐ 待复习生词数 = 未掌握词数（点击复习时取其中 dueAt 最早的前 20 个） */
    reviewCount: 0,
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
    this.setData({ error: '', loading: !this.data.loaded })
    try {
      const list = await listVocab()
      this.setData({
        loading: false,
        loaded: true,
        total: list.total,
        masteredCount: list.masteredCount,
        reviewCount: Math.max(0, list.total - list.masteredCount),
        decoRows: buildVocabDeco(list.items.map((i) => i.word)),
      })
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.common.loadFailed })
    }
  },

  onRetry() {
    void this.load()
  },

  /** 主按钮：直接进入复习（没有小考周期 / 到期时间拦截；未掌握词里 dueAt 最早的前 20 个） */
  onStart() {
    if (this.data.starting || this.data.reviewCount <= 0) return
    this.setData({ starting: true })
    void go(ROUTES.vocabReview.url).finally(() => {
      this.setData({ starting: false })
    })
  },

  /** 底部「已添加 N 个生词」→ 生词列表 */
  onOpenList() {
    void go(ROUTES.vocabList.url)
  },
})
