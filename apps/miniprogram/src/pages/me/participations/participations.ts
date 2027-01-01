import type { ParticipationRecord } from '@jushuo/shared'

import {
  fetchMyParticipationLikes,
  fetchParticipationAudio,
  fetchParticipationDetail,
  fetchParticipations,
  fetchSubmissionAudio,
  setParticipationLike,
} from '../../../lib/api/client'
import { AUTH_RETRY_HINT, ensureAuthed } from '../../../lib/auth'
import { resolveAvatarSrc } from '../../../lib/avatar'
import { navPadTop } from '../../../lib/nav'
import { playAudioUrl, stopVoiceAndWordAudio } from '../../../lib/playback'
import { stopUserVoiceChannel } from '../../../lib/audio/user-voice-channel'
import { refinedWordSegmentOf } from '../../../lib/audio/word-segment'
import { ROUTES, backToHome, go } from '../../../lib/route'
import * as me from '../../../lib/store'
import { recordTextOf } from '../../../lib/share-card'
import { wordScoreDetailsOf, type WordScoreDetail } from '../../../lib/word-score-detail'
import { trimParticipationWindow } from '../../../lib/participation-window'
import {
  leaderboardCardOf,
  leaderboardSentenceOf,
  myChallengeCountTextOf,
  sentenceReadersTextOf,
  type LeaderboardCardView,
} from '../../../lib/leaderboard-view'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ **我的跟读（参与场次）** —— 我在哪些句子上参与过，最近参与的排前面。
 *
 * 版式复刻听读排行榜（2026-12-30 用户定）：整屏固定高度 + 顶部序号 / 左右箭头 +
 * 横向 swiper 的 `leaderboard-card` 参与卡 + 底部最佳战绩状态与「重读一次，再次冲榜」。
 * 每一张卡 = 我在一句上的最佳参与；句子 / 分数 / 维度 / 录音 / 点赞全部由参与记录映射，
 * 点卡片上的词块、长按词块、点赞、点听与排行榜共用同一套组件与事件。
 */

const WORD_SPEAK_MAX_MS = 5000
/** 每页 20 张：滑动接近末尾再拉下一批，用户读了几百句也不一次全量加载 */
const PAGE_SIZE = 20

type MyCardRow = LeaderboardCardView & {
  articleId: string
  /** 本人提交 id：我的录音始终走本人通道（不受单条榜单收听开关影响） */
  submissionId: string
  /** 「你累计挑战 N 次」—— 当前卡对应的战绩状态行 */
  myText: string
  /** 「累计 N 人跟读」—— 当前句的总跟读人数 */
  readerCountText: string
}

/** 一条参与记录 → 排行榜同形卡片（复用同一份纯映射，页面不另拼一套） */
function cardOf(r: ParticipationRecord, profile: { nickname: string; avatarSrc: string }): LeaderboardCardView {
  const text = recordTextOf(r)
  const wordScores = (r.wordScores ?? []).map((w) => ({ word: String(w.word ?? ''), score: Number(w.score) }))
  const sentence = leaderboardSentenceOf(text, wordScores)
  return leaderboardCardOf(
    {
      rank: r.rank,
      participationId: r.id,
      userId: r.userId,
      nickname: profile.nickname,
      avatarUrl: null,
      avatarSrc: profile.avatarSrc,
      attempts: r.attempts,
      bestScore: r.bestScore,
      lastAt: r.lastAt,
      reachedAt: r.reachedAt,
      scoreParts: r.scoreParts,
      wordScores,
      bestSubmissionId: r.bestSubmissionId,
      bestDurationMs: r.bestDurationMs,
      likeCount: r.likeCount,
      showRecording: r.showRecording !== false,
    },
    sentence,
    { wordScores, liked: false },
  )
}

function rowsOf(items: readonly ParticipationRecord[], profile: { nickname: string; avatarSrc: string }): MyCardRow[] {
  return items.map((r) => {
    const card = cardOf(r, profile)
    return {
      ...card,
      articleId: r.articleId,
      myText: myChallengeCountTextOf(r),
      readerCountText: sentenceReadersTextOf(r),
      submissionId: r.bestSubmissionId ?? '',
    }
  })
}

function dedupeRows<T extends { articleId: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const row of rows) {
    if (!row?.articleId || seen.has(row.articleId)) continue
    seen.add(row.articleId)
    out.push(row)
  }
  return out
}

Page({
  data: {
    copy: COPY.pages.meParticipations,
    navTop: 0,
    loading: true,
    error: '',
    rows: [] as MyCardRow[],
    /** 已加载的卡数（= 当前 swiper 的总数） */
    total: 0,
    /** 当前卡在全部记录中的绝对序号（1 起；滑动窗口裁剪后仍保持正确） */
    position: 0,
    /** 正在拉下一批（防重入） */
    loadingMore: false,
    /** 当前这张卡的 index（从 0 开始） */
    current: 0,
    /** 当前卡对应的「你累计挑战 N 次」 */
    myText: '',
    /** 当前卡对应的「累计 N 人跟读」 */
    readerCountText: '',
    /** 当前显示逐词底色的卡 articleId；空串 = 先透明等滑屏动画结束 */
    revealArticleId: '',
    ctaText: COPY.messages.lib.leaderboardView.myStandingOfCtaText,
    /** 词级评分面板（长按词块打开；统一的 word-score-sheet 组件） */
    wordScore: {
      visible: false,
      detail: null as WordScoreDetail | null,
      participationId: '',
      submissionId: '',
      canListen: true,
    },
    /** 长按词块后取该词的完整明细（页面级 spinner，不用 wx.showLoading toast） */
    wordDetailLoading: false,
    /** 单击词块：该词录音的提示条（与排行榜同一套） */
    wordSpeakToast: { visible: false, word: '', playing: false, score: '', tone: '' },
  },

  /** 列表代数：重新 load 后旧的异步回包 / 词音请求作废 */
  listGeneration: 0,
  /** 已问过点赞状态的参与 id（按当前卡懒加载，避免 N 次请求） */
  likedLoaded: new Set<string>(),
  /** 正在请求的点赞（同一条不重入） */
  likeInFlight: new Set<string>(),
  /** 参与 id → 按词下标对齐的完整逐词明细（点开词面板时才拉；同一张卡只拉一次） */
  wordDetailCache: new Map<string, WordScoreDetail[]>(),
  /** 单击词块播这个词的录音（只给状态机用，不进渲染） */
  wordSpeak: { key: '', token: 0, endTimer: null as ReturnType<typeof setTimeout> | null },
  /** 当前用户自己的展示资料（一页内复用，避免每次续页重算头像地址） */
  profile: null as { nickname: string; avatarSrc: string } | null,
  /** 当前窗口第一张卡在全部记录中的 offset（向前加载 / 窗口裁剪后更新） */
  windowOffset: 0,

  onLoad() {
    this.setData({ navTop: navPadTop() })
    void this.load()
  },

  /** ⚠️ 每次回到这一页都重拉：刚挑战完返回时，这一句的卡片必须是新的 */
  onShow() {
    if (!this.data.loading) void this.load()
  },

  onHide() {
    this.cancelWordSpeak()
    stopUserVoiceChannel()
  },

  onUnload() {
    this.cancelWordSpeak()
    stopUserVoiceChannel()
  },

  onRetry() {
    void this.load()
  },

  currentRow(): MyCardRow | null {
    return this.data.rows[this.data.current] ?? null
  },

  async load() {
    const generation = ++this.listGeneration
    this.setData({ error: '', loading: this.data.rows.length === 0, loadingMore: false, revealArticleId: '' })
    try {
      const res = await fetchParticipations({ limit: PAGE_SIZE, offset: 0 })
      /**
       * ⭐ 顺手把这一批参与记录回填进全局 store：一份数据，两处用
       *    （本页渲染 + 全站参与状态），不重复打接口。
       */
      me.applyParticipations(res.items.map((r) => ({ articleId: r.articleId, record: r })))
      if (generation !== this.listGeneration) return

      const info = me.getState().userInfo
      const uid = info?.id ?? res.items[0]?.userId ?? 0
      const nickname = String(info?.nickname ?? '').trim() || COPY.messages.common.noNickname
      const avatarSrc = res.items.length > 0 ? await resolveAvatarSrc(info?.avatarUrl, uid) : ''
      if (generation !== this.listGeneration) return
      const profile = { nickname, avatarSrc }
      this.profile = profile

      const rows = rowsOf(res.items, profile)
      const prevId = this.data.rows[this.data.current]?.articleId ?? ''
      const found = rows.findIndex((r) => r.articleId === prevId)
      const current = found >= 0 ? found : 0
      this.windowOffset = 0
      this.wordDetailCache.clear()
      this.likedLoaded.clear()
      this.likeInFlight.clear()
      this.setData({
        loading: false,
        error: '',
        rows,
        total: Number(res.total) || rows.length,
        loadingMore: false,
        current,
        position: current + 1,
        myText: rows[current]?.myText ?? '',
        readerCountText: rows[current]?.readerCountText ?? '',
        revealArticleId: '',
        'wordScore.visible': false,
      }, () => {
        if (generation !== this.listGeneration) return
        const row = this.data.rows[this.data.current]
        if (row?.articleId) this.setData({ revealArticleId: row.articleId })
      })
      void this.syncCurrentLike(rows[current])
    } catch (err) {
      if (generation !== this.listGeneration) return
      const msg = (err as Error).message || COPY.messages.common.loadFailed
      if (this.data.rows.length > 0) {
        this.setData({ loading: false, loadingMore: false })
        wx.showToast({ title: msg, icon: 'none' })
        return
      }
      this.setData({ loading: false, loadingMore: false, error: msg })
    }
  },

  /** 滑动接近已加载末尾时续下一页；只追加新卡，不重排已有卡 */
  async loadMore() {
    if (this.data.loadingMore) return
    const offset = this.windowOffset + this.data.rows.length
    if (offset >= this.data.total) return
    const generation = this.listGeneration
    const profile = this.profile
    if (!profile) return
    this.setData({ loadingMore: true })
    try {
      const res = await fetchParticipations({ limit: PAGE_SIZE, offset })
      if (generation !== this.listGeneration) return
      me.applyParticipations(res.items.map((r) => ({ articleId: r.articleId, record: r })))
      const added = rowsOf(res.items, profile)
      const merged = dedupeRows(this.data.rows.concat(added))
      const win = trimParticipationWindow(merged, this.data.current)
      this.windowOffset += win.dropFront
      this.setData({
        rows: win.rows,
        current: win.current,
        position: this.windowOffset + win.current + 1,
        myText: win.rows[win.current]?.myText ?? this.data.myText,
        readerCountText: win.rows[win.current]?.readerCountText ?? this.data.readerCountText,
        total: Number(res.total) || this.data.total,
      })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.common.loadFailed, icon: 'none' })
    } finally {
      if (generation === this.listGeneration) this.setData({ loadingMore: false })
    }
  },

  /** 滑回窗口头部且前面还有记录：按 offset 取回上一页并接在前面；超上限时裁掉远端 */
  async loadPrev() {
    if (this.data.loadingMore) return
    const start = this.windowOffset
    if (start <= 0) return
    const generation = this.listGeneration
    const profile = this.profile
    if (!profile) return
    const offset = Math.max(0, start - PAGE_SIZE)
    const limit = start - offset
    this.setData({ loadingMore: true })
    try {
      const res = await fetchParticipations({ limit, offset })
      if (generation !== this.listGeneration) return
      me.applyParticipations(res.items.map((r) => ({ articleId: r.articleId, record: r })))
      const added = rowsOf(res.items, profile)
      const merged = dedupeRows(added.concat(this.data.rows))
      const currentBefore = this.data.current + added.length
      const win = trimParticipationWindow(merged, currentBefore)
      this.windowOffset = offset + win.dropFront
      this.setData({
        rows: win.rows,
        current: win.current,
        position: this.windowOffset + win.current + 1,
        myText: win.rows[win.current]?.myText ?? this.data.myText,
        readerCountText: win.rows[win.current]?.readerCountText ?? this.data.readerCountText,
        total: Number(res.total) || this.data.total,
      })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.common.loadFailed, icon: 'none' })
    } finally {
      if (generation === this.listGeneration) this.setData({ loadingMore: false })
    }
  },

  /** 统一移动当前卡；位置按滑动窗口的绝对 offset 计算 */
  moveTo(current: number) {
    const row = this.data.rows[current]
    if (!row) return
    if (current === this.data.current) return
    this.cancelWordSpeak()
    /** 切卡立即停上一张录音并作废在途取音；current 变化驱动新卡进入 loading → 自动播放 */
    stopUserVoiceChannel()
    this.setData({
      current,
      position: this.windowOffset + current + 1,
      myText: row.myText,
      readerCountText: row.readerCountText,
    })
    void this.syncCurrentLike(row)
  },

  /**
   * ⭐ 滑屏一开始就换 current：旧卡 `autoplay` 变 false（停声 + 作废取音），
   *    新卡 `autoplay` 变 true（loading → 加载完成自动播放）。
   */
  onSwiperTransition(e: WechatMiniprogram.CustomEvent<{ current?: number }>) {
    const current = Number(e.detail?.current)
    if (!Number.isFinite(current)) return
    if (current < 0 || current >= this.data.rows.length) return
    this.moveTo(current)
  },

  /** swiper 翻到下一张（swiper 自己的滑动 + 顶部箭头都走同一条 current） */
  onSwiperChange(e: WechatMiniprogram.CustomEvent<{ current?: number }>) {
    const current = Number(e.detail?.current) || 0
    this.moveTo(current)
    /** 滑到离已加载末尾 3 张以内就拉下一批 —— 用户感觉不到「页」的存在 */
    if (current >= this.data.rows.length - 3) void this.loadMore()
    /** 滑回窗口头部且前面还有历史记录时补回上一页 */
    if (current <= 2 && this.windowOffset > 0) void this.loadPrev()
  },

  /** 滑屏动画结束后才打开当前卡的逐词底色过渡；切走时 revealArticleId 改指新卡，旧卡自动复位 */
  onSwiperAnimFinish(e: WechatMiniprogram.CustomEvent<{ current?: number }>) {
    const current = Number(e.detail?.current)
    if (!Number.isFinite(current) || current < 0 || current >= this.data.rows.length) return
    const articleId = this.data.rows[current]?.articleId ?? ''
    if (!articleId || this.data.revealArticleId === articleId) return
    this.setData({ revealArticleId: articleId })
  },

  async onPrevTap() {
    const absolute = this.windowOffset + this.data.current
    if (absolute <= 0) return
    const target = absolute - 1
    if (target < this.windowOffset) {
      await this.loadPrev()
      if (target < this.windowOffset) return
    }
    this.moveTo(target - this.windowOffset)
  },

  async onNextTap() {
    const absolute = this.windowOffset + this.data.current
    const target = absolute + 1
    if (target >= this.data.total) return
    if (target >= this.windowOffset + this.data.rows.length) {
      await this.loadMore()
      if (target >= this.windowOffset + this.data.rows.length) return
    }
    this.moveTo(target - this.windowOffset)
  },

  /** 当前卡点赞状态按需懒拉（与排行榜同口径：liked 只来自鉴权接口） */
  async syncCurrentLike(row: MyCardRow | undefined) {
    if (!me.hasJoined()) return
    if (!row || this.likedLoaded.has(row.participationId)) return
    this.likedLoaded.add(row.participationId)
    try {
      const res = await fetchMyParticipationLikes(row.articleId)
      const at = this.data.rows.findIndex((r) => r.participationId === row.participationId)
      if (at >= 0) this.setData({ [`rows[${at}].liked`]: res.ids.includes(row.participationId) })
    } catch {
      this.likedLoaded.delete(row.participationId)
    }
  },

  /** 状态行：已参与 → 最佳战绩页 */
  onStatusTap() {
    const row = this.currentRow()
    if (!row?.articleId) return
    void go(ROUTES.personalBest.url + '?articleId=' + encodeURIComponent(row.articleId))
  },

  /** 主按钮：回首页并锁到当前这一句 */
  onChallengeTap() {
    const row = this.currentRow()
    if (!row?.articleId) return
    backToHome(row.articleId)
  },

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
      recordTextOf(rec),
      rec.wordScores ?? [],
      rec.words?.length ? rec.words : null,
    )
    this.wordDetailCache.set(participationId, details)
    return details
  },

  /** 单击词块：播放自己录音里该词的片段 + 同款提示条 */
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
    if (s.key === key) return

    this.cancelWordSpeak()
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
      const [details, audio] = await Promise.all([
        this.ensureWordDetails(participationId),
        /** 我的跟读是自己的录音：有提交 id 走本人通道（关闭榜单收听也能听） */
        row.submissionId
          ? fetchSubmissionAudio(row.submissionId)
          : fetchParticipationAudio(participationId),
      ])
      if (!isLive() || generation !== this.listGeneration) return
      if (!details) throw new Error(COPY.messages.common.recordGone)
      const detail = details[index]
      if (!detail) throw new Error(COPY.messages.common.noScoreDetail)
      if (!(detail.endMs > detail.startMs)) throw new Error(COPY.messages.common.noSegmentedRecording)

      const src = audio.audio?.src
      if (!src) throw new Error(COPY.messages.common.recordingGone)

      stopVoiceAndWordAudio()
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

  finishWordSpeak(token: number) {
    const s = this.wordSpeak
    if (s.token !== token) return
    s.key = ''
    this.hideWordSpeakToast()
  },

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

  cancelWordSpeak() {
    const s = this.wordSpeak
    s.token += 1
    s.key = ''
    this.hideWordSpeakToast()
    stopVoiceAndWordAudio()
  },

  /** 长按词块 → 打开统一的词级评分明细面板（word-score-sheet） */
  async onWordLongPress(e: WechatMiniprogram.CustomEvent<{ index?: number; participationId?: string }>) {
    const index = Number(e.detail?.index)
    const participationId = String(e.detail?.participationId || '')
    if (!Number.isFinite(index) || index < 0 || !participationId) return
    if (this.data.wordDetailLoading) return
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
          submissionId: row?.submissionId ?? '',
          canListen: true,
        },
      })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.common.loadFailed, icon: 'none' })
    }
  },

  onWordScoreClose() {
    this.setData({ 'wordScore.visible': false })
  },

  /**
   * 点赞 / 取消：与排行榜同一条路径（auth 门禁 → 乐观更新 → 以服务端 likeCount 为准）。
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
        const j = this.data.rows.findIndex((r) => r.participationId === participationId)
        if (j >= 0) {
          this.setData({
            [`rows[${j}].liked`]: res.liked,
            [`rows[${j}].likeCount`]: res.likeCount,
          })
        }
      } catch (err) {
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
