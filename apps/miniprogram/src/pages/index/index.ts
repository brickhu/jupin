import { BRAND, formatScore, plainWordsOf, resolveTheme } from '@jushuo/shared'
import type { ArticleCard, ArticleTheme } from '@jushuo/shared'

import {
  fetchArticleLibrary,
  fetchArticleTiming,
  fetchArticleParticipations,
  fetchFavorited,
  fetchParticipationSubmissions,
  fetchSubmissionAudio,
  fetchSubmissionStatus,
  fetchTags,
  fetchToday,
  setFavorite,
} from '../../lib/api/client'
import { ensureLocalAudio } from '../../lib/audio/standard'
import { pauseAudio, playbackTime, playAudioUrl, resumeAudio, stopAudio } from '../../lib/audio/play'
import { AD_FEED_UNIT_ID } from '../../config'
import { AUTH_RETRY_HINT, ensureAuthed } from '../../lib/auth'
import { fetchArticleContent } from '../../lib/content'
import { speak } from '../../lib/audio/tts'
import { renderWordColors } from '../../lib/word-colors'
import { attachAvatarSrc } from '../../lib/cloud-file'
import { navPadTop } from '../../lib/nav'
import { ensureParticipation, refreshParticipation } from '../../lib/participation'
import { ensureStats } from '../../lib/stats'
import { ROUTES, goPublic } from '../../lib/route'
import type { RecordState } from '../../lib/record-state'
import * as me from '../../lib/store'

/**
 * ⭐⭐ **单页滑屏（一屏一句）** —— prd §7.1。
 *
 * 首页 = 竖向 swiper：一屏就是一句的完整形态（整屏主题色 + 大字），往上滑换下一句。
 * 底部那一格是**六态**里属于"这一屏"的两态（idle / joined）；
 * recording / recorded / submitting 是**整页覆盖**（录音面板仍由 participate-flow 的弹层承担，
 * 这是本轮已知的差异，见 plan B109）。
 *
 * ## 数据从哪来
 *   · 第一屏 = `GET /api/articles/today`（每日推荐，24 小时窗口不变）
 *   · 其余   = `GET /api/articles`（未读优先 → 上线时间），滑到底续下一页
 *   · 参与状态 / 统计**一律走 store**（`lib/participation`、`lib/stats`），页面不自己存一份。
 *
 * ## ⚠️ 为什么用 swiper 而不是 scroll-view + 吸附
 * 竖向 swiper 自带"一屏一格"的手感与回弹，且 `disable-touch` 能在录音态整页锁住滑动。
 * 代价是**所有子项都在渲染树里** —— 所以这里只放轻量文本，重的东西（录音 canvas）在弹层里。
 */

/** 一屏的展示视图 —— 文案在 TS 里拼好，WXML 只负责画 */
interface Slide {
  /** 'story' = 一句；'ad' = 原生信息流广告屏（没有参与/录音/点词） */
  kind: 'story' | 'ad'
  /** swiper 的稳定 key（广告屏用 ad-<n>） */
  key: string
  articleId: string
  text: string
  /** 逐词拆开（点词查释义用；与引擎的逐词下标同一套切法） */
  words: string[]
  /** 词块自身左右内边距（0.2em）换算成 rpx —— 译文/播放行要跟着它缩进才对得齐 */
  insetRpx: number
  /** 我收藏过这一句吗（异步补；没拉到 = false） */
  fav: boolean
  /**
   * ⭐ **词与标点分开**的渲染数据（下标与 `words` 一一对应）。
   *    `lead`/`trail` = 词前 / 词后的标点，单独渲染成 inline-block ——
   *    句号、逗号不应该跟着被高亮，也不该进点词查询。
   */
  parts: { lead: string; word: string; trail: string }[]
  translation: string
  /** CEFR 标签；'' = 没难度（不画那一枚） */
  bg: string
  fg: string
  audio: { full: string; kind: 'cloud' | 'http' } | null
  durationMs: number
  participantsText: string
  /** 正文按长度挑字号（短句可以很大，长句必须收） */
  fontRpx: number
  joined: boolean
  score: number
  scoreText: string
  rank: number
  rankText: string
}

/** 一次拉多少句喂给 feed */
const PAGE_SIZE = 20

/** ⭐ 每滑过几句插一屏广告（用户 2026-11-29：滑几个就出一个，可以略过） */
const AD_EVERY = 6

/**
 * ⭐ 把一个词拆成「前标点 / 词 / 后标点」—— 渲染时标点单独一块。
 * ⚠️ 只把**词首/词尾**的标点拆出去；词内的撇号（Don't）与连字符保留在词里
 *    （那是拼写的一部分，不是句子标点）。
 * ⚠️ 纯标点的 token（比如破折号）会得到空 word —— 它不参与点词/高亮。
 */
function splitWord(t: string): { lead: string; word: string; trail: string } {
  const m = /^([^A-Za-z0-9']*)([\s\S]*?)([^A-Za-z0-9']*)$/.exec(t)
  if (!m) return { lead: '', word: t, trail: '' }
  return { lead: m[1] ?? '', word: m[2] ?? '', trail: m[3] ?? '' }
}

/** 广告屏的占位结构（不参与任何句子状态） */
function adSlide(n: number): Slide {
  return {
    kind: 'ad',
    key: 'ad-' + n,
    articleId: '',
    text: '',
    words: [],
    parts: [],
    insetRpx: 0,
    fav: false,
    translation: '',
    bg: '#ffffff',
    fg: '#131311',
    audio: null,
    durationMs: 0,
    participantsText: '',
    fontRpx: 0,
    joined: false,
    score: -1,
    scoreText: '',
    rank: 0,
    rankText: '',
  }
}

/** participate-flow 对外暴露的那几个方法（页面通过 selectComponent 调） */
interface FlowHandle {
  open(): void
  onRedo(): void
  onConfirm(): void
  playRecording(): Promise<void>
}

function themeOf(card: ArticleCard): ArticleTheme {
  return resolveTheme(card.theme, card.articleId)
}

/**
 * ⭐ 由当前卡的背景色算三团「搭配色」—— 底部渐变光用。
 *
 * ⚠️ 规则（类比 + 一个补色，不是随机彩虹）：
 *   · 两个类似色（背景色相 ∓30° / ±45°）负责和底色融在一起；
 *   · 第三团用**补色**（+180°）做一点对比，否则整团光会像底色的一层污渍。
 *   · 饱和度抬高、明度压在 0.72–0.86：背景是浅粉彩色，光要比它「亮一点点」才看得见。
 * ⚠️ 背景不是 #rrggbb（主题可能是渐变/命名色）⇒ 退回一组中性色，不抛错。
 */
function glowPaletteOf(bg: string): string[] {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(bg ?? '').trim())
  const fallback = ['rgba(188,166,255,0.55)', 'rgba(140,226,192,0.5)', 'rgba(150,192,255,0.55)']
  if (!m || !m[1]) return fallback

  const n = parseInt(m[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  let hue = 0
  if (d !== 0) {
    if (max === r) hue = ((g - b) / d) % 6
    else if (max === g) hue = (b - r) / d + 2
    else hue = (r - g) / d + 4
    hue *= 60
    if (hue < 0) hue += 360
  }

  /** 浅底上要提饱和；深底（明度低）提亮，别让光变成一团黑 */
  const s2 = Math.max(0.5, Math.min(0.85, sat + 0.35))
  const l2 = Math.max(0.72, Math.min(0.86, l < 0.4 ? 0.8 : l))

  const css = (h: number, sa: number, li: number, a: number): string => {
    const hh = ((h % 360) + 360) % 360
    const c0 = (1 - Math.abs(2 * li - 1)) * sa
    const x = c0 * (1 - Math.abs(((hh / 60) % 2) - 1))
    const mm = li - c0 / 2
    const seg = Math.floor(hh / 60) % 6
    const rgb = [
      [c0, x, 0],
      [x, c0, 0],
      [0, c0, x],
      [0, x, c0],
      [x, 0, c0],
      [c0, 0, x],
    ][seg] as [number, number, number]
    const to255 = (v: number): number => Math.round((v + mm) * 255)
    return 'rgba(' + to255(rgb[0]) + ',' + to255(rgb[1]) + ',' + to255(rgb[2]) + ',' + a + ')'
  }

  return [css(hue - 30, s2, l2, 0.55), css(hue + 45, s2, l2, 0.5), css(hue + 180, s2 * 0.9, l2, 0.5)]
}

/**
 * ⭐ 分数拆成「整数 / 小数」两段（小数小一号，照设计稿）。
 * ⚠️ `formatScore` 会给 "—"（没有分）—— 那种情况整段塞进整数位，不做拆分。
 */
function scoreParts(text: string): { scoreInt: string; scoreDec: string } {
  const t = String(text ?? '')
  const dot = t.indexOf('.')
  if (dot < 0) return { scoreInt: t, scoreDec: '' }
  return { scoreInt: t.slice(0, dot), scoreDec: t.slice(dot) }
}

/** 分项进度条宽度（0–100）；非数就当 0，别把 NaN 写进 style */
function clampPct(v: number): number {
  const n = Number(v)
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0
}

function mmss(ms: number): string {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const mm = Math.floor(total / 60)
  const ss = total % 60
  return (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss
}

Page({
  data: {
    brand: BRAND,
    navTop: 0,
    slides: [] as Slide[],
    active: 0,
    /** 正在播 / 正在取音的那一句的**标准音** */
    playingId: '',
    loadingId: '',
    /**
     * 正在播 / 正在取音的那一句的**我的录音**（joined 横条左边那颗）。
     * ⚠️ 与标准音是**两个独立状态**：一次只响一路，但界面上各管各的图标 ——
     *    否则点「听原声」会把「听我读的」也点亮（用户 2026-11-28 报的）。
     */
    playingMine: '',
    loadingMine: '',
    /**
     * 整页覆盖态：'' = 不盖；'recorded' = 已录待提交；'submitting' = 提交中。
     * ⚠️ recording 由 participate-flow 的弹层承担（本轮差异）。
     */
    overlay: '' as '' | 'recorded' | 'submitting',
    /** 覆盖态要用的样式（跟着当前那一屏的主题走） */
    activeBg: '#ffffff',
    activeFg: '#131311',
    /** 当前这一屏的句子内容（覆盖态要画同一句） */
    activeId: '',
    activeText: '',
    activeTrans: '',
    activeParticipants: '',
    activeStdMs: 0,
    activeBest: -1,
    /** 传给 participate-flow 的那几个入参（显式字段，别在 WXML 里算下标） */
    flowArticleId: '',
    flowText: '',
    flowStdMs: 0,
    flowBest: -1,
    overlayDur: '00:00',
    overlayScore: -1,
    /** 当前这一句的流程状态（participate-flow 回传） */
    flowState: 'try' as RecordState,
    flowScore: -1,
    flowDuration: 0,
    loadingFeed: true,
    feedError: '',
    hasMore: true,
    /** 身份确认中（点胶囊那一下可能等几秒，不能让按钮毫无变化） */
    starting: false,
    /** 底部固定 dock：跟着当前这一屏变，换屏时播一次入场动画 */
    dockJoined: false,
    /** 操作按钮下方那一行：难度 + 参与人数 */
    dockPeopleText: '',
    /** 底部「28 人参与」前面那摞头像（前 4 个） */
    dockAvatars: [] as string[],
    dockScoreText: '',
    dockRankText: '',
    dockFg: '#131311',
    dockBg: '#ffffff',
    dockAnim: false,
    /** 点词释义的底部弹层 */
    wordSheet: { visible: false, text: '', ipa: '', meaning: '', tip: '' },
    /**
     * ⭐ 带 `?articleId=` 进来时的锁定句（分享链接 / 外部跳转用）。
     *    非空 ⇒ 只放这一屏，不加载推荐流，也不让滑走。
     */
    lockedId: '',
    /** 原生信息流广告位（空 = 不插广告） */
    adFeedUnitId: AD_FEED_UNIT_ID,
    /** 底部渐变光的亮度（0–1，来自响度包络）；没有包络时用呼吸动画兜底 */
    npLevel: 0.8,
    /** 底部渐变光的三团颜色（由当前卡背景色算出来） */
    glowColors: ['rgba(188,166,255,0.55)', 'rgba(140,226,192,0.5)', 'rgba(150,192,255,0.55)'],
    npBreath: true,
    /** ⭐ 原声是否**暂停**（保留位置，再点从暂停处继续） */
    paused: false,
    /** 当前停在一屏广告上（底部 dock / 自动播原声都要让开） */
    onAd: false,
    /** ⭐ 原声播放时的逐词高亮：当前读到第几个词（-1 = 没有） */
    activeWordId: '',
    activeWord: -1,
    /**
     * ⭐ 点「已参与」那颗胶囊弹出的战绩面板（设计图右侧）。
     *    ⚠️ 数据来自这一句**最好那把**的提交结果（words / dimensions / durationMs），
     *       所以打开时要拉一次；拉不到就只显示分数和名次，不编造分项。
     */
    joinedPanel: {
      visible: false,
      loading: false,
      /** 分数拆成整数 / 小数两段（小数要小一号） */
      scoreInt: '',
      scoreDec: '',
      rankText: '',
      durationText: '',
      dims: [] as { label: string; pct: number }[],
      wordViews: [] as { i: number; text: string; cls: string }[],
    },
    /** ⭐ 当前分类（空 = 全部）；标题跟着它走 */
    category: '',
    navTitle: BRAND.name as string,
    /** 分类选择浮层 */
    catVisible: false,
    catLoading: false,
    cats: [] as { tag: string; count: number }[],
    /**
     * ⭐ 本会话里刚提交、还在等结果（只由"刚点 ✓"置上）。
     *    与"进页面补问上一次"分开：后者也是 checking，但**不该**弹整页 loading。
     */
    submitting: false,
  },

  /** 分页游标 + 已见 id（去重）+ 订阅句柄（不在 data 里，不需要渲染） */
  scratch: {
    offset: 0,
    seen: {} as Record<string, true>,
    unsub: null as null | (() => void),
    destroyed: false,
    /** 续页在飞（连划到尾部时别打两次） */
    loadingMore: false,
    /** 每句"我的录音"地址缓存（拿过一次就不再问） */
    mineSrc: {} as Record<string, string>,
    /** dock 上一次的签名（句子 + 状态 + 分数）：真的变了才播动画 */
    dockSig: '',
    /** 逐词高亮的计时器与代次（换句/停播时靠它打断） */
    karaokeTimer: null as ReturnType<typeof setInterval> | null,
    karaokeToken: 0,
    /** 每句的逐词时间戳 + 响度包络（拿过一次就记住；null = 这句没有） */
    timing: {} as Record<string, { starts: number[]; frameMs: number; levels: number[] } | null>,
    /** 每句收藏状态（异步拉过就记住） */
    fav: {} as Record<string, boolean>,
    /** 每句**最新 5 个**参与者的头像（底部头像堆叠用） */
    avatars: {} as Record<string, string[]>,
    /** 这一句我最好那把**有没有录音**（没有就别去取地址，接口会 404） */
    canPlayMine: {} as Record<string, boolean>,
    /** 这一批句子的原始卡片（同步 store 时要拿 text/theme 等不变字段） */
    cards: [] as ArticleCard[],
  },

  onLoad(options?: Record<string, string | undefined>) {
    this.scratch.unsub = me.subscribe(() => this.syncSlides())
    this.setData({ navTop: navPadTop() })
    /** ⭐ 首页支持 `?articleId=`（锁定到这一句）；没有参数就是正常的推荐流 */
    const lockedId = typeof options?.articleId === 'string' ? options.articleId : ''
    if (lockedId) {
      this.setData({ lockedId })
      void this.loadLocked(lockedId)
      return
    }
    void this.loadFirst()
  },

  /**
   * ⭐ **带 `?articleId=` 进入**：把这一句放到**第一屏**，后面照常接推荐流
   *    （用户 2026-11-29 定：进来要停在这一句，但上下滑动照样能刷别的 —— 跟抖音一样）。
   * ⚠️ 用详情接口（`fetchArticleContent`，会话缓存）而不是句库查询 ——
   *    按 id 取单句只有详情这一条路。
   * ⚠️ 拿不到（句子下架 / id 写错）⇒ 给"看今日推荐"的出口，别把人锁在一张错误卡上。
   * ⚠️ 推荐流拉失败**不影响**这一句：至少把指定的那句显示出来。
   */
  async loadLocked(articleId: string) {
    this.setData({ loadingFeed: true, feedError: '' })
    let locked: ArticleCard
    try {
      const d = await fetchArticleContent(articleId)
      locked = {
        articleId: d.id,
        text: d.text,
        translation: d.translation,
        difficulty: d.difficulty,
        tags: d.tags,
        audio: d.audio,
        theme: d.theme,
      }
    } catch (err) {
      this.setData({ loadingFeed: false, feedError: (err as Error).message || '这一句打不开' })
      return
    }

    const cards: ArticleCard[] = [locked]
    try {
      const today = await fetchToday()
      if (today?.item) cards.push(today.item)
    } catch {
      /* 推荐挂了不影响指定的那一句 */
    }
    try {
      const list = await fetchArticleLibrary({ limit: PAGE_SIZE })
      cards.push(...list.items)
      this.scratch.offset = list.items.length
      this.setData({ hasMore: this.scratch.offset < list.total })
    } catch {
      this.setData({ hasMore: false })
    }

    this.scratch.seen = {}
    this.scratch.cards = []
    this.appendCards(cards)
    this.setData({ active: 0, loadingFeed: false })
    void this.fill()
  },

  // ── 分类（导航标题下拉）──────────────────────────────────────
  /** 打开分类浮层（第一次打开才拉标签名录） */
  async onOpenCategory() {
    this.stopAllSound()
    this.setData({ catVisible: true })
    if (this.data.cats.length > 0 || this.data.catLoading) return
    this.setData({ catLoading: true })
    try {
      const r = await fetchTags()
      this.setData({ cats: r.items.map((t) => ({ tag: t.tag, count: t.count })) })
    } catch {
      /* 拉不到就先只给「全部」—— 不拦住浮层 */
    } finally {
      this.setData({ catLoading: false })
    }
  },

  onCloseCategory() {
    this.setData({ catVisible: false })
  },

  /**
   * ⭐ 选一个分类 ⇒ 标题变成分类名，整条 feed 只放这个标签的句子。
   * ⚠️ 分类切换会清掉 `?articleId=` 的锁定（那是"看某一句"，与"看某个分类"互斥）。
   */
  onPickCategory(e: WechatMiniprogram.TouchEvent) {
    const tag = String(e.currentTarget.dataset.tag ?? '')
    if (tag === this.data.category) {
      this.setData({ catVisible: false })
      return
    }
    /** 换分类要重载整条 feed ⇒ 先停声音 */
    this.stopAllSound()
    this.setData({
      category: tag,
      navTitle: tag || BRAND.name,
      catVisible: false,
      lockedId: '',
      feedError: '',
      active: 0,
    })
    this.resetFeed()
    void this.loadFirst()
  },

  /** 换分类时把已加载的句子清空（否则新旧混在一条 feed 里） */
  resetFeed() {
    this.scratch.seen = {}
    this.scratch.cards = []
    this.scratch.offset = 0
    this.scratch.dockSig = ''
    this.setData({ hasMore: true, slides: [] })
  },

  /** 锁定失败时的出口：退回正常的推荐流 */
  onUnlock() {
    this.stopAllSound()
    this.setData({ lockedId: '', feedError: '' })
    this.scratch.seen = {}
    this.scratch.cards = []
    this.syncSlides()
    void this.loadFirst()
  },

  /** 锁定模式下的重试 */
  onRetryFeed() {
    if (this.data.lockedId) void this.loadLocked(this.data.lockedId)
    else void this.loadFirst()
  },

  onUnload() {
    this.scratch.destroyed = true
    this.scratch.unsub?.()
    this.scratch.unsub = null
    stopAudio()
  },

  onShow() {
    /** 从加入页 / 档案页回来 ⇒ 先把 store 的结论画上，再补一次附近几屏 */
    this.syncSlides()
    void this.fill()
  },

  onHide() {
    stopAudio()
    this.setData({ playingId: '' })
  },

  // ── 取数 ────────────────────────────────────────────────────
  async loadFirst() {
    /** 锁定模式下不走推荐流 */
    if (this.data.lockedId) return
    this.setData({ loadingFeed: true, feedError: '' })
    const cards: ArticleCard[] = []
    /** ⚠️ 有分类时不塞「今日推荐」—— 那一句不保证属于这个分类 */
    if (!this.data.category) {
      try {
        const today = await fetchToday()
        if (today?.item) cards.push(today.item)
      } catch {
        /* 今日推荐挂了不影响 feed —— 下面还有句库 */
      }
    }
    try {
      const list = await fetchArticleLibrary({
        limit: PAGE_SIZE,
        ...(this.data.category ? { tags: this.data.category } : {}),
      })
      for (const c of list.items) cards.push(c)
      this.scratch.offset = list.items.length
      this.setData({ hasMore: this.scratch.offset < list.total })
    } catch (err) {
      if (cards.length === 0) {
        this.setData({ loadingFeed: false, feedError: (err as Error).message || '没连上服务器' })
        return
      }
    }
    this.appendCards(cards)
    this.setData({ loadingFeed: false })
    void this.fill()
  },

  async loadMore() {
    if (!this.data.hasMore || this.data.loadingFeed || this.scratch.loadingMore) return
    this.scratch.loadingMore = true
    try {
      const list = await fetchArticleLibrary({
        limit: PAGE_SIZE,
        offset: this.scratch.offset,
        ...(this.data.category ? { tags: this.data.category } : {}),
      })
      this.scratch.offset += list.items.length
      this.setData({ hasMore: this.scratch.offset < list.total })
      this.appendCards(list.items)
      void this.fill()
    } catch {
      /* 续页失败不打扰：滑到下一屏还能再试一次（onSwiperChange 会再触发） */
    } finally {
      this.scratch.loadingMore = false
    }
  },

  /** 追加卡片（去重）并重算视图 */
  appendCards(cards: ArticleCard[]) {
    if (this.scratch.destroyed) return
    for (const c of cards) {
      if (!c?.articleId || this.scratch.seen[c.articleId]) continue
      this.scratch.seen[c.articleId] = true
      this.scratch.cards.push(c)
    }
    this.syncSlides()
  },

  /** 把 store 的参与记录 / 统计灌进每一屏 */
  syncSlides() {
    if (this.scratch.destroyed) return
    const storySlides: Slide[] = this.scratch.cards.map((card: ArticleCard) => {
      const theme = themeOf(card)
      const mine = me.participationOf(card.articleId)
      const stats = me.getArticleStats(card.articleId)
      const record = mine.record
      const best = record ? Number(record.bestScore) : -1
      const fontRpx = card.text.length <= 60 ? 76 : card.text.length <= 96 ? 66 : 56
      /**
       * ⭐ 「N 人读过」**拉到过就画，0 也画**（用户 2026-11-28 定：没人读就显示 0 人读过）。
       * ⚠️ 但「还没拉到」与「确实是 0」必须分开：没有记录、也没有统计时写空串，
       *    不能拿默认值 0 冒充结论（那正是本仓库反复踩的那条）。
       */
      const countKnown = !!record || stats !== null
      const count = record?.participantCount ?? stats?.participantCount ?? 0
      return {
        kind: 'story' as const,
        key: card.articleId,
        articleId: card.articleId,
        text: card.text,
        words: plainWordsOf(card.text),
        parts: plainWordsOf(card.text).map(splitWord),
        insetRpx: Math.round(fontRpx * 0.15),
        fav: this.scratch.fav[card.articleId] === true,
        translation: card.translation,
        bg: theme.background,
        fg: theme.foreground,
        audio: card.audio ? { full: card.audio.full, kind: card.audio.kind } : null,
        durationMs: card.audio?.durationMs ?? 0,
        participantsText: countKnown ? count + ' 人读过' : '',
        fontRpx,
        joined: !!record,
        score: best,
        scoreText: best >= 0 ? formatScore(best) : '',
        rank: record?.rank ?? 0,
        rankText: record && count > 0 ? '位列 ' + record.rank + '/' + count : '',
      }
    })
    /**
     * ⭐ 每 `AD_EVERY` 句插一屏广告（用户 2026-11-29 定：滑几个出一屏，可以略过）。
     * ⚠️ 广告位 id 没配就不插 —— 不画空白屏。
     * ⚠️ 只在"句子之间"插，不插在最后一句之后。
     */
    let slides: Slide[] = storySlides
    if (this.data.adFeedUnitId) {
      slides = []
      storySlides.forEach((s, i) => {
        slides.push(s)
        if ((i + 1) % AD_EVERY === 0 && i + 1 < storySlides.length) slides.push(adSlide(i))
      })
    }

    const active = Math.min(this.data.active, Math.max(0, slides.length - 1))
    const cur = slides[active]
    this.setData({
      slides,
      active,
      activeBg: cur ? cur.bg : '#ffffff',
      activeFg: cur ? cur.fg : '#131311',
      activeId: cur ? cur.articleId : '',
      activeText: cur ? cur.text : '',
      activeTrans: cur ? cur.translation : '',
      activeParticipants: cur ? cur.participantsText : '',
      activeStdMs: cur ? cur.durationMs : 0,
      activeBest: cur && cur.score >= 0 ? cur.score : -1,
      flowArticleId: cur ? cur.articleId : '',
      flowText: cur ? cur.text : '',
      flowStdMs: cur ? cur.durationMs : 0,
      flowBest: cur ? cur.score : -1,
    })
    this.applyDock(cur)
  },

  /**
   * ⭐ 底部 dock 的展示状态（固定位置，不跟着 swiper 滑走）。
   * ⚠️ 只有"真的换了一套"（句子 / 参与状态 / 分数）才播入场动画 ——
   *    store 的普通广播（人数刷新）不该让按钮抖一下。
   */
  applyDock(cur: Slide | null | undefined) {
    const isAd = cur?.kind === 'ad'
    const sig = isAd || !cur ? 'ad|' + this.data.active : cur.articleId + '|' + cur.joined + '|' + cur.scoreText
    const changed = sig !== this.scratch.dockSig
    this.scratch.dockSig = sig
    this.setData({
      onAd: isAd,
      dockJoined: cur && cur.kind === 'story' ? cur.joined : false,
      dockPeopleText: cur && cur.kind === 'story' ? cur.participantsText : '',
      dockAvatars: cur && cur.kind === 'story' ? (this.scratch.avatars[cur.articleId] ?? []) : [],
      glowColors: cur && cur.kind === 'story' ? glowPaletteOf(cur.bg) : this.data.glowColors,
      dockScoreText: cur ? cur.scoreText : '',
      dockRankText: cur ? cur.rankText : '',
      dockFg: cur ? cur.fg : '#131311',
      dockBg: cur ? cur.bg : '#ffffff',
    })
    if (changed) this.playDockAnim()
    /**
     * ⭐ 当前句的收藏状态 / 参与者头像（缓存里有就不发请求）。
     * ⚠️ 必须在这里触发：初始进页、换屏、store 广播都会经过 applyDock，
     *    而头像/收藏是**异步补**的 —— 单独写一处调用就会漏掉某条路径。
     */
    if (cur && cur.kind === 'story') void this.warmActive()
  },

  /** 重新触发一次入场动画（先摘类、下一帧再挂上） */
  playDockAnim() {
    this.setData({ dockAnim: false })
    setTimeout(() => {
      if (!this.scratch.destroyed) this.setData({ dockAnim: true })
    }, 20)
  },

  /**
   * 补拉参与状态与统计（store 广播会触发 syncSlides）。
   * ⚠️ 只拉**当前屏附近** 5 句：一屏一句的 feed 可以很长，一次把 20+ 句的参与状态全打出去
   *    就是一次并发风暴（`ensureParticipation` 自己限 4，但那只是单个批次的限）。
   */
  async fill() {
    const start = Math.max(0, this.data.active - 1)
    const ids = this.scratch.cards.slice(start, start + 5).map((c: ArticleCard) => c.articleId)
    if (ids.length === 0) return
    await Promise.all([ensureParticipation(ids), ensureStats(ids)])
  },

  // ── 滑屏 ────────────────────────────────────────────────────
  onSwiperChange(e: WechatMiniprogram.CustomEvent<{ current: number }>) {
    const active = e.detail.current
    this.setData({ active })
    /** ⚠️ 换屏必须停掉上一屏的标准音：不停就是"划过去了还在念上一句" */
    stopAudio()
    this.stopKaraoke()
    this.setData({ playingId: '', paused: false })
    const cur = this.data.slides[active]
    /** ⭐ 滑到广告屏：停原声、不自动播、不拉数据、不绑句子流程 */
    if (cur?.kind === 'ad') {
      this.setData({ onAd: true, flowArticleId: '', dockJoined: false, submitting: false })
      return
    }
    if (cur) {
      this.setData({ onAd: false })
      this.setData({
        activeBg: cur.bg,
        activeFg: cur.fg,
        activeId: cur.articleId,
        activeText: cur.text,
        activeTrans: cur.translation,
        activeParticipants: cur.participantsText,
        activeStdMs: cur.durationMs,
        activeBest: cur.score >= 0 ? cur.score : -1,
        flowArticleId: cur.articleId,
        flowText: cur.text,
        flowStdMs: cur.durationMs,
        flowBest: cur.score,
      })
      this.applyDock(cur)
    }
    /**
     * ⚠️⚠️ **不要在这里清覆盖态** —— 清掉会把"这一句有未提交的录音"的提示一起抹掉
     *    （用户 2026-11-28 报的：录完没提交，滑走再回来，已录态消失了）。
     *    覆盖态由 participate-flow 在新的一句 restore 之后回传：
     *    · 新的一句有缓存录音 ⇒ state=recoded ⇒ 覆盖态出来
     *    · 没有 ⇒ state=try/retry ⇒ 覆盖态自然为空
     *    ⇒ 这里的顺序问题很隐蔽：setData 会把新 articleId 传给子组件，
     *      子组件的 observer **可能同步**回传 state，随后那句 resetOverlay 又把它清掉。
     */
    /** 快到底了就续页 */
    if (active >= this.data.slides.length - 3) void this.loadMore()
    if (cur?.articleId) void this.fill()
    /** 换到别的句子了：上一句的"刚提交"不该再控制本屏 */
    this.setData({ submitting: false })
    /**
     * ⭐ **滑到新的一屏 ⇒ 自动播这一句的标准音**（用户 2026-11-28 定）。
     * ⚠️ 放在最后：前面刚 `stopAudio()` 过，这里开始的是**新一句**，不会和上一句叠在一起。
     * ⚠️ 没有标准音的句子（audio 为 null）自动跳过 —— playSlide 里自己会 return。
     */
    void this.playSlide(active)
  },

  // ── 标准音 ──────────────────────────────────────────────────
  /**
   * ⭐ **点这一屏的空白处 = 播 / 停原声**（用户 2026-11-29 定）。
   * ⚠️ 点词（catchtap）、点播放钮（catchtap）都不会冒泡到这里。
   * ⚠️ 正在播的那一句再点一次 ⇒ 停（`stopAudio` 复位；播放器没有 pause 语义）。
   */
  async onSlideTap(e: WechatMiniprogram.TouchEvent) {
    await this.togglePlay(Number(e.currentTarget.dataset.i))
  },

  /**
   * ⭐ 暂停时把高亮**冻结在当前词**上：用音频真实位置算一次词下标，再停计时器（保留高亮）。
   * ⚠️ 只是"停表"——不能清 `activeWord`，否则用户看不出自己停在哪儿。
   */
  freezeKaraokeAt(slide: Slide) {
    const env = this.scratch.timing[slide.articleId]
    if (env && env.starts.length === slide.words.length) {
      const t = playbackTime() * 1000
      let idx = -1
      for (let i = 0; i < env.starts.length; i++) {
        if (t >= (env.starts[i] ?? 0)) idx = i
      }
      this.setData({ activeWordId: slide.articleId, activeWord: idx })
    }
    this.stopKaraoke(true)
  },

  /**
   * ⭐ 播 / 暂停 / 继续（点句子空白处、点动作排那颗喇叭都走这里）。
   *
   * ⚠️ **暂停不是停止**：`pauseAudio()` 保留播放位置，再点一次 `resumeAudio()` 从原处继续。
   *    停止只发生在换屏 / 弹浮层 / 跳页（那些地方会复位）。
   * ⚠️ 恢复时重新起逐词高亮：计时器按 `playbackTime()`（音频真实位置）走，
   *    所以从暂停处接上仍然对齐。
   */
  async togglePlay(index: number) {
    const slide = this.data.slides[index]
    if (!slide || slide.kind !== 'story') return
    if (this.data.playingId === slide.articleId) {
      if (this.data.paused) {
        resumeAudio()
        this.setData({ paused: false })
        this.startKaraoke(slide, this.scratch.timing[slide.articleId] ?? null)
        return
      }
      pauseAudio()
      this.freezeKaraokeAt(slide)
      this.setData({ paused: true })
      return
    }
    await this.playSlide(index)
  },

  async playSlide(index: number) {
    const slide = this.data.slides[index]
    const full = slide?.audio?.full
    if (!slide || !full) return
    const id = slide.articleId
    if (this.data.playingId === id) {
      stopAudio()
      this.stopKaraoke()
      this.setData({ playingId: '' })
      return
    }
    if (this.data.loadingId === id) {
      this.setData({ loadingId: '' })
      return
    }
    this.setData({ loadingId: id, playingId: '' })
    try {
      /** ⭐ 取音与逐词时间戳并行；时间戳拿不到也不影响播放（高亮退回估算） */
      const [src, env] = await Promise.all([
        ensureLocalAudio(full, slide.audio!.kind),
        this.ensureTiming(id),
      ])
      if (!src) throw new Error('拿不到标准音')
      if (this.data.loadingId !== id) return
      /** ⭐ 有响度包络 ⇒ 底部光跟着声音走；没有 ⇒ 退回呼吸动画 */
      this.setData({
        loadingId: '',
        playingId: id,
        playingMine: '',
        paused: false,
        npBreath: !(env && env.levels.length > 0),
      })
      this.startKaraoke(slide, env)
      /**
       * ⚠️⚠️ `playAudioUrl` 的 Promise 在 **canplay（开始出声）** 就 resolve 了，
       *    不是"播完" —— 所以这里**不能**在 await 之后收高亮（那等于刚亮就灭）。
       *    收尾只走两处：① 下面的 onEnded 回调；② catch。
       */
      await playAudioUrl(src, '标准音', () => {
        this.stopKaraoke()
        if (this.data.playingId === id) this.setData({ playingId: '', paused: false })
      })
    } catch (err) {
      this.stopKaraoke()
      if (this.data.loadingId === id) this.setData({ loadingId: '' })
      wx.showToast({ title: (err as Error).message || '播放失败', icon: 'none' })
    }
  },

  /**
   * ⭐⭐ **逐词高亮（跟读效果）** —— 原声播放期间把"现在读到哪个词"标出来。
   *
   * ⚠️ 标准音**没有逐词时间戳**（生成时只存了 mp3 与总时长），所以这里按
   *    "词长 + 标点停顿"把总时长**均摊**成每词一段，再用 60ms 的定时器跟着走。
   *    它不是精确对齐（会有半拍误差），但读起来是"视线跟着声音走"的感觉。
   * ⚠️ 要精确到词，得在生成标准音时把 Fish 的对齐数据一起存下来 —— 那是另一件事。
   */
  /**
   * 取这一句的逐词时间戳（ms，与 words 对齐）。
   * ⚠️ 失败缓存成 null：同一句不会再问第二次，高亮退回估算。
   */
  async ensureTiming(
    articleId: string,
  ): Promise<{ starts: number[]; frameMs: number; levels: number[] } | null> {
    const hit = this.scratch.timing[articleId]
    if (hit !== undefined) return hit
    try {
      const r = await fetchArticleTiming(articleId)
      const env = {
        starts: r.items.map((it) => it.startMs),
        frameMs: Number(r.frameMs) || 0,
        levels: Array.isArray(r.levels) ? r.levels : [],
      }
      this.scratch.timing[articleId] = env
      return env
    } catch {
      this.scratch.timing[articleId] = null
      return null
    }
  },

  startKaraoke(
    slide: Slide,
    env?: { starts: number[]; frameMs: number; levels: number[] } | null,
  ) {
    this.stopKaraoke()
    const words = slide.words
    const duration = Number(slide.durationMs) || 0
    if (words.length === 0 || duration <= 0) return

    /**
     * ⭐ 有逐词时间戳就用**真实时间点**（生成标准音时 FishAudio 的对齐数据）；
     *    没有才退回"按词长均摊"。两者长度必须一致，否则宁可估算。
     */
    if (env && env.starts.length === words.length) {
      const token = ++this.scratch.karaokeToken
      this.setData({ activeWordId: slide.articleId, activeWord: -1 })
      this.scratch.karaokeTimer = setInterval(() => {
        if (this.scratch.karaokeToken !== token) return
        /** ⭐ 用**音频真实进度**（不是墙钟）—— 暂停再继续时高亮才对得上 */
        const t = playbackTime() * 1000
        let idx = -1
        for (let i = 0; i < env.starts.length; i++) {
          if (t >= (env.starts[i] ?? 0)) idx = i
        }
        const patch: Record<string, unknown> = {}
        if (idx !== this.data.activeWord) patch.activeWord = idx
        /**
         * ⭐ 响度包络：按**真实播放进度**查格（不是按我们自己的计时器，
         *    避免取音/启动延迟让光和声音错位）。只在变化明显时才 setData。
         */
        if (env.levels.length > 0 && env.frameMs > 0) {
          const li = Math.floor((playbackTime() * 1000) / env.frameMs)
          const lv = Math.max(0, Math.min(1, Number(env.levels[li] ?? 0)))
          const next = Math.round((0.22 + lv * 0.78) * 100) / 100
          if (Math.abs(next - this.data.npLevel) >= 0.03) patch.npLevel = next
        }
        if (Object.keys(patch).length > 0) this.setData(patch)
        if (t > duration + 200) this.stopKaraoke()
      }, 40)
      return
    }

    /** 每个词的权重：字母数 + 词尾标点的停顿 */
    const weights = words.map((w) => {
      const letters = w.replace(/[^A-Za-z']/g, '').length
      const pause = /[,.!?;:]$/.test(w) ? 3 : 0
      return Math.max(1, letters) + pause
    })
    const total = weights.reduce((a, b) => a + b, 0)
    const starts: number[] = []
    let acc = 0
    for (const w of weights) {
      starts.push((acc / total) * duration)
      acc += w
    }

    const token = ++this.scratch.karaokeToken
    const t0 = Date.now()
    this.setData({ activeWordId: slide.articleId, activeWord: -1 })
    this.scratch.karaokeTimer = setInterval(() => {
      if (this.scratch.karaokeToken !== token) return
      const t = Date.now() - t0
      let idx = -1
      for (let i = 0; i < starts.length; i++) {
        if (t >= (starts[i] ?? 0)) idx = i
      }
      if (idx !== this.data.activeWord) this.setData({ activeWord: idx })
      if (t > duration + 200) this.stopKaraoke()
    }, 60)
  },

  /**
   * ⭐⭐ **只要页面上要出现浮层 / 跳新页面，先把声音停干净**（用户 2026-11-30 定的原则）。
   *    覆盖三路：标准音（含还在取音的那一路）、我自己的录音回放、逐词高亮计时器。
   * ⚠️ 清 `loadingId` 是为了掐掉"取音回来才开始播"的那一路 —— 只 `stopAudio()`
   *    挡不住它（它还没开始播）。
   */
  stopAllSound() {
    this.setData({ loadingId: '', playingId: '', playingMine: '', paused: false })
    stopAudio()
    this.stopKaraoke()
  },

  stopKaraoke(keepWord = false) {
    this.scratch.karaokeToken++
    if (this.scratch.karaokeTimer !== null) {
      clearInterval(this.scratch.karaokeTimer)
      this.scratch.karaokeTimer = null
    }
    /** ⭐ `keepWord = true`：暂停时**保留**当前词的高亮（那是"停在哪"的唯一视觉线索） */
    if (!keepWord && (this.data.activeWord !== -1 || this.data.activeWordId !== '')) {
      this.setData({ activeWord: -1, activeWordId: '' })
    }
  },

  // ── 参与（六态）─────────────────────────────────────────────
  /** 这一屏当前那句 */
  activeSlide(): Slide | null {
    const s = this.data.slides[this.data.active]
    return s && s.kind === 'story' ? s : null
  },

  /** 胶囊 / 圆钮 ⇒ 开录音（先确认身份，未加入就去加入页） */
  async onRecord() {
    const slide = this.activeSlide()
    if (!slide || this.data.starting) return
    /**
     * ⚠️⚠️ **按下录音的那一刻就先掐掉原声**（用户 2026-11-29 定）。
     *    不能等 participate-flow 去开录音面板 —— 中间还隔着一次 `ensureAuthed()`，
     *    原声会一直响；更糟的是"正在取音"那一路：取完回来会在录音开始后才出声。
     *    ⇒ 先把两路状态清掉（`loadingId` 清了，`playSlide` 的续跑会自己放弃）+ 停播。
     *    录音面板里的「嘟」在它自己的 begin() 里、紧随这次停止之后响。
     */
    this.setData({ loadingId: '', playingId: '' })
    stopAudio()
    this.setData({ starting: true })
    try {
      const auth = await ensureAuthed()
      if (auth !== 'joined') {
        if (auth === 'unknown') wx.showToast({ title: AUTH_RETRY_HINT, icon: 'none' })
        else if (auth === 'not-joined') goPublic(ROUTES.join.url)
        return
      }
      this.flow()?.open()
    } finally {
      if (!this.scratch.destroyed) this.setData({ starting: false })
    }
  },

  /**
   * ⭐ 点句子里的某个词 ⇒ 底部弹层给释义。
   * 释义来自这一句自带的词表（`ArticleWordItem.meaning`，内容生成时从 ECDICT 挑的"这句里的意思"），
   * 不是外部词典 API —— 句子屏点词不该依赖外网，而且"这句里什么意思"才是用户要的。
   * ⚠️ 词表是**详情**里的（列表不带词表）⇒ 第一次点才拉，之后走会话缓存。
   */
  async onWordTap(e: WechatMiniprogram.TouchEvent) {
    const wi = Number(e.currentTarget.dataset.wi)
    const slide = this.activeSlide()
    const raw = slide?.words[wi] ?? ''
    if (!slide || !raw) return
    const clean = raw.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || raw
    /** 浮层要出来了 ⇒ 先停声音 */
    this.stopAllSound()
    this.setData({ wordSheet: { visible: true, text: clean, ipa: '', meaning: '查询中…', tip: '' } })
    try {
      const detail = await fetchArticleContent(slide.articleId)
      const w = detail.words?.[wi]
      if (w) {
        this.setData({
          wordSheet: {
            visible: true,
            text: clean,
            ipa: w.ipa || '',
            meaning: w.meaning || '这个词在这句里没有释义',
            tip: w.tip || '',
          },
        })
      } else {
        this.setData({ wordSheet: { visible: true, text: clean, ipa: '', meaning: '词库里没有这个词', tip: '' } })
      }
    } catch {
      this.setData({ wordSheet: { visible: true, text: clean, ipa: '', meaning: '没连上服务器，再点一次', tip: '' } })
    }
  },

  onWordClose() {
    this.setData({ 'wordSheet.visible': false })
  },

  /** 弹层里那颗喇叭：孤立读音（微信同声传译插件，不是整句标准音） */
  onWordSpeak() {
    const w = this.data.wordSheet.text
    if (!w) return
    void speak(w).catch((err: Error) => {
      wx.showToast({ title: err?.message || '这个词的发音取不到', icon: 'none', duration: 2500 })
    })
  },

  // ── 句子屏的四个动作（播放原声 / 收藏 / 详情 / 分享）────────────
  /** ⭐ 播 / 停原声（与点句子空白处同一条路） */
  onActionPlay() {
    void this.togglePlay(this.data.active)
  },

  /**
   * ⭐ 收藏：先改界面再发请求（失败翻回来）—— 与竞技场页同一套口径。
   * ⚠️ 收藏与参与是两件事（没读过也能收藏），所以状态独立拉、独立存。
   */
  async onActionFav(e: WechatMiniprogram.TouchEvent) {
    const index = Number(e.currentTarget.dataset.i)
    const slide = this.data.slides[index]
    if (!slide || slide.kind !== 'story') return
    const id = slide.articleId
    const want = !(this.scratch.fav[id] === true)
    this.scratch.fav[id] = want
    this.setData({ ['slides[' + index + '].fav']: want })
    try {
      await setFavorite(id, want)
    } catch (err) {
      this.scratch.fav[id] = !want
      this.setData({ ['slides[' + index + '].fav']: !want })
      wx.showToast({ title: (err as Error).message || '收藏没成功', icon: 'none' })
    }
  },

  /** ⭐ 详情 ⇒ 竞技场页（一句的全部：榜单 / 我的战绩 / 收藏） */
  onActionDetail(e: WechatMiniprogram.TouchEvent) {
    const index = Number(e.currentTarget.dataset.i)
    const slide = this.data.slides[index]
    if (!slide) return
    /** 跳新页面 ⇒ 先停声音 */
    this.stopAllSound()
    goPublic(ROUTES.arena.url + '?articleId=' + slide.articleId)
  },

  /** 把「收藏 / 头像」这两个异步数据补到当前句（缓存里有就不再问） */
  warmActive() {
    const slide = this.activeSlide()
    if (!slide) return
    const id = slide.articleId

    if (this.scratch.fav[id] === undefined) {
      void fetchFavorited(id)
        .then((on) => {
          this.scratch.fav[id] = on
          const idx = this.data.slides.findIndex((s) => s.articleId === id)
          if (idx >= 0) this.setData({ ['slides[' + idx + '].fav']: on })
        })
        .catch(() => {})
    }

    if (this.scratch.avatars[id] === undefined) {
      void fetchArticleParticipations(id, { sort: 'time', limit: 5 })
        .then((r) => attachAvatarSrc(r.items))
        .then((rows) => {
          /**
           * ⚠️ 服务端给的是**云存储 fileID**，必须换址之后才能塞进 <image src>；
           *    没头像 / 换址失败的人退回本地占位图 —— 头像堆叠不能因为一个人没头像就整排消失。
           */
          const list = rows
            .map((it) => it.avatarSrc || '/assets/avatar-placeholder.png')
            .slice(0, 5)
          this.scratch.avatars[id] = list
          if (this.data.activeId === id) this.setData({ dockAvatars: list })
        })
        .catch(() => {})
    }
  },

  // ── 已参与胶囊 → 战绩面板 ─────────────────────────────────
  /**
   * ⭐ 打开战绩面板：分数/名次来自参与记录，**分项与逐词**来自这一句最好那把提交结果。
   * ⚠️ 分项是讯飞原始的四维（标准度/准确度/流利度/完整度），不是我们加权后的五项。
   */
  async onOpenJoined() {
    const slide = this.activeSlide()
    if (!slide) return
    /** 浮层要出来了 ⇒ 先停声音 */
    this.stopAllSound()
    const record = me.participationOf(slide.articleId).record
    const rankText =
      record && record.participantCount > 0
        ? '位列 ' + record.rank + '/' + record.participantCount
        : ''
    this.setData({
      joinedPanel: {
        visible: true,
        loading: true,
        ...scoreParts(record ? formatScore(Number(record.bestScore)) : ''),
        rankText,
        durationText: '',
        dims: [],
        wordViews: [],
      },
    })

    try {
      const list = await fetchParticipationSubmissions(slide.articleId)
      const best = list.items
        .filter((it) => it.status === 'scored' && it.score !== null)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0]
      if (!best) {
        this.setData({ 'joinedPanel.loading': false })
        return
      }
      const st = await fetchSubmissionStatus(best.submissionId)
      const r = st.result
      if (!r) {
        this.setData({ 'joinedPanel.loading': false })
        return
      }
      const d = r.dimensions
      const dims = d
        ? [
            { label: '标准度', pct: clampPct(d.standard) },
            { label: '准确度', pct: clampPct(d.accuracy) },
            { label: '流利度', pct: clampPct(d.fluency) },
            { label: '完整度', pct: clampPct(d.integrity) },
          ]
        : []
      const wordViews = renderWordColors(slide.text, r.words ?? []).map((w, i) => ({
        i,
        text: w.text,
        cls: w.cls,
      }))
      this.setData({
        joinedPanel: {
          visible: true,
          loading: false,
          ...scoreParts(formatScore(r.score)),
          rankText: r.rank > 0 ? '位列 ' + r.rank + '/' + r.participantCount : rankText,
          durationText: mmss(r.durationMs ?? 0),
          dims,
          wordViews,
        },
      })
      /**
       * ⭐ 面板一打开就自动播这一把我自己的录音（用户 2026-11-30 定）。
       * ⚠️ 只有这一把**还有录音**时才发请求 —— 否则 `/api/challenge/:sid/audio` 会 404。
       */
      this.scratch.canPlayMine[slide.articleId] = best.hasAudio
      if (best.hasAudio) void this.playMyRecording(slide.articleId, best.submissionId)
    } catch {
      this.setData({ 'joinedPanel.loading': false })
    }
  },

  onCloseJoined() {
    this.setData({ 'joinedPanel.visible': false })
  },

  /**
   * 播某一把已经提交的录音（面板打开时自动调一次；`onJoinedPlay` 里也复用它）。
   * ⚠️ 与标准音共用全局播放器 ⇒ 先 `stopAudio()`；`playingMine` 驱动图标与背景呼吸光。
   */
  async playMyRecording(articleId: string, submissionId: string) {
    this.stopAllSound()
    try {
      const r = await fetchSubmissionAudio(submissionId)
      const src = r.audio?.src
      if (!src) return
      this.scratch.mineSrc[articleId] = src
      this.setData({ playingMine: articleId })
      await playAudioUrl(src, '我的录音', () => {
        if (this.data.playingMine === articleId) this.setData({ playingMine: '' })
      })
    } catch {
      /* 播不出来就算了，面板本身照常看 */
    }
  },

  /**
   * ⭐ 面板头部那格：播**这一句上我读得最好的那一把**录音（不是刚录的临时文件）。
   * ⚠️ 与标准音共用全局播放器 ⇒ 播之前先 `stopAudio()`；图标状态走 `playingMine`，
   *    这样背景的呼吸光也能跟上。
   */
  async onJoinedPlay() {
    const slide = this.activeSlide()
    if (!slide) return
    const id = slide.articleId
    if (this.scratch.canPlayMine[id] === false) {
      wx.showToast({ title: '这一把没有录音', icon: 'none' })
      return
    }
    if (this.data.playingMine === id) {
      stopAudio()
      this.setData({ playingMine: '' })
      return
    }
    if (this.data.loadingMine === id) return
    this.setData({ loadingMine: id, playingMine: '', playingId: '' })
    try {
      let src = this.scratch.mineSrc[id]
      if (!src) {
        const list = await fetchParticipationSubmissions(id)
        const scored = list.items.filter((it) => it.status === 'scored' && it.score !== null)
        if (scored.length === 0) throw new Error('这句还没有出过分的录音')
        scored.sort((a, b) => (b.score as number) - (a.score as number) || b.seq - a.seq)
        const best = scored[0]
        if (!best) throw new Error('这句还没有出过分的录音')
        const r = await fetchSubmissionAudio(best.submissionId)
        const got = r.audio?.src
        if (!got) throw new Error('这句的录音已经不在了')
        src = got
        this.scratch.mineSrc[id] = src
      }
      if (this.data.loadingMine !== id) return
      this.setData({ loadingMine: '', playingMine: id })
      await playAudioUrl(src, '我的录音', () => {
        if (this.data.playingMine === id) this.setData({ playingMine: '' })
      })
    } catch (err) {
      if (this.data.loadingMine === id) this.setData({ loadingMine: '' })
      wx.showToast({ title: (err as Error).message || '录音播不出来', icon: 'none' })
    }
  },

  /** 「重新朗读，再次挑战」⇒ 收面板、开录音弹窗（同一个参与流程） */
  onRerecord() {
    this.setData({ 'joinedPanel.visible': false })
    this.stopAllSound()
    this.flow()?.open()
  },

  /** 点横条右侧的名次 ⇒ 看这一句的榜（榜单浮层还没做，先落到竞技场页） */
  onOpenBoard(e: WechatMiniprogram.TouchEvent) {
    const index = Number(e.currentTarget.dataset.i)
    const slide = this.data.slides[index]
    if (!slide) return
    /** 跳新页面 ⇒ 先停声音 */
    this.stopAllSound()
    goPublic(ROUTES.arena.url + '?articleId=' + slide.articleId)
  },

  /** 流程回传状态 ⇒ 决定整页覆盖态 */
  onFlowState(
    e: WechatMiniprogram.CustomEvent<{
      articleId: string
      state: RecordState
      score: number
      durationMs: number
      fresh?: boolean
    }>,
  ) {
    const { articleId, state, score, durationMs, fresh } = e.detail
    if (!articleId || articleId !== this.data.flowArticleId) return
    this.setData({ flowState: state, flowScore: score, flowDuration: durationMs || 0 })
    /**
     * ⭐ 出分（`scored`、结果浮层还开着）时，底部**仍然保留「已录」那一排**
     *    （× / 试听 / ✓，设计稿 3.pages/index/recorded）—— 用户 2026-11-29 定。
     *    ⚠️ 它被结果浮层的遮罩盖住、点不到；确认之后流程回传 retry/joined，才切到 dock。
     */
    /**
     * ⚠️⚠️ 整页「口语测评中」只给**刚提交的那一把**（fresh）看。
     *    进页面时补问上一次没结清的那一把也是 checking，但它不该一打开就盖住整屏
     *    （用户 2026-11-29 报的："每次打开页面都在显示正在口语评测"）。
     */
    if (state === 'checking' && fresh) this.setData({ submitting: true })
    if (state !== 'checking') this.setData({ submitting: false })
    const overlay: '' | 'recorded' | 'submitting' =
      state === 'recoded' || state === 'scored'
        ? 'recorded'
        : state === 'checking' && this.data.submitting
          ? 'submitting'
          : ''
    this.setData({
      overlay,
      overlayDur: mmss(durationMs || 0),
      overlayScore: score > 0 ? score : -1,
    })
  },

  /** 确认之后 ⇒ 重拉这一句的参与记录（横条上的分数/名次要跟着变） */
  onFlowSettled() {
    const slide = this.activeSlide()
    if (!slide) return
    delete this.scratch.mineSrc[slide.articleId]
    void refreshParticipation(slide.articleId)
  },

  // ── 已录覆盖态上的三个动作 ──────────────────────────────────
  onOverlayDiscard() {
    this.flow()?.onRedo()
  },
  /**
   * ⭐ 已录态中间那颗「波形 + 时长」= 播**我自己刚录的**那一段。
   * ⚠️⚠️ 先把原声彻底停干净（页面自己的那一路）再播：
   *    · 可能正在播 ⇒ `stopAudio()` 停掉；
   *    · 可能还在**取音**（还没出声）⇒ 必须清掉 `loadingId`，否则取音回来会在我这段之后
   *      才开始播原声，把用户的录音盖掉（"点了播放，先听到自己，然后被原声打断"）。
   */
  onOverlayPlay() {
    this.setData({ loadingId: '', playingId: '' })
    stopAudio()
    void this.flow()?.playRecording()
  },
  onOverlaySubmit() {
    this.flow()?.onConfirm()
  },

  /** 子组件实例（participate-flow 的公开方法） */
  flow(): FlowHandle | null {
    const cmp = this.selectComponent('#flow')
    return (cmp as unknown as FlowHandle) ?? null
  },

  /**
   * ⭐ 分享：**分享当前这一句**（带 `articleId`），点开的人直接停在这一句上；
   *    没有句子（空态）才退回品牌分享。
   * ⚠️ 路径参数与「锁定首句」是同一个入口，见 onLoad。
   */
  onShareAppMessage() {
    /** 分享面板是系统浮层 ⇒ 先停声音 */
    this.stopAllSound()
    const slide = this.activeSlide()
    if (slide) {
      return { title: slide.text, path: '/pages/index/index?articleId=' + slide.articleId }
    }
    return { title: BRAND.name + ' · 每天读一句，AI 给你打分', path: '/pages/index/index' }
  },
})
