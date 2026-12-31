/**
 * ⭐ **句子详情（只读二级页）** —— 首页浏览态动作排的「查看句子详情」进来。
 *
 * ## 分工（别反过来）
 *
 *   · **首页组件**：点按钮时先停声（标准音 `pause()` + 用户录音 `stopVoice()`），
 *     再把 `kind: 'detail'` 报给控制器；
 *   · **首页控制器**：只把「要看哪一句」转给宿主（`openSentenceDetail`）；
 *   · **首页页面**：用 `ROUTES` 跳到这里；
 *   · **本页**：只取数据、只展示；不写任何数据。搜索落地另有两个只读导航：
 *     「去跟读这一句」回首页锁定，和「浏览全部英文金句」进公开句库目录。
 *
 * ## 数据从哪来
 *
 *   · 句子详情走 `lib/play-item.ts` 的 `loadPlayItemInfo(id, { withAudio: false, withFolloweeNames: false })`：
 *     与首页同一条链路，复用它那几层缓存（内存 store → 落盘 meta → 网络），
 *     主题、词表、challenge / tips 都在 `ArticleDetail` 里；
 *   · 参与 / 收藏人数走 `lib/stats.ts`：首次最多等 1.2s，未到就先用 store 中已有值
 *     或未知态展示，拿到后只回填两项数字；结果仍在全局 store，本页只读 `statsOf`。
 *
 * ## 公开句库目录（PRD §7.11c）
 *
 *   · 没有 `articleId` 时，同一路由是公开、分页的句库目录（`?page=N`，每页 50 句）。
 *     每条用真实 `<navigator>` 指向 `?articleId=` 的公开句页，上一页 / 下一页也是
 *     navigator —— 这是微信搜一搜爬虫顺着页面链接发现全库的入口，不是给用户看的空态。
 *   · 有 `articleId` 时仍是句子详情：标题由原句 / 译文生成，同时交给
 *     `wx.setNavigationBarTitle` 与分享回调；不在隐藏节点里堆关键词。
 */
import { navPadTop, notifyNavScroll } from '../../lib/nav'
import { fetchArticleLibrary, fetchPlayStats } from '../../lib/api/client'
import { backToHome } from '../../lib/route'
import { loadPlayItemInfo } from '../../lib/play-item'
import { ensureStats, statsFreshnessOf, statsOf } from '../../lib/stats'
import { VOICES } from '@jushuo/shared'
import {
  UNKNOWN_TEXT,
  buildSentenceView,
  type SentenceView,
} from './sentence-view'
import {
  SENTENCE_LIBRARY_PAGE_SIZE,
  sentenceDirectoryRowsOf,
  sentenceDetailUrl,
  sentenceDocumentTitle,
  sentenceLibraryHasNext,
  sentenceLibraryOffset,
  sentenceLibraryPageOf,
  sentenceLibraryPageUrl,
  sentenceLibraryTitle,
  type SentenceDirectoryRow,
} from './sentence-seo'
import { COPY } from '../../copy/zh-CN'

Page({
  data: {
    /** 顶部要让开自定义导航栏的高度（见 lib/nav 的说明） */
    copy: COPY.pages.sentenceIndex,
    navTop: 0,
    loading: true,
    error: '',
    /** 公开页标题（加载后替换；空 / 加载中时用兜底，不能留页面 JSON 的旧标题） */
    pageTitle: COPY.messages.pages.sentenceIndex.documentTitleFallback,
    /** 没有 articleId = 公开句库目录（PRD §7.11c）；有 articleId = 句子详情 */
    isLibrary: false,
    /** 句库目录行；`url` 是 `<navigator>` 的真实落点，不是点击回调 */
    libraryRows: [] as SentenceDirectoryRow[],
    libraryPage: 1,
    libraryPrevUrl: '',
    libraryNextUrl: '',
    libraryUrl: sentenceLibraryPageUrl(1),
    /** 正文主题色兼容字段：句子详情使用全局页面主题，不在正文区绘制主题色卡片。 */
    bg: '#ffffff',
    fg: '#111111',
    /** 这一屏看的是哪一句（页面参数；金句卡的码 / 转发路径都用它） */
    articleId: '',
    /** 正文 / 译文 */
    text: '',
    translation: '',
    /** 难度档位（'' = 老正文没有，不补默认值） */
    difficultyLabel: '',
    tags: [] as string[],
    /** 现行 study v2：怎么读（词上的重读 / 弱读 / 停顿 / 词间音变）+ 三类知识点 */
    readingWords: [] as SentenceView['readingWords'],
    pronunciationPoints: [] as SentenceView['pronunciationPoints'],
    grammarPoints: [] as SentenceView['grammarPoints'],
    lexisPoints: [] as SentenceView['lexisPoints'],
    /** 标准示范的音色名（当前目录中的英语音色）；没有标准音时为空、整行隐藏 */
    voiceLabels: [] as string[],
    /** 挑战宣言（空 = 这一句没有，不显示） */
    challenge: '',
    /** 朗读技巧 / 语法理解（各 3–5 条；空 = 这一组 / 整块不显示） */
    readingTips: [] as SentenceView['readingTips'],
    grammarTips: [] as SentenceView['grammarTips'],
    /** 新结构化 tips：句型拆解 / 朗读拆解 / 词汇与短语（空数组 = 不显示） */
    grammarClauses: [] as SentenceView['grammarClauses'],
    readingChunks: [] as SentenceView['readingChunks'],
    lexis: [] as SentenceView['lexis'],
    adviceText: '',
    /** 参与人数 / 收藏人数（`—` = 还没拉到；0 是答案，照实写 0） */
    participantsText: UNKNOWN_TEXT,
    favoritesText: UNKNOWN_TEXT,
    /**
     * 播放行为（用户 2026-12-08）：播放次数 / 完播率。
     * `—` = 还没拉到；`rateText` 为空 = 还没人播过（**不写成 0%**）。
     */
    playsText: UNKNOWN_TEXT,
    rateText: UNKNOWN_TEXT,
    /** ⭐ 封面地址：只给「分享金句」的卡片当底图；本页不显示封面图（封面只做首页全屏背景） */
    coverUrl: '',
    /** ⭐ 分享金句菜单（prd §7.11b） */
    quoteShareVisible: false,
  },

  /** 每次加载的序号：重试 / 卸载后，晚到的统计回包不能覆盖当前页面。 */
  loadSeq: 0,

  onLoad(query?: Record<string, string | undefined>) {
    const articleId = String(query?.articleId ?? '').trim()
    const isLibrary = articleId === ''
    const libraryPage = sentenceLibraryPageOf(query?.page)
    this.setData({
      navTop: navPadTop(),
      articleId,
      isLibrary,
      libraryPage,
      pageTitle: isLibrary
        ? sentenceLibraryTitle(libraryPage)
        : COPY.messages.pages.sentenceIndex.documentTitleFallback,
    })
    /** 打开右上角转发 / 朋友圈入口；标题由下面两个回调决定 */
    wx.showShareMenu?.({ menus: ['shareAppMessage', 'shareTimeline'] })
    this.applyPageTitle(this.data.pageTitle)
    if (isLibrary) void this.loadLibrary(libraryPage)
    else void this.load()
  },

  /** 内容滚到导航栏底下时让它落白底（与其它用 nav-bar 的页同一条） */
  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  /** 分享给好友：标题与页面标题 / 搜一搜索引标题同源 */
  onShareAppMessage() {
    if (this.data.isLibrary) {
      return {
        title: this.shareTitle(),
        path: sentenceLibraryPageUrl(this.data.libraryPage),
      }
    }
    return {
      title: this.shareTitle(),
      path: sentenceDetailUrl(this.data.articleId),
    }
  },

  /** 分享到朋友圈：朋友圈只能用 query 传参 */
  onShareTimeline() {
    if (this.data.isLibrary) {
      return {
        title: this.shareTitle(),
        query: this.data.libraryPage > 1 ? 'page=' + this.data.libraryPage : '',
      }
    }
    return { title: this.shareTitle(), query: 'articleId=' + this.data.articleId }
  },

  /** 分享标题直接使用当前公开页标题，避免分享文案与搜索标题各说一套 */
  shareTitle(): string {
    return this.data.pageTitle || COPY.messages.pages.sentenceIndex.documentTitleFallback
  },

  /** 页面标题的唯一落点：自定义导航栏与微信原生标题必须同时更新 */
  applyPageTitle(title: string): void {
    const next = String(title || '').trim() || COPY.messages.pages.sentenceIndex.documentTitleFallback
    if (next !== this.data.pageTitle) this.setData({ pageTitle: next })
    wx.setNavigationBarTitle({ title: next })
  },

  onRetry() {
    if (this.data.isLibrary) void this.loadLibrary()
    else void this.load()
  },

  /** 搜索 / 分享落地：回首页并锁定这一句，录音仍在首页发生，本页不写数据 */
  onGoRead() {
    if (this.data.articleId) backToHome(this.data.articleId)
  },

  onUnload() {
    this.loadSeq += 1
  },

  /**
   * ⭐ 分享金句（prd §7.11b）：与首页共用同一个菜单组件和 `shareQuoteCard`。
   * ⚠️ 转发由菜单里那颗 `open-type="share"` 按钮触发本页 `onShareAppMessage`。
   */
  onOpenQuoteShare() {
    this.setData({ quoteShareVisible: true })
  },

  onCloseQuoteShare() {
    this.setData({ quoteShareVisible: false })
  },

  async load() {
    const articleId = this.data.articleId
    if (!articleId) {
      this.setData({ loading: false, error: COPY.messages.common.noArticleSpecified })
      return
    }
    const seq = ++this.loadSeq
    this.setData({ loading: true, error: '' })
    /** 播放统计只依赖 id：与详情 / 参与 / 公开统计同时发起，不排在它们后面。 */
    const playTask = fetchPlayStats([articleId]).catch(() => null)
    try {
      /**
       * ⚠️ `withAudio: false`：这一页不播声音，没必要下载音频
       *    （音频是关键数据，下载失败会把整页判死 —— 而这里根本用不到它）。
       */
      const loaded = await loadPlayItemInfo(articleId, {
        withAudio: false,
        withFolloweeNames: false,
      })
      if (seq !== this.loadSeq) return
      /**
       * ⚠️ 空正文不是"展示了空"，是内容缺口：不编造，直接给错误态。
       *    （id 是正文 hash，正常情况下不会空；这里防的是脏内容 / 老包。）
       */
      if (String(loaded.detail.text ?? '').trim() === '') {
        this.setData({ loading: false, error: COPY.messages.pages.sentenceIndex.loadError })
        return
      }
      /**
       * 播放行为是另一条聚合（事件比），单独取、单独失败：
       * 拉不到就保持 `—`，不影响整页（与上面参与统计同一条规矩）。
       */
      let playsText: string = UNKNOWN_TEXT
      let rateText: string = UNKNOWN_TEXT
      const play = await playTask
      if (seq !== this.loadSeq) return
      if (play) {
        const row = play.items.find((it) => it.articleId === articleId)
        if (row) {
          playsText = String(row.playCount)
          /** ⚠️ rate 为 null = 还没人播过 ⇒ 用具名未知文案，不能画成 0% */
          rateText = row.rate === null ? UNKNOWN_TEXT : Math.round(row.rate * 1000) / 10 + '%'
        }
      }
      const stats = statsOf(articleId)
      const view = buildSentenceView(loaded.detail, {
        participants: stats.participation ? stats.participation.participantCount : null,
        favorites: stats.favoriteCount,
      })
      const voiceLabels = loaded.detail.audio
        ? VOICES.filter((v) => v.lang === (loaded.detail.lang || 'en')).map((v) => v.label)
        : []
      const pageTitle = sentenceDocumentTitle(view.text, view.translation)
      this.setData({
        loading: false,
        playsText,
        rateText,
        pageTitle,
        ...view,
        voiceLabels,
        coverUrl: loaded.coverSrc,
      })
      wx.setNavigationBarTitle({ title: pageTitle })
      /**
       * 统计是活数：本次没有刚拉到就后台补一次（与在飞请求共享 Promise），
       * 到货后只回填两项人数，不重新 setData 整页词表。失败保持旧值 / 未知。
       */
      if (seq === this.loadSeq) {
        const fresh = statsFreshnessOf(articleId)
        if (!fresh.participation || !fresh.favorite) {
          void ensureStats([articleId]).then(() => {
            if (seq !== this.loadSeq) return
            const latest = statsOf(articleId)
            const counts = buildSentenceView(loaded.detail, {
              participants: latest.participation ? latest.participation.participantCount : null,
              favorites: latest.favoriteCount,
            })
            this.setData({
              participantsText: counts.participantsText,
              favoritesText: counts.favoritesText,
            })
          })
        }
      }
    } catch (err) {
      if (seq !== this.loadSeq) return
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.pages.sentenceIndex.load })
    }
  },

  /**
   * 公开句库目录（无 articleId）。只列公开已上线、有正文的句子；失败保留错误态，
   * 不把目录伪装成空库。目录的条目链接和分页链接由 WXML 的 `<navigator>` 输出真实路径。
   */
  async loadLibrary(page?: number): Promise<void> {
    const safePage = sentenceLibraryPageOf(String(page ?? this.data.libraryPage))
    const offset = sentenceLibraryOffset(safePage)
    const seq = ++this.loadSeq
    this.setData({ loading: true, error: '', libraryPage: safePage })
    try {
      const result = await fetchArticleLibrary({
        limit: SENTENCE_LIBRARY_PAGE_SIZE,
        offset,
      })
      if (seq !== this.loadSeq) return
      const rows = sentenceDirectoryRowsOf(result.items)
      const hasNext = sentenceLibraryHasNext(result.total, offset, result.items.length)
      this.setData({
        loading: false,
        libraryRows: rows,
        libraryPrevUrl: safePage > 1 ? sentenceLibraryPageUrl(safePage - 1) : '',
        libraryNextUrl: hasNext ? sentenceLibraryPageUrl(safePage + 1) : '',
      })
    } catch (err) {
      if (seq !== this.loadSeq) return
      this.setData({
        loading: false,
        error: (err as Error).message || COPY.messages.pages.sentenceIndex.libraryLoad,
      })
    }
  },
})
