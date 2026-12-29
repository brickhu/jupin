import {
  VOCAB_CARD_MAX_SENSES,
  type VocabReviewCard,
  type VocabReviewResult,
  type VocabSessionSettleResult,
} from '@jushuo/shared'

import { fetchVocabReview, settleVocabReview, submitVocabReview } from '../../../lib/api/client'
import { pointsFlowStep, DEFAULT_CONFIRM_TEXT } from '../../../lib/flashies-steps'
import * as me from '../../../lib/store'
import { waitForFlashies, type FlashiesFlowHandle } from '../../../lib/flashies-flow'
import type { FlashiesViewInput } from '../../../subpackages/flashies/components/flashies-three/view'
import { dictAudioSrcOfEntry, markDictWordKnown } from '../../../lib/audio/dict-audio'
import { speak } from '../../../lib/audio/tts'
import { navPadTop } from '../../../lib/nav'
import { playAudioUrl, stopAudio } from '../../../lib/playback'
import { playFeedbackSound } from '../../../lib/audio/play'
import { newRequestId } from '../lib/request-id'
import { ROUTES } from '../../../lib/route'
import { intervalTextOf, progressTextOf } from '../lib/vocab-view'
import { progressCellsOf, type ReviewResultRow } from '../lib/vocab-review-view'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 生词复习卡（prd §7.12）—— 「听发音 + 看中文，选英文」。
 *
 * 流程：取到期卡（最多 20）→ 一张一张答 → 答完立刻落库 → **整场结束后结算积分**。
 *
 * ⚠️⚠️ 四个不能省的行为：
 *   ① **即时提交**：每答一题就 POST，不攒到最后 —— 中途退出不丢已经答过的；
 *      但**积分不在答题时发**（整场完成后统一结算，用户 2026-12-23 定）；
 *   ② **提交失败留在当前卡**：给「重试」，不许静默跳过（否则曲线丢了）；
 *   ③ **对错以服务端为准**：端侧先给即时反馈，服务端返回后再以它覆盖（它才是权威）；
 *   ④ **复习只发积分、不发饼干**（prd §7.6a / §7.12）：结算成功且积分 > 0 时走**积分 Flash**
 *      （flashies-three 的 `points` 场景：自转的 3D 积分星，用户 2026-12-24 定）；
 *      积分 = 0（全错 / 没题）不弹，直接返回生词本。
 * ⚠️ 来源是「一键复习」还是「随便复习」决定进不进结算（`mode` 随每次提交带上）。
 * ⚠️ 自动播发音是这张卡的题面，不是锦上添花 —— 听不到就答不了，所以给显式播放钮兜底。
 */

type Phase = 'answering' | 'feedback' | 'done'

interface SessionState {
  mode: 'due' | 'extra'
  cards: VocabReviewCard[]
  index: number
  current: VocabReviewCard | null
  /** 卡片正面只画前两条义项（背面看全部） */
  frontSenses: string[]
  phase: Phase
  chosen: string
  correct: boolean
  /** 这一题是否已经成功落库 */
  submitted: boolean
  submitting: boolean
  submitError: string
  /** 服务端回来的结果（下次复习时间） */
  result: VocabReviewResult | null
  nextDueText: string
  answered: number
  correctCount: number
  /** 整场结算得到的积分（0 = 全错 / 没题） */
  pointsEarned: number
  progressText: string
  emptyText: string
  summaryText: string
  /** 是不是最后一张（WXML 里不写 `<` 比较） */
  isLast: boolean
  /** 这一张卡的答题用时（重试提交时复用，不能重算成 0） */
  elapsedMs: number
  /** 这一张卡的幂等键（重试复用；换卡换新的） */
  attemptId: string
  /** 整场复习的 id（取卡时生成；答题与结算都带它） */
  sessionId: string
  /** 每张卡的服务端对错（进度条 / 结果页用；null = 还没答） */
  results: Array<boolean | null>
  /** 整场结算结果（积分是一次性下发的） */
  settle: VocabSessionSettleResult | null
  settling: boolean
  settleError: string
}

function blankSession(mode: 'due' | 'extra'): SessionState {
  return {
    mode,
    cards: [],
    index: 0,
    current: null,
    frontSenses: [],
    phase: 'answering',
    chosen: '',
    correct: false,
    submitted: false,
    submitting: false,
    submitError: '',
    result: null,
    nextDueText: '',
    answered: 0,
    correctCount: 0,
    pointsEarned: 0,
    progressText: '',
    emptyText: '',
    summaryText: '',
    isLast: false,
    results: [],
    elapsedMs: 0,
    attemptId: '',
    sessionId: '',
    settle: null,
    settling: false,
    settleError: '',
  }
}

Page({
  data: {
    copy: COPY.pages.meVocabReview,
    navTop: 0,
    loading: true,
    error: '',
    /** 顶部「复习生词 (N)」 */
    navTitle: COPY.messages.common.reviewVocab,
    /** 进度条每格：success / error / current / pending */
    progressCells: [] as string[],
    /** 结果页：每张卡一行 */
    resultRows: [] as ReviewResultRow[],
    ...blankSession('due'),
  },

  /** 这一张卡是什么时候出现的（算答题用时） */
  shownAt: 0,
  /** 本页的会话状态快照（与 data 同源，避免模板里算） */
  session: blankSession('due'),
  /** flashies-three 积分到账全屏是否正在显示（页面侧标记：done / interrupt / failed 只收尾一次） */
  flashiesOpen: false,
  onLoad(options?: Record<string, string | undefined>) {
    this.setData({ navTop: navPadTop() })
    const mode = options?.mode === 'extra' ? 'extra' : 'due'
    this.session = blankSession(mode)
    this.setData({ mode })
    void this.load()
  },

  onUnload() {
    stopAudio()
    /** 页面已卸载：组件 detached 的 interrupt 不该再触发 navigateBack（正在离开），先收掉流程标记 */
    this.flashiesOpen = false
  },

  /** 切后台 / 跳走：收掉积分全屏 → 回生词本（积分已落账） */
  onHide() {
    if (this.flashiesOpen) this.onFlashiesInterrupt()
  },

  /** 取一次会话（due / extra），拿到卡后展示第一张 */
  async load() {
    this.setData({ loading: true, error: '' })
    try {
      const mode = this.data.mode === 'extra' ? 'extra' : 'due'
      const res = await fetchVocabReview(mode)
      const session = blankSession(res.mode)
      session.cards = res.cards
      session.results = new Array(res.cards.length).fill(null)
      session.sessionId = newRequestId('vocab-session')
      session.emptyText =
        res.mode === 'extra'
          ? COPY.messages.common.vocabEmptyHint
          : res.dueCount > 0
            /** 有到期词却拼不出卡：词典词条缺失（极少见），别把它说成"没有到期" */
            ? COPY.messages.pages.meVocabReview.load + res.dueCount + COPY.messages.pages.meVocabReview.load2
            : COPY.messages.pages.meVocabReview.load3
      this.session = session
      this.setData({
        loading: false,
        mode: res.mode,
        cards: res.cards,
        emptyText: session.emptyText,
        phase: res.cards.length === 0 ? 'done' : 'answering',
        navTitle: res.cards.length > 0 ? COPY.messages.pages.meVocabReview.load4 + res.cards.length + ')' : COPY.messages.common.reviewVocab,
        progressCells: [],
        resultRows: [],
        sessionId: session.sessionId,
        settle: null,
        settling: false,
        settleError: '',
      })
      if (res.cards.length > 0) this.showCard(0)
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.common.loadFailed })
    }
  },

  onRetry() {
    void this.load()
  },

  /** 展示第 i 张卡（唯一入口 —— 计时起点也在这里） */
  showCard(i: number) {
    const card = this.session.cards[i]
    if (!card) return
    this.shownAt = Date.now()
    this.session.index = i
    this.session.current = card
    this.session.frontSenses = card.senses.slice(0, VOCAB_CARD_MAX_SENSES)
    this.session.phase = 'answering'
    this.session.chosen = ''
    this.session.correct = false
    this.session.submitted = false
    this.session.submitting = false
    this.session.submitError = ''
    this.session.result = null
    this.session.nextDueText = ''
    this.session.elapsedMs = 0
    this.session.attemptId = newRequestId('vocab')
    this.session.progressText = progressTextOf(i, this.session.cards.length)
    this.session.isLast = i + 1 >= this.session.cards.length
    this.setData({
      index: i,
      current: card,
      frontSenses: this.session.frontSenses,
      phase: 'answering',
      chosen: '',
      correct: false,
      submitted: false,
      submitting: false,
      submitError: '',
      result: null,
      nextDueText: '',
      progressText: this.session.progressText,
      isLast: this.session.isLast,
      progressCells: progressCellsOf(
        this.session.cards.length,
        this.session.results,
        i,
        'answering',
      ),
    })
    this.playCurrent()
  },

  /** ⭐ 播某一个词的发音（题面 / 结果页的喇叭共用）—— 失败退回微信 TTS 插件 */
  async playCard(card: VocabReviewCard | null | undefined) {
    const word = card?.word ?? ''
    if (!word) return
    stopAudio()
    /** ⭐ 优先我们自己的静态副本，其次有道直连 */
    const url = await dictAudioSrcOfEntry(word, 1, card)
    try {
      if (url) {
        await playAudioUrl(url, COPY.messages.common.dictVoice, () => {})
        markDictWordKnown(word)
        return
      }
    } catch {
      /* fall through */
    }
    const src = await speak(word)
    if (src) await playAudioUrl(src, COPY.messages.common.pluginVoice, () => {})
  },

  async playCurrent() {
    await this.playCard(this.session.current)
  },

  onSpeak() {
    void this.playCurrent()
  },

  /** 结果页每一行的喇叭：播这一行的卡，不是 current */
  onSpeakResult(e: WechatMiniprogram.TouchEvent) {
    const i = Number((e.currentTarget.dataset as { index?: number }).index)
    void this.playCard(this.session.cards[i])
  },

  /**
   * 选了一个词。
   *
   * ⚠️ 选中即锁定（phase 转 feedback）—— 不让改答案：
   *    改答案会让"答对"变成一次点击比赛，记忆曲线也就没意义了。
   */
  async onPick(e: WechatMiniprogram.TouchEvent) {
    if (this.session.phase !== 'answering' || this.session.submitting) return
    const word = String((e.currentTarget.dataset as { word?: string }).word ?? '')
    const card = this.session.current
    if (!word || !card) return
    const elapsedMs = Math.max(0, Date.now() - this.shownAt)
    this.session.elapsedMs = elapsedMs
    /** 端侧先给即时反馈；服务端返回后以它为准（见 submitAnswer） */
    const correct = word === card.word
    this.session.chosen = word
    this.session.correct = correct
    this.session.results[this.session.index] = correct
    this.session.phase = 'feedback'
    this.setData({
      phase: 'feedback',
      chosen: word,
      correct,
      progressCells: progressCellsOf(
        this.session.cards.length,
        this.session.results,
        this.session.index,
        'feedback',
      ),
    })
    /** ⭐ 先停题面发音，再播对错反馈音（独立提示音实例，不叠在单词发音上） */
    stopAudio()
    playFeedbackSound(correct)
    await this.submitAnswer(word, elapsedMs)
  },

  /** 给失败重试按钮用：同一张卡、同一个选择、同一段用时 */
  onRetrySubmit() {
    const word = this.session.chosen
    if (!word || this.session.submitted || this.session.submitting) return
    void this.submitAnswer(word, this.session.elapsedMs)
  },

  /**
   * 落库（唯一写入口）。
   *
   * ⚠️ 成功后 `submitted=true`，**下一张按钮才出现**；
   *    失败则留在当前卡、把原因写出来，让用户点「重试」。
   * ⚠️ 答完不自动跳下一张：用户要看背面（音标 / 例句 / 助记）。
   */
  async submitAnswer(chosen: string, elapsedMs: number) {
    const card = this.session.current
    if (!card || this.session.submitting) return
    this.session.submitting = true
    this.setData({ submitting: true, submitError: '' })
    try {
      const res = await submitVocabReview(
        card.word,
        chosen,
        elapsedMs,
        this.session.mode,
        this.session.attemptId,
        this.session.sessionId,
      )
      /** 服务端才是对错的权威（端侧那一下只是即时反馈） */
      this.session.correct = res.correct
      this.session.results[this.session.index] = res.correct
      this.session.result = res
      this.session.submitted = true
      this.session.submitting = false
      this.session.answered += 1
      if (res.correct) this.session.correctCount += 1
      this.session.nextDueText = intervalTextOf(res.intervalDays)
      this.setData({
        submitting: false,
        submitted: true,
        correct: res.correct,
        result: res,
        nextDueText: this.session.nextDueText,
        answered: this.session.answered,
        correctCount: this.session.correctCount,
        progressCells: progressCellsOf(
          this.session.cards.length,
          this.session.results,
          this.session.index,
          'feedback',
        ),
      })
    } catch (err) {
      this.session.submitting = false
      this.setData({
        submitting: false,
        submitError: (err as Error).message || COPY.messages.pages.meVocabReview.submitAnswer,
      })
    }
  },

  /** 下一张；最后一张 → **先看本次汇总**（结算在汇总页点「完成复习」才触发） */
  onNext() {
    if (!this.session.submitted || this.session.submitting || this.session.settling) return
    const next = this.session.index + 1
    if (next < this.session.cards.length) {
      this.showCard(next)
      return
    }
    this.showResult()
  },

  /**
   * ⭐ 单次复习汇总（用户 2026-12-14 设计稿 pages/me/words/result）：
   *    每张卡 + 对错列表 + 正确/错误计数；**还没结算积分**。
   */
  showResult() {
    this.session.phase = 'done'
    const resultRows: ReviewResultRow[] = this.session.cards.map((c, i) => ({
      index: i + 1,
      word: c.word,
      correct: this.session.results[i] === true,
      audio: c.audio,
    }))
    this.setData({
      phase: 'done',
      resultRows,
      answered: this.session.answered,
      correctCount: this.session.correctCount,
      progressCells: progressCellsOf(
        this.session.cards.length,
        this.session.results,
        this.session.index,
        'done',
      ),
    })
  },

  /**
   * ⭐ **整场结束 → 结算积分**（用户 2026-12-23 定，prd §7.6a / §7.12）。
   *
   * ⚠️ 结算失败**不离开**：留在汇总页、按钮变「重试结算」—— 否则这一场的积分就永久丢了。
   * ⚠️ 积分 > 0 才弹 **积分 Flash**（pointsFlowStep，3D 自转积分星；用户 2026-12-24 定：
   *    每次增加积分都弹）。积分 = 0（全错 / 没题）不弹，直接回生词本。
   * ⚠️ 入账数字以服务端返回的 `pointsEarned` 为准。
   */
  async settleAndFinish() {
    if (this.session.settling) return
    this.session.settling = true
    this.setData({ settling: true, settleError: '' })
    try {
      const res = await settleVocabReview(this.session.sessionId)
      this.session.settle = res
      this.session.pointsEarned = res.pointsEarned
      this.session.settling = false
      /** ⭐ 先用服务端总额更新端侧余额，再弹积分 Flash / 离开（返回个人页也立即可见） */
      me.applyPointsTotal(res.pointsTotal)
      this.setData({ settling: false, pointsEarned: res.pointsEarned })
      if (res.pointsEarned > 0) {
        this.showPointsFlashies(res.pointsEarned, res.pointsTotal)
        return
      }
      this.leaveAfterSettle()
    } catch (err) {
      this.session.settling = false
      this.setData({
        settling: false,
        settleError: (err as Error).message || COPY.messages.pages.meVocabReview.settleAndFinish,
      })
    }
  },

  /**
   * 结算后的积分到账全屏（flashies-three 命令式 API）：
   *   · 视图来自共享的 pointsFlowStep(points, total)（配色 / 场景 / 步骤只在这一处给出，文案在 `copy/zh-CN.ts`；总额取服务端 pointsTotal），cursor 只给 `第 1 步`；
   *   · 单屏：show → clicked（组件已锁 loading）→ hide → done → 回生词本；
   *   · 中断（切后台 / 跳走）→ hide 收层，积分已落账，同样回生词本。
   *   · 分包异步化：flashies-three 在 `subpackages/flashies`；等占位替换成真组件后再 show。
   */
  showPointsFlashies(points: number, total: number) {
    const step = pointsFlowStep(points, total)
    const view: FlashiesViewInput = {
      cursor: COPY.messages.common.step1,
      title: step.title,
      desc: step.content || '',
      scene: step.scene,
      theme: step.theme,
      actions: [{ key: step.key || 'points', label: step.confirm?.text || DEFAULT_CONFIRM_TEXT }],
    }
    this.flashiesOpen = true
    /** 等分包里的真组件就绪再 show；等待期间被中断（flashiesOpen→false）就放弃，不挂起 */
    void waitForFlashies(this, { alive: () => this.flashiesOpen }).then((flow) => {
      if (!this.flashiesOpen) return
      let shown = false
      try { shown = !!flow && flow.show(view) } catch (e) { console.warn('[flashies-three] show 异常:', e) }
      if (!shown) this.finishFlashiesLeave()
    })
  },

  /** 积分屏只有一屏：点了按钮 → hide（组件已锁 loading），离场播完 done 才离开 */
  onFlashiesClicked(e: WechatMiniprogram.CustomEvent) {
    if (!this.flashiesOpen) return
    const key = String(((e.detail || {}) as { actionKey?: string }).actionKey || '')
    if (key && key !== 'points') return
    const flow = this.selectComponent('#flashies-flow') as unknown as FlashiesFlowHandle | null
    let hidden = false
    try { hidden = !!flow && !!flow.hide() } catch (e) { console.warn('[flashies-three] hide 异常:', e) }
    if (!hidden) this.finishFlashiesLeave()
  },

  /**
   * flashies-three 上报 failed：参数 / 挂载失败 = 积分已结算，不再挂住，直接回生词本。
   * render（转场启动异常）：组件时钟会走完这一屏，只记日志不提前离开。
   */
  onFlashiesFailed(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { stage?: string; error?: string }
    console.warn('[flashies-three] failed:', d.stage || '', d.error || '')
    if (d.stage === 'render') return
    this.finishFlashiesLeave()
  },

  /** 离场播完（done）：回生词本（本次复习完成） */
  onFlashiesDone() {
    this.finishFlashiesLeave()
  },

  /** flashies 被中断（切后台 / 跳走 / 组件销毁）：积分已经落账，收起弹层 → 回生词本 */
  onFlashiesInterrupt() {
    if (!this.flashiesOpen) return
    const flow = this.selectComponent('#flashies-flow') as unknown as FlashiesFlowHandle | null
    try { flow?.hide?.() } catch (e) { /* 收尾尽力而为 */ }
    this.finishFlashiesLeave()
  },

  /** done / interrupt / failed 共用收尾：只走一次，避免重复 toast + navigateBack */
  finishFlashiesLeave() {
    if (!this.flashiesOpen) return
    this.flashiesOpen = false
    this.leaveAfterSettle()
  },

  /** 汇总页的「完成复习」：才触发整场结算（积分一次性入账） */
  onFinishReview() {
    if (this.session.phase !== 'done' || this.session.cards.length === 0) return
    void this.settleAndFinish()
  },

  /** 结算完成（或没有积分可弹）→ 回上一页；失败留在汇总页 */
  leaveAfterSettle() {
    wx.showToast({
      title: this.session.pointsEarned > 0 ? COPY.messages.pages.meVocabReview.leaveAfterSettle + this.session.pointsEarned + COPY.messages.pages.meVocabReview.leaveAfterSettle2 : COPY.messages.pages.meVocabReview.leaveAfterSettle3,
      icon: 'none',
    })
    this.onBack()
  },

  /** 0 到期时的兜底：换成随便复习 */
  onExtra() {
    this.session = blankSession('extra')
    this.setData({ mode: 'extra', phase: 'answering', cards: [], current: null })
    void this.load()
  },

  onBack() {
    wx.navigateBack({
      delta: 1,
      fail: () => wx.reLaunch({ url: ROUTES.vocab.url }),
    })
  },
})
