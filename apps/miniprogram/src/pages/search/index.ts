/**
 * ⭐⭐ **句子搜索二级页** —— 首页分类面板的搜索按钮（长得像搜索框的按钮）进来。
 *
 * ## 它是什么
 *
 * 顶栏 + 真正的搜索输入框 + 句子列表（复用 `components/sentence-list`）。
 * 打开即自动聚焦、键盘弹起；输入后防抖请求 `GET /api/articles?q=`，
 * 键盘「搜索」键立即搜。点一条结果 ⇒ 写 `pendingLocate` 再 `navigateBack`，
 * 首页 `onShow` 消费并 `controller.locate(articleId)`，锁定到这一句。
 *
 * ⚠️ 关键词为空不请求接口（显示引导空态）；搜索在**服务端**做（原文 + 译文），
 *    客户端不拉全库过滤。
 * ⚠️ 结果列表与标签页 / 收藏页共用 `sentence-list`：卡片 / 首屏加载 / 空态 / 错误态只留一处。
 * ⚠️ 本页**不是** Skyline 页（和句子详情 / 收藏页一样是普通 WebView）：
 *    输入框、键盘与 `scroll-view type=list` 这组组合在 WebView 下最稳。
 */
import { fetchArticleLibrary } from '../../lib/api/client'
import { navPadTop } from '../../lib/nav'
import { backToHome } from '../../lib/route'
import { markPendingLocate } from '../../lib/pending-locate'
import {
  appendRowsUnique,
  hasMorePages,
  rowsFromArticles,
  type SentenceRow,
} from '../../lib/sentence-list'
import { COPY } from '../../copy/zh-CN'

/** 一页拉多少（与标签浏览页同一量级） */
const PAGE_SIZE = 20
/** 输入后多久才发请求 —— 避免每敲一个字符打一次接口 */
const DEBOUNCE_MS = 250
/** 等页面转场结束再聚焦：转场还没完就弹键盘，两者抢位置，看起来像卡住（同 profile-form） */
const FOCUS_AFTER_MS = 320

/** 空关键词时的引导文案 */
const EMPTY_PROMPT = COPY.messages.pages.searchIndex.emptyPrompt
/** 搜了但没命中时的文案 */
const EMPTY_RESULT = COPY.messages.pages.searchIndex.emptyResult

function errorText(err: unknown): string {
  return (err as Error | undefined)?.message || COPY.messages.pages.searchIndex.errorText
}

Page({
  data: {
    /** 导航栏让位（px）：顶栏是 fixed 浮层，页面根节点必须自己让出这块 */
    copy: COPY.pages.searchIndex,
    navTop: 0,
    /** 输入框里的原始文本 */
    query: '',
    /**
     * 输入框是否聚焦（true ⇒ 键盘弹起）。
     * ⚠️ 初始 false，onLoad 的定时器在转场结束后置 true；清空关键词时重新聚焦。
     */
    inputFocus: false,
    /** 组件数据：归一化行 + 加载 / 错误 / 还有下一页 */
    rows: [] as SentenceRow[],
    loading: false,
    error: '',
    more: false,
    /** 空态文案：还没输入 vs 搜了没命中 */
    emptyText: EMPTY_PROMPT,
  },

  /** 已经消费掉的条数（= 下一次请求的 offset）—— 分页的唯一游标 */
  offset: 0,
  /** 服务端命中的总数（分页前） */
  total: 0,
  /** 当前这批请求的代号：输入变了就 +1，旧请求回来发现代号不对直接丢弃 */
  generation: 0,
  /** 正在拉下一页（防重入） */
  loadingMore: false,
  /** 已经点过结果（连点两条会 navigateBack 两次） */
  picking: false,
  /** 防抖定时器 */
  timer: null as ReturnType<typeof setTimeout> | null,
  /** 打开后延迟聚焦的定时器 */
  focusTimer: null as ReturnType<typeof setTimeout> | null,
  /** 当前列表对应的是哪个关键词（翻页必须带同一个） */
  searchedQuery: '',

  onLoad() {
    this.setData({ navTop: navPadTop() })
    /**
     * ⭐ 打开即聚焦、键盘弹起（用户 2026-12-14 定）。
     * ⚠️ 不能同步置 true：页面转场还没结束就弹键盘会与转场抢位置（profile-form 同坑）。
     */
    this.focusTimer = setTimeout(() => {
      this.focusTimer = null
      this.setData({ inputFocus: true })
    }, FOCUS_AFTER_MS)
  },

  onUnload() {
    if (this.timer !== null) clearTimeout(this.timer)
    if (this.focusTimer !== null) clearTimeout(this.focusTimer)
    this.timer = null
    this.focusTimer = null
  },

  /** 输入变化：先让在飞的旧请求失效，再防抖发新搜索 */
  onInput(e: WechatMiniprogram.Input) {
    const value = String(e.detail?.value ?? '')
    this.setData({ query: value, error: '' })
    this.queueSearch(value)
  },

  /** 键盘「搜索」键：不等防抖，立即搜 */
  onConfirm(e: WechatMiniprogram.Input) {
    const raw = e?.detail?.value
    const value = typeof raw === 'string' ? raw : this.data.query
    if (value !== this.data.query) this.setData({ query: value })
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    void this.searchNow(value)
  },

  /** 清空：回到引导空态，并让输入框重新聚焦 */
  onClear() {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.generation += 1
    this.loadingMore = false
    this.offset = 0
    this.total = 0
    this.searchedQuery = ''
    this.setData({
      query: '',
      rows: [],
      loading: false,
      error: '',
      more: false,
      emptyText: EMPTY_PROMPT,
      inputFocus: false,
    }, () => {
      /** 先 false 再 true：焦点没变时 focus 属性不会重新触发键盘 */
      this.setData({ inputFocus: true })
    })
  },

  /**
   * 排队一次防抖搜索。
   * ⚠️ 空关键词不请求；清空当前结果并立即失效在飞的旧请求（别把上一个词的结果画到新词下面）。
   */
  queueSearch(value: string) {
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.generation += 1
    this.loadingMore = false
    if (!value.trim()) {
      this.offset = 0
      this.total = 0
      this.searchedQuery = ''
      this.setData({ rows: [], loading: false, error: '', more: false, emptyText: EMPTY_PROMPT })
      return
    }
    const gen = this.generation
    this.setData({ rows: [], loading: true, error: '', more: false, emptyText: EMPTY_RESULT })
    this.timer = setTimeout(() => {
      this.timer = null
      if (gen !== this.generation) return
      void this.searchNow(value)
    }, DEBOUNCE_MS)
  },

  /**
   * 用当前关键词重拉第一页（防抖到点 / 确认键 / 错误重试）。
   * ⚠️ 生成新的代号；返回时代号对不上就丢弃，避免旧请求覆盖新输入的结果。
   */
  async searchNow(rawQuery?: string): Promise<void> {
    const keyword = String(rawQuery ?? this.data.query).trim()
    this.generation += 1
    const gen = this.generation
    this.loadingMore = false
    this.offset = 0
    this.total = 0
    this.searchedQuery = keyword
    if (!keyword) {
      this.setData({ rows: [], loading: false, error: '', more: false, emptyText: EMPTY_PROMPT })
      return
    }
    this.setData({ loading: true, error: '', more: false, emptyText: EMPTY_RESULT })
    try {
      const page = await fetchArticleLibrary({ q: keyword, limit: PAGE_SIZE, offset: 0 })
      if (gen !== this.generation) return
      this.offset = page.items.length
      this.total = page.total
      this.setData({
        rows: rowsFromArticles(page.items),
        loading: false,
        more: hasMorePages(page.total, this.offset),
      })
    } catch (err) {
      if (gen !== this.generation) return
      this.setData({ loading: false, error: errorText(err) })
    }
  },

  /**
   * 触底加载下一页。
   * ⚠️ 追加按 articleId 去重（翻页期间可能有人发布 / 下架）。
   * ⚠️ 某次返回 0 条直接判到底：否则 total 还大于 offset 会无限触底。
   */
  async onLoadMore(): Promise<void> {
    const keyword = this.searchedQuery
    if (!keyword || this.loadingMore || this.data.loading || !this.data.more) return
    const gen = this.generation
    this.loadingMore = true
    this.setData({ loading: true, error: '' })
    try {
      const page = await fetchArticleLibrary({ q: keyword, limit: PAGE_SIZE, offset: this.offset })
      if (gen !== this.generation) return
      const added = page.items.length
      this.offset += added
      this.total = page.total
      this.setData({
        rows: appendRowsUnique(this.data.rows, rowsFromArticles(page.items)),
        loading: false,
        more: added > 0 && hasMorePages(page.total, this.offset),
      })
    } catch (err) {
      if (gen !== this.generation) return
      this.setData({ loading: false, error: errorText(err) })
    } finally {
      if (gen === this.generation) this.loadingMore = false
    }
  },

  /** 组件 retry：已有行且还能翻页 ⇒ 重试下一页；否则重搜第一页 */
  onRetry() {
    if (this.data.rows.length > 0 && this.data.more) void this.onLoadMore()
    else void this.searchNow(this.data.query)
  },

  /**
   * 点一条搜索结果 ⇒ **回首页并锁定到这一句**。
   * ⚠️ 与标签浏览页同一条交接：先落盘 pendingLocate 再 navigateBack；
   *    首页 `onShow` 同步消费（emit + navigateBack 的先后不可靠）。
   * ⚠️ 首页不在栈里（直达本页）时 navigateBack 失败 ⇒ backToHome 重新进入并带 id。
   */
  onSelect(e: WechatMiniprogram.CustomEvent) {
    if (this.picking) return
    const articleId = String((e.detail as { articleId?: string } | undefined)?.articleId ?? '')
    if (!articleId) return
    this.picking = true
    markPendingLocate(articleId)
    wx.navigateBack({ delta: 1, fail: () => backToHome(articleId) })
  },
})
