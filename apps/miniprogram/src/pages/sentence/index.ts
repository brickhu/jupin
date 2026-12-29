/**
 * ⭐ **句子详情（只读二级页）** —— 首页浏览态动作排的「查看句子详情」进来。
 *
 * ## 分工（别反过来）
 *
 *   · **首页组件**：点按钮时先停声（标准音 `pause()` + 用户录音 `stopVoice()`），
 *     再把 `kind: 'detail'` 报给控制器；
 *   · **首页控制器**：只把「要看哪一句」转给宿主（`openSentenceDetail`）；
 *   · **首页页面**：用 `ROUTES` 跳到这里；
 *   · **本页**：只取数据、只展示 —— 不加任何写操作 / 新交互。
 *
 * ## 数据从哪来
 *
 *   · 句子详情走 `lib/play-item.ts` 的 `loadPlayItemInfo(id, { withAudio: false })`：
 *     与首页同一条链路，复用它那几层缓存（内存 store → 落盘 meta → 网络），
 *     主题、词表、challenge / tips 都在 `ArticleDetail` 里；
 *   · 参与 / 收藏人数走 `lib/stats.ts` 的 `ensureStats([id])`，结果在全局 store，
 *     本页只读 `statsOf` —— 不在页面里另存一份（那是两份真相的起点）。
 */
import { navPadTop, notifyNavScroll } from '../../lib/nav'
import { fetchPlayStats } from '../../lib/api/client'
import { loadPlayItemInfo } from '../../lib/play-item'
import { ensureStats, statsOf } from '../../lib/stats'
import { VOICES } from '@jushuo/shared'
import {
  UNKNOWN_TEXT,
  buildSentenceView,
  type SentenceView,
  type SentenceWordView,
} from './sentence-view'
import { COPY } from '../../copy/zh-CN'

Page({
  data: {
    /** 顶部要让开自定义导航栏的高度（见 lib/nav 的说明） */
    copy: COPY.pages.sentenceIndex,
    navTop: 0,
    loading: true,
    error: '',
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
    /** 词表（原词 / 音标 / 句重音） */
    words: [] as SentenceWordView[],
    /** 现行 study v2：怎么读（词上的重读 / 弱读 / 停顿 / 词间音变）+ 三类知识点 */
    isStudyV2: false,
    readingWords: [] as SentenceView['readingWords'],
    pronunciationPoints: [] as SentenceView['pronunciationPoints'],
    grammarPoints: [] as SentenceView['grammarPoints'],
    lexisPoints: [] as SentenceView['lexisPoints'],
    /** 词表默认收起；由用户点击标题区域切换 */
    wordsExpanded: false,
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

  onLoad(query?: Record<string, string | undefined>) {
    this.setData({ navTop: navPadTop(), articleId: String(query?.articleId ?? '').trim() })
    /** 打开右上角转发 / 朋友圈入口；标题由下面两个回调决定 */
    wx.showShareMenu?.({ menus: ['shareAppMessage', 'shareTimeline'] })
    void this.load()
  },

  /** 内容滚到导航栏底下时让它落白底（与其它用 nav-bar 的页同一条） */
  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  /** 分享给好友：听读挑战 + 挑战宣言（老句子没有 challenge 时退回正文） */
  onShareAppMessage() {
    return {
      title: this.shareTitle(),
      path: '/pages/sentence/index?articleId=' + this.data.articleId,
    }
  },

  /** 分享到朋友圈：朋友圈只能用 query 传参 */
  onShareTimeline() {
    return { title: this.shareTitle(), query: 'articleId=' + this.data.articleId }
  },

  /** 标题的唯一拼接点 */
  shareTitle(): string {
    const challenge = String(this.data.challenge ?? '').trim()
    const text = String(this.data.text ?? '').trim()
    const subject = challenge || text
    return subject ? '🎧' + subject : '🎧'
  },

  onRetry() {
    void this.load()
  },

  /** 词表默认收起，点击标题区域在展开 / 收起间切换。 */
  onToggleWords() {
    const expanded = this.data.wordsExpanded === true
    this.setData({ wordsExpanded: !expanded })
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
    this.setData({ loading: true, error: '' })
    try {
      /**
       * ⚠️ `withAudio: false`：这一页不播声音，没必要下载音频
       *    （音频是关键数据，下载失败会把整页判死 —— 而这里根本用不到它）。
       */
      const loaded = await loadPlayItemInfo(articleId, { withAudio: false })
      /**
       * ⚠️ 空正文不是"展示了空"，是内容缺口：不编造，直接给错误态。
       *    （id 是正文 hash，正常情况下不会空；这里防的是脏内容 / 老包。）
       */
      if (String(loaded.detail.text ?? '').trim() === '') {
        this.setData({ loading: false, error: COPY.messages.pages.sentenceIndex.loadError })
        return
      }
      /**
       * ⚠️ 统计是**活数**（`ensureStats` 每次都重新拉），而且失败要保留"未知"：
       *    这里单独 catch 掉 —— 人数拉不到不该让整页进错误态。
       */
      try {
        await ensureStats([articleId])
      } catch {
        /* 保持 store 里的旧值 / `—` */
      }
      const stats = statsOf(articleId)
      /**
       * 播放行为是另一条聚合（事件比），单独取、单独失败：
       * 拉不到就保持 `—`，不影响整页（与上面参与统计同一条规矩）。
       */
      let playsText: string = UNKNOWN_TEXT
      let rateText: string = UNKNOWN_TEXT
      try {
        const play = await fetchPlayStats([articleId])
        const row = play.items.find((it) => it.articleId === articleId)
        if (row) {
          playsText = String(row.playCount)
          /** ⚠️ rate 为 null = 还没人播过 ⇒ 用具名未知文案，不能画成 0% */
          rateText = row.rate === null ? UNKNOWN_TEXT : Math.round(row.rate * 1000) / 10 + '%'
        }
      } catch {
        /* 保持 `—`：播放行为拉不到不该让整页进错误态 */
      }
      const view = buildSentenceView(loaded.detail, {
        participants: stats.participation ? stats.participation.participantCount : null,
        favorites: stats.favoriteCount,
      })
      const voiceLabels = loaded.detail.audio
        ? VOICES.filter((v) => v.lang === (loaded.detail.lang || 'en')).map((v) => v.label)
        : []
      this.setData({
        loading: false,
        playsText,
        rateText,
        ...view,
        voiceLabels,
        coverUrl: loaded.coverSrc,
      })
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.pages.sentenceIndex.load })
    }
  },
})
