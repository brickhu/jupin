import { formatScore } from '@jushuo/shared'
import type { ParticipationRecord, ParticipationSubmissionItem, ScoreParts } from '@jushuo/shared'

import {
  fetchParticipation,
  fetchParticipationSubmissions,
  setRecordingVisibility,
} from '../../lib/api/client'
import { bestRankTextOf, bestSubtitleOf, checkInfoRowsOf } from '../../lib/check-view'
import { navPadTop, notifyNavScroll } from '../../lib/nav'
import { scoreClassOf } from '../../lib/score-colors'
import { renderParts } from '../../lib/score-parts'
import { recordTextOf } from '../../lib/share-card'
import { shareBestRecordFromPage } from '../../lib/share-best'
import { renderWordColors, wordVariantOf } from '../../lib/word-colors'
import { wordScoreDetailsOf, type WordScoreDetail } from '../../lib/word-score-detail'
import * as me from '../../lib/store'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐⭐ **「最佳战绩」二级页**（用户 2026-12-11 定；设计稿 `2.pages/personal-best/index`）。
 *
 * ## 它是谁的替代
 *
 * 原来首页 player 里那个 `personalBest` 态（分数卡 + 逐词 + 底部 返回/重读/分享）。
 * 现在它**搬成一个只读页面**：首页的「最佳战绩」胶囊跳这里，confirm 确认成功后也跳这里
 * （带 `+N🍪` toast）。播放器里不再有这一态。页面只写一项用户设置：
 * 「展示我的录音」开关（prd §7.17），不重读、不改成绩。
 *
 * ## 数据只有两份（都按 articleId 寻址）
 *
 *   · `GET /api/user/participation/{articleId}` —— 被采纳那份的分数 / 四维 / 逐词 / 录音 / 名次 / 次数；
 *   · `GET /api/user/participation/{articleId}/submissions` —— 逐次成绩（**只回有分的**），
 *     每张卡要它那一把的 `parts` 画分项环。
 *
 * ⚠️ 两份都是"我"的（走 `/api/user/*`，鉴权），不是公开分享详情。
 * ⚠️ 逐次接口失败 ⇒ **只隐藏卡片区**，不把整页判失败：分数 / 句子 / 名次都还能看。
 * ⚠️ 没参与过（`data: null`）⇒ 一句人话 + 返回，不画一张全 0 的空卡（0 分是合法成绩）。
 */
interface CardView {
  /** 第几次（服务端现算的序号，唯一） */
  seq: number
  scoreText: string
  dims: { label: string; pct: number }[]
  infoRows: { label: string; value: string }[]
}

Page({
  data: {
    /** 顶部要让开自定义导航栏的高度（见 lib/nav 的说明） */
    copy: COPY.pages.personalBestIndex,
    navTop: 0,
    loading: true,
    error: '',
    /** 没参与过这一句（不是错误） */
    empty: false,
    scoreInt: '',
    scoreDec: '',
    /** 总分按 score 四档取色（text-score-bad/low/normal/high） */
    scoreCls: '',
    /** 被采纳录音的时长 / submissionId（user-voice 播放用它） */
    durationMs: 0,
    submissionId: '',
    /** 这一句是否有可播录音（没有就不画播放按钮，避免"点了没反应"） */
    hasVoice: false,
    /** 逐词着色的句子 */
    sentenceParts: [] as { lead: string; word: string; trail: string }[],
    sentenceVariants: [] as string[],
    /** 词级评分抽屉（点词块打开）：当前词明细 + 被采纳那份的提交 id */
    wordScore: { visible: false, detail: null as WordScoreDetail | null, submissionId: '' },
    /** 最佳战绩分享菜单（统一 action-sheet）：先选带不带语音，选定后再由页面取 canvas 出卡 */
    bestShare: { visible: false, articleId: '' },
    /** 「累计挑战 N 次，最高得分从第 X 次挑战中产生」 */
    subtitle: '',
    /** 「位列第 R，共 M 人参与」 */
    rankText: '',
    /** 用户级「展示我的录音」开关（默认开启；关闭只影响别人的公开收听，不影响本人回听） */
    showRecording: true,
    visibilitySaving: false,
    /** 逐次成绩卡（旧→新） */
    cards: [] as CardView[],
  },

  /** 这一屏看的是哪一句（页面参数，不进 data） */
  articleId: '',
  /** 按词下标对齐的评分明细（点击时取一个；不整份进渲染 data） */
  wordDetails: [] as WordScoreDetail[],

  onLoad(query: Record<string, string | undefined>) {
    this.setData({
      navTop: navPadTop(),
      showRecording: me.getState().userInfo?.showRecording !== false,
    })
    this.articleId = String(query.articleId ?? '')
    void this.load()
  },

  /** 从「我的跟读」等页面回来时，重新对齐服务端全局态（在途保存中不覆盖用户刚点的值） */
  onShow() {
    if (this.data.visibilitySaving) return
    const next = me.getState().userInfo?.showRecording !== false
    if (next !== this.data.showRecording) this.setData({ showRecording: next })
  },

  /** 内容滚到导航栏底下时让它落白底（与其它二级页同一条） */
  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  onRetry() {
    void this.load()
  },

  async load() {
    if (!this.articleId) {
      this.setData({ loading: false, error: COPY.messages.common.noArticleSpecified })
      return
    }
    this.setData({ loading: true, error: '', empty: false })
    let rec: ParticipationRecord | null = null
    try {
      rec = await fetchParticipation(this.articleId)
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.pages.personalBestIndex.load })
      return
    }
    if (!rec) {
      this.setData({ loading: false, empty: true })
      return
    }
    /**
     * ⚠️ 逐次成绩**允许失败**：它只影响下面那几张卡，
     *    分数 / 句子 / 名次不该跟着一起白屏。
     */
    let items: ParticipationSubmissionItem[] = []
    try {
      const hist = await fetchParticipationSubmissions(this.articleId)
      items = hist.items
    } catch {
      items = []
    }
    this.setData(this.viewOf(rec, items))
  },

  /** 参与记录 + 逐次成绩 → 页面要的全部字段（纯拼装，口径在 lib 里） */
  viewOf(rec: ParticipationRecord, items: ParticipationSubmissionItem[]) {
    const text = recordTextOf(rec)
    const scoreText = formatScore(Number(rec.bestScore))
    const dot = scoreText.indexOf('.')
    const bestSeq = items.find((i) => i.submissionId === rec.bestSubmissionId)?.seq ?? null
    /**
     * 卡片按**旧 → 新**排（列表接口是"最新在前"）：
     * 这样「第 1 次 … 第 N 次」从上往下数，与「最高得分从第 X 次产生」对得上。
     */
    const cards: CardView[] = items
      .slice()
      .sort((a, b) => a.seq - b.seq)
      .map((i) => ({
        seq: i.seq,
        scoreText: formatScore(i.score),
        /**
         * ⚠️ 老数据没有 parts ⇒ 传空对象给 renderParts：它会给出四个「— + 0%」的项，
         *    于是环画空、标签还在。**别传 null** —— 那会整块不渲染。
         */
        dims: renderParts(i.parts ?? ({} as ScoreParts)).map((d) => ({ label: d.label, pct: Math.round(d.pct) })),
        infoRows: checkInfoRowsOf({ createdAt: i.createdAt, attempts: i.seq }),
      }))
    const wordViews = renderWordColors(text, (rec.wordScores ?? []) as never)
    this.wordDetails = wordScoreDetailsOf(text, rec.wordScores ?? [], rec.words)
    return {
      loading: false,
      error: '',
      empty: false,
      scoreInt: dot < 0 ? scoreText : scoreText.slice(0, dot),
      scoreDec: dot < 0 ? '' : scoreText.slice(dot),
      scoreCls: scoreClassOf(scoreText),
      durationMs: Number(rec.bestDurationMs) || 0,
      submissionId: rec.bestSubmissionId ?? '',
      hasVoice: !!rec.audio || Number(rec.bestDurationMs) > 0,
      /** 原样交给 <sentence>：拆标点在组件里统一做（shared splitWordBlock） */
      sentenceParts: wordViews.map((w) => ({ lead: '', word: w.text, trail: '' })),
      sentenceVariants: wordViews.map((w) => wordVariantOf(w.variant)),
      subtitle: bestSubtitleOf(Number(rec.attempts) || items.length, bestSeq),
      rankText: bestRankTextOf(rec.rank, rec.participantCount),
      cards,
    }
  },

  /** 录音播不出来（被清理 / 断网）：把原因说出来，别让用户以为"点了没反应" */
  onVoiceError(e: WechatMiniprogram.CustomEvent) {
    const msg = String((e.detail as { message?: string } | undefined)?.message || '')
    if (msg) wx.showToast({ title: msg, icon: 'none' })
  },

  /** ⭐ 点词块 ⇒ 打开词级评分明细（与确认页共用 word-score-sheet；读被采纳那份的分） */
  onWordTap(e: WechatMiniprogram.CustomEvent<{ index?: number }>) {
    const i = Number((e.detail as { index?: number } | undefined)?.index)
    const detail = Number.isFinite(i) ? this.wordDetails[i] : undefined
    if (!detail) return
    this.setData({
      wordScore: { visible: true, detail, submissionId: this.data.submissionId },
    })
  },

  onWordScoreClose() {
    this.setData({ 'wordScore.visible': false })
  },

  /**
   * ⭐ 展示 / 隐藏自己的录音（PRD §7.17）。先反显目标值，写入服务端成功后才更新全局态；
   *    失败回滚，不能出现"界面关了、服务端还开着"的假象。
   */
  async onShowRecordingChange(e: WechatMiniprogram.CustomEvent<{ checked?: boolean }>) {
    if (this.data.visibilitySaving) return
    const next = e.detail?.checked === true
    const prev = this.data.showRecording
    if (next === prev) return
    this.setData({ showRecording: next, visibilitySaving: true })
    try {
      const res = await setRecordingVisibility(next)
      me.applyRecordingVisibility(res.showRecording)
      if (res.showRecording !== this.data.showRecording) {
        this.setData({ showRecording: res.showRecording })
      }
      wx.showToast({
        title: res.showRecording
          ? COPY.messages.pages.personalBestIndex.visibilityOn
          : COPY.messages.pages.personalBestIndex.visibilityOff,
        icon: 'none',
      })
    } catch {
      this.setData({ showRecording: prev })
      wx.showToast({ title: COPY.messages.pages.personalBestIndex.visibilityFailed, icon: 'none' })
    } finally {
      this.setData({ visibilitySaving: false })
    }
  },

  /** 分享最佳战绩：先弹统一的 action-sheet 选带不带语音；选定后由本页取 canvas 出卡。 */
  onShare() {
    const articleId = this.articleId || ''
    if (!articleId) return
    this.setData({ bestShare: { visible: true, articleId } })
  },

  onBestSharePick(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { articleId?: string; withVoice?: boolean }
    const articleId = String(d.articleId || this.articleId || '')
    if (!articleId) return
    if (d.withVoice === true && !this.data.showRecording) return
    shareBestRecordFromPage(this, articleId, d.withVoice === true)
  },

  onBestShareClose() {
    this.setData({ 'bestShare.visible': false })
  },

  /** 空态 / 错误态的「返回」：直接退这一页（首页还在栈底） */
  onBack() {
    const pages = getCurrentPages()
    if (pages.length > 1) wx.navigateBack({ delta: 1 })
    else wx.reLaunch({ url: '/pages/index/index' })
  },
})
