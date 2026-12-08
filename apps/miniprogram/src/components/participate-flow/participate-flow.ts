import { invalidateParticipation } from '../../lib/item-cache'
import { ENERGY_PER_CHALLENGE, isEnergyPassActive, plainWordsOf } from '@jushuo/shared'

import { fetchArticleContent } from '../../lib/content'

import {
  ApiError,
  confirmSubmission,
  fetchSubmissionAudio,
  fetchSubmissionStatus,
  submitReading,
} from '../../lib/api/client'
import { newAttemptId, uploadAudio } from '../../lib/api/upload'
import { newRequestId } from '../../lib/request-id'
import { playAudioUrl, stopAudio } from '../../lib/audio/play'
/**
 * ⚠️ **用户录音统一走 Web Audio 旁路通道**（用户 2026-12-07）：
 *    与句子标准音共用音频时钟但互不影响；低版本回退到 InnerAudioContext。
 */
import {
  playVoice,
  setVoiceEndedHandler,
  stopVoice,
  webAudioAvailable,
} from '../../lib/audio/webaudio'
import {
  clearParticipate,
  loadParticipate,
  saveParticipate,
  type ParticipateCache,
} from '../../lib/participate-cache'
import { AUTH_RETRY_HINT, ensureAuthed, refreshMe } from '../../lib/auth'
import { openEnergyPage } from '../../lib/challenges'
import { getState } from '../../lib/store'
import { displayScoreOf, recordStateOf, type PendingSubmission, type RecordState } from '../../lib/record-state'

/**
 * ⭐ 服务端判「这次不算朗读」的三个错误码（与 `engines/types.ts` + `checkValidity` 对齐）。
 * ⚠️ 它们都是**400**、都**没写库** ⇒ 端侧统一处理：回浏览态 + 清本地录音。
 */
const INVALID_CODES = ['VOICE_NOT_DETECTED', 'AUDIO_QUALITY_LOW', 'CONTENT_MISMATCH']

/**
 * ⭐⭐ **participate-flow —— 一次"参与"的完整编排**（prd §7.2，用户 2026-10 定）。
 *
 * ## 为什么要它
 *
 * 首页的 `lg` 卡要**原地参与**，所有出分与成绩展示都在首页的弹层里 ——
 * 两条路的流程**一模一样**：弹 recorder → 漏读粗筛 → energy-tips → 提交轮询 → 出分面板 → 确认。
 * ⭐ 各写一份必然长歪（而且"确认才结算"这种口径错一处就是数据问题）⇒ **编排只此一处**。
 *
 * ## 它自己就是那三块浮层的宿主
 *
 * `recorder`（录音）/ `energy-tips`（能量）/ `score-panel`（出分）都在它的 WXML 里，
 * ⚠️ 所以**宿主页面只需要**：① 放一个 `<participate-flow>`；② 点麦时调 `open()`；
 * ③ 听 `state` 事件把状态喂给卡片。**页面里没有一行录音/提交代码**。
 *
 * ## ⚠️⚠️ 状态是「端侧缓存 + 服务端」拼出来的，不是内存里的一次快照
 *
 * | 态 | 来源 |
 * |---|---|
 * | `recoded` | **端侧缓存**（那段没提交的录音） |
 * | `checking` / `scored` | 端侧缓存的 submissionId + **服务端**轮询回来的 status/confirmed |
 * | `retry` / `try` | **服务端**参与记录（宿主通过 `bestScore` 传进来） |
 *
 * ⚠️ 出分那一刻用户可能**不在这个页面上**（甚至关掉小程序）——
 *    所以"未确认的那一把"必须能在下次进来时**重新拼出来**（见 lib/participate-cache.ts）。
 */
/** 不该走 setData 的内部状态（见下面 data.scratch 的说明） */
interface Scratch {
  /** 这一句的端侧缓存（录音 + 幂等键 + submissionId） */
  cache: ParticipateCache | null
  /** 这一把的分数（`scored` 态显示它，还没写进战绩） */
  pendingScore: number | null
  /** 本会话已经真正拿到结果的 submissionId（空 = 还没拿到） */
  resultOf: string
  /** 已经自动弹过面板的 submissionId */
  popped: string
  /** 这一把录音的时长（服务端结果里给的，比本地缓存准） */
  pendingDurationMs: number
  /**
   * ⭐ 这一把录音的**波形质量**（录音器在 done 里给的）：净说话时长 / 峰值。
   * ⚠️ 只在当前会话里有意义（从缓存恢复的录音拿不到）⇒ 拿不到就只按时长判。
   */
  quality: { voicedMs: number; peakRms: number } | null
  pollTimer: ReturnType<typeof setInterval> | null
  pollCount: number
  /**
   * ⭐ 战绩**刚被刷新**、正等着新的 bestScore 回来做数字滚动（见 rollScore）。
   * ⚠️ 它只由 `onPanelConfirm` 置上 —— 别的路径（换页、普通广播）不该触发滚动。
   */
  awaitRoll: boolean
  /** 上一次看到的战绩分（用来判断"这次真的刷新了吗"） */
  prevBest: number | null
  /** 提交在飞（上传/评分中）—— 期间 bestScore 的抖动**不许**把状态拉回 recoded */
  submitting: boolean
  /** 本会话刚提交（出分要自动进 checked，而不是只给待确认胶囊） */
  justSubmitted: boolean
  /** 抹除确认框是否开着（防重入） */
  confirmOpen: boolean
  /** 播放序号（作废在飞的取音） */
  playSeq: number
  /** 滚动动画的会话令牌 —— 换句子/重录时把在跑的那一段打断（见 rollScore） */
  rollToken: number
}

/**
 * ⚠️ 分数一律 **1 位小数**（与 `shared` 的 `formatScore` 同一口径）——
 *    动画中间帧也一样：那个值会被直接画到卡片上。
 */
function round1(v: number): number {
  return Math.round(v * 10) / 10
}

/**
 * ⭐⭐ **数字滚动的时长与帧间隔** —— 照搬朗读页那份**已经调过**的实现
 * （`pages/reading` 的 `ROLL_MS` / `ROLL_FRAME_MS`，那一页整体废弃时把它留在这里了）。
 *
 * ⚠️ 600ms：短了看不清"在涨"，长了就变成拖时间（**产品给的区间是 500–700ms**）。
 * ⚠️ 16ms ≈ 60fps：用 `setTimeout` 逐帧推进、**不引任何动画库** ——
 *    小程序端没有可靠的 `requestAnimationFrame` 等价物，而这点计算量足够小。
 */
const ROLL_MS = 600
const ROLL_FRAME_MS = 16

/** 提交之后多久问一次状态 */
const POLL_MS = 1500
/** 最多问这么多次（之后不再自动问；用户可以手动重试，状态仍在，见 prd） */
const POLL_MAX = 80
/** 录音短于这个时长直接判"没读"（绝对下限；再和标准音比一次） */
const MIN_RECORD_MS = 1500

Component({
  properties: {
    /** 当前这一句 */
    articleId: { type: String, value: '' },
    /** 正文 —— 粗筛要词数（⚠️ 不能只看词表：词表为空时静音自停会静默失效） */
    text: { type: String, value: '' },
    /** 标准音时长（毫秒）—— 录音面板的静音自停与粗筛都用它 */
    stdDurationMs: { type: Number, value: 0 },
    /** 服务端参与记录里的战绩分（< 0 = 明确没参与过）—— 由宿主从 store 传进来 */
    bestScore: { type: Number, value: -1 },
    /**
     * ⭐ 内联模式：录音/出分**不画自己的浮层**，改由宿主页面画整屏四态。
     *    首页用 true；竞技场详情页仍用 false（浮层）。
     */
    inline: { type: Boolean, value: false },
  },

  data: {
    // ── 录音面板 ──
    recorderVisible: false,
    /**
     * 录音面板的逐词音标（`{ text, ipa }[]`）—— 打开面板时**异步**取（有会话缓存）。
     * ⚠️ 拿不到就空数组：面板退回整句纯文本，录音照常开始。
     */
    recWords: [] as Array<{ text: string; ipa: string }>,
    // ── 粗筛/错误提示（本地小面板，不是组件：它只属于这条流程）──
    // ── 出分面板 ──
    panelVisible: false,
    panelState: 'update' as 'update' | 'keep',
    panelScore: 0,
    panelPrev: -1,
    panelParts: null as unknown,
    panelText: '',
    panelWords: [] as unknown[],
    panelCookies: -1,
    /** 这一把录音的时长（面板头部显示成 00:23） */
    panelDurationMs: 0,
    /**
     * ⭐ 词数 —— 录音面板的**静音自停**要用它。
     * ⚠️⚠️ 必须由**正文**兜底算出来：`autoStopAfter` 的第一条就是 `wordCount <= 0 ⇒ false`，
     *    而词表为空时它就是 0 ⇒ **自动结束静默失效**（真实事故：那条文章的 words 是 []）。
     */
    wordCount: 0,
    /** 当前状态（宿主拿去喂卡片） */
    state: 'try' as RecordState,
    /** 参与区显示的分数（< 0 = 不显示） */
    score: -1,
    /**
     * ⚠️ 不走 setData 的内部状态（放 data 只为有个类型明确的家）。
     * ⚠️ 也**不能**用自定义实例字段：小程序的 TS 会因此把 methods 全推成可选。
     */
    scratch: {
      cache: null,
      pendingScore: null,
      /**
       * ⭐ **本会话已经真正拿到结果**的那一把（submissionId）。
       * ⚠️⚠️ 它是 `scored` 与 `checking` 的**唯一**分界 —— 缓存里只有 submissionId 时
       *    **不许**假设已出分（那正是「点完能量就冒出历史最高分」的根因之一）。
       */
      resultOf: '',
      /** 这一把的结果面板已经自动弹过了吗 —— 避免每次进页面都弹一次 */
      popped: '',
      pendingDurationMs: 0,
      quality: null,
      pollTimer: null,
      pollCount: 0,
      awaitRoll: false,
      prevBest: null,
      rollToken: 0,
      submitting: false,
      /** 抹除确认框是否开着（防重入） */
      confirmOpen: false,
      /** 播放序号：开始新录音/丢弃时自增 ⇒ 在飞的取音回来也不再播 */
      playSeq: 0,
      /**
       * ⭐ 这一把是**本会话刚提交**的（用户还在页面上）——
       *    出分时要自动进 checked；上次退出遗留的那把则只显示「待确认测评」胶囊。
       */
      justSubmitted: false,
    } as Scratch,
  },

  observers: {
    /** 换句子 ⇒ 重新拼一次状态（首页会在多张卡之间切换） */
    'articleId, bestScore'() {
      // 换句子 ⇒ 上一句的音标立刻作废（否则新句子上会挂着旧词的音标）
      this.setData({ wordCount: plainWordsOf(this.data.text ?? '').length, recWords: [] })
      /**
       * ⚠️ **提前**取词表（不等点麦）：打开面板那一刻才发请求的话，
       *    前几百毫秒的录音面板是没有音标的（看起来像"音标没做出来"）。
       *    这里在句子切换时就拉一次，点麦时通常已经命中会话缓存。
       */
      void this.loadRecWords()
      /**
       * ⚠️⚠️ 提交在飞时，页面的参与状态刷新会把 `bestScore` 短暂改一下 ⇒
       *    这个观察者会调 `restore()`，而此刻缓存里**还没有 submissionId**
       *    ⇒ 状态被拉回 recoded（就是「checking 闪一下变 recorded」的根因）。
       *    ⇒ 提交期间直接忽略这次观察者。
       */
      if (this.data.scratch.submitting) return
      /**
       * ⭐⭐ **战绩刷新 ⇒ 数字滚上去**（用户 2026-10-15 定：点更新、弹窗关掉之后，
       *    卡片上那个战绩数字要有数字动画）。
       *
       * ⚠️⚠️ 触发的**唯一条件**是「上一次确认之后，战绩**真的出现/变了**」：
       *    · `awaitRoll` 只由 `onPanelConfirm` 置上（别的路径不滚 —— 换页/普通广播都不该动）；
       *    · 且 `prev === null`（**这一句上第一次有战绩**）**或** `next > prev`（破了纪录）。
       *      ⚠️ 记录只增不减 ⇒ "没超越"时值不变 ⇒ 不滚。
       *    ⚠️ **首次必须也滚**（用户 2026-10-15 明确要求）：那一刻 `prev` 是 null，
       *      而 `rollScore` 本来就是**从 0 滚到最终值** ⇒ 正好是"这个数字第一次出现"该有的样子。
       *      只写 `next > prev` 的话会漏掉它（`null > x` 永远不成立）。
       *    ⚠️ 少了任一条，就会出现"我没破纪录，数字却在我眼前涨了一截"这种假喜报。
       */
      const next = Number(this.data.bestScore)
      const prev = this.data.scratch.prevBest
      /** ⚠️ 用直接 `if` 收窄 `prev`（写成 `const roll = … && prev !== null` 再传进
       *  `rollScore(from: number)` 是不行的 —— TS 不会跨那个布尔变量收窄，
       *  而那一处类型错会让**整个** `this` 的推断崩掉，满屏 "possibly undefined"） */
      if (this.data.scratch.awaitRoll && (prev === null || next > prev)) {
        this.data.scratch.awaitRoll = false
        /**
         * ⚠️⚠️ **观察者里不许 `return` 一个值**（写成 `return this.rollScore(...)` 就中招）：
         *    微信把 `observers` 的类型定成 `=> void`，返回非空表达式会**让整个
         *    Component 字面量的 `this` 类型推断崩掉** —— 症状是**满屏 37 条
         *    「Cannot invoke an object which is possibly 'undefined'」**（`this.restore` /
         *    `this.stopPoll` / `this.precheck` 全都报），**指不到真正的那一行**。
         *    ⇒ 一律"先调用、再空 `return`"。
         */
        this.rollScore(next)
        return
      }
      this.data.scratch.awaitRoll = false
      this.restore('best')
    },
  },

  lifetimes: {
    attached() {
      this.setData({ wordCount: plainWordsOf(this.data.text ?? '').length })
      this.restore('attach')
    },
    detached() {
      this.stopPoll()
    },
  },

  methods: {
    // ── 状态拼装 ───────────────────────────────────────────────
    /**
     * ⭐ 从「端侧缓存 + 服务端战绩」重新拼出五态之一。
     * ⚠️ 每一处会改变状态的地方（录完 / 提交 / 出分 / 确认）都要调它 ——
     *    状态是**拼**出来的，不是一步步改出来的（改出来就会漏一条路径）。
     */
    restore(why = '') {
      const articleId = this.data.articleId
      if (!articleId) return
      const cache = loadParticipate(articleId)
      this.data.scratch.cache = cache

      const best = Number(this.data.bestScore)
      const bestScore = best >= 0 ? best : null

      /**
       * ⚠️⚠️ **缓存里只有 submissionId 时，绝不假设「已出分」**（2026-10-15 修的真实 bug）。
       *
       *    原来这里写死 `status: 'scored'` ⇒ 点完能量确认、submissionId 刚落库那一刻，
       *    状态机立刻判成 `scored` ⇒ 卡片显示「分数 + ›」，而那个分数还是**历史最高**
       *    （见 displayScoreOf 的说明）。用户看到的是一把**还没跑完**的检测，
       *    配上一个不属于它的分。
       *
       *    ⇒ 判据只能是「**本会话真的拿到结果了吗**」：
       *       · 拿到了（`scratch.resultOf` 就是它）⇒ `scored`
       *       · 没拿到 ⇒ `scoring` ⇒ 状态是 **`checking`（转圈）** —— 这才是提交后该有的样子
       *    ⚠️ 于是「上次离开时还没结清的那一把」进来时也是 `checking`，
       *       轮询一次之后自然落成 `scored` / `failed`（多一次请求，换的是**不撒谎**）。
       */
      const knownResult = this.data.scratch.resultOf
      const pending: PendingSubmission | null =
        cache && cache.submissionId
          ? {
              submissionId: cache.submissionId,
              status: knownResult === cache.submissionId ? 'scored' : 'scoring',
              confirmed: cache.confirmed,
            }
          : null

      const state = recordStateOf({
        bestScore,
        hasPendingRecording: Boolean(cache && cache.audioPath && !cache.submissionId),
        pending,
      })

      const score = displayScoreOf(state, {
        bestScore,
        pendingScore: this.data.scratch.pendingScore,
      })

      this.setData({ state, score: score === null ? -1 : score })
      this.noteBest(bestScore)
      /** ⭐ 本会话刚提交、现在出分了 ⇒ fresh=true（页面据此自动进 checked） */
      const freshScored = state === 'scored' && this.data.scratch.justSubmitted
      if (freshScored) this.data.scratch.justSubmitted = false
      this.emitState(state, score, freshScored)

      /** 有在路上的提交 ⇒ 接着问（可能上次离开时还没出分） */
      /**
       * ⚠️ 进页面时补问上一次没结清的那一把 —— 照常轮询。
       *    结果一到就弹面板（见 applyResult 的说明）：新首页没有「分数 + ›」那个入口，
       *    不弹的话用户永远确认不了这一把。
       */
      if (pending && !cache?.confirmed && this.data.state === 'checking') this.startPoll()
    },

    /**
     * ⭐ 把状态报给宿主（卡片不自己算状态）。
     * ⚠️ 一起给**我那段录音的时长** —— 参与区那颗试听要显示成 00:33（设计稿 539:871）。
     *    优先用"这把结果里的时长"（服务端记录的），否则用本地缓存里那段录音的。
     */
    emitState(state: RecordState, score: number | null, fresh = false) {
      const durationMs = this.data.scratch.pendingDurationMs || this.data.scratch.cache?.durationMs || 0
      this.triggerEvent('state', {
        articleId: this.data.articleId,
        state,
        score: score === null ? -1 : score,
        durationMs,
        /**
         * ⭐ `fresh` = **这一次**提交刚发生在当前会话里（用户刚点完 ✓）。
         * ⚠️ 进页面时"补问上一次没结清的那一把"是 checking 但 fresh=false ——
         *    首页据此**不**弹整页「口语测评中」（那个 loading 只属于刚提交的那一下）。
         */
        fresh,
      })
    },

    /**
     * 记下"上一次看到的战绩分" —— **只有这里写**（滚动判据读它，见观察者）。
     * ⚠️ `-1` 是宿主的哨兵值（= 没有战绩）⇒ 落成 null。
     */
    noteBest(best: number | null) {
      this.data.scratch.prevBest = best === null || best < 0 ? null : best
    },

    /**
     * ⭐⭐ **战绩数字滚动**（用户 2026-10-15 定：点更新、弹窗关掉之后，卡片上那个战绩数字
     *     要有数字动画）。
     *
     * ⚠️⚠️ 形态**照搬朗读页那份已经调过的实现**（`ROLL_MS = 600` / 16ms 帧 / ease-out cubic /
     *    **从 0 滚到最终值** / 末帧无条件写精确值）—— 那一页整体废弃时我把它一起删了、
     *    然后自己编了个"从旧值补间"的版本，被用户当场否掉。**别再自己编时长和曲线**。
     *
     * ⚠️ 为什么在流程里做，而不是给卡片写一套动画：卡片显示的那个分数
     *    **本来就是流程 emit 的** —— 连续 emit 中间值，卡片自然就动起来了。
     *    在组件里再写一遍，等于同一件事做两遍（还会跟状态机抢这个数）。
     *
     * ⚠️⚠️ **必须能被打断**：换句子、用户又录了一把、或又确认了一次 ⇒ `rollToken` 一变就停。
     *    不停的话，旧动画会把一个**过期的分数**写回卡片（"数字自己跳回去"）。
     * ⚠️ 最后一帧**精确落在目标值**上（别停在 84.7 —— 那比不动还糟）。
     */
    rollScore(to: number) {
      const token = ++this.data.scratch.rollToken
      const startedAt = Date.now()
      const flow = this
      /**
       * ⚠️⚠️ **必须是函数声明**（不能写成 `const tick = () => {… setTimeout(tick) }`）——
       *    自引用箭头函数推不出自己的类型，那一处推断失败会让**整个 Component
       *    字面量的 `this` 类型崩掉**（满屏 "possibly undefined"，指不到真凶）。
       */
      function tick(): void {
        /**
         * ⚠️ 判活：销毁 / 换句子 / 又确认了一次 ⇒ 立刻停。
         *    不停的话它会往**已经换掉的界面**上继续写分数（"数字自己跳回去"）。
         */
        if (flow.data.scratch.rollToken !== token) return
        /**
         * ⚠️ 用**墙上时钟**算进度（不是"第几帧"）：定时器抖动不会让动画变慢或变快。
         */
        const t = Math.min(1, (Date.now() - startedAt) / ROLL_MS)
        const done = t >= 1
        /** ⭐ ease-out cubic：开头快、结尾慢 —— 用户对"最后停在哪个数"最敏感 */
        const k = 1 - Math.pow(1 - t, 3)
        /**
         * ⚠️⚠️ **从 0 滚到最终值**，不是"从旧战绩过渡到新战绩"（用户 2026-10-15 明确否掉了后者）。
         * ⚠️⚠️ **末帧无条件写精确值** —— 不能用缓动算出来的近似值：
         *    四舍五入会让 89.46 停在 89.4，而服务端给的是 89.5，
         *    "动画结束时差 0.1"是最不该有的错（朗读页那份实现里就写着这条）。
         * ⚠️ 每一帧都 `round1`：这个值会被直接画到卡片上，浮点就是 `79.43333333`。
         */
        const shown = done ? to : round1(to * k)
        flow.setData({ state: 'retry', score: shown })
        flow.emitState('retry', shown)
        if (done) flow.noteBest(to)
        else setTimeout(tick, ROLL_FRAME_MS)
      }
      tick()
    },

    // ── ① 点麦 ────────────────────────────────────────────────
    /** ⭐ 宿主在用户点了参与区那颗麦/胶囊时调它 */
    open() {
      if (!this.data.articleId) return
      const cache = loadParticipate(this.data.articleId)
      /** ⚠️ 已经有一段没提交的录音时不重录（那是"重录"那条路，见 onRedo） */
      if (cache && cache.audioPath && !cache.submissionId) return
      this.setData({ recorderVisible: true })
      /** ⚠️ 不 await：录音**立刻开始**，音标晚几百毫秒出现即可（缓存命中时是同步的） */
      void this.loadRecWords()
      /**
       * ⚠️⚠️ 提交在飞时，页面的参与状态刷新会把 `bestScore` 短暂改一下 ⇒
       *    这个观察者会调 `restore()`，而此刻缓存里**还没有 submissionId**
       *    ⇒ 状态被拉回 recoded（就是「checking 闪一下变 recorded」的根因）。
       *    ⇒ 提交期间直接忽略这次观察者。
       */
      if (this.data.scratch.submitting) return
    },

    /**
     * 取这一句的词表（音标）—— 走 `fetchArticleContent` 的会话缓存：
     * 从竞技场页进来的通常已缓存，首页则是一次详情请求。
     * ⚠️ 失败静默：音标没有就不显示，绝不拦住录音。
     */
    async loadRecWords() {
      const id = this.data.articleId
      if (!id) return
      try {
        const detail = await fetchArticleContent(id)
        // 期间换了句子 / 关了面板 ⇒ 丢掉这次结果
        if (this.data.articleId !== id) return
        const words = (detail.words ?? [])
          .map((w) => ({
            text: String(w.text ?? ''),
            ipa: String(w.ipa ?? ''),
            /** ⭐ 音节分块（录音面板按音节显示用）；没有就整词一块 */
            syllables: Array.isArray(w.syllables) ? w.syllables.map((x) => String(x ?? '')) : undefined,
          }))
          .filter((w) => w.text !== '')
        this.setData({ recWords: words })
      } catch {
        /* 音标是锦上添花：拿不到就退回整句纯文本 */
      }
    },

    /**
     * ⭐ 宿主「重录」按钮：**清掉当前录音并立刻开始新的一次录音**（不弹确认框）。
     * ⚠️ 与 onRedo 的区别：onRedo 是"放弃回浏览态"，这里是"清掉→直接重录"。
     */
    restartRecording() {
      /** ⚠️ 开新录音前作废所有在飞的播放 */
      this.data.scratch.playSeq++
      /** ⚠️ 重录不弹「录音已清除」toast ⇒ 丢弃时静默（notify=false） */
      this.discardRecording(false)
      this.open()
    },

    /** `recoded` 的 ↺ —— 重录：丢掉旧那段再录（⚠️ 幂等键也跟着换新，因为文件变了） */
    onRedo() {
      const articleId = this.data.articleId
      if (!articleId) return
      /**
       * ⚠️ `↺` 只在 `recoded` 出现，但这里是**流程自己的不变量**：
       *    `checking` 那一段已经交上去在云里算了，丢弃它没有意义 —— 谁调都不许。
       */
      if (this.data.state !== 'recoded') return
      /** ⚠️ 防重入：确认框开着时再点不叠第二个 */
      if (this.data.scratch.confirmOpen) return
      this.data.scratch.confirmOpen = true

      wx.showModal({
        title: '抹除录音',
        content: '你确认抹除掉刚才录制的这一段语音吗？',
        confirmText: '确认',
        cancelText: '取消',
        complete: () => {
          this.data.scratch.confirmOpen = false
        },
        success: (r) => {
          if (r.confirm) this.discardRecording()
        },
      })
    },

    /**
     * ⭐⭐ **`↺` = 放弃这一把，回到大 `try` / `retry` 态**。
     *
     * ⚠️⚠️ **顺序是有讲究的：先问一次 → 确认后清掉 → 回到 `try`/`retry`**，
     *    **不**自动开录音面板。两个理由：
     *    ① 清掉那段录音**不可撤销** ⇒ 不问一次，手一抖就没了；
     *    ② 它是"**我不想录了**"的唯一落脚点 ⇒ 否则用户只能退页面。
     *    要录，用户自己点那颗麦克风（`try`/`retry` 上唯一显眼的动作）。
     *
     * ⚠️ 服务端那一行**不动**：`scored` 放弃之后它永远停在未确认、音频也不清理
     *    —— 这正是 prd §7.2「永不确认 ⇒ 永远停在 scored」。这里清的只是**本机这一份**。
     */
    discardRecording(notify = true) {
      const articleId = this.data.articleId
      this.data.scratch.playSeq++
      /** ⭐ 通知宿主：录音已清除（宿主据此 toast）；重录这种"立刻再录"的场景不提示 */
      if (notify) this.triggerEvent('discarded')
      /**
       * ⚠️ 本地那段录音文件也要删 —— 只清缓存不删文件，用户手机里会留一堆
       *    "已经不要了的录音"（尤其是异常退出页面时连缓存都没了、文件还在）。
       */
      const audioPath = this.data.scratch.cache?.audioPath
      if (audioPath) {
        try {
          wx.getFileSystemManager().unlink({ filePath: audioPath, fail: () => {} })
        } catch {
          /* 文件可能已被系统清掉 */
        }
      }
      if (articleId) clearParticipate(articleId)
      this.data.scratch.cache = null
      this.data.scratch.pendingScore = null
      this.data.scratch.resultOf = ''
      this.data.scratch.pendingDurationMs = 0
      this.data.scratch.popped = ''
      /** ⚠️ 还在轮询这一把就得停掉 —— 否则清完缓存，轮询回来又会把状态写成 scored */
      this.stopPoll()
      this.restore()
    },

    /**
     * ⭐ **试听我自己的录音**（参与区中间那格 `▶ 00:33`）。
     *
     * ⚠️ 两段音频**取哪一份，看这一把走到哪一步了**：
     *    · 还没提交（`recoded`）⇒ 播**本机**那一段（就是这份文件本身，不必去服务端转一圈）；
     *    · 已提交（`checking` / `scored`）⇒ 播**服务端存档**的那一份
     *      （本机那份可能已经被清掉/换掉，而服务端那行是这一把的权威）。
     *
     * ⚠️ 播之前先 `stopAudio()`：它和**标准音**是两路声音，同时响不只吵 ——
     *    用户根本分不清现在放的是"标准音"还是"我刚才读的"。
     */
    /**
     * ⭐ 顶部「用户声音」按钮要的信息：本机录音优先（刚录完这一段），
     *    其次已提交的那一段（重进页面后仍可播）。
     */
    voiceInfo(): { src: string; submissionId: string; durationMs: number } {
      const c = this.data.scratch.cache
      return {
        src: c?.audioPath ?? '',
        submissionId: c?.submissionId ?? '',
        durationMs: Number(c?.durationMs ?? 0) || 0,
      }
    },

    async playRecording(onEnded?: () => void) {
      const cache = this.data.scratch.cache
      if (!cache) return
      /** ⭐ 记下这一次播放的序号：取音(1s)期间用户可能已经开始新录音 */
      const seq = ++this.data.scratch.playSeq
      stopAudio()
      if (webAudioAvailable()) stopVoice()
      /**
       * ⭐ 播完回调：Web Audio 用 `onended`；回退路径用 `playAudioUrl` 的第三个参数。
       *    ⚠️ `playVoice` 只等到"起播成功"，不等整段放完 —— 所以收尾必须走这个回调。
       */
      const playOne = async (src: string): Promise<void> => {
        if (!webAudioAvailable()) {
          await playAudioUrl(src, '我的录音', onEnded)
          return
        }
        setVoiceEndedHandler(() => onEnded?.())
        await playVoice(src, 0)
      }
      try {
        if (cache.audioPath && !cache.submissionId) {
          await playOne(cache.audioPath)
          return
        }
        if (cache.submissionId) {
          const r = await fetchSubmissionAudio(cache.submissionId)
          /** ⚠️ 取音回来时已经开始新录音 / 已丢弃 ⇒ 绝对不能再出声（否则被麦克风录进去） */
          if (seq !== this.data.scratch.playSeq) return
          const src = r.audio?.src
          if (!src) {
            this.showNotice('这一段的录音已经不在了')
            return
          }
          await playOne(src)
        }
      } catch (err) {
        /** ⚠️ 播不出来就说一句（本地文件可能已被系统清掉）—— 不要静默 */
        this.showNotice((err as Error).message || '这段录音播不出来')
      }
    },

    // ── ② 录完 ────────────────────────────────────────────────
    onRecorderDone(
      e: WechatMiniprogram.CustomEvent<{
        audioPath: string
        durationMs: number
        voicedMs?: number
        peakRms?: number
      }>,
    ) {
      const { audioPath, durationMs } = e.detail
      /**
       * ⚠️⚠️ **新录音落地 ⇒ 立刻停掉上一把的轮询**。
       *    否则：这一把提交失败回到 recoded 的同时，上一把的轮询把旧结果顶上来
       *    ⇒ 用户看到「checking 闪一下 → recorded → 几秒后 checked」。
       */
      this.stopPoll()
      this.data.scratch.quality = {
        voicedMs: Number(e.detail.voicedMs) || 0,
        peakRms: Number(e.detail.peakRms) || 0,
      }
      /** 新录一把 ⇒ 之前那一次「刚提交」的标记作废 */
      this.data.scratch.justSubmitted = false
      const articleId = this.data.articleId
      if (!articleId || !audioPath) return

      /**
       * ⭐ 幂等键在**这一刻**诞生，之后重试一直复用它
       *    （见 lib/api/upload.ts 的 newAttemptId：换了 key 就等于"又提交了一次"）。
       */
      const cache: ParticipateCache = {
        audioPath,
        durationMs,
        attemptId: newAttemptId(),
        submissionId: '',
        confirmed: false,
      }
      saveParticipate(articleId, cache)
      this.data.scratch.cache = cache
      this.setData({ recorderVisible: false })
      this.restore('done')

      /**
       * ⚠️⚠️ **"录完"就是"录完"，这里不许做任何判定**。
       *
       *    粗筛的唯一触发点是 **`recoded` 上那颗 `✓`**（见 `onConfirm`）——
       *    在录音刚停时就判，等于替用户"提前下结论"，而且它盖在"结束录音"那条路上，
       *    **看起来像录音本身出了问题**（其实录音一切正常，只是短）。
       *    ⚠️ 判据与顺序写在 `precheck()` 上（必须落在 `energy-tips` 之前 —— 粗筛的意义是省能量）。
       */
    },

    onRecorderFail(e: WechatMiniprogram.CustomEvent<{ message?: string }>) {
      /** ⭐ 麦克风/录音失败 ⇒ 通知宿主复位"录音中"的乐观状态 */
      this.triggerEvent('recordfail')
      this.setData({ recorderVisible: false })
      this.showNotice(e.detail?.message || '录音失败，请重试')
    },

    /**
     * ⭐ **漏读粗筛**（prd §7.2「漏读粗筛」，2026-10 定）—— 点 `✓` 之后、energy-tips **之前**。
     *
     * ⚠️⚠️ **全流程只有这一个触发点**（`onConfirm`）—— **不许**在"录完"那一刻也调一次。
     *    用户 2026-10-15 明确报过这个错：「结束就是结束，声音太短不符合提交
     *    **应该放到 recoded 用户点击确认后提示**」。
     *    ⚠️ 在录音结束时就弹，等于替用户"提前下结论"，而且它盖在"结束录音"那条路上，
     *      看起来像录音本身出了问题（其实录音一切正常，只是短）。
     *
     * ⚠️⚠️ 它**只能用本地现成的数据**（录音时长 vs 标准音时长），因为端侧识别已经砍掉
     *    （`onPartial` 没了 ⇒ `r.text` 恒 null ⇒ 精确到"哪个词漏了"本地判不出来）。
     *    所以这一道是**粗筛**：省能量用的，措辞是"**好像没读完，建议重读**"；
     *    精确到词的漏读反馈归**出分面板**（引擎逐词 `dp` + 完整维度 + 逐词标色）。
     * ⚠️ 判据拿不到（没标准音时长）时**一律放行** —— 宁可不拦，也不猜。
     */
    /**
     * ⭐⭐ **录音不合法 → 微信标准弹窗**（用户 2026-12-04 定）。
     *
     * 两种触发共用这一个入口：
     *   · 提交前的**本地预检**不过（太短 / 没声音）；
     *   · 本地缓存里已经有**服务端给的不合法标记**（同一条不许再送检）。
     *
     * 按钮只有两个：**取消**（留着录音，用户自己决定） / **抹除录音**
     * （清掉本机这段 + 回句子浏览态）。⚠️ 不给"重新朗读"——
     * 那颗钮本来就在 `recoded` 态的界面上，弹窗里再放一遍是重复入口。
     */
    promptInvalidRecording(reason: string) {
      /** ⭐ 系统浮层也要先停声音（用户 2026-11-30 定的原则） */
      stopAudio()
      wx.showModal({
        title: '录音不合法，无法检测',
        content: reason,
        cancelText: '取消',
        confirmText: '抹除录音',
        success: (r) => {
          if (r.confirm) this.discardRecording()
        },
      })
    },

    precheck(recordedMs: number): boolean {
      const std = Number(this.data.stdDurationMs)
      /** ⭐ 不合格一律走**系统弹窗**（用户 2026-11-29 定），不再用页面里那块小面板 */
      const fail = (reason: string): false => {
        this.promptInvalidRecording(reason)
        return false
      }

      if (recordedMs < MIN_RECORD_MS) {
        return fail('这次只录到 ' + Math.round(recordedMs / 1000) + ' 秒，太短了 —— 请完整读一遍')
      }
      /**
       * ⚠️ 与标准音比用的是**宽**阈值（0.6）：
       *    录音时长含"开口前的停顿"和收尾窗口，而插件不给逐词时间戳，
       *    拿不到真正的开口时刻 ⇒ 卡太紧会把正常的快读拦下来。
       */
      if (std > 2000 && recordedMs < std * 0.6) {
        return fail('好像没读完，建议重新读一遍')
      }
      /**
       * ⭐ **波形粗筛**（录音器在 done 里给的净说话时长 / 峰值）：
       *    · 大部分是静音 ⇒ 没有开口 / 麦克风没收到声音；
       *    · 峰值太低 ⇒ 距离太远或麦克风被挡。
       * ⚠️ 拿不到质量（从缓存恢复的那段）就只按时长判 —— 不能凭默认值判"不合格"。
       */
      const q = this.data.scratch.quality
      if (q && q.voicedMs > 0 && recordedMs > 2000 && q.voicedMs < recordedMs * 0.25) {
        return fail('这段录音大部分是静音 —— 请靠近麦克风，完整读一遍')
      }
      if (q && q.peakRms > 0 && q.peakRms < 0.005) {
        return fail('几乎没有收到声音 —— 检查麦克风后重新读一遍')
      }
      return true
    },

    // ── ③ 提交（`recoded` 的 ✓）────────────────────────────────
    /** 录音音量 ⇒ 内联模式转给宿主（页面画底部渐变光） */
    onRecLevel(e: WechatMiniprogram.CustomEvent<{ v: number }>) {
      if (this.data.inline) this.triggerEvent('recordlevel', { v: e.detail.v })
    },

    /** 录音真正开始 ⇒ 内联模式转给宿主（页面切「录音中」态） */
    onRecStarted() {
      if (this.data.inline) this.triggerEvent('recordstart')
    },

    /** 宿主页面手动结束录音（内联四态里那颗「结束录音」） */
    stopRecording() {
      const rec = this.selectComponent('#rec') as { requestStop?: () => void } | null
      rec?.requestStop?.()
    },

    async onConfirm() {
      const cache = this.data.scratch.cache
      if (!cache || !cache.audioPath) return

      /**
       * ⭐⭐ **第一件事：门禁**（用户 2026-12-04 定 —— 门禁永远发生在门外）。
       *
       * 判据就一条：**状态还没动**。此刻既没切 `checking`、也没上传、也没扣能量；
       * 未加入 ⇒ 直接拦下（`ensureAuthed` 自己把人送到加入页），点一下什么都没发生。
       *
       * ⚠️ 全站唯一的拦截点就是这里，且只认 `lib/auth` 的 `ensureAuthed()`
       *    —— 不要在某个函数深处再写一套判断：那不叫门禁，那叫"进门之后被赶出来"。
       * ⚠️ 也不能放到录音那一步：录音是纯本地动作，不该拦。
       */
      const auth = await ensureAuthed()
      if (auth !== 'joined') {
        if (auth === 'unknown') wx.showToast({ title: AUTH_RETRY_HINT, icon: 'none' })
        /** 'not-joined' ⇒ 已经送去加入页了，这里什么都不用做 */
        return
      }

      /**
       * ⭐⭐ **本地拦截：这条录音已经被服务端判过非法**（2026-12-04 定）。
       *
       * 录音仍然留着（用户可以听、可以重录），但**同一条不许再提交** ——
       * 再发一次也只是同一段音频再烧一次讯飞的钱，结果还是同一个错误。
       * ⇒ 直接 toast 当时那句话，**一个网络请求都不发**。
       * ⚠️ 重录会重建整个 cache，标记自然失效（见 onRecStop 里新建的 cache）。
       */
      if (cache.invalidCode) {
        this.promptInvalidRecording(cache.invalidMessage || '这条录音没通过检测')
        return
      }
      /** ① 本地粗筛：时长 / 波形（见 precheck） */
      if (!this.precheck(cache.durationMs)) return
      /** ①.5 先刷新一次余额：本地能量预检必须用**最新**值，不能用几秒前的 store */
      try {
        await refreshMe()
      } catch {
        /* 问不到就沿用 store 里的值 */
      }
      /**
       * ② 本地能量预检：**不够就别进 checking**。
       *    ⚠️ 不预检的话，服务端 429 回来后 `restore()` 会把状态退回 `recoded`，
       *       用户看到的就是「checking → recorded」闪一下（本次的 bug）。
       *    ⚠️ 问不到余额（null）就放行 —— 交给服务端判，不猜。
       */
      const info = getState().userInfo
      const energy = info?.energy
      /**
       * ⚠️⚠️ **无限能量生效期不看余额**（prd §7.7）：余额可能是 0，但提交不扣能量。
       *    不排掉这种的话，买过包的用户会被本地预检直接拦去能量页 —— 而那一页写着 ♾️。
       */
      if (
        !isEnergyPassActive(info?.energyInfiniteUntil) &&
        typeof energy === 'number' &&
        energy < ENERGY_PER_CHALLENGE
      ) {
        stopAudio()
        void this.promptEnergy()
        return
      }
      /** ③ 全部通过 ⇒ 才进 checking */
      void this.startSubmit()
    },

    /**
     * ⭐ **本地提示统一用微信原生弹窗**（用户 2026-12-04 定）。
     *
     * ⚠️ 不要为每一种提示各发明一套面板：原生弹窗**自带**遮罩、层级、无障碍与
     *    系统的"知道了"，而且在任何页面栈位置都不会被别的层盖住。
     *    自绘的那套只该留在**真的要长得不一样**的地方（比如成绩卡），提示不算。
     * ⚠️ `showCancel: false`：这是"告知"，不是"选择"——
     *    带取消按钮会让人以为可以撤销，其实只是关掉。
     */
    showNotice(message: string) {
      wx.showModal({
        title: '提示',
        content: message,
        showCancel: false,
        confirmText: '知道了',
      })
    },

    /**
     * ⭐⭐ **提交**（本地粗筛通过之后）—— 先切 `checking`，再做上传。
     * ⚠️ 能量不再有确认面板：服务端**静默扣 20%**，扣不动（不足 20%）才回 429，
     *    那时再弹「看广告恢复」（见 promptEnergy）。
     */
    async startSubmit() {
      this.data.scratch.submitting = true
      this.data.scratch.justSubmitted = true
      const cache = this.data.scratch.cache
      if (this.data.articleId && cache && cache.audioPath) {
        this.setData({ state: 'checking' })
        this.emitState('checking', null, true)
      }
      await this.submit()
    },

    /**
     * ⭐ **能量不足** ⇒ 系统弹窗「取消 | 补充能量」；确认后**跳能量页**
     *    （用户 2026-12-02 定：补充的两条路 —— 饼干兑换 / 看广告 +10% —— 都在那一页）。
     *    ⚠️ 这里不再直接放广告：广告与兑换要摆在一起让用户选，而不是"只有一条路"。
     */
    async promptEnergy() {
      /** ⭐ 系统浮层也要先停声音（用户 2026-11-30 定的原则） */
      stopAudio()
      const go = await new Promise<boolean>((resolve) => {
        wx.showModal({
          title: '能量不足',
          content: '每次检测需要 20% 能量。去补充能量后再提交。',
          confirmText: '补充能量',
          cancelText: '取消',
          success: (r) => resolve(r.confirm === true),
          fail: () => resolve(false),
        })
      })
      if (!go) return
      openEnergyPage()
    },

    // ── ⑤ 上传 + 提交 + 轮询 ──────────────────────────────────
    async submit() {
      const { articleId } = this.data
      const cache = this.data.scratch.cache
      if (!articleId || !cache || !cache.audioPath) return

      try {
        const up = await uploadAudio(cache.audioPath, { articleId, attemptId: cache.attemptId })
        const res = await submitReading(articleId, up.audioKey, up.audioUrl, cache.attemptId)

        /**
         * ⭐⭐ **参与状态跟着写入失效**（用户 2026-12-06）：
         *    提交之后这一句就变成「待确认测评」了，任何缓存里的旧结论都作废。
         */
        invalidateParticipation(articleId)
        const next: ParticipateCache = { ...cache, submissionId: res.submissionId, confirmed: res.confirmed }
        saveParticipate(articleId, next)
        this.data.scratch.cache = next
        /**
         * ⚠️⚠️ **刚落库的这一把，结果是"未知"** ⇒ `resultOf` 必须清空，
         *    否则 `restore()` 会以为已经拿到结果、把状态判成 `scored`（那正是"点完能量
         *    就冒出分数"的直接原因）。
         *    ⭐ 清空之后状态就是 **`checking`（转圈）** —— 提交后该有的样子。
         */
        this.data.scratch.resultOf = ''
        this.data.scratch.popped = ''
        /** ⭐ 已有 result（幂等命中，例如同一段音频重发）⇒ 直接进 scored，不必轮询 */
        if (res.result) this.data.scratch.resultOf = res.submissionId
        if (res.status === 'scored' && res.result) this.applyResult(res)
        this.restore('ok')
        this.data.scratch.submitting = false
        if (res.status !== 'scored') this.startPoll()
      } catch (err) {
        /**
         * ⚠️⚠️ **失败要退回 `recoded`** —— 进来时已经把状态切到 `checking` 了，
         *    不退回就会**永远停在转圈上**，而那段录音明明还在本地。
         *    `restore()` 按缓存重拼：有 `audioPath`、没有 `submissionId` ⇒ `recoded` ✅
         *    （用户可以再点一次 ✓ 重试，不必重录）。
         */
        this.data.scratch.submitting = false
        /** ⭐ 能量不足 ⇒ 弹「看广告恢复」，不是一句普通的提交失败 */
        if (err instanceof ApiError && err.code === 'ENERGY_EXHAUSTED') {
          this.restore('fail')
          void this.promptEnergy()
          return
        }
        /**
         * ⭐⭐ **服务端判「这次不算朗读」⇒ 一律回句子浏览态**（用户 2026-12-04 定）。
         *
         * 三个错误码都是同一处理：清本地缓存 + 删本地录音 + 停轮询 + 回浏览态，
         * 再 toast 服务端给的文案。⚠️ 不要按文案匹配 —— 按 `code` 分流。
         * ⚠️ 这时**服务端一行都没写**（同步链路在建行之前就返回了），
         *    所以本地也必须清干净，否则用户会拿着一份"已经不算数"的录音反复提交。
         */
        if (err instanceof ApiError && INVALID_CODES.includes(err.code ?? '')) {
          /**
           * ⭐⭐ **保留录音，只给它打一个"判非法"的标记，然后回到 `recoded`**
           *    （用户 2026-12-04 定）。
           *
           * 为什么不是直接清掉回浏览态：那段录音是用户刚读的，**直接抹掉很粗暴**——
           *    他可能想再听一遍自己哪儿读成了那样，或者想确认自己没白读。
           *    留着的代价只有一个：**同一条不许再提交**（onConfirm 里本地拦）。
           *
           * ⚠️ 服务端这时**一行都没写**（同步链路在建行之前就返回 400），
           *    所以这里清掉 `submissionId` 是如实的 —— 本来就没有那一把。
           */
          const next: ParticipateCache = {
            ...cache,
            submissionId: '',
            invalidCode: err.code,
            invalidMessage: (err as Error).message,
          }
          saveParticipate(this.data.articleId, next)
          this.data.scratch.cache = next
          this.restore()
          /**
           * ⚠️ 这里用 **toast**（用户 2026-12-04 定）：错误码只说明"这一次不算"，
           *    用户下一步要么重录、要么再点一次 ✓（那时才弹"抹除录音"的标准弹窗）。
           *    面板提示留给"需要用户做决定"的场合。
           */
          wx.showToast({ title: (err as Error).message || '这条录音没通过检测', icon: 'none' })
          return
        }
        /**
         * ⭐ **第 3 步：提交接口本身失败**（网络 / 服务端不可用）——
         *    切回 `recorded`，**toast** 一句"提交失败，请重试"（用户 2026-12-04 定）。
         *    ⚠️ 这时服务端**没拿到引擎结果 ⇒ 没扣能量**，所以让用户直接重试是安全的。
         */
        this.restore('fail')
        wx.showToast({ title: '提交失败，请重试', icon: 'none' })
      }
    },

    /** 开始轮询这一把的结果（出分就弹面板，见 applyResult 的说明） */
    startPoll() {
      this.stopPoll()
      this.data.scratch.pollCount = 0
      this.data.scratch.pollTimer = setInterval(() => {
        void this.pollOnce()
      }, POLL_MS)
    },
    stopPoll() {
      if (this.data.scratch.pollTimer !== null) {
        clearInterval(this.data.scratch.pollTimer)
        this.data.scratch.pollTimer = null
      }
    },

    async pollOnce() {
      const cache = this.data.scratch.cache
      if (!cache || !cache.submissionId) return this.stopPoll()
      this.data.scratch.pollCount += 1
      if (this.data.scratch.pollCount > POLL_MAX) return this.stopPoll()
      try {
        const r = await fetchSubmissionStatus(cache.submissionId)
        if (r.status === 'scoring') return
        if (r.status === 'failed') {
          this.stopPoll()
          /**
           * ⭐ 失败分两种（用户 2026-12-01 定）：
           *   · `invalid`（引擎判无效，录音里没读出有效语音）⇒ **直接回句子浏览态**，
           *     清掉这段录音（它本来就不合格，留着只会让用户重复提交同一段）。
           *   · `infra`（我们这边读音频/网络/解析失败）⇒ 退回 `recoded`（录音还在，重试一次）。
           */
          /**
           * ⭐⭐ **服务端返回错误码 ⇒ 一律回句子浏览态**（用户 2026-12-04 定）。
           *
           * 三件事一起做，缺一件都会留下"已经不要了的残留"：
           *   ① `discardRecording()`：清本机缓存 + 删本地录音文件 + 停轮询 + 回浏览态
           *      （它内部会 `clearParticipate` + `unlink`，所以不需要在这里再补）；
           *   ② 台面切回**句子浏览态**（`restore()` 在没有缓存时就是这个态）；
           *   ③ toast 用**服务端给的文案**（`r.error`）—— 不同错误码说不同的话，
           *      不要在这里再写一份文案表（两份必然漂）。
           * ⚠️ `infra` 不走这里：那是我们这边的问题（网络/解析），退回已录让用户重试更合理。
           */
          if (r.failKind === 'invalid') {
            this.discardRecording()
            wx.showToast({ title: r.error || '句子检测不合法', icon: 'none' })
            return
          }
          const next: ParticipateCache = { ...cache, submissionId: '' }
          saveParticipate(this.data.articleId, next)
          this.data.scratch.cache = next
          this.restore()
          wx.showToast({ title: '检测失败，重试一次', icon: 'none' })
          return
        }
        /**
         * ⚠️ 出分即完成：**不再为「AI 批语」多问几轮**（那一格已从面板删掉，见 prd §7.2b 的现状）。
         *    分数一到就落进面板、然后停轮询。
         */
        this.data.scratch.resultOf = r.submissionId
        if (r.result) this.applyResult(r)
        this.restore()
        this.stopPoll()
      } catch {
        /** ⚠️ 一次问不到不算失败（网络抖一下很正常）—— 下一次接着问 */
      }
    },

    /**
     * ⭐ 出分：入口**立刻**变 `scored`（`restore()` 拼出来的），
     *    而面板**只有当这条流程还在这一页上时才弹**（prd：面板弹出与按钮状态**不耦合**）。
     */
    applyResult(r: {
      result?: {
        score?: number
        parts?: unknown
        dimensions?: unknown
        text?: string
        words?: { word?: string; score: number; dp?: string }[]
        cookies?: { earned?: number; passLine?: number }
        previousBest?: number | null
        durationMs?: number
      }
      submissionId: string
    }) {
      const result = r.result as {
        score: number
        parts?: unknown
        dimensions?: unknown
        text?: string
        words?: { word?: string; score: number; dp?: string }[]
        cookies?: { earned?: number; passLine?: number }
        previousBest?: number | null
        /** 这段录音多长（毫秒）—— 参与区那颗试听显示成 00:33 */
        durationMs?: number
      }
      const prevRaw = result.previousBest
      const hasPrev = typeof prevRaw === 'number' && prevRaw >= 0
      const prev = hasPrev ? (prevRaw as number) : -1
      const state: 'update' | 'keep' = !hasPrev || result.score > prev ? 'update' : 'keep'

      this.data.scratch.pendingScore = result.score
      /** ⭐ 服务端记的时长比本地那段准（它可能被转码过），有就用它 */
      if (typeof result.durationMs === 'number' && result.durationMs > 0) {
        this.data.scratch.pendingDurationMs = result.durationMs
      }
      /**
       * ⭐ **出分就弹面板**（不管是刚提交的，还是进页面补问到的）。
       * ⚠️ 为什么补问也要弹：新首页没有「分数 + ›」那个入口，不弹用户就没法确认这一把。
       * ⚠️ 同一把**只自动弹一次**（`popped`）—— 否则每次轮询/每次进页面都弹一遍。
       */
      const shouldPop = this.data.scratch.popped !== r.submissionId
      if (shouldPop) this.data.scratch.popped = r.submissionId
      this.setData({
        panelVisible: shouldPop,
        panelState: state,
        panelScore: result.score,
        panelPrev: prev,
        panelParts: result.parts ?? null,
        panelText: result.text ?? '',
        panelWords: result.words ?? [],
        /** ⚠️ 没有 cookies 字段就传 -1（= 不给这个字段，整块不渲染），绝不补 0 */
        panelCookies: result.cookies ? result.cookies.earned : -1,
        panelDurationMs: this.data.scratch.pendingDurationMs || this.data.scratch.cache?.durationMs || 0,
      })
      /** 内联模式：把这一把的分/前高/四维透给宿主，页面自己画分数卡 */
      if (this.data.inline) {
        /**
         * ⭐ `words` / `text` 一起透出去 —— 首页要拿它给**正文那一句**逐词上色。
         * ⚠️ 面板里那份 `panelWords` 不能借：卡片搬进正文之后，上色和面板是两个渲染口，
         *    借过来就等于"同一份分数在两处各算一遍"，迟早漂。
         */
        this.triggerEvent('detail', {
          /** ⚠️ submissionId 在**状态对象**上（SubmitResponse 里没有它）—— 别从 result 里取空 */
          submissionId: r.submissionId,
          /** ⭐ 是不是**本会话刚提交**的这一把（只有它会自动弹待确认面板） */
          fresh: !!this.data.scratch.justSubmitted,
          score: result.score,
          prev,
          durationMs: result.durationMs ?? 0,
          gapToPrev: (result as { gapToPrev?: number | null }).gapToPrev ?? null,
          parts: result.parts ?? null,
          dimensions: result.dimensions ?? null,
          words: result.words ?? [],
          text: result.text ?? '',
          state,
        })
      }
    },

    /**
     * ⭐ 宿主**自己**把这一把确认了（待确认入口拿到的 submissionId 不在 flow 的缓存里）——
     *    这里只负责清本地缓存与覆盖态，不发请求。
     */
    onConfirmedExternally() {
      const articleId = this.data.articleId
      this.data.scratch.playSeq++
      clearParticipate(articleId)
      this.data.scratch.cache = null
      this.data.scratch.pendingScore = null
      this.data.scratch.resultOf = ''
      this.data.scratch.pendingDurationMs = 0
      this.data.scratch.popped = ''
      this.setData({ panelVisible: false, recorderVisible: false })
      this.restore()
    },

    /** 关掉面板（忽略）⇒ 状态**仍是 scored**，点分数/› 可以再开（见 onOpenPanel） */
    onPanelClose() {
      this.setData({ panelVisible: false })
    },
    onOpenPanel() {
      this.setData({ panelVisible: true })
    },

    // ── ⑥ 确认（唯一真正的结算）──────────────────────────────
    /**
     * ⭐⭐ **只有这一下才算数**：服务端写 `confirmed_at` ⇒ 参与记录更新 + 清语音。
     * ⚠️ 顺序：先确认、**再清本地缓存** —— 反过来万一确认失败，那一把就从端侧消失了
     *    （而服务端那边它还在，用户再也看不到它）。
     */
    async onPanelConfirm() {
      const cache = this.data.scratch.cache
      if (!cache || !cache.submissionId) {
        this.setData({ panelVisible: false })
        return
      }
      try {
        await confirmSubmission(cache.submissionId)
        /** ⭐ 确认后战绩/名次都变了 ⇒ 参与状态缓存失效（下次滑回来重新问一次） */
        invalidateParticipation(this.data.articleId)
      } catch {
        /** ⚠️ 确认失败**不清缓存**：那一把仍然是 scored，用户可以再点一次 */
        this.showNotice('确认没成功，再点一次')
        return
      }
      clearParticipate(this.data.articleId)
      this.data.scratch.cache = null
      this.data.scratch.pendingScore = null
      this.data.scratch.resultOf = ''
      this.data.scratch.pendingDurationMs = 0
      this.data.scratch.popped = ''
      this.setData({ panelVisible: false })
      /**
       * ⚠️ 战绩变了 ⇒ 让宿主重拉参与记录（它会回传新的 bestScore，restore 再拼一次状态）。
       *
       * ⭐ 这一条**取代了**旧的 `lib/refresh-previous.ts`（那个"直接拿上一页实例调它的 load()"
       *    的兜底）：那时流程跑在独立的朗读页上，出分后**上一页**（首页/竞技场）得靠人肉通知；
       *    现在流程就在宿主页面里 ⇒ **一个显式事件**比"反查上一页是谁"干净得多
       *    （旧办法还得按 route 分派，因为不同页的 load 参数不一样）。
       */
      /**
       * ⚠️ 先置上「等战绩回来」—— 宿主那次重拉落地后会触发观察者，
       *    它据此决定要不要滚数字（见 observers 里的判据）。
       *    ⚠️ 必须在 `settled` **之前**：事件是同步派发的，置晚了就错过那一次。
       */
      this.data.scratch.awaitRoll = true
      /**
       * ⭐ 带上这一把赚到的饼干（端侧只在确认那一刻 toast「+N🍪」）——
       *    `panelCookies` 是服务端结算给的快照，-1 = 这次没有这个字段。
       */
      this.triggerEvent('settled', { articleId: this.data.articleId, earned: this.data.panelCookies })
      this.restore()
    },

    // ── 内部状态 ──────────────────────────────────────────────
    noop() {},
  },
})
