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
import { dictAudioSrc, markDictWordKnown } from '../../lib/audio/dict-audio'
import { speak } from '../../lib/audio/tts'
import {
  fetchParticipationDetail,
  fetchSubmissionAudio,
  fetchUserProfile,
} from '../../lib/api/client'
import { playAudioUrl, stopAudio } from '../../lib/playback'
import { lookupWord } from '../../lib/api/dict'
import { fetchArticleContent } from '../../lib/content'
import * as me from '../../lib/store'
import { ROUTES, go, openSearchPage } from '../../lib/route'
import { ENV } from '../../config'
import { pageColors } from '../../lib/page-theme'
import { resolveAvatarSrc } from '../../lib/avatar'
import { scoreClassOf } from '../../lib/score-colors'
import { renderParts } from '../../lib/score-parts'
import { buildShareThumb } from '../../lib/share-thumb'
import { recordTextOf, shareCardTokensOf, type ShareCardModel } from '../../lib/share-card'
import { parseShareLaunch } from '../../lib/share-link'
import { createPlayerController } from './player-controller'
import type { PlayerCheckWord, PlayerController, PlayerHandle } from './player-controller'
import { cookieFlowStep, rankFlowStep, DEFAULT_CONFIRM_TEXT, type FlowStep } from '../../lib/flashies-steps'
import { waitForFlashies, type FlashiesFlowHandle } from '../../lib/flashies-flow'
import type { FlashiesViewInput } from '../../subpackages/flashies/components/flashies-three/view'
import type { AudioRef, ClaimCookiesResponse, DictAudioRefs } from '@jushuo/shared'

/**
 * 共享的 FlowStep（cookieFlowStep / rankFlowStep / 连战步骤）→ flashies-three view：
 *   · cursor 只给 `第 N 步`，不传总步数（组件不推算总步数）；
 *   · actionKey 沿用 step.key（cookie / rank / streak），clicked 里据此决定 translate / hide。
 */
function flashiesViewsOf(steps: FlowStep[]): FlashiesViewInput[] {
  return steps.map((step, i) => ({
    cursor: '第 ' + (i + 1) + ' 步',
    title: step.title,
    desc: step.content || '',
    scene: step.scene,
    theme: step.theme,
    actions: [{ key: step.key || 'step-' + (i + 1), label: step.confirm?.text || DEFAULT_CONFIRM_TEXT }],
  }))
}

/** 页面自己的"不参与渲染"的状态（页面实例字段，与 data 分开） */
function newScratch() {
  return {
    /** 播放控制器（数据加载那一半；页面持有） */
    controller: null as PlayerController | null,
    /** ⭐ 全局状态（store）订阅的注销函数：连战 / 能量用它驱动导航条 */
    unsubMe: null as null | (() => void),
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
    /** 这个词的英美发音（静态存储；null = 还没存，播时回退直连/TTS） */
    audio: { us: null, uk: null } as DictAudioRefs,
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
    /** 当前分类（空 = 全部）—— 分类浮层的高亮 + 标题 */
    category: '',
    /** 当前页面级抽屉内容（用户面板 / 分类 / 单词释义 / 逐词得分共用一个外壳） */
    categorySheetVisible: false,
    userSheetVisible: false,
    /** 底部安全区（内容容器自己使用） */
    safeBottom: 0,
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
    /** 点词释义：只保留开关和定位，数据在 word-sheet 组件内 */
    wordSheet: { visible: false, articleId: '', text: '', wi: -1 },
    /** confirm 态点词：逐词得分面板（与词卡共用分段抽屉） */
    scoreSheet: blankScoreSheet(),
    /** 扫码回流弹层：TA 的战绩（prd §7.11a） */
    sharedInvite: blankSharedInvite(),
    /** ⭐ 分享金句的底部菜单（prd §7.11b） */
    quoteShare: blankQuoteShare(),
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
    const info = wx.getSystemInfoSync()
    const safeBottom = Math.max(0, Math.round(info.screenHeight - (info.safeArea?.bottom ?? info.screenHeight)))
    this.setData({ safeBottom: safeBottom })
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
    this.onFlashiesInterrupt()
    this.data.scratch.controller?.onHide()
  },

  onUnload() {
    this.onFlashiesInterrupt()
    const s = this.data.scratch
    s.unsubMe?.()
    s.unsubMe = null
    if (s.bootTimer !== null) clearTimeout(s.bootTimer)
    s.bootTimer = null
    this.data.scratch.controller?.onUnload()
    this.data.scratch.controller = null
  },

  /**
   * ⭐ 页面级抽屉：一副外壳承载用户面板 / 分类。
   *
   * @param kind 内容种类
   */
  onOpenUserSheet() {
    this.setData({ userSheetVisible: true, categorySheetVisible: false })
  },

  onUserSheetClose() {
    this.setData({ userSheetVisible: false })
  },

  onCategorySheetClose() {
    this.setData({ categorySheetVisible: false })
  },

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
    this.setData({ wordSheet: { visible: true, articleId, text: clean, wi } })
  },

  /** 导航条恢复 100% */
  restoreChrome(): void {
    this.data.scratch.chromeFaded = false
    if (this.data.chromeOpacity !== 1) this.setData({ chromeOpacity: 1, chromeAnim: true })
  },

  onWordSheetClose() {
    this.setData({ 'wordSheet.visible': false })
  },

  async playWord(word: string, ref?: AudioRef | null): Promise<void> {
    const clean = String(word || '')
    if (!clean) return
    stopAudio()
    /** ⭐ 优先我们自己的静态副本，其次有道直连 */
    const dictUrl = await dictAudioSrc(clean, 1, ref)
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
        levelClass: scoreClassOf(score),
        badPhones: word.badPhones,
        startMs: word.startMs,
        endMs: word.endMs,
        audio: { us: null, uk: null },
      },
    })
    /** ⭐ 释义走词典（与浏览态词卡同一条：见 lib/api/dict） */
    const clean = word.word
    void lookupWord(clean).then(({ entry, error }) => {
      if (!this.data.scoreSheet.visible || this.data.scoreSheet.word !== clean) return
      this.setData({
        'scoreSheet.meaning': entry?.senses?.[0] ?? '词典没取到：' + (error || '未知原因'),
        'scoreSheet.audio': entry?.audio ?? { us: null, uk: null },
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
    void this.playWord(this.data.scoreSheet.word, this.data.scoreSheet.audio?.us)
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

  onOpenCategory() {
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

  /**
   * ⭐ 其它入口：用户排行榜
   * ⚠️ 现在的 `pages/leaderboard` 是**按句**榜单（必须带 articleId），
   *    没有"全站用户排行"这个页面 —— 先明确提示，别跳到一句空的错误页。
   */
  onOpenLeaderboard() {
    this.setData({ categorySheetVisible: false })
    wx.showModal({
      title: '用户排行榜',
      content: '全站排行榜即将上线；现在可以先点句子卡片上的「N人读」看本句排名。',
      showCancel: false,
      confirmText: '知道了',
    })
  },

  /** ⭐ 其它入口：常见问题（先给一段最短说明；独立 FAQ 页以后再说） */
  onOpenFaq() {
    this.setData({ categorySheetVisible: false })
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
    this.setData({ categorySheetVisible: false })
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
  onPickCategory(e: WechatMiniprogram.CustomEvent<{ tag?: string }>) {
    const tag = String(e.detail?.tag ?? '')
    this.setData({ categorySheetVisible: false })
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
   *   ② 饼干余额 / 连战由 applyConfirmResult 落 store；
   *   ③ 需要时弹 1-3 屏全屏闪屏（flashies-three）；最后一步点完、离场播完才 resolve；
   *   ④ 只有「饼干、连战都没弹」时才补一条「未破前高」toast。
   *
   * ⚠️ 不跳「最佳战绩」页 —— 确认后的反馈全部留在首页。
   */
  /**
   * ⭐⭐ 确认结果的串行展示（flashies-three 命令式 API）：1-3 屏，页面自己控流程。
   *    · 固定顺序：排名 → 饼干 → 连战
   *    · 排名：**每次确认必弹**（位于第一屏）；名次 / 人数有效时用服务端口径，无效时走兜底文案不编数字
   *    · 饼干：本把真的发了饼干（新句 / 严格超越前高）⇒ 饼干屏
   *    · 连战：今天**首次**参与（前端快照 streakDone 还是 false）⇒ 连战屏
   *    · 每屏的配色 / 场景 / 文案来自 cookieFlowStep / rankFlowStep 与这里；
   *      cursor 原样显示 `第 N 步`（不传总步数），actionKey 沿用 step.key（rank / cookie / streak）
   *    · show(view) → clicked(actionKey) 里 translate(下一屏) / hide()（最后一屏）→ done 才 resolve；
   *      failed（参数 / 挂载失败）也收口 resolve，绝不让确认 Promise 挂住
   *    · resolve 后控制器切 browsing，再 applyConfirmResult 落 store（原有落账顺序不变）
   *
   * ⚠️ 组件常驻挂载（不 wx:if）；全屏层显隐 / canvas 卸载由组件按 open 自己管，不拦截页面点击。
   */
  showConfirmFlow(res: ClaimCookiesResponse): Promise<void> {
    const s = this.data.scratch
    /**
     * 两个奖励条件各自独立（排名不受它们影响，永远先弹）：
     *   · 饼干：这一把真的发了饼干（服务端口径：新句或严格超越前高）
     *   · 连战：今天**首次**参与（前端快照 streakDone 还是 false）
     */
    const gotCookie = Number(res.claimed) > 0
    /**
     * ⚠️ 兼容还没升级的 dev 服务端：旧响应没有 streak。
     *    这时不显示连战步骤，稍后 refreshMe() 会拿到真实值。
     */
    const streak = res.streak as ClaimCookiesResponse['streak'] | undefined
    const firstToday = !!streak && !this.data.streakDone
    const steps: FlowStep[] = []
    /**
     * ⭐ 新顺序（用户 2026-12-16 定）：排名 → 饼干 → 连战。
     *    排名每次确认必弹：名次 / 人数有效时用服务端口径；无效时不编数字，走「本次挑战完成」兜底文案。
     */
    const rankStep = rankFlowStep(res.rank, res.participantCount) || {
      key: 'rank',
      title: '本次挑战完成',
      content: '成绩已记录，继续加油！',
      theme: { bg: '#8A38F5', fg: '#FFF3D8' },
      scene: 'trophy',
    }
    steps.push(rankStep)
    if (gotCookie) {
      /** ⭐ 与生词复习结算共用同一步（配色 / 场景 / 文案只在这一处） */
      steps.push(cookieFlowStep(res.claimed))
    }
    if (firstToday && streak) {
      steps.push({
        key: 'streak',
        title: '连战' + Math.max(1, streak.streakDays) + '天',
        content: '连续战斗，继续保持',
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
      this.failFlashies('mount', 'flashies-three 分包组件未就绪')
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
    this.toastThen('', '闪屏加载失败')
    this.finishConfirmFlow(false)
  },

  /** 离场播完（done）：resolve → 控制器切 browsing / 落账 */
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
    if (streak) me.applyStreakView(streak)
    this.syncNav()
    /** 能量 / 饼干余额等用 /me 再拉一次（失败就保留响应里的值） */
    void refreshMe()
      .then(() => this.syncNav())
      .catch(() => {})
    /** ⭐ 只有「饼干、连战都没弹」时才提示未破前高；弹过任一步骤就不再补 toast */
    if (!gotCookie && !s.flowHadSteps) this.toastThen('', '未破前高，继续加油！')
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
