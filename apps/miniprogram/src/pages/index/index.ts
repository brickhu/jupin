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
import { BRAND, formatScore, isEnergyPassActive } from '@jushuo/shared'

import { takePendingLocate } from '../../lib/pending-locate'
import { refreshMe } from '../../lib/auth'
import { syncStreak } from '../../lib/streak-sync'
import { dictAudioUrl, markDictWordKnown } from '../../lib/audio/dict-audio'
import { speak } from '../../lib/audio/tts'
import {
  fetchParticipationDetail,
  fetchSubmissionAudio,
  fetchTags,
  fetchUserProfile,
} from '../../lib/api/client'
import { playAudioUrl, stopAudio } from '../../lib/playback'
import { lookupWord } from '../../lib/api/dict'
import { fetchArticleContent } from '../../lib/content'
import * as me from '../../lib/store'
import { overlayHidden, overlayShown } from '../../lib/overlay-pause'
import { ROUTES, go } from '../../lib/route'
import { ENV } from '../../config'
import { pageColors } from '../../lib/page-theme'
import { resolveAvatarSrc } from '../../lib/avatar'
import { renderParts } from '../../lib/score-parts'
import { buildShareThumb } from '../../lib/share-thumb'
import { recordTextOf, shareCardTokensOf, type ShareCardModel } from '../../lib/share-card'
import { parseShareLaunch } from '../../lib/share-link'
import { createPlayerController } from './player-controller'
import type { PlayerCheckWord, PlayerController, PlayerHandle } from './player-controller'
import type { ClaimCookiesResponse } from '@jushuo/shared'

/** 页面自己的"不参与渲染"的状态（页面实例字段，与 data 分开） */
function newScratch() {
  return {
    /** 播放控制器（数据加载那一半；页面持有） */
    controller: null as PlayerController | null,
    /** ⭐ 全局状态（store）订阅的注销函数：连战 / 能量用它驱动导航条 */
    unsubMe: null as null | (() => void),
    /** 能量环动画定时器 */
    energyTimer: null as ReturnType<typeof setInterval> | null,
    /** 分类浮层是否已经拉过标签名录 */
    catsLoaded: false,
    catsLoading: false,
    /** 是否已经出现过可展示内容（页面级 loading 只允许在它之前兜底一次） */
    sawReady: false,
    /** 页面级 loading 的延迟兜底定时器 */
    bootTimer: null as ReturnType<typeof setTimeout> | null,
    /** 正在走「确认 → browsing」：抑制 browsing 的自动连战 toast（本次由确认流程接管） */
    confirmFlow: false,
    /** 串行 toast 的等待定时器 */
    toastTimer: null as ReturnType<typeof setTimeout> | null,
    /** 全屏流程弹窗的 resolve（用户点完最后一步 / 中断时 resolve） */
    flowResolve: null as null | (() => void),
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
  }
}

/** 空白的 confirm 逐词得分面板 */
function blankScoreSheet() {
  return {
    visible: false,
    wi: -1,
    word: '',
    ipa: '',
    meaning: '',
    score: -1,
    dp: '',
    stress: '',
    levelClass: '',
    badPhones: [] as string[],
    startMs: 0,
    endMs: 0,
  }
}

/** 空白的扫码回流弹层（prd §7.11a） */
function blankSharedInvite() {
  return {
    visible: false,
    nickname: '',
    avatarSrc: '',
    scoreText: '',
    tokens: [] as { text: string }[],
    translation: '',
    dims: [] as { label: string; pct: number }[],
    /** 分享链接带 audio=true 且有录音时才显示声波按钮 */
    hasVoice: false,
    /** 可播地址（仅 audio=true 的公开详情才有） */
    voiceSrc: '',
    articleId: '',
  }
}

/** 页面级抽屉的内容种类 */
type SheetKind = '' | 'user' | 'category'

/** worklet API 模块级引用，避免手势回调每帧解构 wx.worklet */
const WORKLET = (wx as any).worklet

Page({
  data: {
    /** 导航标题（品牌名 / 分类名）—— 由 themechange 的 title 驱动 */
    navTitle: BRAND.name as string,
    /** 当前句主题的前景色 —— nav-bar 的文字色跟着它 */
    activeFg: '#131311',
    /** ⭐ 当前句子的主题背景色（导航「加入」outline 按钮的底色用它） */
    activeBg: '#ffffff',
    /** 顶栏透明度（滑动淡出） */
    chromeOpacity: 1,
    chromeAnim: true,
    /** 能量环（0–100）与连胜 */
    energyPct: 0,
    streakDays: 0,
    streakDone: false,
    /** 自定义奖励 toast（确认战绩后串行展示） */
    toastVisible: false,
    toastIcon: '',
    toastText: '',
    /** 确认结果的全屏串行弹窗 */
    flowVisible: false,
    flowSteps: [] as Array<Record<string, string>>,
    /** 当前分类（空 = 全部）—— 分类浮层的高亮 + 标题 */
    category: '',
    /** 当前页面级抽屉内容（用户面板 / 分类 / 单词释义 / 逐词得分共用一个外壳） */
    sheetKind: '',
    /** 抽屉可用高度（屏高 − 状态栏）与底部安全区 */
    demoMaxHeight: 0,
    demoSafeBottom: 0,
    /** 开关：mask 与 panel 分开，panel 延迟卸载才能播完收起动画 */
    demoOpen: false,
    demoPanelOpen: false,
    demoMaskOn: false,
    /** panel 的首帧位移（之后由 worklet 接管） */
    demoY: null as number | null,
    /** 分段模式：词卡 / 逐词得分从半屏起，可上拖全屏并在内部滚动 */
    segmented: false,
    segmentedScrollable: false,
    /** 分类浮层「其它」入口（与用户菜单共用 menus 组件） */
    otherMenus: [
      { key: 'leaderboard', icon: 'local:leaderboard', text: '用户排行榜' },
      { key: 'faq', icon: 'local:info', text: '常见问题' },
      { key: 'about', icon: 'local:info', text: '关于句拼' },
    ],
    /** 当前环境名（错误态里显示：句库空 vs 连错环境一眼可分） */
    envName: ENV as string,
    /** ⭐ 喂给 `<player>` 的两个属性（唯一数据通道）；空对象 = 还没有任何一句 */
    playItemInfo: {} as Record<string, unknown>,
    playerState: 'loading' as string,
    /** 页面级 loading（组件迟迟没就绪的兜底） */
    /** 句库错误态（页面级：组件里不再自己画） */
    feedError: '',
    feedDetail: '',
    canGoRecommended: false,
    /** 分类选择浮层 */
    catLoading: false,
    cats: [] as { tag: string; emoji: string; count: number }[],
    /** 词卡（点词释义）：页面保留的弹窗 */
    wordSheet: {
      visible: false,
      text: '',
      ipa: '',
      meaning: '',
      tip: '',
      wi: -1,
      dict: {
        usphone: '',
        ukphone: '',
        senses: [] as string[],
        sents: [] as { en: string; zh: string }[],
        loaded: false,
      },
    },
    /** confirm 态点词：逐词得分面板（与词卡共用分段抽屉） */
    scoreSheet: blankScoreSheet(),
    /** 扫码回流弹层：TA 的战绩（prd §7.11a） */
    sharedInvite: blankSharedInvite(),
    /**
     * ⚠️ 不参与渲染的内部状态 —— 放 data 只是因为"组件的类型不会因自定义实例字段整体退化"；
     *    这里直接改它、不 setData，所以不会同步给渲染层。每实例一份（onLoad 里换掉）。
     */
    scratch: newScratch(),
  },

  onLoad(options?: Record<string, string | undefined>) {
    /**
     * ⭐ 页面级抽屉的 worklet 共享值。
     * 位置只有三个：`hiddenPos`（收起）/ `halfPos`（半屏）/ `status`（全屏，让开状态栏）。
     */
    const { shared } = (wx as any).worklet
    const sys = wx.getSystemInfoSync()
    const screen = sys.screenHeight
    const status = Math.max(0, Math.round(sys.statusBarHeight || 0))
    const max = Math.max(0, screen - status)
    ;(this as any).demo = {
      trans: shared(1000),
      scrollTop: shared(0),
      startPan: shared(true),
      segmented: shared(false),
      hiddenPos: screen,
      status,
      maxHeight: max,
      halfPos: Math.round(screen / 2),
    }
    /** ⭐ worklet 回调直接用实例字段（与示例一致，避免嵌套对象） */
    const inst = this as any
    inst.transY = inst.demo.trans
    inst.scrollTop = inst.demo.scrollTop
    inst.startPan = inst.demo.startPan
    inst.segmented = inst.demo.segmented
    inst.status = inst.demo.status
    inst.halfPos = inst.demo.halfPos
    inst.hiddenPos = inst.demo.hiddenPos

    /** ⭐ 统一主题：首页不再跟每句的 theme 变，固定用全局 page / page-on */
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
          if (!this.data.scratch.confirmFlow) void this.syncStreakToast()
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
    this.data.scratch.unsubMe = me.subscribe(() => this.syncNav())
    if (launch.participationId) void this.openSharedInvite(launch.participationId, launch.audio)
  },

  onReady() {
    const demo = (this as any).demo
    const info = wx.getSystemInfoSync()
    const screen = info.screenHeight
    demo.trans.value = demo.hiddenPos
    const safeBottom = Math.max(0, Math.round(screen - (info.safeArea?.bottom ?? screen)))
    this.setData({
      demoMaxHeight: demo.maxHeight,
      demoSafeBottom: safeBottom,
      demoY: screen,
    })
  },

  noop() {},

  onShow() {
    this.data.scratch.chromeFaded = false
    this.setData({ chromeOpacity: 1, chromeAnim: true })
    this.syncNav()
    const pickId = takePendingLocate()
    if (pickId) this.data.scratch.controller?.locate(pickId)
    this.data.scratch.controller?.onShow()
  },

  onHide() {
    this.onFlowInterrupt()
    this.data.scratch.controller?.onHide()
  },

  onUnload() {
    this.onFlowInterrupt()
    const s = this.data.scratch
    s.unsubMe?.()
    s.unsubMe = null
    if (s.bootTimer !== null) clearTimeout(s.bootTimer)
    s.bootTimer = null
    if (s.energyTimer !== null) clearInterval(s.energyTimer)
    s.energyTimer = null
    if (s.toastTimer !== null) clearTimeout(s.toastTimer)
    s.toastTimer = null
    this.data.scratch.controller?.onUnload()
    this.data.scratch.controller = null
    if (this.data.demoOpen) overlayHidden()
  },

  /**
   * ⭐ 页面级抽屉：一副外壳承载用户面板 / 分类。
   *
   * @param kind 内容种类
   */
  openSheet(kind: SheetKind) {
    const demo = (this as any).demo
    const { timing } = WORKLET
    if (!this.data.demoOpen) overlayShown()
    demo.segmented.value = false
    demo.trans.value = demo.hiddenPos
    this.setData(
      {
        sheetKind: kind,
        segmented: false,
        demoOpen: true,
        demoPanelOpen: true,
        demoMaskOn: true,
        demoY: demo.hiddenPos,
      },
      () => {
        this.bindDemoPanel()
        setTimeout(() => {
          demo.trans.value = timing(0, { duration: 220 })
        }, 32)
      },
    )
  },

  onOpenUserSheet() {
    this.openSheet('user')
  },

  onOpenCategorySheet() {
    this.openSheet('category')
  },

  /** 收起抽屉。 */
  onCloseDemoSheet() {
    const demo = (this as any).demo
    const { timing } = WORKLET
    if (this.data.demoOpen) overlayHidden()
    this.setData({ segmentedScrollable: false })
    demo.trans.value = timing(demo.hiddenPos, { duration: 220 })
    this.setData({
      demoOpen: false,
      demoY: demo.hiddenPos,
    })
    setTimeout(() => {
      this.setData({ demoMaskOn: false })
    }, 220)
    setTimeout(() => {
      this.setData({ demoPanelOpen: false, demoY: demo.hiddenPos, sheetKind: '' })
    }, 240)
  },

  setSegmentedScrollable(v: boolean) {
    if (this.data.segmentedScrollable !== v) this.setData({ segmentedScrollable: v })
  },

  bindDemoPanel() {
    const demo = (this as any).demo
    const trans = demo.trans
    ;(this as any).applyAnimatedStyle(
      '.demo-sheet-panel',
      () => {
        'worklet'
        return { transform: `translateY(${trans.value}px)` }
      },
      { immediate: true, flush: 'async' },
      () => {},
    )
  },

  /**
   * 抽屉拖动。
   *
   * 分段模式只有两个停靠点：**半屏**与**全屏**。
   *   · 上拖过中线 ⇒ 吸到全屏，并开放内部滚动；
   *   · 下拖但没到「半屏 + 80px」⇒ 吸回半屏（全屏时下拖先回半屏，而不是直接关）；
   *   · 再往下 ⇒ 关闭。
   * ⚠️ 80px 是模块内的字面量（worklet 只可靠捕获实例字段，别塞模块常量）。
   */
  demoHandlePan(e: WechatMiniprogram.CustomEvent) {
    'worklet'
    const timing = WORKLET.timing
    const runOnJS = WORKLET.runOnJS
    const state = Number((e as any).state)
    const dy = Number((e as any).deltaY || 0)
    if (state === 2) {
      const min = this.segmented.value ? this.status : 0
      const cur = this.transY.value
      const next = Math.min(this.hiddenPos, Math.max(min, cur + dy))
      if (next === cur) return
      this.transY.value = next
      return
    }
    if (state === 3 || state === 4) {
      const cur = this.transY.value
      if (this.segmented.value) {
        const half = this.halfPos
        const mid = (this.status + half) / 2
        const setScroll = this.setSegmentedScrollable.bind(this)
        if (cur <= mid) {
          this.transY.value = timing(this.status, { duration: 200 })
          this.startPan.value = true
          runOnJS(setScroll)(true)
          return
        }
        if (cur <= half + 80) {
          this.transY.value = timing(half, { duration: 200 })
          this.startPan.value = true
          runOnJS(setScroll)(false)
          return
        }
        const close = this.onCloseDemoSheet.bind(this)
        runOnJS(close)()
        return
      }
      if (cur > 60) {
        const close = this.onCloseDemoSheet.bind(this)
        runOnJS(close)()
        return
      }
      this.transY.value = timing(0, { duration: 200 })
    }
  },

  demoShouldPan() {
    'worklet'
    return this.startPan.value
  },

  demoShouldScroll(e: WechatMiniprogram.CustomEvent) {
    'worklet'
    if (!this.segmented.value) return false
    if (this.transY.value > this.status) return false
    const dy = Number((e as any).deltaY || 0)
    const take = this.scrollTop.value <= 0 && dy > 0
    this.startPan.value = take
    return !take
  },

  demoAdjustVelocity(v: number) {
    'worklet'
    return this.scrollTop.value <= 0 ? 0 : v
  },

  demoHandleScroll(e: WechatMiniprogram.CustomEvent) {
    'worklet'
    this.scrollTop.value = Number((e as any).detail?.scrollTop || 0)
  },

  /** ⭐ 落到新的一屏 ⇒ 导航条淡回 100%，并把换句意图交给控制器 */
  onSweeped(e: WechatMiniprogram.CustomEvent) {
    this.restoreChrome()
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

  /** player 的 chrome 状态（手势隐藏/恢复）直接驱动顶部导航 */
  onPlayerChrome(e: WechatMiniprogram.CustomEvent) {
    const opacity = Number((e.detail as { opacity?: number } | undefined)?.opacity)
    const v = opacity === 0 ? 0 : 1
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
    /** ⭐ confirm 大按钮 ⇒ 唯一真正的结算（写接口 / 失败处理都在控制器里） */
    if (d.kind === 'confirm') {
      this.data.scratch.controller?.confirmCheck()
      return
    }
    if (d.kind === 'board') {
      const articleId = String(d.articleId || '')
      if (articleId) void go(ROUTES.leaderboard.url + '?articleId=' + encodeURIComponent(articleId))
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

  /** ⭐ 点词：confirm 态看逐词结果，其余态打开词典词卡 */
  onWordTap(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { articleId?: string; word?: string; index?: number }
    const articleId = String(d.articleId || '')
    const clean = String(d.word || '')
    if (!articleId || !clean) return
    const wi = Number(d.index)
    if (this.data.playerState === 'confirm') {
      this.openScoreSheet(wi)
      return
    }
    void this.openWordSheet(articleId, clean, wi)
  },

  /** 导航条恢复 100% */
  restoreChrome(): void {
    if (this.data.chromeOpacity !== 1) this.setData({ chromeOpacity: 1, chromeAnim: true })
  },

  // ── 词卡（词典）─────────────────────────────────────────────
  async openWordSheet(articleId: string, clean: string, wi: number): Promise<void> {
    overlayShown()
    this.setData({
      wordSheet: {
        visible: true,
        text: clean,
        ipa: '',
        meaning: '查询中…',
        tip: '',
        wi,
        dict: { usphone: '', ukphone: '', senses: [], sents: [], loaded: false },
      },
    })
    /** ① 词表（会话缓存）只补 IPA / tip —— 拿不到不影响查词典 */
    let ipa = ''
    let tip = ''
    try {
      const detail = await fetchArticleContent(articleId)
      const w = detail.words?.[wi]
      if (w) {
        ipa = w.ipa || ''
        tip = w.tip || ''
      }
    } catch {
      /* 词表拿不到不影响查词典 */
    }
    if (!this.data.wordSheet.visible || this.data.wordSheet.text !== clean) return
    this.setData({ 'wordSheet.ipa': ipa, 'wordSheet.tip': tip })
    /** ② 词典（卡片主体） */
    void lookupWord(clean).then(({ entry, error }) => {
      if (!this.data.wordSheet.visible || this.data.wordSheet.text !== clean) return
      if (!entry) {
        this.setData({ 'wordSheet.meaning': '词典没取到：' + (error || '未知原因') })
        return
      }
      this.setData({
        'wordSheet.meaning': entry.senses[0] ?? '',
        'wordSheet.ipa': this.data.wordSheet.ipa || (entry.usphone ? '/' + entry.usphone + '/' : ''),
        'wordSheet.dict': {
          usphone: entry.usphone,
          ukphone: entry.ukphone,
          senses: entry.senses,
          sents: entry.sents,
          loaded: true,
        },
      })
    })
  },

  onWordClose() {
    this.setData({ 'wordSheet.visible': false })
    overlayHidden()
  },

  /** ⭐ 词卡里那颗喇叭 = 这个词的发音（词典音 → 插件兜底） */
  onWordSpeak() {
    void this.playWord(this.data.wordSheet.text)
  },

  async playWord(word: string): Promise<void> {
    const clean = String(word || '')
    if (!clean) return
    stopAudio()
    const dictUrl = dictAudioUrl(clean, 1)
    if (dictUrl) {
      try {
        await playAudioUrl(dictUrl, '词典发音', () => {})
        markDictWordKnown(clean)
        return
      } catch {
        /* 词典没这条 / 网络 / 白名单 ⇒ 下一步 */
      }
    }
    const file = await speak(clean)
    if (file) await playAudioUrl(file, '插件发音', () => {})
  },

  // ── confirm 逐词得分面板 ────────────────────────────────────
  openScoreSheet(wi: number): void {
    const controller = this.data.scratch.controller
    const word: PlayerCheckWord | null = controller?.wordAt(wi) ?? null
    if (!word) {
      this.setData({ scoreSheet: { ...blankScoreSheet(), visible: true, wi } })
      return
    }
    const dpLabel: Record<string, string> = {
      normal: '发音正常',
      omission: '漏读',
      insertion: '多读',
      repetition: '重复读',
      mispronunciation: '发音不准',
    }
    const score = word.score
    this.setData({
      scoreSheet: {
        visible: true,
        wi,
        word: word.word,
        ipa: word.ipa,
        meaning: '查询中…',
        score,
        dp: word.dp ? (dpLabel[word.dp] ?? word.dp) : '没有这一词的评分',
        stress: word.stress,
        levelClass: score < 0 ? '' : score >= 80 ? 'text-success' : 'text-warning',
        badPhones: word.badPhones,
        startMs: word.startMs,
        endMs: word.endMs,
      },
    })
    /** ⭐ 释义走词典（与浏览态词卡同一条：见 lib/api/dict） */
    const clean = word.word
    void lookupWord(clean).then(({ entry, error }) => {
      if (!this.data.scoreSheet.visible || this.data.scoreSheet.word !== clean) return
      this.setData({
        'scoreSheet.meaning': entry?.senses?.[0] ?? '词典没取到：' + (error || '未知原因'),
      })
    })
  },

  onScoreClose() {
    this.setData({ 'scoreSheet.visible': false })
  },

  /** ⭐ 「听我这一遍」—— 只播这个词在我录音里的那一段 */
  async onScorePlayMine() {
    const { startMs, endMs, word } = this.data.scoreSheet
    if (!(endMs > startMs)) {
      wx.showToast({ title: '这一遍没有分段录音', icon: 'none' })
      return
    }
    const sid = this.data.scratch.controller?.checkSubmissionId() ?? ''
    if (!sid) {
      wx.showToast({ title: '这一遍没有分段录音', icon: 'none' })
      return
    }
    try {
      const r = await fetchSubmissionAudio(sid)
      const src = r.audio?.src
      if (!src) throw new Error('录音已经不在了')
      stopAudio()
      await playAudioUrl(src, '我的发音', () => {}, { startMs, endMs })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || '放不出来', icon: 'none' })
    }
  },

  /** ⭐ 「听标准」—— 与词卡那颗喇叭同一条链路 */
  onScorePlayStd() {
    void this.playWord(this.data.scoreSheet.word)
  },

  // ── 扫码回流（prd §7.11a）──────────────────────────────────
  /**
   * ⭐⭐ **扫码回流**：公开参与详情 + 分享人资料 + 句子详情 ⇒ 居中浮层。
   *
   * ⚠️ **不锁句、不跳页**：首页的推荐列表照常加载，浮层只是盖在它上面。
   * ⚠️ `audio=true` 的分享链接：公开详情下发 audio ⇒ 弹层显示声波按钮，
   *    并**自动播放分享人的录音**；默认链接没有 audio ⇒ 不显示声波、不出声。
   * ⚠️ 标准音（底部 player）仍不自动播：`onLoad` 传的是 autoplay=false。
   */
  async openSharedInvite(participationId: string, audio = false): Promise<void> {
    try {
      const rec = await fetchParticipationDetail(participationId, audio)
      if (!rec) {
        wx.showToast({ title: '这条战绩不在了', icon: 'none' })
        return
      }
      const [profile, detail] = await Promise.all([
        fetchUserProfile(rec.userId).catch(() => null),
        fetchArticleContent(rec.articleId).catch(() => null),
      ])
      const avatarSrc = await resolveAvatarSrc(profile?.avatarUrl, rec.userId)
      const text = recordTextOf(rec, detail?.text ?? '')
      const tokens = shareCardTokensOf(text)
      const dims = renderParts(rec.scoreParts).map((d) => ({ label: d.label, pct: Math.round(d.pct) }))
      /** 浮层要盖住原声（组件内部也会登记 overlay-pause；这里先停一下避免抢拍） */
      ;(this.selectComponent('#player') as unknown as PlayerHandle | null)?.pause?.()
      this.setData({
        sharedInvite: {
          visible: true,
          nickname: String(profile?.nickname ?? '').trim() || '句拼用户',
          avatarSrc,
          scoreText: formatScore(rec.bestScore),
          tokens,
          translation: String(detail?.translation ?? '').trim(),
          dims,
          hasVoice: !!rec.audio,
          voiceSrc: rec.audio?.url ?? '',
          articleId: rec.articleId,
        },
      })
      /** ⭐ 卡片一展出就播分享人的语音；自动播放被系统拦下时静默，声波按钮仍可点 */
      if (rec.audio?.url) void this.playSharedInviteVoice(rec.audio.url, true)
    } catch (err) {
      wx.showToast({ title: (err as Error).message || '这条战绩加载失败', icon: 'none' })
    }
  },

  /**
   * 浮层上的声波：听分享人这一遍。
   * ⚠️ 地址来自**已授权的公开参与详情**（audio=true 才有）；没有再提示"没有公开"。
   */
  async onSharedInvitePlayVoice(): Promise<void> {
    await this.playSharedInviteVoice(this.data.sharedInvite.voiceSrc, false)
  },

  /**
   * ⭐ 播分享人的录音。
   * @param silent 自动播放时为 true：被系统拦下 / 解码失败不弹 toast，
   *               用户仍可点声波按钮（手动播放会给出原因）。
   */
  async playSharedInviteVoice(src: string, silent: boolean): Promise<void> {
    if (!src) {
      if (!silent) wx.showToast({ title: 'TA 没有公开这段语音', icon: 'none' })
      return
    }
    try {
      stopAudio()
      await playAudioUrl(src, 'TA 的录音', () => {})
    } catch (err) {
      if (!silent) wx.showToast({ title: (err as Error).message || '放不出来', icon: 'none' })
    }
  },

  /** 取消 ⇒ 关浮层，播底部 player 当前推荐的句子（用户显式点了才出声） */
  onSharedInviteCancel(): void {
    this.setData({ 'sharedInvite.visible': false })
    stopAudio()
    ;(this.selectComponent('#player') as unknown as PlayerHandle | null)?.play?.(0)
  },

  /** 加入挑战 ⇒ 关浮层，重新加载并定位到分享的那一句 */
  onSharedInviteJoin(): void {
    const articleId = this.data.sharedInvite.articleId
    this.setData({ 'sharedInvite.visible': false })
    stopAudio()
    if (articleId) this.data.scratch.controller?.locate(articleId)
  },

  // ── 顶栏 ────────────────────────────────────────────────────
  /** 双击顶栏「回到最新」→ 控制器定位到最近一批的首句 */
  onBackToLatest() {
    this.data.scratch.controller?.backToLatest()
  },

  async onOpenCategory() {
    /** ⚠️ 浮层登记 / 暂停原声统一在 openSheet 里做，这里别再重复登记 */
    this.openSheet('category')
    if (this.data.scratch.catsLoaded || this.data.scratch.catsLoading) return
    this.data.scratch.catsLoading = true
    this.setData({ catLoading: true })
    try {
      const r = await fetchTags()
      this.data.scratch.catsLoaded = true
      /** ⭐ 接口已固定返回 12 个共鸣标签（带 emoji），直接渲染 */
      this.setData({ cats: r.items.map((t) => ({ tag: t.tag, emoji: t.emoji, count: t.count })) })
    } catch {
      /* 拉不到就先只给「全部」—— 不拦住浮层 */
    } finally {
      this.data.scratch.catsLoading = false
      this.setData({ catLoading: false })
    }
  },

  onCloseCategory() {
    this.onCloseDemoSheet()
  },

  /** ⭐ 搜索短句：搜索接口还没上，先明确提示，不做"点了没反应"的死输入框 */
  onSearchShort() {
    wx.showToast({ title: '搜索短句即将上线', icon: 'none' })
  },

  /** ⭐ 分类面板的「全部」：清掉当前分类，回不限标签的推荐流 */
  onClearCategory() {
    this.onCloseCategory()
    if (this.data.category === '') return
    this.setData({ category: '', navTitle: BRAND.name })
    this.data.scratch.controller?.setCategory('')
  },

  /** ⭐ 分类浮层「其它」：menus 只抛 select，这里按 key 分发 */
  onTapItem(e: WechatMiniprogram.CustomEvent) {
    const key = (e.detail as { key?: string }).key
    if (key === 'leaderboard') return this.onOpenLeaderboard()
    if (key === 'faq') return this.onOpenFaq()
    if (key === 'about') return this.onOpenAbout()
  },

  /**
   * ⭐ 其它入口：用户排行榜
   * ⚠️ 现在的 `pages/leaderboard` 是**按句**榜单（必须带 articleId），
   *    没有"全站用户排行"这个页面 —— 先明确提示，别跳到一句空的错误页。
   */
  onOpenLeaderboard() {
    this.onCloseCategory()
    wx.showModal({
      title: '用户排行榜',
      content: '全站排行榜即将上线；现在可以先点句子卡片上的「N人读」看本句排名。',
      showCancel: false,
      confirmText: '知道了',
    })
  },

  /** ⭐ 其它入口：常见问题（先给一段最短说明；独立 FAQ 页以后再说） */
  onOpenFaq() {
    this.onCloseCategory()
    wx.showModal({
      title: '常见问题',
      content:
        '点底部胶囊开始录音，读完会自动结束。\n确认成绩后按分数得饼干；能量与战绩在「我的」里看。',
      showCancel: false,
      confirmText: '知道了',
    })
  },

  /** ⭐ 其它入口：关于句拼 */
  onOpenAbout() {
    this.onCloseCategory()
    wx.showModal({
      title: '关于' + BRAND.name,
      content: BRAND.tagline + '\n' + BRAND.pitch,
      showCancel: false,
      confirmText: '知道了',
    })
  },

  /**
   * ⭐⭐ 分类面板：**点一个标签 = 打开标签浏览的二级页**（用户 2026-12-07 定）。
   *
   * ⚠️ 不再在原地切换首页 feed：首页的 feed 是"刷句子"的主流程，
   *    切分类会把它清空重来；而"看看这个标签下有哪些句子"是一次离开再回来的浏览。
   * ⇒ 点标签只做两件事：关面板、`navigateTo(pages/tag?tag=…)`。
   *
   * ⚠️ 打开它**不能用 go()**：选中的句子要经 EventChannel 回传（pick），
   *    go() 没有 `events` 这层入口（与口语测评结果页同一条理由）。
   *
   * ⚠️「全部」不是标签（没有可浏览的二级页）⇒ 仍然是"回推荐流"：
   *    把首页 feed 恢复成不限标签的那一版。
   */
  onPickCategory(e: WechatMiniprogram.TouchEvent) {
    const tag = String(e.currentTarget.dataset.tag ?? '')
    this.onCloseCategory()
    if (!tag) {
      if (this.data.category === '') return
      this.setData({ category: '', navTitle: BRAND.name })
      this.data.scratch.controller?.setCategory('')
      return
    }
    wx.navigateTo({
      url: ROUTES.tag.url + '?tag=' + encodeURIComponent(tag),
      /**
       * ⭐ 通道 ①：把 tag 递给二级页（URL 已经带了，这里是"官方通道"的兜底/权威来源）。
       * ⚠️ 二级页在 onLoad 里注册 `tag` 监听，而 success 回调晚于它 —— 不会漏。
       */
      success: (res) => {
        res.eventChannel.emit('tag', { tag })
      },
      /** ⭐ 通道 ②：二级页点了一条句子 ⇒ 首页定位到那一句（并限定后续列表在这个标签） */
      events: {
        pick: (data: unknown) => {
          const articleId = String((data as { articleId?: string } | undefined)?.articleId ?? '')
          if (articleId) this.onTagPick(tag, articleId)
        },
      },
      fail: () => wx.showToast({ title: '打开分类失败', icon: 'none' }),
    })
  },

  /**
   * ⭐ 从标签浏览页选中一句 ⇒ 返回首页并**定位到这一句**（用户 2026-12-07）。
   *
   * ⚠️⚠️ 首页的列表**永远是通用的动态 playlist**（每次生成/追加），
   *    与标签无关 —— 这里**只做定位**，不把分类锁到该 tag。
   *    两种情况只是同一个播放列表流："带句子 id 进入"（首屏停在该句）与
   *    "不带句子 id 进入"（从列表开头开始），区别仅此而已。
   */
  onTagPick(_tag: string, articleId: string) {
    this.data.scratch.controller?.locate(articleId)
  },

  // ── 能量环动画 ──────────────────────────────────────────────
  /** ⭐ 从当前值逐帧过渡到目标值（28ms × 14 帧，与搬家前一致） */
  animateEnergy(to: number) {
    const target = Math.max(0, Math.min(100, Math.round(Number(to) || 0)))
    const s = this.data.scratch
    if (s.energyTimer !== null) clearInterval(s.energyTimer)
    s.energyTimer = null
    if (s.toastTimer !== null) clearTimeout(s.toastTimer)
    s.toastTimer = null
    const from = Number(this.data.energyPct) || 0
    if (from === target) return
    const steps = 14
    const stepMs = 28
    let i = 0
    s.energyTimer = setInterval(() => {
      i += 1
      const v = Math.round(from + ((target - from) * i) / steps)
      this.setData({ energyPct: v })
      if (i >= steps) {
        if (s.energyTimer !== null) clearInterval(s.energyTimer)
        s.energyTimer = null
      }
    }, stepMs)
  },

  /** 把 store 里的能量 / 连胜算进导航条（页面自己的事） */
  syncNav(done?: () => void): void {
    const user = me.getState().userInfo as
      | { energy?: number; energyInfiniteUntil?: string | null; streak?: { streakDays?: number; readToday?: boolean } }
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
    }, done)
  },

  /**
   * ⭐⭐ **确认成功后的落账顺序**（用户 2026-12-12 定）：
   *   ① browsing 的 setData 已完成（控制器保证）；
   *   ② 饼干余额先落 store；
   *   ③ 弹「+N块饼干」；
   *   ④ toast 结束后再比对服务端 streak：不一致才 set 顶部并弹「连战N天」。
   *
   * ⚠️ 多个 toast **串行**：上一条的展示时间结束（timer）才触发下一条。
   * ⚠️ 不跳「最佳战绩」页 —— 确认后的反馈全部留在首页。
   */
  /**
   * ⭐⭐ 确认结果的串行展示：1-N 个全屏步骤，用户逐步点「我知道了」。
   *    · 连战有变化才插 fire 步骤；饼干步骤始终有
   *    · 组件只在最后一步 emit done；resolve 后控制器才回 browsing
   */
  showConfirmFlow(res: ClaimCookiesResponse): Promise<void> {
    const gotCookie = Number(res.claimed) > 0
    /**
     * ⚠️ 兼容还没升级的 dev 服务端：旧响应没有 streak。
     *    这时不显示连战步骤，稍后 refreshMe() 会拿到真实值。
     */
    const streak = res.streak as ClaimCookiesResponse['streak'] | undefined
    /** ⭐ 未破前高：不弹全屏流程，直接回 browsing，由 applyConfirmResult 弹 toast */
    if (!gotCookie) return Promise.resolve()
    const beforeDays = this.data.streakDays
    const beforeDone = this.data.streakDone
    const streakChanged =
      !!streak && (beforeDays !== streak.streakDays || beforeDone !== streak.readToday)
    const steps: Array<Record<string, string>> = []
    if (streakChanged && streak) {
      steps.push({
        image: '/assets/fire.svg',
        title: '连战' + Math.max(1, streak.streakDays) + '天',
        content: '连续战斗，继续保持',
        color: 'var(--colors-accent)',
        sound: '/assets/beep.wav',
      })
    }
    steps.push({
      image: '/assets/cookie.svg',
      title: '+' + res.claimed + '块饼干',
      content: '饼干可以补充能量及连战天数',
      color: '#D19B61',
      sound: '/assets/ding.wav',
    })
    this.data.scratch.pendingConfirm = res
    this.data.scratch.confirmApplied = false
    this.setData({ flowVisible: true, flowSteps: steps })
    return new Promise<void>((resolve) => {
      this.data.scratch.flowResolve?.()
      this.data.scratch.flowResolve = resolve
    })
  },

  /** 最后一步点完：只 resolve，不在这里隐藏（等 browsing setData 后再收） */
  onFlowDone(): void {
    this.finishConfirmFlow(false)
  },

  /**
   * ⭐ 流程被中断（切后台 / 跳走 / 组件销毁）：
   *    不能只 resolve 把 Promise 挂住；这里直接落账并隐藏，避免用户回来时
   *    「确认了但饼干/连战没更新」。
   */
  onFlowInterrupt(): void {
    this.finishConfirmFlow(true)
  },

  finishConfirmFlow(interrupted: boolean): void {
    const s = this.data.scratch
    const resolve = s.flowResolve
    if (!resolve) return
    s.flowResolve = null
    if (interrupted) {
      const res = s.pendingConfirm
      s.pendingConfirm = null
      this.setData({ flowVisible: false })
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
    const streakChanged =
      !!streak &&
      (this.data.streakDays !== streak.streakDays || this.data.streakDone !== streak.readToday)
    this.setData({ flowVisible: false })
    me.applyCookieBalance(res.cookies.balance)
    if (streak) me.applyStreakView(streak)
    this.syncNav()
    /** 能量 / 饼干余额等用 /me 再拉一次（失败就保留响应里的值） */
    void refreshMe()
      .then(() => this.syncNav())
      .catch(() => {})
    /**
     * ⭐ 未破前高：没有全屏流程，回 browsing 之后只弹 toast。
     *    连战如果真有变化，再串行补一条 fire toast。
     */
    if (!gotCookie) {
      this.toastThen('', '未破前高，继续加油！', () => {
        if (streakChanged && streak) {
          this.toastThen('local:fire', '连战' + Math.max(1, streak.streakDays) + '天')
        }
      })
    }
  },

  /**
   * 自定义带图标 toast：显示 1.5s → 淡出 → 回调。
   * ⚠️ 微信没有 toast 关闭回调；这里用 setData + 定时器作为「上一条结束」的信号。
   */
  toastThen(icon: string, text: string, done?: () => void): void {
    if (!text) {
      done?.()
      return
    }
    const s = this.data.scratch
    if (s.toastTimer !== null) clearTimeout(s.toastTimer)
    s.toastTimer = null
    this.setData({ toastVisible: true, toastIcon: icon, toastText: text })
    s.toastTimer = setTimeout(() => {
      this.setData({ toastVisible: false }, () => {
        s.toastTimer = setTimeout(() => {
          s.toastTimer = null
          done?.()
        }, 200)
      })
    }, 1500)
  },

  /**
   * ⭐⭐ **连战天数对齐**（用户 2026-12-07 定的口径）：
   *    只要显示 browsing 就跑一次；**本地记的日期 == 今天 ⇒ 直接跳过**（不发请求）。
   *    对齐后如果全局状态真的变了（今日已读翻成 true / 天数变化）⇒ 弹「连战N天」。
   * ⚠️ 它是"全局状态变更"的副作用，不是"确认战绩"的副作用 —— 所以不会和 `+N块饼干` 撞车。
   * ⚠️ 失败静默：下次进入 browsing 再试；连战详情页有手工入口。
   */
  async syncStreakToast(): Promise<void> {
    const r = await syncStreak()
    if (r !== 'changed') return
    /** 🔥N 先更新，再弹提示 */
    this.syncNav()
    if (!this.data.streakDone) return
    this.toastThen('local:fire', '连战' + Math.max(1, this.data.streakDays) + '天')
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
    return { title: BRAND.name + ' · 每天读一句，AI 给你打分', path: '/pages/index/index' }
  },
})
