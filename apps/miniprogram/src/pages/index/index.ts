/**
 * ⭐⭐ **首页 = 导航条 + `<player>` + 弹窗**（B126 第 2 步之后的样子）。
 *
 * 句子滑屏、底部操作区、录音四态、confirm、原声渐变光，以及驱动它们的**全部交互逻辑**
 * 都搬进了 `components/player/`（受控功能组件）；而**数据加载**（播放列表 / 单句五份 /
 * 音频 / 参与 / 统计 / 收藏 / 提交检测 / 确认战绩）在页面侧的
 * `pages/index/player-controller.ts` 里。
 *
 * 本页只剩三件事：
 *
 *   ① `<nav-bar>`：头像 / 能量环 / 连胜 / 标题 / 下拉；
 *   ② 页面级弹窗：**一副分段抽屉**承载词卡 / confirm 逐词得分 / 分类 / 用户面板
 *      （出分不再是页面：整屏原地切 `confirm` 态；「最佳战绩」是独立二级页）
 *   ③ 把 `<player>` 抛上来的事件翻译成"页面级反应"：标题色、能量环动画、连胜 toast、
 *      榜单跳转、吐司、分享。
 *
 * ⚠️ 本页**不持有** `slides / cur / activeWord / phase / dock*` 这些字段 ——
 *    两份真相是这一轮重构要消灭的东西。要用就走 `<player>` 的公开方法 / 事件。
 */
import { BRAND, isEnergyPassActive } from '@jushuo/shared'

import { takePendingLocate } from '../../lib/pending-locate'
import { takePendingToast } from '../../lib/pending-toast'
import { AUTH_RETRY_HINT, ensureAuthed, refreshMe } from '../../lib/auth'
import { syncStreak } from '../../lib/streak-sync'
import { shouldFlashStreak } from '../../lib/streak-flash'
import { requestCheckinSubscribe } from '../../lib/checkin-subscribe'
import {
  fetchParticipationDetail,
  fetchMyParticipationLikes,
  fetchNotificationUnreadCount,
  fetchSubmissionAudio,
  fetchUserProfile,
  setParticipationLike,
} from '../../lib/api/client'
import { playAudioUrl, playerState as playbackState, stopAudio } from '../../lib/playback'
import { playWordPronunciation } from '../../lib/audio/word-pronounce'
import { refinedWordSegmentOf } from '../../lib/audio/word-segment'
import { fetchArticleContent } from '../../lib/content'
import { wordToneOf } from '../../lib/word-colors'
import * as me from '../../lib/store'
import { ROUTES, go, openSearchPage } from '../../lib/route'
import { markVoiceConsent } from '../../lib/voice-consent'
import { openNotificationsPage } from '../../lib/challenges'
import { ENV } from '../../config'
import { pageColors } from '../../lib/page-theme'
import { resolveAvatarSrc } from '../../lib/avatar'
import { emptyWordScoreDetail, wordScoreDetailsOf, type WordScoreDetail } from '../../lib/word-score-detail'
import { buildShareThumb } from '../../lib/share-thumb'
import { shareBestRecordFromPage } from '../../lib/share-best'
import { recordTextOf } from '../../lib/share-card'
import { parseShareLaunch } from '../../lib/share-link'
import { refreshParticipation } from '../../lib/participation'
import {
  leaderboardCardOf,
  leaderboardSentenceOf,
  myStandingOf,
  type LeaderboardCardView,
} from '../../lib/leaderboard-view'
import { createPlayerController } from './player-controller'
import type { PlayerController, PlayerHandle } from './player-controller'
import { cookieFlowStep, pointsFlowStep, rankFlowStep, DEFAULT_CONFIRM_TEXT, type FlowStep } from '../../lib/flashies-steps'
import { waitForFlashies, type FlashiesFlowHandle } from '../../lib/flashies-flow'
import type { FlashiesViewInput } from '../../subpackages/flashies/components/flashies-three/view'
import type { ClaimCookiesResponse } from '@jushuo/shared'
import { COPY } from '../../copy/zh-CN'

/**
 * 共享的 FlowStep（cookieFlowStep / rankFlowStep / 连战步骤）→ flashies-three view：
 *   · cursor 只给 `第 N 步`，不传总步数（组件不推算总步数）；
 *   · actionKey 沿用 step.key（cookie / rank / streak），clicked 里据此决定 translate / hide。
 */
function flashiesViewsOf(steps: FlowStep[]): FlashiesViewInput[] {
  return steps.map((step, i) => ({
    cursor: COPY.messages.common.ordinalPrefixSpace + (i + 1) + COPY.messages.pages.index.flashiesViewsOf,
    title: step.title,
    desc: step.content || '',
    scene: step.scene,
    theme: step.theme,
    actions: [{ key: step.key || 'step-' + (i + 1), label: step.confirm?.text || DEFAULT_CONFIRM_TEXT }],
  }))
}

/** 单词发音提示条的兜底收尾时长：onEnded 没回调时也不能让提示条一直挂着 */
const WORD_SPEAK_MAX_MS = 5000
/** ⭐ 点词原声：在对齐的 endMs 后再多留一点，别把最后一个音节的尾音硬掐掉（用户 2026-12-27） */
const WORD_PLAY_TAIL_MS = 120

/** 页面自己的"不参与渲染"的状态（页面实例字段，与 data 分开） */
function newScratch() {
  return {
    /** 播放控制器（数据加载那一半；页面持有） */
    controller: null as PlayerController | null,
    /** ⭐ 全局状态（store）订阅的注销函数：连战 / 能量用它驱动导航条 */
    unsubMe: null as null | (() => void),
    /** 未读数上一次拉取对应的 uid（换号 / 冷启动拿到 /me 后要重拉） */
    unreadUid: -1,
    /** 未读数请求序号：只认最后一次回包（onShow / 身份变化可能并发） */
    unreadSeq: 0,
    /** 能量环动画定时器 */
    /** 分类浮层是否已经拉过标签名录 */
    /** 是否已经出现过可展示内容（页面级 loading 只允许在它之前兜底一次） */
    sawReady: false,
    /** 页面级 loading 的延迟兜底定时器 */
    bootTimer: null as ReturnType<typeof setTimeout> | null,
    /** 正在走「确认 → browsing」：抑制 browsing 的自动连战 toast（本次由确认流程接管） */
    confirmFlow: false,
    /** 这次确认是否真的弹了步骤（用于决定「未破前高」toast 是否还该出现） */
    flowHadSteps: false,
    /** 全屏流程弹窗的 resolve（用户点完最后一步 / 中断时 resolve） */
    flowResolve: null as null | (() => void),
    /** 全屏确认流程的 view 序列（页面依次 show/translate/hide；actionKey = 原 step.key） */
    flowViews: [] as FlashiesViewInput[],
    /** 当前在全屏流程的第几屏（0 起） */
    flowIndex: 0,
    /** 当前确认响应：中断时也要能立即落账 */
    pendingConfirm: null as ClaimCookiesResponse | null,
    /** 确认数据是否已经落过（中断会先落，控制器随后不再重复） */
    confirmApplied: false,
    /** 这一轮手势里导航条是否已经淡出过（过阈值 ⇒ 0%，落屏后再恢复） */
    chromeFaded: false,
    /** 手指是否还在屏上：Skyline 的回弹 transition 会在 touchend 后继续来，必须忽略 */
    touchActive: false,
    /** 首页浏览态分享缩略图：按 articleId 缓存 { 路径, 数据签名 }；只在点分享时生成 */
    shareThumbCache: {} as Record<string, { path: string; sig: string }>,
    /** 听读挑战邀请的逐词明细（按当前返回卡片的词序；点词块打开统一 word-score-sheet 用） */
    sharedInviteWordDetails: [] as WordScoreDetail[],
    /** 邀请卡的点赞请求在飞（同一条不重入） */
    sharedInviteLikeBusy: false,
    /** 声音授权半屏同意后要续跑的录音入口（用户没同意时清空，不自动录音） */
    voiceConsentResume: null as null | (() => void),
    /**
     * 浏览态短按单词的发音状态（只给短按用，不进渲染）。
     * · `word`：正在加载 / 播放的词（空串 = 空闲）；同一词非空时重复短按直接忽略。
     * · `token`：每次新短按 +1；切屏 / 离页 / 弹词卡也 +1，晚到的异步结果据此作废。
     * · `endTimer`：播放的兜底收尾（正常由 onEnded 收起提示条）。
     */
    wordSpeak: {
      word: '',
      token: 0,
      endTimer: null as ReturnType<typeof setTimeout> | null,
    },
  }
}

/** 空白的扫码回流弹层（prd §7.11a） */
function blankSharedInvite() {
  return {
    visible: false,
    /** 与排行榜同一张卡的视图（页面 leaderboardCardOf 产物） */
    card: null as LeaderboardCardView | null,
    articleId: '',
    /** 当前看的人是否参与过这一句（底部状态两态） */
    participated: false,
    /** 你的最佳得分 X，位列第 N  /  你还没有参与过 */
    myText: '',
    /** 再次挑战这一句  /  参与挑战这一句 */
    ctaText: '',
    /** 可点听：本句参与者，或 audio=true 的语音分享授权 */
    canListen: false,
  }
}

/**
 * 空白的「分享金句」菜单（prd §7.11b）：内容取当前这一句，打开前填。
 * ⚠️ 与扫码回流弹层（sharedInvite）是两件事：那个是"别人分享给我的"，这个是"我要分享"。
 */
function blankQuoteShare() {
  return {
    visible: false,
    articleId: '',
    text: '',
    translation: '',
    coverUrl: '',
  }
}

/** 页面级抽屉的内容种类 */

/** worklet API 模块级引用，避免手势回调每帧解构 wx.worklet */
const WORKLET = (wx as any).worklet

Page({
  data: {
    /** 导航标题（品牌名 / 分类名）—— 由 themechange 的 title 驱动 */
    copy: COPY.pages.index,
    navTitle: BRAND.name as string,
    /** 当前句主题的前景色 —— nav-bar 的文字色跟着它 */
    activeFg: '#111111',
    /** ⭐ 当前句子的主题背景色（导航「加入」outline 按钮的底色用它） */
    activeBg: '#ffffff',
    /** 顶栏透明度（滑动淡出） */
    chromeOpacity: 1,
    chromeAnim: true,
    /** 能量环（0–100）与连胜 */
    energyPct: 0,
    streakDays: 0,
    streakDone: false,
    /** 当前分类（空 = 全部）—— 分类浮层的高亮 + 标题 */
    category: '',
    /** 当前页面级抽屉内容（用户面板 / 分类 / 单词释义 / 逐词得分共用一个外壳） */
    categorySheetVisible: false,
    userSheetVisible: false,
    /** 当前环境名（错误态里显示：句库空 vs 连错环境一眼可分） */
    envName: ENV as string,
    /** ⭐ 喂给 `<player>` 的三个属性（唯一数据通道）；空对象 = 还没有任何一句 */
    playItemInfo: {} as Record<string, unknown>,
    playerState: 'loading' as string,
    /** ⭐ 未读通知数（首页浏览态底部入口）：0 条灰字，>0 强调色闪烁 */
    notificationUnreadCount: 0,
    /** 页面级 loading（组件迟迟没就绪的兜底） */
    /** 句库错误态（页面级：组件里不再自己画） */
    feedError: '',
    feedDetail: '',
    canGoRecommended: false,
    /** 点词释义：只保留开关和定位，数据在 word-sheet 组件内 */
    wordSheet: { visible: false, articleId: '', text: '', wi: -1 },
    /** 浏览态 / confirm 短按单词的发音提示条：loading → 声波，播完 / 失败 / 取消才收（带分数 + 分值色底） */
    wordSpeakToast: { visible: false, word: '', playing: false, score: '', tone: '' },
    /** confirm 态点词：词级评分明细（新组件 word-score-sheet） */
    wordScore: {
      visible: false,
      detail: null as WordScoreDetail | null,
      submissionId: '',
      participationId: '',
      canListen: true,
      showMineAudio: true,
    },
    /** 扫码回流弹层：TA 的战绩（prd §7.11a） */
    sharedInvite: blankSharedInvite(),
    /** ⭐ 分享金句的底部菜单（prd §7.11b） */
    quoteShare: blankQuoteShare(),
    /** ⭐ 最佳战绩分享菜单（prd §7.11a）：统一 action-sheet，先选带不带语音 */
    bestShare: { visible: false, articleId: '' },
    /** 用户级「展示我的录音」开关；关闭时分享菜单不出现带语音项 */
    showRecording: true,
    /** ⭐ 首次录音前的独立录音采集授权半屏（prd §7.16） */
    voiceConsentVisible: false,
    /**
     * ⚠️ 不参与渲染的内部状态 —— 放 data 只是因为"组件的类型不会因自定义实例字段整体退化"；
     *    这里直接改它、不 setData，所以不会同步给渲染层。每实例一份（onLoad 里换掉）。
     */
    scratch: newScratch(),
  },

  onLoad(options?: Record<string, string | undefined>) {
    const fixed = pageColors()
    this.setData({ activeBg: fixed.bg, activeFg: fixed.fg })
    this.data.scratch = newScratch()
    const controller = createPlayerController({
      setData: (patch: Record<string, unknown>, done?: () => void) => {
        this.setData(patch, done)
        /** 首屏一旦有可展示内容（或明确失败）就撤掉页面级 loading 兜底 */
        const settled = patch.playerState === 'browsing' || !!patch.feedError
        /**
         * ⭐ **一旦出现过可展示内容就记下来**：页面级 loading 只允许在那之前兜底一次。
         *    （之前 `sawReady` 只声明没赋值 ⇒ 换句时那个 1.2s 定时器仍可能画整页遮罩 ——
         *     用户 2026-12-07 看到的"切句过程中跳一下全局 loading"。）
         */
        if (patch.playerState === 'browsing') {
          this.data.scratch.sawReady = true
          /** ⭐ 只要显示 browsing 就触发一次"连战天数对齐"（今天对齐过会自动跳过）；
           *  确认流程中的 browsing 由 applyConfirmResult() 接管，避免两个连战提示抢时序 */
          if (!this.data.scratch.confirmFlow) void this.syncStreakState()
        }
        if (settled) {
          const s = this.data.scratch
          if (s.bootTimer !== null) {
            clearTimeout(s.bootTimer)
            s.bootTimer = null
          }
        }
        if (patch.feedError) {
          /** 锁定模式失败时给"回到推荐"的出口 */
          const controller = this.data.scratch.controller
          this.setData({ canGoRecommended: controller ? controller.isLocked() : false })
        }
      },
      player: () => this.selectComponent('#player') as PlayerHandle | null,
      toast: (text: string) => {
        if (text) wx.showToast({ title: text, icon: 'none' })
      },
      setConfirmFlow: (v: boolean) => {
        this.data.scratch.confirmFlow = v
      },
      showConfirmFlow: (res: ClaimCookiesResponse) => this.showConfirmFlow(res),
      applyConfirmResult: (res: ClaimCookiesResponse) => {
        this.applyConfirmResult(res)
      },
      /**
       * ⭐ 浏览态动作排「查看句子详情」⇒ 压一层只读二级页。
       * ⚠️ 跳页只走 `lib/route` 的 `go`（路径取 ROUTES 常量）；
       *    组件那边已经先停了声音，页面这里只管导航。
       */
      openSentenceDetail: (articleId: string) => {
        if (!articleId) return
        void go(ROUTES.sentence.url + '?articleId=' + encodeURIComponent(articleId))
      },
      /**
       * ⭐ 打开「最佳战绩」二级页（点 browsing 底部的已参与胶囊）。
       * ⚠️ toast 必须等跳页**完成之后**再弹：navigateTo 是异步的，
       *    先弹再跳会让提示被页面切换吞掉（用户 2026-12-07 的口径）。
       */
      openBestPage: (articleId: string, toast?: string) => {
        this.openBestPage(articleId, toast)
      },
      /**
       * ⭐ 录音前没有当前版本的录音采集授权：先弹独立半屏。
       *    同意前不调用麦克风、不进入录音态；用户同意后把回调续跑。
       */
      requestVoiceConsent: (onAgreed: () => void) => {
        this.data.scratch.voiceConsentResume = onAgreed
        this.setData({ voiceConsentVisible: true })
      },
    })
    this.data.scratch.controller = controller
    /**
     * ⭐ 页面级 loading 是**兜底**：1.2s 内还没有任何可展示内容才画出来。
     *    正常路径上句子面板的 loading（带主题色那一屏）由组件自己画。
     */
    /**
     * ⭐ **扫码分享链接**（prd §7.11a）：只影响两件事 ——
     *   ① **只要带 participation**：首屏**标准音**不自动播（URL 里不再需要 autoplay）；
     *   ② 等数据到了弹「TA 的战绩」浮层（不开新页面、不锁句）。
     *   ③ `audio=true` ⇒ 回流弹层带声波按钮，浮层出现时**自动播放分享人的录音**。
     * ⚠️ 没有 participation 时行为与普通打开完全一致。
     */
    const launch = parseShareLaunch(options)
    controller.onLoad({ articleId: options?.articleId, autoplay: launch.participationId ? 'false' : 'true' })
    /**
     * ⭐⭐ **导航条（能量环 / 🔥连战）直接读全局状态**（用户 2026-12-07）：
     *    · 进入页面先算一次（否则 `streakDays` 一直是 0，🔥N 根本不显示）；
     *    · 再订阅 store：任何一次全局状态变更（连战对齐 / 刷新 /me / 补签）都要重算。
     * ⚠️ 这是"数据展示从全局状态取"的落点：页面不自己维护一份连战数。
     */
    this.syncNav()
    this.data.scratch.unsubMe = me.subscribe(() => {
      this.syncNav()
      /** 冷启动拿到 /me、换号 / 清身份时重拉未读数；同一身份不重复请求 */
      this.syncNotificationUnreadForUser()
    })
    if (launch.participationId) void this.openSharedInvite(launch.participationId, launch.audio)
  },

  noop() {},

  onShow() {
    this.data.scratch.chromeFaded = false
    this.setData({ chromeOpacity: 1, chromeAnim: true })
    this.syncNav()
    const pendingToast = takePendingToast()
    if (pendingToast) wx.showToast({ title: pendingToast, icon: 'none' })
    /** 回到首页（含从通知中心返回）重新拉未读数 —— 不轮询 */
    this.refreshNotificationUnread()
    const pickId = takePendingLocate()
    if (pickId) this.data.scratch.controller?.locate(pickId)
    this.data.scratch.controller?.onShow()
  },

  onHide() {
    this.onFlashiesInterrupt()
    this.cancelWordSpeak()
    this.data.scratch.controller?.onHide()
  },

  onUnload() {
    this.onFlashiesInterrupt()
    const s = this.data.scratch
    s.unsubMe?.()
    s.unsubMe = null
    if (s.bootTimer !== null) clearTimeout(s.bootTimer)
    s.bootTimer = null
    this.cancelWordSpeak()
    this.data.scratch.controller?.onUnload()
    this.data.scratch.controller = null
  },

  /**
   * ⭐ 页面级抽屉：一副外壳承载用户面板 / 分类。
   *
   * @param kind 内容种类
   */
  onOpenUserSheet() {
    this.cancelWordSpeak()
    this.setData({ userSheetVisible: true, categorySheetVisible: false })
  },

  onUserSheetClose() {
    this.setData({ userSheetVisible: false })
  },

  /** 录音采集授权半屏：同意才记版本并续跑录音；不同意 / 关闭都解锁按钮且不采集 */
  onVoiceConsentAgree() {
    this.setData({ voiceConsentVisible: false })
    if (!markVoiceConsent()) {
      this.data.scratch.voiceConsentResume = null
      this.selectComponent('#player')?.setMicChecking?.(false)
      wx.showToast({ title: COPY.messages.common.operationFailed, icon: 'none' })
      return
    }
    const resume = this.data.scratch.voiceConsentResume
    this.data.scratch.voiceConsentResume = null
    resume?.()
  },

  onVoiceConsentDecline() {
    this.dismissVoiceConsent()
  },

  onVoiceConsentClose() {
    this.dismissVoiceConsent()
  },

  dismissVoiceConsent() {
    this.setData({ voiceConsentVisible: false })
    this.data.scratch.voiceConsentResume = null
    /** 点录音时播放器已同步上锁；没进入 recording 相位就必须在这里解锁 */
    this.selectComponent('#player')?.setMicChecking?.(false)
    wx.showToast({ title: COPY.messages.pages.index.voiceConsentDeclined, icon: 'none' })
  },

  /**
   * ⭐ 首页浏览态底部的未读通知入口 → 通知中心（统一走路由 / 身份守卫）。
   */
  onOpenNotifications() {
    this.cancelWordSpeak()
    openNotificationsPage()
  },

  onCategorySheetClose() {
    this.setData({ categorySheetVisible: false })
  },

  onSweeped(e: WechatMiniprogram.CustomEvent) {
    this.restoreChrome()
    /** 换屏了：上一条还在查词 / 播音的短按发音作废（滑走必须收干净） */
    this.cancelWordSpeak()
    this.data.scratch.controller?.onSweeped((e.detail || {}) as never)
  },

  /** ⭐ 原声开始播 ⇒ 顶栏 / 底部一定显示 */
  onAudioPlaying() {
    this.restoreChrome()
  },

  /** ⭐ 暂停（保留位置）⇒ 只做行为埋点 */
  onAudioPause(e: WechatMiniprogram.CustomEvent) {
    this.data.scratch.controller?.onAudioPause((e.detail || {}) as never)
  },

  onAudioStop() {
    /* 清理播放态由组件自己负责；页面无需动作（保留事件是为了契约完整） */
  },

  /** 手动滑屏：顶栏跟手淡出（offset=0 时恢复） */
  onPlayerTouchMove(e: WechatMiniprogram.CustomEvent<{ offset?: number }>) {
    const offset = Math.abs(Number(e.detail?.offset) || 0)
    const v = offset >= 40 ? 0 : 1
    if (this.data.chromeOpacity !== v) this.setData({ chromeOpacity: v, chromeAnim: true })
  },

  onLoading(e: WechatMiniprogram.CustomEvent) {
    /** 新一句 loading ⇒ 顶部必须可见（底部由 slideLoading 单独控制） */
    this.restoreChrome()
    const d = (e.detail || {}) as { articleId?: string }
    void d
    /** 组件开始等这一句的数据 —— 真正的拉取在控制器里，这里只保证导航条是恢复态 */
  },

  /** ⭐ 组件的统一事件入口（statechange：六态 + 交互意图） */
  onStateChange(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as Record<string, unknown> & { kind?: string }
    /**
     * 离开浏览态（录音 / 检测 / 出分确认）时，上一条还在路上的短按发音作废并停声；
     * 否则它可能在录音中才出声，被麦克风录进去。
     */
    if (d.kind === 'state' && String(d.state || '') !== 'browsing') this.cancelWordSpeak()
    /** 去二级页 / 回 confirm / 弹分享菜单：离开当前浏览上下文，在途的短按发音一并作废 */
    if (
      d.kind === 'detail' ||
      d.kind === 'board' ||
      d.kind === 'best' ||
      d.kind === 'pending' ||
      d.kind === 'shareBest'
    ) {
      this.cancelWordSpeak()
    }
    /** ⭐ confirm 大按钮 ⇒ 唯一真正的结算（写接口 / 失败处理都在控制器里） */
    if (d.kind === 'confirm') {
      /**
       * ⭐ 必须在用户点击的同步调用栈里发起订阅授权（不能先做别的异步动作）：
       *    每天第一次确认先请求订阅消息授权（一次授权一条），弹窗结束后再确认战绩。
       */
      const subscription = requestCheckinSubscribe()
      /** 离开 confirm：这一轮词音 / 提示条一起收掉 */
      this.cancelWordSpeak()
      void subscription.then(() => {
        this.data.scratch.controller?.confirmCheck()
      })
      return
    }
    if (d.kind === 'board') {
      const articleId = String(d.articleId || '')
      if (articleId) void go(ROUTES.leaderboard.url + '?articleId=' + encodeURIComponent(articleId))
      return
    }
    /**
     * ⭐ 浏览态战绩胶囊里的分享按钮 ⇒ 弹「分享最佳战绩」的 action-sheet（与最佳战绩页同一套）。
     * ⚠️ 只由分享按钮抛这个 kind；整颗胶囊仍是 `best`（跳最佳战绩页）。
     */
    if (d.kind === 'shareBest') {
      const articleId = String(d.articleId || '')
      if (articleId) this.setData({ bestShare: { visible: true, articleId } })
      return
    }
    this.data.scratch.controller?.onStateChange(d)
  },

  /**
   * ⭐ 打开「最佳战绩」二级页（点 browsing 底部的已参与胶囊）。
   * ⚠️ toast 等 `navigateTo` 的 complete 再弹：先弹再跳会被页面切换吞掉。
   */
  openBestPage(articleId: string, toast?: string) {
    if (!articleId) return
    wx.navigateTo({
      url: ROUTES.personalBest.url + '?articleId=' + encodeURIComponent(articleId),
      complete: () => {
        if (toast) wx.showToast({ title: toast, icon: 'none' })
      },
      fail: () => wx.reLaunch({ url: ROUTES.home.url }),
    })
  },

  /** ⭐ 主题变化 ⇒ 顶栏文字色 + 导航标题 */
  onThemeChange(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { bg?: string; fg?: string; title?: string }
    const patch: Record<string, unknown> = {}
    /** ⚠️ 背景 / 前景统一走全局 page 主题，不再跟随句子 theme */
    if (typeof d.title === 'string' && d.title) {
      if (d.title !== this.data.navTitle) patch.navTitle = d.title
      /** 收尾屏点标签换分类也走这条 ⇒ 页面要把 title 反解回 category（浮层高亮要跟上） */
      const cat = d.title === BRAND.name ? '' : d.title
      if (cat !== this.data.category) patch.category = cat
    }
    if (Object.keys(patch).length > 0) this.setData(patch)
    /** 新的一句已经落定 ⇒ 导航条恢复 */
    this.restoreChrome()
  },

  /** ⭐ 点词：confirm 态看逐词结果；浏览态这里只接长按（短按听发音走 onWordPlay） */
  onWordTap(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { articleId?: string; word?: string; index?: number }
    const articleId = String(d.articleId || '')
    const clean = String(d.word || '')
    if (!articleId || !clean) return
    /** 要弹词卡 / 词级明细了：上一条短按发音（含还在查词的）先让路 */
    this.cancelWordSpeak()
    const wi = Number(d.index)
    if (this.data.playerState === 'confirm') {
      const controller = this.data.scratch.controller
      this.setData({
        wordScore: {
          visible: true,
          detail: controller?.wordAt(wi) ?? emptyWordScoreDetail(clean),
          submissionId: controller?.checkSubmissionId() ?? '',
          participationId: '',
          canListen: true,
          showMineAudio: true,
        },
      })
      return
    }
    this.setData({ wordSheet: { visible: true, articleId, text: clean, wi } })
  },

  /**
   * ⭐ 浏览态短按单词 ⇒ 直接播这个词的发音，不弹词卡。
   *
   * · 原声让路：播放中 / 缓冲中暂停（保留位置），加载中取消这一轮加载；
   *   单词播完不自动续播原声 —— 继续只能点句子空白处。
   * · 音源与词卡的「播放原声」一致：静态词典音频 → 有道直连 → 微信 TTS。
   * · 同词加载 / 播放中：重复短按直接吞掉（不重复查词、不重播）；换词才开新的一轮，
   *   旧请求在 `isLive` 处作废（同一词 350ms 内的第二下仍是双击收藏，不重播）。
   * · 提示条：短按即显示（标题 = 这个词）→ 加载中是 loading 图标 → 出声后只把图标换成
   *   声波（不消失）→ 播完（onEnded）才收；失败 / 取消 / 离开也收起。
   */
  async onWordPlay(e: WechatMiniprogram.CustomEvent<{ word?: string; index?: number; startMs?: number; endMs?: number }>) {
    if (this.data.playerState !== 'browsing') return
    const word = String(e.detail?.word || '')
    if (!word) return

    const ws = this.data.scratch.wordSpeak
    /** ⭐ 同一个词还在加载 / 播放：重复短按是手抖，直接忽略（不重发请求、不重播） */
    if (ws.word === word) return
    /** 换词 / 上一轮已经结束：收掉上一轮提示，开新的一代 */
    this.hideWordSpeakToast()
    const token = ++ws.token
    ws.word = word
    const isLive = () => ws.token === token

    /** 提示条一按就出现：先 loading 图标（标题 = 单词），出声后换声波图标，播完才收 */
    this.setData({ wordSpeakToast: { visible: true, word, playing: false, score: '', tone: '' } })

    const player = this.selectComponent('#player') as unknown as PlayerHandle | null
    const ps = playbackState()
    if (ps.status === 'playing' || ps.status === 'buffering') player?.pause?.()
    else if (ps.status === 'loading') player?.stop?.()
    /** 停掉上一词 / 其他旁路试听（单例播放器；不传代次之外的任何回调） */
    stopAudio()

    let ok = false
    /**
     * ⭐ 有逐词起止 ⇒ 直接播标准音里这个词的原声段（`words[].startMs / endMs`）。
     *   没有（旧内容）就回退到原来的词典音频 → 有道 → 微信 TTS。
     */
    const audio = (this.data.playItemInfo as { audio?: { src?: string; durationMs?: number } | null } | undefined)?.audio
    const startMs = Number(e.detail?.startMs)
    const endMs = Number(e.detail?.endMs)
    if (audio?.src && Number.isFinite(startMs) && Number.isFinite(endMs) && startMs >= 0 && endMs > startMs) {
      /**
       * ⭐ 对齐给的 endMs 是词的最后边界；定时器 + seek 有几十毫秒的抖动，
       *    到点硬停常把最后一个音节 / 尾音掐掉（用户 2026-12-27）。
       *    → 尾部多留 120ms 缓冲，且不超过整段音频时长（`durationMs` 缺失就不封顶）。
       */
      const rawEndMs = endMs + WORD_PLAY_TAIL_MS
      const durationMs = Number(audio.durationMs)
      const playEndMs = Number.isFinite(durationMs) && durationMs > 0 ? Math.min(rawEndMs, durationMs) : rawEndMs
      try {
        await playAudioUrl(audio.src, COPY.messages.pages.index.onWordPlay, () => this.finishWordSpeak(token), { startMs, endMs: playEndMs })
        if (isLive() && ws.word === word) ok = true
      } catch {
        ok = false
      }
    }
    if (!ok && isLive() && ws.word === word) {
      try {
        ok = await playWordPronunciation(word, {
          isLive,
          /** 自然播完（onEnded）才收起提示条；token 对不上（换了词 / 已取消）则不动 */
          onEnded: () => this.finishWordSpeak(token),
        })
      } catch {
        ok = false
      }
    }
    if (!isLive() || ws.word !== word) return

    if (!ok) {
      this.finishWordSpeak(token)
      wx.showToast({ title: COPY.messages.pages.index.onWordPlayTitle, icon: 'none' })
      return
    }

    /** 出声：只把 loading 图标换成声波，提示条不消失（等 onEnded 再收） */
    this.setData({ 'wordSpeakToast.playing': true })
    /** 兜底：onEnded 没回调（异常 / 被抢占）也不能让提示条一直挂着 */
    if (ws.endTimer !== null) clearTimeout(ws.endTimer)
    ws.endTimer = setTimeout(() => {
      ws.endTimer = null
      this.finishWordSpeak(token)
    }, WORD_SPEAK_MAX_MS)
  },

  /**
   * ⭐ 战绩确认页（confirm 态）单击词块：播这一把录音里该词的一段 +
   * 同款提示条（单词后带该词分数、底色取分数色 90%）—— 与排行榜战绩卡一致。
   * 长按仍走 onWordTap 打开 word-score-sheet（分数 / 音节 / 音素明细）。
   */
  async onWordScorePlay(e: WechatMiniprogram.CustomEvent<{ word?: string; index?: number }>) {
    if (this.data.playerState !== 'confirm') return
    const controller = this.data.scratch.controller
    if (!controller) return
    const wi = Number(e.detail?.index)
    if (!Number.isFinite(wi) || wi < 0) return
    const detail = controller.wordAt(wi)
    const clean = String(e.detail?.word || '')
    const word = clean || String(detail?.word || '')
    if (!detail || !word) return

    const ws = this.data.scratch.wordSpeak
    const key = 'confirm#' + (controller.checkSubmissionId() || '') + '#' + wi
    /** 同一个词还在加载 / 播放：重复单击直接忽略（不重播） */
    if (ws.word === key) return
    this.cancelWordSpeak()
    const token = ++ws.token
    ws.word = key
    const isLive = () => ws.token === token
    const hasScore = detail.score >= 0
    this.setData({
      wordSpeakToast: {
        visible: true,
        word,
        playing: false,
        score: hasScore ? String(Math.round(detail.score)) : '—',
        tone: hasScore ? (wordToneOf(detail.score)?.variant ?? '') : '',
      },
    })

    try {
      if (!hasScore) throw new Error(COPY.messages.common.noScoreDetail)
      if (!(detail.endMs > detail.startMs)) throw new Error(COPY.messages.common.noSegmentedRecording)
      const submissionId = controller.checkSubmissionId()
      if (!submissionId) throw new Error(COPY.messages.pages.index.onWordScorePlay)

      /** 刚录完还留着本机文件就直接播；否则按 submissionId 取这一把录音（同词级面板「听我这一遍」） */
      const check = (this.data.playItemInfo as { check?: { audioSrc?: string } }).check
      let src = String(check?.audioSrc || '')
      if (!src) {
        const audio = await fetchSubmissionAudio(submissionId)
        if (!isLive()) return
        src = String(audio.audio?.src || '')
      }
      if (!src) throw new Error(COPY.messages.common.recordingGone)

      stopAudio()
      /** 讯飞词边界太靠内：用整句 PCM 的能量包络向外找真实的头尾（短词至少 200ms） */
      const segment = await refinedWordSegmentOf(src, { startMs: detail.startMs, endMs: detail.endMs })
      if (!isLive()) return
      await playAudioUrl(src, COPY.messages.common.myPronunciation, () => this.finishWordSpeak(token), segment)
      if (!isLive()) return
      this.setData({ 'wordSpeakToast.playing': true })
      if (ws.endTimer !== null) clearTimeout(ws.endTimer)
      ws.endTimer = setTimeout(() => {
        ws.endTimer = null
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

  /** 这一轮发音正常播完 / 兜底超时：收提示条并解锁这个词（token 对不上就不动） */
  finishWordSpeak(token: number) {
    const ws = this.data.scratch.wordSpeak
    if (ws.token !== token) return
    ws.word = ''
    this.hideWordSpeakToast()
  },

  /** 收起提示条并清掉兜底计时器（不碰 token / 原声状态） */
  hideWordSpeakToast() {
    const ws = this.data.scratch.wordSpeak
    if (ws.endTimer !== null) {
      clearTimeout(ws.endTimer)
      ws.endTimer = null
    }
    if (this.data.wordSpeakToast.visible) {
      this.setData({ wordSpeakToast: { visible: false, word: '', playing: false, score: '', tone: '' } })
    }
  },

  /** 作废在途的短按发音并停掉当前旁路声音（原声暂停态不动：点空白处还能继续） */
  cancelWordSpeak() {
    const ws = this.data.scratch.wordSpeak
    ws.token += 1
    ws.word = ''
    this.hideWordSpeakToast()
    stopAudio()
  },

  /** 导航条恢复 100% */
  restoreChrome(): void {
    this.data.scratch.chromeFaded = false
    if (this.data.chromeOpacity !== 1) this.setData({ chromeOpacity: 1, chromeAnim: true })
  },

  onWordSheetClose() {
    this.setData({ 'wordSheet.visible': false })
  },

  /** 词级评分抽屉关闭（内容 / 释义 / 试听都在 word-score-sheet 里） */
  onWordScoreClose() {
    this.setData({ 'wordScore.visible': false })
  },

  // ── 听读挑战邀请（扫码回流；prd §7.11a）────────────────────────

  /**
   * ⭐⭐ 扫码回流 → 「听读挑战邀请」半屏。
   *
   * 首页默认随机推荐列表照常加载（onLoad 传 autoplay=false，面板不锁词、不跳页）；
   * 这里只把分享人的那条战绩拼成与排行榜同形的 LeaderboardCardView，
   * 再补上「我在这句上有没有参与」的底部状态。
   *
   * ⚠️ audio=true 是分享者显式开放的语音授权：非参与者也能点听（仅该链接）；
   *    其它情况只有本句参与者能听（与排行榜同一套 canListen）。
   * ⚠️ 面板出现**不自动播放**任何声音（默认列表的 autoplay 关了，分享语音也由用户点才播）。
   */
  async openSharedInvite(participationId: string, audio = false): Promise<void> {
    /** 要在浏览态上盖浮层：在途的短按发音先作废，别让查词晚到后在浮层里出声 */
    this.cancelWordSpeak()
    try {
      const rec = await fetchParticipationDetail(participationId, audio)
      if (!rec) {
        wx.showToast({ title: COPY.messages.common.recordGone, icon: 'none' })
        return
      }
      const mineTask = refreshParticipation(rec.articleId).catch(() => {})
      const [profile, detail, likes] = await Promise.all([
        fetchUserProfile(rec.userId).catch(() => null),
        fetchArticleContent(rec.articleId).catch(() => null),
        /** 未加入 / 访客不请求鉴权点赞态（公开卡片仍显示 likeCount） */
        me.hasJoined() ? fetchMyParticipationLikes(rec.articleId).catch(() => null) : Promise.resolve(null),
      ])
      await mineTask

      const nickname = String(profile?.nickname ?? '').trim() || COPY.messages.common.appUser
      const avatarSrc = await resolveAvatarSrc(profile?.avatarUrl, rec.userId)
      const text = recordTextOf(rec, detail?.text ?? '')
      const sentence = leaderboardSentenceOf(text, null)
      const standing = myStandingOf(me.participationOf(rec.articleId).record)
      const participated = standing.participated
      const likedIds = new Set(likes?.ids ?? [])

      const card = leaderboardCardOf(
        {
          rank: rec.rank,
          participationId: rec.id,
          userId: rec.userId,
          nickname,
          avatarUrl: profile?.avatarUrl ?? null,
          attempts: rec.attempts,
          bestScore: rec.bestScore,
          lastAt: rec.lastAt,
          reachedAt: rec.reachedAt,
          scoreParts: rec.scoreParts,
          wordScores: rec.wordScores
            ? rec.wordScores.map((w) => ({ word: w.word, score: w.score }))
            : null,
          bestSubmissionId: rec.bestSubmissionId,
          bestDurationMs: rec.bestDurationMs,
          likeCount: rec.likeCount,
          showRecording: rec.showRecording !== false,
          avatarSrc,
        },
        sentence,
        { wordScores: rec.wordScores ?? null, liked: likedIds.has(rec.id) },
      )
      this.data.scratch.sharedInviteWordDetails = wordScoreDetailsOf(
        text,
        rec.wordScores ?? [],
        rec.words?.length ? rec.words : detail?.words ?? [],
      )
      /** 浮层要盖住原声（half-screen-dialog 自己也会登记 overlay-pause；这里先停一下避免抢拍） */
      ;(this.selectComponent('#player') as unknown as PlayerHandle | null)?.pause?.()
      this.setData({
        sharedInvite: {
          visible: true,
          card,
          articleId: rec.articleId,
          participated,
          myText: participated ? standing.text : COPY.messages.pages.index.openSharedInvite,
          ctaText: participated ? COPY.messages.pages.index.openSharedInvite2 : COPY.messages.pages.index.openSharedInvite3,
          canListen: participated || (audio && !!rec.audio),
        },
      })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || COPY.messages.pages.index.openSharedInvite4, icon: 'none' })
    }
  },

  /** 点右上角关闭 / 点遮罩：收起面板、停掉声音；底部仍是默认随机推荐列表，且不自动播放 */
  onSharedInviteClose(): void {
    this.setData({ 'sharedInvite.visible': false })
    this.cancelWordSpeak()
  },

  /**
   * 底部主按钮（再次挑战这一句 / 参与挑战这一句）：
   * 关面板 → 刷新底部列表（locate：newSeed + resetFeed）→ 锁到目标金句。
   * ⚠️ locate 内部走 loadLocked：第一屏是指定句，后面仍接新生成的普通推荐流。
   */
  onSharedInviteJoin(): void {
    const articleId = this.data.sharedInvite.articleId
    this.setData({ 'sharedInvite.visible': false })
    this.cancelWordSpeak()
    if (articleId) this.data.scratch.controller?.locate(articleId)
  },

  /** 底部状态行：已参与 → 最佳战绩页；未参与 → 直接去挑战这一句（与主按钮同一路） */
  onSharedInviteStatusTap(): void {
    if (!this.data.sharedInvite.participated) {
      this.onSharedInviteJoin()
      return
    }
    const articleId = this.data.sharedInvite.articleId
    if (articleId) void go(ROUTES.personalBest.url + '?articleId=' + encodeURIComponent(articleId))
  },

  /** 邀请卡：头像 / 昵称 → 那个人的主页 */
  onSharedInviteUser(e: WechatMiniprogram.CustomEvent<{ userId?: number }>): void {
    const userId = Number(e.detail?.userId) || 0
    if (userId) void go(ROUTES.profileHome.url + '?u=' + userId)
  },

  onSharedInviteVoiceError(e: WechatMiniprogram.CustomEvent<{ message?: string }>): void {
    const msg = String(e.detail?.message || '')
    if (msg) wx.showToast({ title: msg, icon: 'none' })
  },

  /** 听音限制（与排行榜同一句文案）：未参与者点录音时才走到这里 */
  onSharedInviteListenDenied(): void {
    wx.showModal({
      title: COPY.messages.common.cannotListenRecording,
      content: COPY.messages.common.participantsOnlyAudio,
      showCancel: false,
      confirmText: COPY.messages.common.iGotIt,
    })
  },

  /** 邀请卡点赞：同排行榜那条参与记录的 like 开关（乐观更新，服务端 likeCount 为准） */
  async onSharedInviteLike(e: WechatMiniprogram.CustomEvent<{ participationId?: string }>): Promise<void> {
    const participationId = String(e.detail?.participationId || '')
    const inv = this.data.sharedInvite
    if (!inv.card || !participationId || inv.card.participationId !== participationId) return
    if (this.data.scratch.sharedInviteLikeBusy) return
    this.data.scratch.sharedInviteLikeBusy = true
    try {
      const auth = await ensureAuthed()
      if (auth !== 'joined') {
        if (auth === 'unknown') wx.showToast({ title: AUTH_RETRY_HINT, icon: 'none' })
        return
      }
      const before = this.data.sharedInvite.card
      if (!before || before.participationId !== participationId) return
      const beforeLiked = before.liked
      const beforeCount = before.likeCount
      const nextLiked = !beforeLiked
      this.setData({
        'sharedInvite.card.liked': nextLiked,
        'sharedInvite.card.likeCount': Math.max(0, beforeCount + (nextLiked ? 1 : -1)),
      })
      try {
        const res = await setParticipationLike(participationId, nextLiked)
        if (this.data.sharedInvite.card?.participationId !== participationId) return
        this.setData({ 'sharedInvite.card.liked': res.liked, 'sharedInvite.card.likeCount': res.likeCount })
      } catch (err) {
        if (this.data.sharedInvite.card?.participationId === participationId) {
          this.setData({ 'sharedInvite.card.liked': beforeLiked, 'sharedInvite.card.likeCount': beforeCount })
        }
        wx.showToast({ title: (err as Error).message || COPY.messages.common.likeFailed, icon: 'none' })
      }
    } finally {
      this.data.scratch.sharedInviteLikeBusy = false
    }
  },

  /** 邀请卡点词块 → 同一个词级评分面板（完整逐词明细在 openSharedInvite 时按 rec 算好） */
  onSharedInviteWordTap(e: WechatMiniprogram.CustomEvent<{ index?: number; participationId?: string }>): void {
    const index = Number(e.detail?.index)
    const participationId = String(e.detail?.participationId || '')
    const card = this.data.sharedInvite.card
    if (!card || !Number.isFinite(index) || index < 0 || participationId !== card.participationId) return
    const detail = this.data.scratch.sharedInviteWordDetails[index]
    if (!detail) return
    this.setData({
      wordScore: {
        visible: true,
        detail,
        submissionId: '',
        participationId,
        canListen: this.data.sharedInvite.canListen,
        showMineAudio: card.showRecording !== false,
      },
    })
  },

  // ── 顶栏 ────────────────────────────────────────────────────
  /** 双击顶栏「回到最新」→ 控制器定位到最近一批的首句 */
  onBackToLatest() {
    this.cancelWordSpeak()
    this.data.scratch.controller?.backToLatest()
  },

  onOpenCategory() {
    this.cancelWordSpeak()
    this.setData({ categorySheetVisible: true, userSheetVisible: false })
  },


  /**
   * ⭐ 打开句子搜索二级页（分类面板的搜索框是按钮，真正的输入框在二级页）。
   *
   * ⚠️ 分类面板要到 navigateTo **成功回调**里才收起（用户 2026-12-14 定）；
   *    跳失败时面板留在原地，并给出提示 —— 不能让用户点了以后什么都没发生。
   * ⚠️ 不能用 `go()`：这里要拿 navigateTo 的 success 回调。
   */
  onOpenSearch() {
    this.cancelWordSpeak()
    openSearchPage(() => {
      this.setData({ categorySheetVisible: false })
    })
  },

  /** ⭐ 分类面板的「全部」：清掉当前分类，回不限标签的推荐流 */
  /** ⭐ 分类浮层「其它」：menus 只抛 select，这里按 key 分发 */
  onTapItem(e: WechatMiniprogram.CustomEvent) {
    const key = (e.detail as { key?: string }).key
    if (key === 'leaderboard') return this.onOpenLeaderboard()
    if (key === 'faq') return this.onOpenFaq()
    if (key === 'about') return this.onOpenAbout()
  },

  /** ⭐ 其它入口：全站排行榜（独立公开页；顶部三榜可切换） */
  onOpenLeaderboard() {
    this.setData({ categorySheetVisible: false })
    void go(ROUTES.topPlayers.url)
  },

  /** ⭐ 其它入口：常见问题（先给一段最短说明；独立 FAQ 页以后再说） */
  onOpenFaq() {
    this.setData({ categorySheetVisible: false })
    wx.showModal({
      title: COPY.messages.common.faq,
      content:
        COPY.messages.pages.index.onOpenFaqContent,
      showCancel: false,
      confirmText: COPY.messages.common.gotIt,
    })
  },

  /** ⭐ 其它入口：关于句拼 */
  onOpenAbout() {
    this.setData({ categorySheetVisible: false })
    wx.showModal({
      title: COPY.messages.pages.index.onOpenAbout + BRAND.name,
      content: BRAND.tagline + '\n' + BRAND.pitch,
      showCancel: false,
      confirmText: COPY.messages.common.gotIt,
    })
  },

  /**
   * ⭐⭐ 分类面板：**点一个标签 = 关面板并原地把首页队列重置为该分类的推荐流**
   *（用户 2026-12-30 定）。
   *
   * ⚠️ 不再跳标签浏览二级页：推荐排序与未筛选时完全一致，只是候选限在该分类。
   * ⚠️「全部」= 空标签：把首页 feed 恢复成不限标签的推荐流。
   */
  onPickCategory(e: WechatMiniprogram.CustomEvent<{ tag?: string }>) {
    const tag = String(e.detail?.tag ?? '')
    this.setData({ categorySheetVisible: false })
    this.data.scratch.controller?.setCategory(tag)
  },

  // ── 能量环动画 ──────────────────────────────────────────────
  /** ⭐ 从当前值逐帧过渡到目标值（28ms × 14 帧，与搬家前一致） */
  /** 把 store 里的能量 / 连胜算进导航条（页面自己的事） */
  syncNav(done?: () => void): void {
    const user = me.getState().userInfo as
      | {
          energy?: number
          energyInfiniteUntil?: string | null
          showRecording?: boolean
          streak?: { streakDays?: number; readToday?: boolean }
        }
      | null
    const pct = isEnergyPassActive(user?.energyInfiniteUntil)
      ? 100
      : typeof user?.energy === 'number'
        ? Math.max(0, Math.min(100, Math.round(user.energy)))
        : 0
    this.setData({
      energyPct: pct,
      streakDays: Number(user?.streak?.streakDays ?? 0),
      streakDone: !!user?.streak?.readToday,
      showRecording: user?.showRecording !== false,
    }, done)
  },

  /**
   * ⭐ 首页底部「N 条未读」的取数：只在 onShow / 身份变化时拉，不轮询。
   * · 未登录 / 未加入（uid 0）→ 0 条未读，不发请求；
   * · 请求失败保留旧值（不把未知写成 0），下次 onShow 再试；
   * · seq 只认最后一次回包，避免慢请求覆盖新数。
   */
  refreshNotificationUnread(): void {
    const uid = me.getState().userInfo?.id ?? 0
    const s = this.data.scratch
    s.unreadUid = uid
    const seq = ++s.unreadSeq
    if (!uid) {
      this.setData({ notificationUnreadCount: 0 })
      return
    }
    void fetchNotificationUnreadCount()
      .then((res) => {
        if (seq !== this.data.scratch.unreadSeq) return
        if ((me.getState().userInfo?.id ?? 0) !== uid) return
        this.setData({ notificationUnreadCount: res.unreadCount })
      })
      .catch(() => {
        /* 保留旧值；下次 onShow 再试 */
      })
  },

  /** 身份变了（冷启动拿到 /me / 换号 / 清身份）才重拉未读数；同一身份不重复请求 */
  syncNotificationUnreadForUser(): void {
    const uid = me.getState().userInfo?.id ?? 0
    if (uid === this.data.scratch.unreadUid) return
    this.refreshNotificationUnread()
  },

  /**
   * ⭐⭐ **确认成功后的落账顺序**（用户 2026-12-12 定）：
   *   ① 弹出 flash 的同一拍，后面 player 已切到 browsing（控制器先 setData，再启动 flash）；
   *   ② 闪屏出现前就调用 applyConfirmResult 落 store（饼干余额 / 连战等）；
   *   ③ flashies-three 按排名 → 饼干 → 积分 → 连战串行展示；最后一步点完、离场播完才 resolve；
   *   ④ 只有「饼干、积分、连战都没弹」时才补一条「未破前高」toast。
   *
   * ⚠️ 不跳「最佳战绩」页 —— 确认后的反馈全部留在首页。
   */
  /**
   * ⭐⭐ 确认结果的串行展示（flashies-three 命令式 API）：1-3 屏，页面自己控流程。
   *    · 固定顺序：排名 → 饼干 → 积分 → 连战
   *    · 排名：**位于第一屏、每次确认必弹**；名次 / 人数来自确认后实时拉取的用户最佳战绩排名
   *    · 饼干：本把真的发了饼干（新句 / 严格超越前高）⇒ 饼干屏
   *    · 积分：每一次确认的成绩都会按 逐词得分 × 音节数 × 难度系数 发积分（prd §7.6a）⇒ 有积分就弹积分屏
   *    · 连战：这一笔是「今天已计入的首次连战」（服务端 streak.readToday 且前端快照 streakDone=false）⇒ 连战屏
   *    · 每屏的配色 / 场景 / 文案来自 cookieFlowStep / pointsFlowStep / rankFlowStep 与这里；
   *      cursor 原样显示 `第 N 步`（不传总步数），actionKey 沿用 step.key（rank / cookie / points / streak）
   *    · show(view) → clicked(actionKey) 里 translate(下一屏) / hide()（最后一屏）→ done 才 resolve；
   *      failed（参数 / 挂载失败）也收口 resolve，绝不让确认 Promise 挂住
   *    · 控制器不等 resolve：先切 browsing + applyConfirmResult 落 store，再展示 flash；resolve 只表示 flash 收尾
   *
   * ⚠️ 组件常驻挂载（不 wx:if）；全屏层显隐 / canvas 卸载由组件按 open 自己管，不拦截页面点击。
   */
  showConfirmFlow(res: ClaimCookiesResponse): Promise<void> {
    const s = this.data.scratch
    /**
     * 两个奖励条件各自独立（排名不受它们影响，永远先弹）：
     *   · 饼干：这一把真的发了饼干（服务端口径：新句或严格超越前高）
     *   · 连战：这一笔是「今天已计入的首次连战」（服务端 streak.readToday 且前端快照 streakDone=false）
     */
    const gotCookie = Number(res.claimed) > 0
    /**
     * ⭐ 积分：每一次确认的成绩都会发（用户 2026-12-24 定：每次增加积分都弹积分 Flash）。
     *    0 分 = 0 积分，不弹；旧服务端没有 points 字段时当 0。
     */
    const gotPoints = Number(res.points?.earned) > 0
    /**
     * ⚠️ 兼容还没升级的 dev 服务端：旧响应没有 streak。
     *    这时不显示连战步骤，稍后 refreshMe() 会拿到真实值。
     */
    const streak = res.streak as ClaimCookiesResponse['streak'] | undefined
    /**
     * ⚠️ 不能只看前端旧快照 `!streakDone`：跨天确认昨天的待确认成绩时，快照也是 false
     *    （今天还没读），但那一笔的连战已在昨天 settle 时计入（last_read_date 还是昨天）。
     *    服务端返回的 `streak.readToday` 才是「今天有计入」的权威值 —— 隔天确认旧成绩时不弹连战。
     */
    const firstToday = shouldFlashStreak(streak, this.data.streakDone)
    const steps: FlowStep[] = []
    /**
     * ⭐ 新顺序（用户 2026-12-16 定排名/饼干/连战；2026-12-24 加积分）：排名 → 饼干 → 积分 → 连战。
     *    排名固定第一屏、每次确认必弹；rank / participantCount 由 controller 在确认后
     *    重新拉取的实时参与记录（用户最佳战绩的当前名次）带来；无效时不编造文案，不建这一步。
     */
    const rankStep = rankFlowStep(res.rank, res.participantCount)
    if (rankStep) steps.push(rankStep)
    if (gotCookie) {
      /** ⭐ 与生词复习结算共用同一步（配色 / 场景 / 步骤只在这一处给出，文案在 copy/zh-CN.ts） */
      steps.push(cookieFlowStep(res.claimed))
    }
    if (gotPoints) {
      /** ⭐ 积分 Flash：与生词复习结算共用 pointsFlowStep（3D 自转积分星） */
      steps.push(pointsFlowStep(res.points.earned, res.points.total))
    }
    if (firstToday && streak) {
      steps.push({
        key: 'streak',
        title: COPY.messages.pages.index.showConfirmFlow + Math.max(1, streak.streakDays) + COPY.messages.common.daysUnit,
        content: COPY.messages.pages.index.showConfirmFlowContent,
        /** ⭐ 连战整屏蓝底白字 */
        theme: { bg: '#4177C9', fg: '#ffffff' },
        /** ⭐ 场景：flashies-three 的火焰（音效随 scene 入场时钟触发） */
        scene: 'flame',
      })
    }
    s.pendingConfirm = res
    s.confirmApplied = false
    s.flowHadSteps = steps.length > 0
    if (steps.length === 0) return Promise.resolve()
    const views = flashiesViewsOf(steps)
    if (!views.length) return Promise.resolve()
    s.flowViews = views
    s.flowIndex = 0
    return new Promise<void>((resolve) => {
      s.flowResolve?.()
      s.flowResolve = resolve
      /**
       * 分包异步化：flashies-three 在 `subpackages/flashies` 里（占位 view → 真组件）。
       * 组件就绪前 selectComponent 拿不到实例 ⇒ 等 `waitForFlashies` 就绪后再 show；
       * 等待期间被中断 / 超时都要收口（见 showFlashiesWhenReady / failFlashies）。
       */
      void this.showFlashiesWhenReady(views)
    })
  },

  /** 等分包里的 flashies-three 就绪 → show 第一屏；中断/超时/参数问题都只收口，不挂住确认 Promise */
  async showFlashiesWhenReady(views: FlashiesViewInput[]): Promise<void> {
    const s = this.data.scratch
    const flow = await waitForFlashies(this, { alive: () => !!s.flowResolve })
    if (!s.flowResolve) return
    const first = views[0]
    if (!flow || !first) {
      this.failFlashies('mount', COPY.messages.pages.index.showFlashiesWhenReady)
      return
    }
    /** show 抛异常也必须收口（不能把确认 Promise 挂住 / 留黑层）；失败按 show 上报 */
    try {
      if (flow.show(first)) return
    } catch (e) {
      console.warn('[flashies-three] show 异常:', e)
      this.failFlashies('show', String((e && (e as Error).message) || e))
      return
    }
    this.finishConfirmFlow(false)
  },

  /**
   * ⭐ 闪屏里点了按钮：组件已把按钮锁成 loading，页面决定下一屏还是收尾。
   *    · 还有下一屏 ⇒ translate(next)
   *    · 最后一屏 ⇒ hide()（离场动画播完组件才 emit done → finishConfirmFlow）
   */
  onFlashiesClicked(e: WechatMiniprogram.CustomEvent): void {
    const s = this.data.scratch
    const key = String(((e.detail || {}) as { actionKey?: string }).actionKey || '')
    const cur = s.flowViews[s.flowIndex]
    if (!cur) return
    /** 只认当前这一屏的按钮（陈旧 / 不匹配的 actionKey 不推进流程） */
    const expected = cur.actions?.[0]?.key || ''
    if (expected && key && key !== expected) return
    const flow = this.selectComponent('#flashies-flow') as unknown as FlashiesFlowHandle | null
    if (!flow) {
      this.finishConfirmFlow(false)
      return
    }
    const next = s.flowViews[s.flowIndex + 1]
    if (!next) {
      let hidden = false
      try { hidden = !!flow.hide() } catch (e) { console.warn('[flashies-three] hide 异常:', e) }
      if (!hidden) this.finishConfirmFlow(false)
      return
    }
    s.flowIndex += 1
    let moved = false
    try { moved = !!flow.translate(next) } catch (e) { console.warn('[flashies-three] translate 异常:', e) }
    if (!moved) this.finishConfirmFlow(false)
  },

  /**
   * flashies-three 上报 failed：
   *   · show / translate / scene / mount → 致命：收口，别让确认 Promise 挂住；
   *   · render（转场启动异常）→ 组件时钟仍会走完这一屏，只记日志，不提前 resolve。
   */
  onFlashiesFailed(e: WechatMiniprogram.CustomEvent): void {
    const d = (e.detail || {}) as { stage?: string; error?: string }
    this.failFlashies(d.stage || '', d.error || '')
  },

  /** 统一的失败收口：render 只记日志（转场时钟会走完）；其余致命失败立刻 resolve，别挂住确认 Promise */
  failFlashies(stage: string, error: string): void {
    console.warn('[flashies-three] failed:', stage, error)
    if (stage === 'render') return
    if (!this.data.scratch.flowResolve) return
    /**
     * 组件致命失败时已自己关 overlay（_failMount → _closeNow）；这里再兜底 hide 一次（防老版本/异常残留），
     * 并给用户可见提示 —— 绝不能静默停在黑/空屏或直接跳走。
     */
    const flow = this.selectComponent('#flashies-flow') as unknown as FlashiesFlowHandle | null
    try { flow?.hide?.() } catch (e) { /* 收尾尽力而为 */ }
    this.toastThen('', COPY.messages.pages.index.failFlashies)
    this.finishConfirmFlow(false)
  },

  /** 离场播完（done）：resolve → 控制器收 confirmFlow 标记 / 后台刷新 */
  onFlashiesDone(): void {
    this.finishConfirmFlow(false)
  },

  /**
   * ⭐ 流程被中断（切后台 / 跳走 / 组件销毁）：
   *    不能只 resolve 把 Promise 挂住；先收起全屏流程，再直接落账，避免用户回来时
   *    「确认了但饼干/连战没更新」。
   */
  onFlashiesInterrupt(): void {
    const s = this.data.scratch
    if (!s.flowResolve) return
    const flow = this.selectComponent('#flashies-flow') as unknown as FlashiesFlowHandle | null
    try { flow?.hide?.() } catch (e) { /* 收尾尽力而为 */ }
    this.finishConfirmFlow(true)
  },

  finishConfirmFlow(interrupted: boolean): void {
    const s = this.data.scratch
    const resolve = s.flowResolve
    if (!resolve) return
    s.flowResolve = null
    s.flowViews = []
    s.flowIndex = 0
    if (interrupted) {
      const res = s.pendingConfirm
      s.pendingConfirm = null
      if (res) this.applyConfirmResult(res)
    }
    resolve()
  },

  /**
   * ⭐ browsing 已切好之后才落数据：
   *    饼干 / 连战 / 能量都从服务端权威值刷新，然后重新算顶部。
   *    中断路径会提前调用一次；控制器随后再调时直接 no-op。
   */
  applyConfirmResult(res: ClaimCookiesResponse): void {
    const s = this.data.scratch
    if (s.confirmApplied) return
    s.confirmApplied = true
    s.pendingConfirm = null
    const gotCookie = Number(res.claimed) > 0
    const streak = res.streak as ClaimCookiesResponse['streak'] | undefined
    me.applyCookieBalance(res.cookies.balance)
    /** ⭐ 积分余额先用服务端总额覆盖（在 Flash 展示前；refreshMe 只是兜底） */
    if (res.points && typeof res.points.total === 'number') me.applyPointsTotal(res.points.total)
    if (streak) me.applyStreakView(streak)
    this.syncNav()
    /** 能量 / 饼干余额等用 /me 再拉一次（失败就保留响应里的值） */
    void refreshMe()
      .then(() => this.syncNav())
      .catch(() => {})
    /** ⭐ 只有「饼干、积分、连战都没弹」时才提示未破前高；弹过任一步骤就不再补 toast */
    if (!gotCookie && !s.flowHadSteps) this.toastThen('', COPY.messages.pages.index.applyConfirmResult)
  },

  /** 原生提示；不做排队，页面只表达“现在该提示什么”。 */
  toastThen(_icon: string, text: string): void {
    if (!text) return
    wx.showToast({ title: text, icon: 'none', duration: 1500 })
  },

  /**
   * 连战状态对齐：只更新全局状态 / 顶栏，不再弹 toast。
   * 连战提示已由确认后的 flashies-three 负责。
   */
  async syncStreakState(): Promise<void> {
    const r = await syncStreak()
    if (r === 'changed') this.syncNav()
  },

  // ── 错误态 / 重试 ──────────────────────────────────────────
  onRetryFeed() {
    this.setData({ feedError: '', feedDetail: '' })
    this.data.scratch.controller?.retryFeed()
  },

  onGoRecommended() {
    this.setData({ feedError: '', feedDetail: '', canGoRecommended: false })
    this.data.scratch.controller?.goRecommended()
  },

  /**
   * ⭐ 句屏动作排「分享」⇒ 弹「分享金句」菜单（prd §7.11b）。
   * ⚠️ 真正的转发由菜单里那颗 `open-type="share"` 按钮触发下面的 `onShareAppMessage`；
   *    这里只把**当前这一句**装进菜单的数据（金句卡 / 缩略图都从它来）。
   */
  onOpenQuoteShare() {
    const info = this.data.playItemInfo as {
      articleId?: string
      text?: string
      translation?: string
      cover?: { url?: string } | null
    }
    const articleId = String(info?.articleId ?? '')
    if (!articleId || !String(info?.text ?? '').trim()) return
    this.cancelWordSpeak()
    this.setData({
      quoteShare: {
        visible: true,
        articleId,
        text: String(info.text ?? ''),
        translation: String(info.translation ?? ''),
        coverUrl: String(info.cover?.url ?? ''),
      },
    })
  },

  onCloseQuoteShare() {
    this.setData({ 'quoteShare.visible': false })
  },

  /** 最佳战绩分享：选定带不带语音后，由页面取自己的 canvas 节点再出卡。 */
  onBestSharePick(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { articleId?: string; withVoice?: boolean }
    const articleId = String(d.articleId || this.data.bestShare.articleId || '')
    if (!articleId) return
    if (d.withVoice === true && !this.data.showRecording) return
    shareBestRecordFromPage(this, articleId, d.withVoice === true)
  },

  onBestShareClose() {
    this.setData({ 'bestShare.visible': false })
  },

  /**
   * ⭐ 分享：**分享当前这一句**（带 `articleId`），点开的人直接停在这一句上；
   *    没有句子（空态）才退回品牌分享。
   */
  onShareAppMessage() {
    const player = this.selectComponent('#player') as unknown as PlayerHandle | null
    player?.pause?.()
    const controller = this.data.scratch.controller
    if (controller) {
      const info = controller.shareInfo()
      const articleId = controller.currentArticleId()
      const raw = this.data.playItemInfo as
        | { text?: string; cover?: { url?: string } | null }
        | undefined
      const text = String(raw?.text ?? '').trim()
      if (!articleId || !text) return info
      const sig = JSON.stringify([text, String(raw?.cover?.url ?? '')])
      const hit = this.data.scratch.shareThumbCache[articleId]
      if (hit?.sig === sig) return { ...info, imageUrl: hit.path }
      /**
       * ⭐ 只在真正点分享时生成，避免进入句子就后台跑 Canvas / 解码图片，
       *    和音频播放、swiper 动画抢资源。
       *    onShareAppMessage 支持返回 promise，微信最多等 3s。
       */
      const promise = buildShareThumb(text, articleId, String(raw?.cover?.url ?? ''))
        .then((path) => {
          this.data.scratch.shareThumbCache[articleId] = { path, sig }
          return { ...info, imageUrl: path }
        })
        .catch(() => info)
      return { ...info, promise }
    }
    return { title: BRAND.name + COPY.messages.common.dailySlogan, path: '/pages/index/index' }
  },
})
