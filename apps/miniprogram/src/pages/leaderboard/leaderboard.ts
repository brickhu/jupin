import type { ArticleParticipationRow, ArticleWordItem, ParticipationRecord } from '@jushuo/shared'

import {
  fetchArticleParticipations,
  fetchMyParticipationLikes,
  fetchParticipationAudio,
  fetchParticipationDetail,
  setParticipationLike,
} from '../../lib/api/client'
import { AUTH_RETRY_HINT, ensureAuthed } from '../../lib/auth'
import { attachAvatarSrc } from '../../lib/avatar'
import { fetchArticleContent } from '../../lib/content'
import { navPadTop, notifyNavScroll } from '../../lib/nav'
import { loadParticipation } from '../../lib/participation'
import { playAudioUrl, stopVoiceAndWordAudio } from '../../lib/playback'
import { stopUserVoiceChannel } from '../../lib/audio/user-voice-channel'
import { refinedWordSegmentOf } from '../../lib/audio/word-segment'
import { ROUTES, backToHome, go } from '../../lib/route'
import * as me from '../../lib/store'
import { wordScoreDetailsOf, type WordScoreDetail } from '../../lib/word-score-detail'
import { recordingAccessOf, showRecordingBlockedToast } from '../../lib/recording-access'
import { ensureCanListen } from '../../lib/listen-auth'

import {
  leaderboardCardOf,
  leaderboardSentenceOf,
  myStandingOf,
  type LeaderboardCardView,
  type SentenceView,
} from '../../lib/leaderboard-view'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐ **排行榜首页**（2026-12-18 改版；设计稿 1551:5201）—— 按**名次顺序**横向滑动的参与卡。
 *
 * 取数（公开，一人一句一行，全部按最高分全序排）：
 *   · 榜单 → `GET /api/article/{id}/participations?sort=score`（首屏 20，滑近末尾自动续页）
 *   · 原句 → `fetchArticleContent`（逐词分只影响底色）
 *   · 我的参与 → store（`loadParticipation` 的同一份数据，不另存）
 *   · 我赞过谁 → `GET /api/user/participation-likes?articleId=`（鉴权的「我的」接口）
 *   · 最新参与头像 → `sort=time&limit=5`
 *
 * ⚠️ 关键口径：
 *   · 「已参与」看参与记录的 `bestSubmissionId`（待确认的参与没上榜，不能显示成已参与）；
 *   · 「上榜时间」是 `reachedAt`（达到最高分那一刻），不是 `lastAt`；
 *   · 卡片点赞数是公开的 `likeCount`，我赞没赞只在鉴权接口里 —— 不要在公开榜单里找不到它就去猜；
 *   · 主按钮回首页并**锁到这一句**（`backToHome(articleId)` 走 `?articleId=` 的同一个入口）。
 */

/** 一页 20 张：接口单次上限 100；这里一小步一小步取，避免一屏 100 张卡片的 DOM 与流量 */
const PAGE_SIZE = 20
/** 「最新参与」入口的头像堆栈取最近 5 位 */
const RECENT_AVATAR_COUNT = 5
/** 单词录音提示条的兜底收尾时长（onEnded 没回调也不能让提示条一直挂着） */
const WORD_SPEAK_MAX_MS = 5000
/** 等卡片实测布局的兜底时长：测量异常时超时揭示，不能一直停在 spinner */
const LAYOUT_FALLBACK_MS = 1000

type RowWithAvatar = ArticleParticipationRow & { avatarSrc: string }

Page({
  data: {
    copy: COPY.pages.leaderboard,
    navTop: 0,
    loading: true,
    error: '',
    /** 首屏布局是否已实测完成；false 时主内容（含底部按钮）隐藏，只显示 spinner */
    layoutReady: false,
    /** 本轮数据传给卡片的布局令牌；只认带同一令牌的 layoutready */
    layoutKey: 0,
    /** 当前显示逐词底色的卡片 index；-1 = 全部先透明，等首屏 / 切卡动画结束后再打开 */
    revealIndex: -1,

    /** 已加载的参与卡（按名次） */
    rows: [] as LeaderboardCardView[],
    /** 总参与人数 —— 顶部的「当前 / 总人数」用（服务端 total，不是已加载条数） */
    total: 0,
    /** 当前这张卡的 index（从 0 开始） */
    current: 0,
    loadingMore: false,

    /** 我的参与状态（swiper 下方那行） */
    participated: false,
    myText: '',
    ctaText: COPY.messages.common.joinChallenge,

    /** 「最新参与」入口的头像堆栈 */
    recentAvatars: [] as string[],

    /** 词级评分面板（点词块打开；统一的 word-score-sheet 组件） */
    wordScore: {
      visible: false,
      detail: null as WordScoreDetail | null,
      participationId: '',
      canListen: true,
      recordingHidden: false,
      requireAuth: true,
    },
    /** 长按词块后取该词的完整明细（页面级 spinner，不用 wx.showLoading toast） */
    wordDetailLoading: false,
    /** 单击词块：该用户这个词的录音提示条（同首页；带分数 / 分值色） */
    wordSpeakToast: { visible: false, word: '', playing: false, score: '', tone: '' },
  },

  /** 这一屏看的是哪一句（页面参数） */
  articleId: '',
  /** 整个榜单共用的原句词块（variants 按每行自己的 wordScores 单独算） */
  baseSentence: null as SentenceView | null,
  /** 是否在等本轮卡片测量完成 */
  awaitingLayout: false,
  /** 布局测量兜底计时器 */
  layoutTimer: null as ReturnType<typeof setTimeout> | null,
  /** 我在这一句点过赞的参与记录 id（初始化一次，翻页时给新行标 liked） */
  likedIds: new Set<string>(),
  /** 正在请求的点赞（同一条不重入） */
  likeInFlight: new Set<string>(),
  /** 榜单代数：重新 load 后，旧的「加载更多」回来作废 */
  listGeneration: 0,
  /** 原句正文 / 词表：造逐词明细（ipa / stress）用，与 fetchArticleContent 同一份 */
  articleText: '',
  articleWords: [] as ArticleWordItem[],
  /** 参与 id → 按词下标对齐的完整逐词明细（点词块时才拉；同一张卡只拉一次） */
  wordDetailCache: new Map<string, WordScoreDetail[]>(),
  /** 单击词块播这个词的录音（只给状态机用，不进渲染） */
  wordSpeak: { key: '', token: 0, endTimer: null as ReturnType<typeof setTimeout> | null },

  onLoad(query: Record<string, string | undefined>) {
    this.setData({ navTop: navPadTop() })
    this.articleId = String(query.articleId ?? '')
    void this.load()
  },

  /** 离页 / 返回：在途词音与提示条一起收掉 */
  onHide() {
    this.cancelWordSpeak()
    stopUserVoiceChannel()
  },

  onUnload() {
    this.clearLayoutTimer()
    this.cancelWordSpeak()
    stopUserVoiceChannel()
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  onRetry() {
    void this.load()
  },

  clearLayoutTimer() {
    if (this.layoutTimer !== null) clearTimeout(this.layoutTimer)
    this.layoutTimer = null
  },

  /**
   * ⭐ 布局实测完成后再一次性结束 loading 并显示整屏（含底部按钮 / 最新参与）。
   * 空榜在 load() 里直接揭示，不走这里。
   */
  revealContent(generation: number) {
    if (generation !== this.listGeneration) return
    this.awaitingLayout = false
    this.clearLayoutTimer()
    if (this.data.error) return
    if (this.data.loading || !this.data.layoutReady) {
      this.setData({ loading: false, layoutReady: true }, () => {
        if (generation !== this.listGeneration) return
        if (this.data.rows.length === 0) return
        this.setData({ revealIndex: this.data.current })
      })
    }
  },

  /** 卡片实测完句子区后抛来；只认本轮 layoutKey，忽略上一轮迟到的测量回包 */
  onCardLayoutReady(e: WechatMiniprogram.CustomEvent<{ layoutKey?: number }>) {
    if (!this.awaitingLayout) return
    if (Number(e.detail?.layoutKey) !== this.data.layoutKey) return
    this.revealContent(this.listGeneration)
  },

  /**
   * 首屏：榜单 + 原句（必须的）与我的参与 / 我赞过谁 / 最新头像（可失败的副产品）并行。
   * ⚠️ 副产品失败不该把整张榜打没 —— 它们各自兜 null / 空，页面仍能看。
   */
  async load() {
    this.awaitingLayout = false
    this.clearLayoutTimer()
    const articleId = this.articleId
    if (!articleId) {
      this.setData({
        loading: false,
        error: COPY.messages.common.noArticleSpecified,
        layoutReady: false,
        revealIndex: -1,
      })
      return
    }
    const generation = ++this.listGeneration
    this.setData({ loading: true, error: '', layoutReady: false, revealIndex: -1 })

    try {
      const pageTask = fetchArticleParticipations(articleId, { sort: 'score', limit: PAGE_SIZE, offset: 0 })
      const detailTask = fetchArticleContent(articleId)
      /** 未加入 / 访客不请求鉴权点赞态：只展示公开 likeCount，不发必然失败的请求 */
      const likesTask = me.hasJoined()
        ? fetchMyParticipationLikes(articleId).catch(() => null)
        : Promise.resolve(null)
      const recentTask = fetchArticleParticipations(articleId, {
        sort: 'time',
        limit: RECENT_AVATAR_COUNT,
      }).catch(() => null)
      const mineTask = loadParticipation(articleId).catch(() => {})

      const [page, detail, likes, recent] = await Promise.all([pageTask, detailTask, likesTask, recentTask])
      await mineTask
      if (generation !== this.listGeneration) return

      const sentence = leaderboardSentenceOf(detail.text, null)
      this.baseSentence = sentence
      this.articleText = detail.text
      this.articleWords = detail.words
      this.wordDetailCache.clear()
      this.likedIds = new Set(likes?.ids ?? [])

      const rowsWithAvatars: RowWithAvatar[] = await attachAvatarSrc(page.items)
      const recentWithAvatars: RowWithAvatar[] = recent ? await attachAvatarSrc(recent.items) : []
      if (generation !== this.listGeneration) return

      const rows = rowsWithAvatars.map((row) =>
        leaderboardCardOf(row, sentence, {
          wordScores: row.wordScores ?? null,
          liked: this.likedIds.has(row.participationId),
        }),
      )
      const standing = myStandingOf(me.participationOf(articleId).record as ParticipationRecord | null)

      const empty = rows.length === 0
      this.awaitingLayout = !empty
      this.setData({
        loading: !empty,
        layoutReady: empty,
        layoutKey: generation,
        revealIndex: -1,
        rows,
        total: page.total,
        current: 0,
        loadingMore: false,
        participated: standing.participated,
        myText: standing.text,
        ctaText: standing.ctaText,
        recentAvatars: recentWithAvatars.map((row) => row.avatarSrc).filter(Boolean).slice(0, RECENT_AVATAR_COUNT),
      })
      if (!empty) {
        this.layoutTimer = setTimeout(() => {
          this.layoutTimer = null
          if (this.awaitingLayout && this.data.layoutKey === generation) this.revealContent(generation)
        }, LAYOUT_FALLBACK_MS)
      }
    } catch (err) {
      if (generation !== this.listGeneration) return
      this.awaitingLayout = false
      this.clearLayoutTimer()
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.pages.leaderboard.load })
    }
  },

  /**
   * 续下一批（idempotent 的防重入：loadingMore 为真就不再发）。
   * ⚠️ 续页只追加；`total` 始终以服务端为准。
   */
  async loadMore() {
    if (this.data.loadingMore) return
    const articleId = this.articleId
    const offset = this.data.rows.length
    if (!articleId || offset >= this.data.total) return
    const generation = this.listGeneration
    const sentence = this.baseSentence
    if (!sentence) return

    this.setData({ loadingMore: true })
    try {
      const page = await fetchArticleParticipations(articleId, { sort: 'score', limit: PAGE_SIZE, offset })
      const withAvatars: RowWithAvatar[] = await attachAvatarSrc(page.items)
      if (generation !== this.listGeneration) return
      const added = withAvatars.map((row) =>
        leaderboardCardOf(row, sentence, {
          wordScores: row.wordScores ?? null,
          liked: this.likedIds.has(row.participationId),
        }),
      )
      this.setData({
        rows: this.data.rows.concat(added),
        total: page.total,
      })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.common.loadFailed, icon: 'none' })
    } finally {
      if (generation === this.listGeneration) this.setData({ loadingMore: false })
    }
  },

  /**
   * ⭐ 滑屏一开始就换 current：旧卡的 `autoplay` 立即变 false（停声 + 作废在途取音），
   *    新卡的 `autoplay` 立即变 true（进入 loading → 加载完成自动播放）。
   *    ⚠️ 只停词音不够：用户战绩录音的自动播放由 user-voice 的 autoplay 驱动。
   */
  onSwiperTransition(e: WechatMiniprogram.CustomEvent<{ current?: number }>) {
    const current = Number(e.detail?.current)
    if (!Number.isFinite(current)) return
    if (current < 0 || current >= this.data.rows.length) return
    if (current === this.data.current) return
    /** 真的换卡：滑屏一开始就换 current（apply 内立即停上一张并作废在途取音） */
    this.applyCurrentCard(current)
  },

  /** swiper 翻到下一张（swiper 自己的滑动 + 顶部箭头都走同一条 current） */
  onSwiperChange(e: WechatMiniprogram.CustomEvent<{ current?: number }>) {
    const current = Number(e.detail?.current) || 0
    this.applyCurrentCard(current)
    /** 滑到离已加载末尾 3 张以内就去取下一批 —— 用户感觉不到「页」的存在 */
    if (current >= this.data.rows.length - 3) void this.loadMore()
  },

  /** 滑屏动画结束后才打开当前卡的逐词底色过渡（切走时 revealIndex 改指新卡，旧卡自动复位） */
  onSwiperAnimFinish(e: WechatMiniprogram.CustomEvent<{ current?: number }>) {
    const current = Number(e.detail?.current)
    if (!Number.isFinite(current)) return
    if (current < 0 || current >= this.data.rows.length) return
    if (this.data.revealIndex === current) return
    this.setData({ revealIndex: current })
  },

  /** 换到另一张卡：上一张卡的词音 / 提示条先收掉；current 变化驱动两张卡片的 autoplay */
  applyCurrentCard(current: number) {
    if (current === this.data.current) return
    if (current < 0 || current >= this.data.rows.length) return
    this.cancelWordSpeak()
    /** 立即停掉上一张录音并作废其取音；新卡的 autoplay 随 current 翻转进入 loading */
    stopUserVoiceChannel()
    this.setData({ current })
  },

  /** 顶部指示的左 / 右箭头：一次翻一张 */
  onPrevTap() {
    if (this.data.current > 0) {
      this.cancelWordSpeak()
      this.setData({ current: this.data.current - 1 })
    }
  },

  async onNextTap() {
    const target = this.data.current + 1
    if (target >= this.data.total) return
    if (target >= this.data.rows.length) {
      await this.loadMore()
      if (target >= this.data.rows.length) return
    }
    this.cancelWordSpeak()
    this.setData({ current: target })
  },

  /**
   * 状态行：已参与时点它去「最佳战绩」页（看这句的逐次成绩）；未参与时整行只是一句提示。
   */
  onStatusTap() {
    if (!this.data.participated) return
    void go(ROUTES.personalBest.url + '?articleId=' + encodeURIComponent(this.articleId))
  },

  /**
   * 主按钮：回首页并锁到这一句。
   * ⚠️ 不走 navigateBack：从收藏 / 直接打开也能用；`backToHome(articleId)` 会 reLaunch 到
   *    `/pages/index/index?articleId=…`（首页 `onLoad` 读到就是 loadLocked 的那一句）。
   */
  onChallengeTap() {
    if (!this.articleId) return
    backToHome(this.articleId)
  },

  /** 底部「最新参与」入口 → 本句参与者的动态列表 */
  onOpenNewest() {
    if (!this.articleId) return
    void go(ROUTES.leaderboardNewest.url + '?articleId=' + encodeURIComponent(this.articleId))
  },

  /** 点卡片上的昵称 / 头像 → 那个人的主页（老榜单的「点一行去主页」入口保留） */
  onUserTap(e: WechatMiniprogram.CustomEvent<{ userId?: number }>) {
    const userId = Number(e.detail?.userId) || 0
    if (!userId) return
    void go(ROUTES.profileHome.url + '?u=' + userId)
  },

  onVoiceError(e: WechatMiniprogram.CustomEvent<{ message?: string }>) {
    const msg = String(e.detail?.message || '')
    if (msg) wx.showToast({ title: msg, icon: 'none' })
  },

  /** 按参与 id 取按词下标对齐的完整逐词明细（按参与 id 缓存；请求失败向上抛） */
  async ensureWordDetails(participationId: string): Promise<WordScoreDetail[] | null> {
    const cached = this.wordDetailCache.get(participationId)
    if (cached) return cached
    const rec = await fetchParticipationDetail(participationId)
    if (!rec) return null
    const details = wordScoreDetailsOf(
      this.articleText,
      rec.wordScores ?? [],
      rec.words?.length ? rec.words : this.articleWords,
    )
    this.wordDetailCache.set(participationId, details)
    return details
  },

  /**
   * ⭐ 单击词块：播放**这个用户自己录音里该词的那一段**，同时显示同款提示条
   * （提示条底色按该词分数的 0–90 色阶；后面的分数数值固定 page-1）。
   *
   * · 加载中 → 出声后 loading 图标换声波图标 → 播完（onEnded）才收；
   * · 同一词加载 / 播放中重复短按直接忽略；换词旧请求按 token 作废；
   * · 主人关闭收听：与录音按钮同一套判定，统一 toast 原因（不取音）；未参与也可听。
   * · 未加入用户不能收听：点击先弹加入面板，确认后跳加入页。
   */
  async onWordPlay(e: WechatMiniprogram.CustomEvent<{ index?: number; participationId?: string }>) {
    const index = Number(e.detail?.index)
    const participationId = String(e.detail?.participationId || '')
    if (!Number.isFinite(index) || index < 0 || !participationId) return
    const row = this.data.rows.find((r) => r.participationId === participationId)
    if (!row) return
    const piece = row.parts?.[index]
    const rawWord = String(piece?.word || '')
    const word = rawWord.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || rawWord
    if (!word) return
    const point = row.wordPoints?.[index]
    const key = participationId + '#' + index
    const s = this.wordSpeak
    /** ⭐ 同一个词还在加载 / 播放：重复单击是手抖，直接忽略（不重发请求、不重播） */
    if (s.key === key) return

    /** 点词当下立刻停用户录音；权限弹窗 / 异步取音期间也不能继续叠着播 */
    this.cancelWordSpeak()
    const canListen = await ensureCanListen()
    if (!canListen) return
    const access = recordingAccessOf({
      recordingHidden: row.showRecording === false,
    })
    if (showRecordingBlockedToast(access)) return
    const token = ++s.token
    s.key = key
    const isLive = () => s.token === token && s.key === key
    this.setData({
      wordSpeakToast: {
        visible: true,
        word,
        playing: false,
        score: point?.scoreText ?? '—',
        tone: point?.tone ?? '',
      },
    })

    const generation = this.listGeneration
    try {
      /** 明细与录音地址并行取（少一个 RTT），loading 提示条已经在等 */
      const [details, audio] = await Promise.all([
        this.ensureWordDetails(participationId),
        fetchParticipationAudio(participationId),
      ])
      if (!isLive() || generation !== this.listGeneration) return
      if (!details) throw new Error(COPY.messages.common.recordGone)
      const detail = details[index]
      if (!detail) throw new Error(COPY.messages.common.noScoreDetail)
      if (!(detail.endMs > detail.startMs)) throw new Error(COPY.messages.common.noSegmentedRecording)

      const src = audio.audio?.src
      if (!src) throw new Error(COPY.messages.common.recordingGone)

      stopVoiceAndWordAudio()
      /** 与首页 / 词级面板同一套客户端波形修正（讯飞词边界外扩 + 最短可听时长） */
      const segment = await refinedWordSegmentOf(src, { startMs: detail.startMs, endMs: detail.endMs })
      if (!isLive()) return
      /** 分段是异步的：真正起播前再停一次，防期间用户又点播了用户录音 */
      stopVoiceAndWordAudio()
      await playAudioUrl(src, COPY.messages.common.myPronunciation, () => this.finishWordSpeak(token), segment)
      if (!isLive()) return
      this.setData({ 'wordSpeakToast.playing': true })
      if (s.endTimer !== null) clearTimeout(s.endTimer)
      s.endTimer = setTimeout(() => {
        s.endTimer = null
        this.finishWordSpeak(token)
      }, WORD_SPEAK_MAX_MS)
    } catch (err) {
      if (!isLive()) return
      this.finishWordSpeak(token)
      wx.showToast({
        title: (err as Error).message || COPY.messages.common.recordingCannotPlay,
        icon: 'none',
      })
    }
  },

  /** 这一轮词音正常播完 / 兜底超时：收提示条并解锁（token 对不上就不动） */
  finishWordSpeak(token: number) {
    const s = this.wordSpeak
    if (s.token !== token) return
    s.key = ''
    this.hideWordSpeakToast()
  },

  /** 收起榜单点词的提示条并清掉兜底计时器（不碰 token / 音频） */
  hideWordSpeakToast() {
    const s = this.wordSpeak
    if (s.endTimer !== null) {
      clearTimeout(s.endTimer)
      s.endTimer = null
    }
    if (this.data.wordSpeakToast.visible) {
      this.setData({ wordSpeakToast: { visible: false, word: '', playing: false, score: '', tone: '' } })
    }
  },

  /** 作废在途的词音请求并停掉当前旁路声音（切卡 / 离页 / 弹面板时调用） */
  cancelWordSpeak() {
    const s = this.wordSpeak
    s.token += 1
    s.key = ''
    this.hideWordSpeakToast()
    stopVoiceAndWordAudio()
  },

  /**
   * 长按词块 → 打开统一的词级评分明细面板（word-score-sheet）。
   * 榜单行只带精简的 word+score（上色够用）；完整逐词明细（音素 / 音节 / 错法 / 时间）
   * 按参与 id 点开时现取（`fetchParticipationDetail`），并按参与 id 缓存。
   */
  async onWordLongPress(e: WechatMiniprogram.CustomEvent<{ index?: number; participationId?: string }>) {
    const index = Number(e.detail?.index)
    const participationId = String(e.detail?.participationId || '')
    if (!Number.isFinite(index) || index < 0 || !participationId) return
    if (this.data.wordDetailLoading) return
    /** 要看词级面板：当前词音 / 提示条先收掉 */
    this.cancelWordSpeak()
    const generation = this.listGeneration
    try {
      let details: WordScoreDetail[] | null
      this.setData({ wordDetailLoading: true })
      try {
        details = await this.ensureWordDetails(participationId)
      } finally {
        this.setData({ wordDetailLoading: false })
      }
      if (generation !== this.listGeneration) return
      if (!details) {
        wx.showToast({ title: COPY.messages.common.recordGone, icon: 'none' })
        return
      }
      const detail = details[index]
      if (!detail) return
      const row = this.data.rows.find((r) => r.participationId === participationId)
      this.setData({
        wordScore: {
          visible: true,
          detail,
          participationId,
          canListen: true,
          recordingHidden: row?.showRecording === false,
          requireAuth: true,
        },
      })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.pages.leaderboard.onWordLongPress, icon: 'none' })
    }
  },

  onWordScoreClose() {
    this.setData({ 'wordScore.visible': false })
  },

  /**
   * 点赞 / 取消：先过全站 auth 门禁（未加入 → 加入页），再乐观改本行数字与心形，
   * 以服务端回来的 `likeCount` 为准；失败回滚并按普通 toast 说清楚。
   * ⚠️ 不能用「谁的用户 id 等于我」来判断赞没赞 —— 赞的是**别人的参与记录**。
   * ⚠️ 用事件里的 participationId 找行（不用 index，续页 / 刷新后 index 会漂）。
   */
  async onLike(e: WechatMiniprogram.CustomEvent<{ participationId?: string }>) {
    const participationId = String(e.detail?.participationId || '')
    if (!participationId || this.likeInFlight.has(participationId)) return

    const at = this.data.rows.findIndex((r) => r.participationId === participationId)
    if (at < 0) return
    const before = this.data.rows[at]!
    this.likeInFlight.add(participationId)
    try {
      const auth = await ensureAuthed()
      if (auth !== 'joined') {
        if (auth === 'unknown') wx.showToast({ title: AUTH_RETRY_HINT, icon: 'none' })
        return
      }

      const i = this.data.rows.findIndex((r) => r.participationId === participationId)
      if (i < 0) return
      const row = this.data.rows[i]!
      const nextLiked = !row.liked
      const optimisticCount = Math.max(0, row.likeCount + (nextLiked ? 1 : -1))
      this.setData({
        [`rows[${i}].liked`]: nextLiked,
        [`rows[${i}].likeCount`]: optimisticCount,
      })

      try {
        const res = await setParticipationLike(participationId, nextLiked)
        if (res.liked) this.likedIds.add(participationId)
        else this.likedIds.delete(participationId)
        const j = this.data.rows.findIndex((r) => r.participationId === participationId)
        if (j >= 0) {
          this.setData({
            [`rows[${j}].liked`]: res.liked,
            [`rows[${j}].likeCount`]: res.likeCount,
          })
        }
      } catch (err) {
        /** 失败回滚到点之前的那一格（此时只可能这一行在飞，因为同 id 被 inFlight 挡住） */
        const j = this.data.rows.findIndex((r) => r.participationId === participationId)
        if (j >= 0) {
          this.setData({
            [`rows[${j}].liked`]: before.liked,
            [`rows[${j}].likeCount`]: before.likeCount,
          })
        }
        wx.showToast({ title: (err as Error).message || COPY.messages.common.likeFailed, icon: 'none' })
      }
    } finally {
      this.likeInFlight.delete(participationId)
    }
  },
})
