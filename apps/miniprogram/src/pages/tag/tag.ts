/**
 * ⭐⭐ **标签浏览页（二级页，开 Skyline）** —— 首页分类面板点一个标签就进来。
 *
 * ## 它是什么
 *
 * 一个标签下的句子列表（无限滚动），点一条 ⇒ 通过 EventChannel 把 `articleId`
 * 回传给首页、然后 `navigateBack()`；首页据此**定位到那一句**，后续列表也限定在这个标签。
 *
 * ⚠️ 为什么是独立页而不是首页原地切换 feed（用户 2026-12-07 定）：
 *    首页的 feed 是「刷句子」的主流程，切分类会把它清空重来；而"看看这个标签下有哪些句子"
 *    是一次**离开再回来**的浏览 —— 独立页能保留首页原句子，返回后定位到用户挑中的那句。
 *
 * ## Skyline
 *
 * 本页是**页面级** Skyline（见 tag.json：renderer / componentFramework），不影响其他页；
 * 所以页面里没有页面级滚动（`disableScroll: true`），滚动全部在
 * `components/sentence-list` 的 `scroll-view` 里；导航栏也只能自绘。
 *
 * ⚠️ 本页**不用 `nav-bar` 组件**：它的返回箭头是 `ui-icon`（CSS mask + currentColor + em），
 *    Skyline 不支持这三样 ⇒ 图标会静默消失、用户看起来"没有返回键"。
 *    这里用文字字形自绘，两个渲染器同形。
 *
 * ## 刷新（Skyline 没有整页下拉刷新）
 *
 * `enablePullDownRefresh` 依赖页面级滚动，而 Skyline 页不滚（滚动在列表里）——
 * 所以在顶栏给一个「刷新」按钮（重拉第一页），列表自身的错误态 / 顶部错误条
 * 还各有「重试」。不额外给"回到顶部"：列表刚打开就在顶部，滑远了想回去直接上滑即可。
 */
import { fetchArticleLibrary } from '../../lib/api/client'
import { getNavMetrics, navPadTop } from '../../lib/nav'
import { appendRowsUnique, hasMorePages, rowsFromArticles, type SentenceRow } from '../../lib/sentence-list'
import { back, backToHome } from '../../lib/route'
import { markPendingLocate } from '../../lib/pending-locate'
import { COPY } from '../../copy/zh-CN'

/** 一页拉多少（与句库查询同一量级；服务端 limit 上限 100） */
const PAGE_SIZE = 20

/** 首页开本页时用的 EventChannel（只用到这两个方法，见 index.ts 的 onPickCategory） */
interface TagChannel {
  emit(name: string, data?: unknown): void
  on(name: string, fn: (data: unknown) => void): void
}

/** `?tag=` 的取值：框架可能已经解码，也可能没有 —— 两种都收（解码失败就用原样） */
function decodeTag(raw: string | undefined): string {
  const value = String(raw ?? '')
  if (!value) return ''
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

Page({
  data: {
    /** 自绘导航栏：状态栏高度 / 导航条高度 / 内容上沿（含 12px 留白） */
    copy: COPY.pages.tag,
    statusBar: 0,
    barH: 44,
    navTop: 0,
    /** 导航条与列表之间的留白（= navPadTop - 状态栏 - 导航条） */
    gap: 12,
    /** 当前标签（空 = 全部）与其标题 */
    tag: '',
    title: '',
    /** 组件数据：归一化行 + 加载 / 错误 / 还有下一页 */
    rows: [] as SentenceRow[],
    loading: true,
    error: '',
    more: false,
  },

  /** 已经消费掉的条数（= 下一次请求的 offset）—— 分页的唯一游标 */
  offset: 0,
  /** 服务端命中的总数（分页前） */
  total: 0,
  /** 请求在飞（防重入：触底可能连发、刷新可能连点） */
  busy: false,
  /** 已经 emit 过 pick（连点两条会 navigateBack 两次） */
  picking: false,
  /** 首页的 EventChannel（选句回传用） */
  channel: null as TagChannel | null,

  onLoad(options?: Record<string, string | undefined>) {
    const metrics = getNavMetrics()
    const navTop = navPadTop()
    this.setData({
      statusBar: metrics.statusBarHeight,
      barH: metrics.navBarHeight,
      navTop,
      /** ⚠️ 12px 是 navPadTop 里那一段留白 —— 从它反算，别在页面里再写一个魔法数字 */
      gap: navTop - metrics.statusBarHeight - metrics.navBarHeight,
    })

    /** URL 是主来源（首页把 tag 直接拼在 query 上，刷新/直达都不会丢） */
    this.applyTag(decodeTag(options?.tag))

    /**
     * EventChannel 是**兜底**：首页在 `success` 里还会 emit 一次 tag
     * （见 pages/index/index.ts 的 onPickCategory）。URL 带了就以 URL 为准。
     *
     * ⚠️ 不是从首页 `navigateTo` 打开时（开发者工具直接编译到本页 / 扫码直达），
     *    拿到的通道没有 on / emit —— 两个都要判，不能只判一个。
     */
    const opener = this.getOpenerEventChannel() as unknown as Partial<TagChannel> | undefined
    this.channel = opener && typeof opener.emit === 'function' ? (opener as TagChannel) : null
    if (opener && typeof opener.on === 'function') {
      opener.on('tag', (data) => {
        const tag = String((data as { tag?: string } | undefined)?.tag ?? '')
        if (tag && !this.data.tag) this.applyTag(tag)
      })
    }

    void this.load()
  },

  /** 切到某个标签（空 = 全部）：标题跟着变，请求参数用 data.tag */
  applyTag(tag: string) {
    const next = String(tag || '')
    this.setData({ tag: next, title: next || COPY.messages.pages.tag.applyTag })
  },

  /**
   * 重拉第一页（onLoad / 刷新 / 整块错误态的重试）。
   * ⚠️ 失败时**保留已有 rows**：已经看到的列表不该被一次断网清空。
   */
  async load(): Promise<void> {
    if (this.busy) return
    this.busy = true
    this.setData({ loading: true, error: '' })
    try {
      const page = await fetchArticleLibrary({
        tags: this.data.tag || undefined,
        limit: PAGE_SIZE,
        offset: 0,
      })
      this.offset = page.items.length
      this.total = page.total
      this.setData({
        rows: rowsFromArticles(page.items),
        loading: false,
        more: hasMorePages(page.total, this.offset),
      })
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.common.loadFailed })
    } finally {
      this.busy = false
    }
  },

  /**
   * 触底加载下一页。
   * ⚠️ 追加时**按 articleId 去重**（翻页期间可能有人新发布 / 下架，同一条会跨页出现）。
   * ⚠️ 服务端某次返回 0 条时直接判"到底"：否则 total 还大于 offset 会变成无限触底。
   */
  async onLoadMore(): Promise<void> {
    if (this.busy || !this.data.more) return
    this.busy = true
    this.setData({ loading: true, error: '' })
    try {
      const page = await fetchArticleLibrary({
        tags: this.data.tag || undefined,
        limit: PAGE_SIZE,
        offset: this.offset,
      })
      const added = page.items.length
      this.offset += added
      this.total = page.total
      this.setData({
        rows: appendRowsUnique(this.data.rows, rowsFromArticles(page.items)),
        loading: false,
        more: added > 0 && hasMorePages(page.total, this.offset),
      })
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.pages.tag.onLoadMore })
    } finally {
      this.busy = false
    }
  },

  /** 组件 retry：已经有列表 ⇒ 重试"下一页"；一条都没有 ⇒ 重拉第一页 */
  onRetry() {
    if (this.data.rows.length > 0 && this.data.more) void this.onLoadMore()
    else void this.load()
  },

  /** 顶栏「刷新」= 重拉第一页（Skyline 下没有整页下拉刷新，见文件头） */
  onRefresh() {
    void this.load()
  },

  /** 返回：栈底直达（分享 / 扫码）时回首页，别让用户卡在没出口的页面 */
  onBack() {
    back()
  },

  /**
   * 点一条句子 ⇒ **先回传 articleId 给首页、再返回**。
   *
   * ⚠️ 先 emit 再 navigateBack：返回会销毁本页，通道随后失效；
   *    而首页拿到 id 后自己会异步定位（首页此时还在栈里，setData 照常生效）。
   * ⚠️ 没有 opener（直接打开本页）时 emit 是空喊 —— 那就直接回首页并带上这句。
   */
  onSelect(e: WechatMiniprogram.CustomEvent) {
    if (this.picking) return
    const articleId = String((e.detail as { articleId?: string } | undefined)?.articleId ?? '')
    if (!articleId) return
    this.picking = true
    /**
     * ⭐ **用落盘交接，不用 EventChannel**（用户 2026-12-07：从二级页选句回来，
     *    首页还停在旧句子）。emit + navigateBack 的先后不确定，首页可能收不到。
     *    落盘后由首页 `onShow` 同步读取 —— 顺序确定。
     */
    markPendingLocate(articleId)
    wx.navigateBack({ delta: 1, fail: () => backToHome(articleId) })
  },
})
