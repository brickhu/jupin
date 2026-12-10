/**
 * ⭐⭐ **首页 = 导航条 + `<player>` + 弹窗**（B126 第 2 步之后的样子）。
 *
 * 句子滑屏、底部操作区、录音四态、pb、原声渐变光，以及驱动它们的**全部交互逻辑**
 * 都搬进了 `components/player/`（受控功能组件）；而**数据加载**（播放列表 / 单句五份 /
 * 音频 / 参与 / 统计 / 收藏 / 提交检测 / 确认战绩）在页面侧的
 * `pages/index/player-controller.ts` 里。
 *
 * 本页只剩三件事：
 *
 *   ① `<nav-bar>`：头像 / 能量环 / 连胜 / 标题 / 下拉；
 *   ② 页面级弹窗：**词卡浮层** / **pb 逐词抽屉** / **分类浮层**；
 *      （「口语测评」不是弹层了：出分后压一页 `pages/check-result`，见下面的 checkChannel）
 *   ③ 把 `<player>` 抛上来的事件翻译成"页面级反应"：标题色、能量环动画、连胜 toast、
 *      榜单跳转、吐司、分享。
 *
 * ⚠️ 本页**不持有** `slides / cur / activeWord / phase / dock*` 这些字段 ——
 *    两份真相是这一轮重构要消灭的东西。要用就走 `<player>` 的公开方法 / 事件。
 */
import { BRAND, formatScore, isEnergyPassActive, participationEntrancePath } from '@jushuo/shared'

import { refreshMe } from '../../lib/auth'
import { takePendingLocate } from '../../lib/pending-locate'
import { syncStreak } from '../../lib/streak-sync'
import { dictAudioUrl, markDictWordKnown } from '../../lib/audio/dict-audio'
import { speak } from '../../lib/audio/tts'
import {
  fetchParticipation,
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
import { resolveAvatarSrc, resolveShareCardAvatar } from '../../lib/avatar'
import { renderParts } from '../../lib/score-parts'
import { ensureShareQrFile } from '../../lib/share-qr'
import { ensureLocalCover } from '../../lib/cover-cache'
import { exportShareCard } from '../../lib/share-card-export'
import { buildShareThumb } from '../../lib/share-thumb'
import {
  recordTextOf,
  shareCardModelOf,
  shareCardTokensOf,
  type ShareCardModel,
} from '../../lib/share-card'
import { parseShareLaunch } from '../../lib/share-link'
import { createPlayerController } from './player-controller'
import type { CheckSheetData, PlayerController, PlayerHandle, PlayerPbWord } from './player-controller'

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
    /** 这一轮手势里导航条是否已经淡出过（过阈值 ⇒ 0%，落屏后再恢复） */
    chromeFaded: false,
    /**
     * ⭐ 口语测评结果页的 EventChannel（页面打开期间有效）。
     * ⚠️ 不进 data 的渲染字段：通道对象是函数集合，data 只能放可 JSON 化的值。
     */
    checkChannel: null as WechatMiniprogram.EventChannel | null,
    /** 结果页是否还开着 —— onShow 时用它判「用户是不是直接返回了」 */
    checkPageOpen: false,
    /** 这一轮结果页有没有确认成功（成功返回时**不要**再走「直接返回」的收尾） */
    checkConfirmed: false,
    /** 正在生成 / 拉起分享卡：防连点（连续两声会生成两张、弹两次系统面板） */
    sharing: false,
    /** 首页浏览态分享缩略图：按 articleId 缓存 { 路径, 数据签名 } / 正在生成的任务 */
    shareThumbCache: {} as Record<string, { path: string; sig: string }>,
    shareThumbPending: {} as Record<string, { sig: string; task: Promise<void> }>,
  }
}

/**
 * 空白的口语测评结果数据（页面 data 的初值 / 关页时复位）。
 * ⚠️ 真正的展示在结果页；首页这一份只是「最后一份」的缓存，`hideCheckSheet` 会清空它。
 */
function blankCheckPanel(): CheckSheetData {
  return {
    visible: false,
    scoreText: '',
    scorePrecise: '',
    prevText: '',
    durText: '',
    dims: [],
    wordViews: [],
    words: [],
    engineRaw: '',
    engine: null,
    btnText: '',
    hint: '',
    busy: false,
    submissionId: '',
    articleId: '',
  }
}

/** 口语测评结果页还在页面栈里吗 —— 判「上一轮留下的通道还活着」用（见 showCheckSheet） */
function resultPageAlive(): boolean {
  return getCurrentPages().some((p) => p.route === ROUTES.checkResult.route)
}

/** 空白的 pb 逐词抽屉 */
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

/** `wx.showShareImageMenu` 的本地声明（旧 typings 里可能没有） */
type ShowShareImageMenu = (opts: {
  path: string
  /**
   * ⭐ 图片消息上那个「小程序入口」点进去的路径（基础库 3.2.0+）。
   * ⚠️ 不配的话默认是**当前页**（没有 participation 参数）—— 朋友点入口只会进首页，
   *    不会弹「TA 的战绩」；所以必须显式配成与小程序码同一条回流路径。
   */
  entrancePath?: string
  /** 是否在图片消息上带小程序入口（默认 true；这里显式写，意图清楚） */
  needShowEntrance?: boolean
  success?: () => void
  fail?: (err: { errMsg?: string }) => void
}) => void

Page({
  data: {
    /** 导航标题（品牌名 / 分类名）—— 由 themechange 的 title 驱动 */
    navTitle: BRAND.name as string,
    /** 当前句主题的前景色 —— nav-bar 的文字色跟着它 */
    activeFg: '#131311',
    /** ⭐ 当前句子的主题背景色（导航「加入」outline 按钮的底色用它） */
    activeBg: '#ffffff',
    /** 顶栏透明度（滑动淡出） */
    chromeOpacity: 0,
    chromeAnim: true,
    /** 能量环（0–100）与连胜 */
    energyPct: 0,
    streakDays: 0,
    streakDone: false,
    /** 当前分类（空 = 全部）—— 分类浮层的高亮 + 标题 */
    category: '',
    /** 当前环境名（错误态里显示：句库空 vs 连错环境一眼可分） */
    envName: ENV as string,
    /** ⭐ 喂给 `<player>` 的两个属性（唯一数据通道）；空对象 = 还没有任何一句 */
    playItemInfo: {} as Record<string, unknown>,
    playerState: 'loading' as string,
    /** pb 态点词抽屉的补充数据（逐词结果 / 被采纳录音） */
    playerPb: null as unknown,
    /** 页面级 loading（组件迟迟没就绪的兜底） */
    /** 句库错误态（页面级：组件里不再自己画） */
    feedError: '',
    feedDetail: '',
    canGoRecommended: false,
    /** 分类选择浮层 */
    catVisible: false,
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
    /** 口语测评结果页的最后一份数据（不再直接渲染；结果页关闭时清空） */
    checkPanel: blankCheckPanel(),
    /** pb 态点词：逐词结果抽屉 */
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
    /** ⭐ 统一主题：首页不再跟每句的 theme 变，固定用全局 page / page-on */
    const fixed = pageColors()
    this.setData({ activeBg: fixed.bg, activeFg: fixed.fg })
    this.data.scratch = newScratch()
    const controller = createPlayerController({
      setData: (patch: Record<string, unknown>) => {
        this.setData(patch)
        /**
         * ⭐ 每次落到 browsing 就预热这一句的分享缩略图。
         *    livePatch（头像/人数刷新）不触发；同一句有缓存会直接跳过。
         */
        const info = patch.playItemInfo as
          | {
              articleId?: string
              text?: string
              ending?: unknown
              cover?: { url?: string } | null
            }
          | undefined
        const browsing = patch.playerState === 'browsing' || this.data.playerState === 'browsing'
        if (browsing && info?.articleId && info.text && !info.ending) {
          this.prepareShareThumb(info.articleId, info.text, String(info.cover?.url ?? ''))
        }
        /** 首屏一旦有可展示内容（或明确失败）就撤掉页面级 loading 兜底 */
        const settled = patch.playerState === 'browsing' || !!patch.feedError
        /**
         * ⭐ **一旦出现过可展示内容就记下来**：页面级 loading 只允许在那之前兜底一次。
         *    （之前 `sawReady` 只声明没赋值 ⇒ 换句时那个 1.2s 定时器仍可能画整页遮罩 ——
         *     用户 2026-12-07 看到的"切句过程中跳一下全局 loading"。）
         */
        if (patch.playerState === 'browsing') {
          this.data.scratch.sawReady = true
          /** ⭐ 只要显示 browsing 就触发一次"连战天数对齐"（今天对齐过会自动跳过） */
          void this.syncStreakToast()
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
      checked: () => {
        void this.onChecked()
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
      showCheckSheet: (d: CheckSheetData) => {
        const s = this.data.scratch
        /** 首页也留一份最后的数据：结果页关掉后它只是缓存（`hideCheckSheet` 会清掉） */
        this.setData({ checkPanel: d })
        /**
         * ⚠️ 结果页已经在栈里：只把新数据推过去，**不再压一层**。
         *    两层结果是"返回要按两次"，而且后一层会盖掉前一层的数据。
         */
        const alive = resultPageAlive()
        /**
         * ⚠️ 标记说"开着"、栈里却没有 ⇒ 这是旧标记（例如上一轮结果页是在别的页面
         *    顶上弹的，首页一直没 onShow 过）。复位，否则以后再也打不开结果页。
         */
        if (s.checkPageOpen && !alive) {
          s.checkPageOpen = false
          s.checkChannel = null
          s.checkConfirmed = false
        }
        if (s.checkPageOpen) {
          s.checkChannel?.emit('data', d)
          return
        }
        s.checkPageOpen = true
        s.checkConfirmed = false
        /**
         * ⚠️ 这里**不走 lib/route 的 go()**：EventChannel 只能从 `navigateTo` 的
         *    `events` / `success(res.eventChannel)` 建出来，go() 没有这层入口。
         *    路径仍取 ROUTES 里的常量（见 lib/route 的说明）。
         */
        wx.navigateTo({
          url: ROUTES.checkResult.url,
          events: {
            /** 结果页点了「更新 / 保留战绩」⇒ 提交仍在控制器里（那里有完整上下文） */
            confirm: () => {
              this.data.scratch.controller?.confirmCheck()
            },
          },
          success: (res) => {
            const live = this.data.scratch
            live.checkChannel = res.eventChannel
            /**
             * ⚠️ 送**最新缓存的那一份**（不是闭包里那个 `d`）：
             *    navigateTo 是异步的，这中间控制器可能又推过一版数据（updateCheckSheet）。
             */
            res.eventChannel.emit('data', this.data.checkPanel)
          },
          fail: () => {
            /**
             * 页面没打开（栈满 / 路径写错）：复位标记（否则以后再也跳不过去），
             * 并收回浏览态 —— 别让首页永远停在 checking。
             */
            const live = this.data.scratch
            live.checkPageOpen = false
            live.checkChannel = null
            wx.showToast({ title: '打开测评结果页失败', icon: 'none' })
            this.data.scratch.controller?.closeCheck()
          },
        })
      },
      updateCheckSheet: (patch: Partial<CheckSheetData>) => {
        this.setData({ checkPanel: { ...this.data.checkPanel, ...patch } })
        /** 结果页不在栈里就只更新缓存（通道已失效，emit 等于往空处喊） */
        const s = this.data.scratch
        if (s.checkPageOpen) s.checkChannel?.emit('data', patch)
      },
      hideCheckSheet: () => {
        /** 语义不变：只清「最后一份结果数据」；页面的进出由结果页自己负责 */
        this.setData({ checkPanel: blankCheckPanel() })
      },
      checkDone: (ok: boolean, toast?: string) => {
        const s = this.data.scratch
        s.checkConfirmed = ok
        if (s.checkPageOpen) s.checkChannel?.emit('done', { ok, toast })
        /** 结果页不在了（系统返回抢先）：提示得由首页自己弹，否则就丢了 */
        else if (ok && toast) wx.showToast({ title: toast, icon: 'none' })
        /**
         * ⚠️ 结果页已经不在（用户在确认在飞时按了系统返回 —— 顶部返回已禁用，系统返回拦不住）：
         *    没有人能收 `done`，只能由首页自己把「停在 checking」收回来。
         */
        if (!ok && !s.checkPageOpen) this.data.scratch.controller?.closeCheck()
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

  onShow() {
    this.data.scratch.chromeFaded = false
    this.setData({ chromeOpacity: 1, chromeAnim: true })
    const s = this.data.scratch
    if (s.checkPageOpen) {
      /**
       * ⭐ 从这里回来**只有一种情况**：口语测评结果页被关掉了。
       *    通道到此作废（结果页不会再用它），标记复位。
       */
      s.checkPageOpen = false
      s.checkChannel = null
      const confirmed = s.checkConfirmed
      s.checkConfirmed = false
      if (!confirmed) {
        /**
         * 直接返回 = **不提交**：沿用 closeCheck 把播放器收回 browsing，
         * 底部自然留下「待确认战绩」胶囊（参与记录里还挂着这一把）。
         * ⚠️ 不能新写一套回浏览逻辑 —— 那就会有两份真相。
         */
        this.data.scratch.controller?.closeCheck()
        return
      }
    }
    /** ⭐ 从二级页 / 覆盖态回来时，全局状态可能已变 ⇒ 重算导航（🔥N 的颜色与数字） */
    this.syncNav()
    /**
     * ⭐⭐ **从二级列表挑了一句回来 ⇒ 立即定位（→ 同步进入这一句的 loading）**。
     *    交接用落盘（见 lib/pending-locate）：子页 emit + navigateBack 的先后不确定，
     *    EventChannel 实测会丢。放在 `controller.onShow()` **之前**，
     *    避免先按旧句子刷新一轮再被覆盖。
     */
    const pickId = takePendingLocate()
    if (pickId) this.data.scratch.controller?.locate(pickId)
    this.data.scratch.controller?.onShow()
  },

  onHide() {
    this.data.scratch.controller?.onHide()
  },

  onUnload() {
    const s = this.data.scratch
    s.unsubMe?.()
    s.unsubMe = null
    if (s.bootTimer !== null) clearTimeout(s.bootTimer)
    s.bootTimer = null
    if (s.energyTimer !== null) clearInterval(s.energyTimer)
    s.energyTimer = null
    this.data.scratch.controller?.onUnload()
    this.data.scratch.controller = null
    overlayHidden()
  },

  // ── `<player>` 的事件接线 ────────────────────────────────────
  /**
   * ⭐ **手势跟手 ⇒ 导航条淡出**（用户 2026-12-04 定：过阈值做一次整段淡出）。
   * ⚠️ 手势在组件里，导航条在页面上 —— 这是两个"交互"之间唯一需要传的一件事。
   */
  onTouchMove(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { offset?: number }
    const offset = Math.abs(Number(d.offset) || 0)
    /**
     * ⭐⭐ **顶部条的显隐只有这一条规则**（用户 2026-12-06 定）：
     *    · 偏移 ≥ 40px ⇒ 隐藏；
     *    · 偏移 < 40px（回弹 / 抬手 / 手势没成）⇒ 显示。
     * ⚠️ 不要定时器、不要状态兜底 —— 手势事件本身就把"该不该显示"说清楚了。
     */
    if (offset >= 40) {
      if (this.data.scratch.chromeFaded) return
      this.data.scratch.chromeFaded = true
      this.setData({ chromeOpacity: 0, chromeAnim: true })
      return
    }
    this.restoreChrome()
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

  onLoading(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { articleId?: string }
    void d
    /** 组件开始等这一句的数据 —— 真正的拉取在控制器里，这里只保证导航条是恢复态 */
  },

  /** ⭐ 组件的统一事件入口（statechange：六态 + 交互意图） */
  onStateChange(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as Record<string, unknown> & { kind?: string }
    /**
     * ⭐ pb 态右侧分享按钮 ⇒ 「分享战绩」面板（prd §7.11a）。
     * ⚠️ 页面级 UI，不进控制器；组件只负责报"点了分享"。
     */
    if (d.kind === 'share') {
      const articleId = String(d.articleId || '')
      if (articleId) void this.shareBestRecord(articleId)
      return
    }
    if (d.kind === 'board') {
      const articleId = String(d.articleId || '')
      if (articleId) void go(ROUTES.leaderboard.url + '?articleId=' + encodeURIComponent(articleId))
      return
    }
    this.data.scratch.controller?.onStateChange(d)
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

  /** ⭐ 点词：pb 态看逐词结果，其余态打开词典词卡 */
  onWordTap(e: WechatMiniprogram.CustomEvent) {
    const d = (e.detail || {}) as { articleId?: string; word?: string; index?: number }
    const articleId = String(d.articleId || '')
    const clean = String(d.word || '')
    if (!articleId || !clean) return
    const wi = Number(d.index)
    if (this.data.playerState === 'personalBest') {
      this.openScoreSheet(wi)
      return
    }
    void this.openWordSheet(articleId, clean, wi)
  },

  /**
   * ⭐ 本地生成分享缩略图（整句英文，640×512）。
   *    进到一句 browsing 就预热，分享时直接拿路径；同一句只生成一次。
   */
  prepareShareThumb(articleId: string, text: string, coverUrl = ''): void {
    if (!articleId || !text) return
    const s = this.data.scratch
    const sig = JSON.stringify([text, coverUrl])
    if (s.shareThumbCache[articleId]?.sig === sig) return
    if (s.shareThumbPending[articleId]?.sig === sig) return
    const task = buildShareThumb(text, articleId, coverUrl)
      .then((path) => {
        s.shareThumbCache[articleId] = { path, sig }
      })
      .catch(() => {
        /* 生成失败就不带图，微信会退回默认截图 */
      })
      .finally(() => {
        if (s.shareThumbPending[articleId]?.sig === sig) delete s.shareThumbPending[articleId]
      })
    s.shareThumbPending[articleId] = { sig, task }
  },

  /** 导航条恢复 100% */
  restoreChrome(): void {
    this.data.scratch.chromeFaded = false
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

  // ── pb 逐词抽屉 ─────────────────────────────────────────────
  openScoreSheet(wi: number): void {
    const controller = this.data.scratch.controller
    const word: PlayerPbWord | null = controller?.wordAt(wi) ?? null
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
        levelClass: score < 0 ? '' : score >= 80 ? 'cws-score-ok' : 'cws-score-warn',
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
    const sid = (this.data.playerPb as { submissionId?: string } | null)?.submissionId ?? ''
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

  // ── 分享战绩 / 扫码回流（prd §7.11a）────────────────────────
  /**
   * ⭐ pb 态「分享」⇒ 先让用户选「带语音 / 不带语音」，
   *    再离屏生成对应 URL 的卡片，最后交给 `wx.showShareImageMenu`。
   *
   * ⚠️ 两个选择的本质是**两个不同的 URL**：
   *    · 不带语音：`pages/index/index?participation=<id>`
   *    · 带语音：  `pages/index/index?participation=<id>&audio=true`
   *    （不再有 autoplay 参数；带 participation 就弹浮层，标准音不自动播；
   *      带 audio=true 的分享人录音在浮层出现时自动播）
   * ⚠️ 系统分享面板是原生浮层：**不能由小程序主动关闭**，用户选完/取消后由微信自己收起。
   */
  async shareBestRecord(articleId: string): Promise<void> {
    if (this.data.scratch.sharing) return
    this.data.scratch.sharing = true
    try {
      /**
       * ① 先问「带不带语音」—— 用微信原生 ActionSheet（自带取消）。
       *    `tapIndex`：0 = 不带语音，1 = 带语音；取消走 fail（errMsg 含 cancel）。
       */
      const withVoice = await new Promise<boolean | null>((resolve) => {
        wx.showActionSheet({
          itemList: ['分享最佳战绩', '分享最佳战绩及语音'],
          success: (r) => {
            if (r.tapIndex === 0) resolve(false)
            else if (r.tapIndex === 1) resolve(true)
            else resolve(null)
          },
          fail: (e) => {
            const msg = String(e?.errMsg || '')
            if (!/cancel/i.test(msg)) wx.showToast({ title: msg || '打开分享菜单失败', icon: 'none' })
            resolve(null)
          },
        })
      })
      if (withVoice === null) return

      let rec = me.participationOf(articleId).record
      if (!rec) {
        try {
          rec = await fetchParticipation(articleId)
        } catch {
          rec = null
        }
      }
      if (!rec) {
        wx.showToast({ title: '这一句还没有战绩', icon: 'none' })
        return
      }
      let detail: Awaited<ReturnType<typeof fetchArticleContent>> | null = null
      try {
        detail = await fetchArticleContent(articleId)
      } catch {
        /* 详情拿不到：卡片仍可用参与记录里的快照（译文会空着） */
      }
      const user = me.getState().userInfo
      const avatarUrl = await resolveShareCardAvatar(user?.avatarUrl, rec.userId)
      const coverUrl = await ensureLocalCover(detail?.cover ?? null).catch(() => '')
      const model = shareCardModelOf({
        record: rec,
        nickname: user?.nickname,
        avatarUrl,
        detail,
        coverUrl,
        /** ⭐ 语音选择同时决定卡片声波态 + 小程序码 URL */
        voiceOpen: withVoice,
      })

      wx.showLoading({ title: '正在生成分享卡', mask: true })
      try {
        const qrFile = await ensureShareQrFile(rec.id, withVoice)
        /** ⭐ 离屏画布生成 → 保存成本地图片 → 交给系统分享面板（页面里没有 canvas） */
        const tempFilePath = await exportShareCard(model, qrFile)
        wx.hideLoading()
        const showMenu = (wx as unknown as { showShareImageMenu?: ShowShareImageMenu }).showShareImageMenu
        if (typeof showMenu === 'function') {
          showMenu({
            path: tempFilePath,
            /**
             * ⭐ 图片消息的入口 = 与小程序码完全同一条回流路径：
             *    带 voice 时 entrancePath 同样带 audio=true。
             */
            entrancePath: participationEntrancePath(rec.id, withVoice),
            needShowEntrance: true,
            fail: (e) => {
              /** 用户点取消不算错误，不弹提示 */
              const msg = String(e?.errMsg || '')
              if (!/cancel/i.test(msg)) wx.showToast({ title: msg || '分享失败', icon: 'none' })
            },
          })
        } else {
          /** 老基础库：退化成预览，用户长按图片保存 / 转发 */
          wx.previewImage({ urls: [tempFilePath] })
          wx.showToast({ title: '长按图片可保存 / 转发', icon: 'none' })
        }
      } catch (err) {
        wx.hideLoading()
        /** ⚠️ 把服务端原因带出来：真机上"没生成"到底是 404 / 502 / 权限，一眼能分 */
        const raw = String((err as Error)?.message || '').trim()
        const hint = /404|not found|不存在|接口/i.test(raw) ? '\n如果刚更新过功能，请先部署 dev 后端。' : ''
        wx.showModal({
          title: '暂时不能分享',
          content: (raw || '生成分享卡失败，请稍后再试') + hint,
          showCancel: false,
          confirmText: '知道了',
        })
      }
    } finally {
      this.data.scratch.sharing = false
    }
  },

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
    /** ⚠️ 浮层计数由 bottom-sheet 外壳自己做（同一个组件，别在这里重复登记） */
    this.setData({ catVisible: true })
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
    this.setData({ catVisible: false })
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
  syncNav(): void {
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
    })
  },

  /**
   * ⭐⭐ **一句的账刷新完了 ⇒ 能量 / 连胜是页面的账**（用户 2026-12-06）：
   *   ① `refreshMe()` 把 `/me` 拉新；② 用新值刷新导航（🔥N）。
   *
   * ⭐ **「连续战斗 N 天」只在离开 pb 时弹、且每天最多一次**（用户 2026-12-07）：
   *    · 它表达的是"**本地连战状态从灰变彩**"，与"确认战绩"无关；
   *    · 确认战绩那一刻已经有一个「+N🍪」——两个 toast 同时触发只会显示一个；
   *    · 所以确认路径不传 `streakToast`，只有 `backToBrowsing()` 那条传 true。
   */
  async onChecked(): Promise<void> {
    try {
      await refreshMe()
    } catch {
      return
    }
    this.syncNav()
  },

  /**
   * ⭐⭐ **连战天数对齐**（用户 2026-12-07 定的口径）：
   *    只要显示 browsing 就跑一次；**本地记的日期 == 今天 ⇒ 直接跳过**（不发请求）。
   *    对齐后如果全局状态真的变了（今日已读翻成 true / 天数变化）⇒ 弹「连续战斗 N 天」。
   * ⚠️ 它是"全局状态变更"的副作用，不是"确认战绩"的副作用 —— 所以不会和 `+N🍪` 撞车。
   * ⚠️ 失败静默：下次进入 browsing 再试；连战详情页有手工入口。
   */
  async syncStreakToast(): Promise<void> {
    const r = await syncStreak()
    if (r !== 'changed') return
    /** 🔥N 先更新，再弹提示 */
    this.syncNav()
    if (!this.data.streakDone) return
    wx.showToast({ title: '连续战斗 ' + Math.max(1, this.data.streakDays) + ' 天', icon: 'none' })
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
      const imageUrl = this.data.scratch.shareThumbCache[articleId]?.path || ''
      return imageUrl ? { ...info, imageUrl } : info
    }
    return { title: BRAND.name + ' · 每天读一句，AI 给你打分', path: '/pages/index/index' }
  },
})
