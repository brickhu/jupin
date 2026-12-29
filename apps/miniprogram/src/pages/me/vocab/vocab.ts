import { listVocab } from '../../../lib/api/client'
import { navPadTop } from '../../../lib/nav'
import { ROUTES, go } from '../../../lib/route'
import { buildVocabDeco, type DecoRow } from '../lib/vocab-deco'
import { examCountdownTextOf } from '../lib/vocab-exam'
import { COPY } from '../../../copy/zh-CN'

/**
 * ⭐ 生词本首页（用户 2026-12-14 设计稿的 pages/me/words/index）：
 *   · 中间是「生词小考」的两态：
 *       - 待完成：大数字 = 本次小考词数，灰字「个生词小考待完成」+「完成小考赚积分」；
 *       - 已完成：大数字 = 刚完成的小考词数，绿字「个生词小考已完成」+「下次小考：X小时Y分」倒计时；
 *       - 「随机抽查」始终在下面（extra：不改变小考周期；答对的词同样每个 2 积分，prd §7.6a）；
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
    dueCount: 0,
    masteredCount: 0,
    starting: false,
    /** 小考两态（服务端 vocabExamStateOf 算好） */
    examPhase: 'pending' as 'pending' | 'completed',
    /** 待完成=本次小考词数；已完成=刚完成的小考词数 */
    examCount: 0,
    /** 本地截止时刻（ms）：Date.now() + (nextExamAt - serverNow) */
    examDeadline: 0,
    /** 下次小考：X小时Y分 */
    countdownText: '',
    /** 倒计时定时器（不渲染） */
    timer: null as ReturnType<typeof setInterval> | null,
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

  onHide() {
    this.stopCountdown()
  },

  onUnload() {
    this.stopCountdown()
  },

  async onPullDownRefresh() {
    await this.load()
    wx.stopPullDownRefresh()
  },

  async load() {
    this.setData({ error: '', loading: !this.data.loaded })
    this.stopCountdown()
    try {
      const list = await listVocab()
      const exam = list.exam
      /** 用服务端的 serverNow 差算本地 deadline：手机时钟不准也不会算错 */
      const left = exam.phase === 'completed' && exam.nextExamAt !== null
        ? Math.max(0, exam.nextExamAt - exam.serverNow)
        : 0
      this.setData({
        loading: false,
        loaded: true,
        total: list.total,
        dueCount: list.dueCount,
        masteredCount: list.masteredCount,
        examPhase: exam.phase,
        examCount: exam.count,
        examDeadline: left > 0 ? Date.now() + left : 0,
        countdownText: '',
        decoRows: buildVocabDeco(list.items.map((i) => i.word)),
      })
      this.startCountdown()
    } catch (err) {
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.common.loadFailed })
    }
  },

  /** 已完成态每秒刷新剩余时间；到点重新拉一次（服务端会切成 pending） */
  startCountdown() {
    this.stopCountdown()
    if (this.data.examPhase !== 'completed' || this.data.examDeadline <= 0) return
    const tick = () => {
      const left = this.data.examDeadline - Date.now()
      if (left <= 0) {
        this.stopCountdown()
        this.setData({ countdownText: COPY.messages.common.zeroScore })
        void this.load()
        return
      }
      this.setData({ countdownText: examCountdownTextOf(left) })
    }
    tick()
    this.data.timer = setInterval(tick, 1000)
  },

  stopCountdown() {
    if (this.data.timer) {
      clearInterval(this.data.timer)
      this.data.timer = null
    }
  },

  onRetry() {
    void this.load()
  },

  /** 主按钮：待完成的小考 → due 小考（完成后结算饼干并重置 24h 倒计时） */
  onStart() {
    if (this.data.starting || this.data.examPhase !== 'pending' || this.data.examCount <= 0) return
    this.setData({ starting: true })
    void go(ROUTES.vocabReview.url + '?mode=due').finally(() => {
      this.setData({ starting: false })
    })
  },

  /** 随机抽查：extra，不计入小考周期；答对的词按每个 2 积分计 */
  onRandom() {
    if (this.data.starting || this.data.total - this.data.masteredCount <= 0) return
    this.setData({ starting: true })
    void go(ROUTES.vocabReview.url + '?mode=extra').finally(() => {
      this.setData({ starting: false })
    })
  },

  /** 底部「已添加 N 个生词」→ 生词列表 */
  onOpenList() {
    void go(ROUTES.vocabList.url)
  },
})
