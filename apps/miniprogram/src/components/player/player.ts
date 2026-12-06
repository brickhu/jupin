/**
 * ⭐⭐ **`<player>` v2 —— 受控功能组件**（用户 2026-12-06 定，B126）。
 *
 * ## 它是什么（只做交互与渲染）
 *
 * 滑屏手势、loading → 主题过渡、底部三态、录音四态、pb、原声播放与渐变光、
 * 逐词高亮 —— 全部在这里；**数据一份都不在这里取**。
 *
 * 数据从唯一入口进来：属性 `playItemInfo`（一句的完整信息）+ `state`（六态）。
 * 外部（首页的控制器）负责播放列表 / 五份数据 / 音频下载 / 参与 / 统计 / 收藏写入 /
 * 提交检测 / 确认战绩，然后把结果 `setData` 进来。
 *
 * ## 对外契约（用户 2026-12-06 定死，**只有这些**）
 *
 * | 通道 | 内容 |
 * |---|---|
 * | 属性 | `playItemInfo` · `state` |
 * | 方法 | `play(fromMs?)` · `pause()` · `stop()` · `setRecord(recording)` |
 * | 事件 | `touchmove` / `sweeped` / `audioplaying` / `audiopause` / `audiostop` /
 * |      | `loading` / `statechange` / `themechange` / `wordtap` |
 *
 * ⚠️ 事件名按微信规范是**小写**（WXML 里 `bind:touchmove`），
 *    文档里写的 `onTouchMove` 是**页面侧处理器名**（`bind:touchmove="onTouchMove"`）。
 * ⚠️ 上/下句**不是属性**：落到新的一屏时由 `sweeped` 把 `{direction, articleId, prev, next}`
 *    报给外部，外部据此拉数据、再 `setData({ playItemInfo, state })` 喂回来。
 * ⚠️ 逐词高亮（`activeWord`）**不是属性**：它完全由组件内部的播放进度决定。
 * ⚠️ 组件**不 import 任何数据层**（接口 / store / 登录态 / 缓存）—— 见 docs 设计稿。
 *
 * ## 状态机（`state` 属性是唯一真相，用户交互抛事件后由外部回写）
 *
 * ```
 * loading ──数据齐──▶ browsing ──用户点麦──▶ recording ──录完──▶ recorded
 *    ▲                    │                                        │
 *    │                    │◀── pb 返回 / 不确认就关面板 ── personalBest ◀──确认── checking
 *    └──── 换句（外部 setData state='loading'）──────────────────────┘
 * ```
 *
 * ## 录音为什么在这里
 *
 * 录音采集（`components/recorder`）是**交互本体**：麦克风、波形、静音自停、
 * 计时、音量光效都在这一侧；**提交检测**（上传 / 轮询 / 确认）在外部控制器。
 * 所以本组件只把"录完了"这件事连同一段本机录音路径报出去（`statechange` 的
 * `state:'recorded'`），绝不上传、不轮询。
 */
import { formatScore, plainWordsOf } from '@jushuo/shared'

import { navPadTop } from '../../lib/nav'
import {
  isAudioPlaying,
  playbackTime,
  setAudioStartHandler,
  pause,
  playTrack,
  playerDurationMs,
  playerState,
  resumeByUser,
  setBufferingHandler,
  stop as stopPlayer,
  stopAudio,
  subscribePlayer,
} from '../../lib/playback'
import type { PlayItemInfo, PlayItemStats, PlayerState } from './play-item-info'

/** 一屏的展示视图 —— 文案在 TS 里拼好，WXML 只负责画 */
interface Slide {
  /** 'story' = 一句；'ending' = 全部浏览完的收尾屏（放标签列表） */
  kind: 'story' | 'ending'
  /** swiper 的稳定 key */
  key: string
  articleId: string
  /** ⭐ 这一屏的数据还没齐（画 loading，等外部 state='browsing'） */
  loading: boolean
  text: string
  /** 逐词拆开（点词查释义用） */
  words: string[]
  /** 词与标点分开的渲染数据（下标与 `words` 一一对应） */
  parts: { lead: string; word: string; trail: string }[]
  /** 词块自身左右内边距（0.15em）换算成 rpx —— 译文/播放行要跟着它缩进才对得齐 */
  insetRpx: number
  /** 句子顶部留白（rpx）—— 跟着字号走 */
  bodyTopRpx: number
  /** 我收藏过这一句吗 */
  fav: boolean
  translation: string
  bg: string
  fg: string
  /** 正文按长度挑字号（组件只显示外部算好的值） */
  fontRpx: number
  joined: boolean
  /** 有待确认成绩（三态里的「战绩待确认」） */
  pending: boolean
  pendingScore: number
  /** 参与者头像（最多 4 个） */
  avatars: string[]
  /**
   * 头像槽位：长度 = 需要预留的位置数（最多 4），元素为该位置的头像地址；
   * `null` = 还没拉到（画占位圈，占住位置）—— 这一行宽度才不会一跳一跳。
   */
  avaItems: (string | null)[]
  /** 每个槽位的头像解码完了没有（CSS 淡入用） */
  avaLoaded: boolean[]
  /** 「N 人朗读」文案（空 = 还没拉到人数） */
  peopleText: string
  score: number
  scoreText: string
  rank: number
  rankText: string
  /** 收尾屏用的标签名录 */
  tagItems: { tag: string; count: number }[]
}

/** 一次换页的窗口上限（内存护栏）：超过就从队首丢掉最老的 */
const MAX_CARDS = 60
/** 滑屏时顶栏/底部按钮开始淡出的位移阈值（px） */
const CHROME_FADE_PX = 40

/** 一笔本机录音（录完到提交之间由组件持有；路径随后报给外部） */
interface Recorded {
  audioPath: string
  durationMs: number
  voicedMs: number
  peakRms: number
}

/**
 * ⭐ 把一个词拆成「前标点 / 词 / 后标点」—— 渲染时标点单独一块。
 * ⚠️ 只把词首/词尾的标点拆出去；词内撇号（Don't）与连字符保留在词里。
 */
function splitWord(t: string): { lead: string; word: string; trail: string } {
  const m = /^([^A-Za-z0-9']*)([\s\S]*?)([^A-Za-z0-9']*)$/.exec(t)
  if (!m) return { lead: '', word: t, trail: '' }
  return { lead: m[1] ?? '', word: m[2] ?? '', trail: m[3] ?? '' }
}

/** 空白屏基座（收尾屏 / 占位屏用） */
function blankSlide(): Slide {
  return {
    kind: 'ending',
    key: '',
    articleId: '',
    loading: false,
    text: '',
    words: [],
    parts: [],
    insetRpx: 0,
    bodyTopRpx: 0,
    fav: false,
    translation: '',
    bg: '#ffffff',
    fg: '#131311',
    fontRpx: 0,
    joined: false,
    pending: false,
    pendingScore: 0,
    avatars: [],
    avaItems: [],
    avaLoaded: [],
    peopleText: '',
    score: -1,
    scoreText: '',
    rank: 0,
    rankText: '',
    tagItems: [],
  }
}

/** 首帧的占位 loading 屏（点进来不能白屏） */
const INITIAL_SLIDES: Slide[] = [{ ...blankSlide(), kind: 'story', key: '__placeholder__', loading: true }]

/**
 * ⭐ 由当前卡的背景色算三团「搭配色」—— 底部渐变光用。
 * 规则：两个类似色 + 一个补色；明度压低、饱和度拉高（否则浅色卡上看不见）。
 */
function glowPaletteOf(bg: string): string[] {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(bg ?? '').trim())
  const fallback = ['rgba(168,140,255,0.9)', 'rgba(96,214,168,0.85)', 'rgba(110,170,255,0.88)']
  if (!m || !m[1]) return fallback

  const n = parseInt(m[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  let hue = 0
  if (d !== 0) {
    if (max === r) hue = ((g - b) / d) % 6
    else if (max === g) hue = (b - r) / d + 2
    else hue = (r - g) / d + 4
    hue *= 60
    if (hue < 0) hue += 360
  }

  const s2 = Math.max(0.72, Math.min(0.98, sat + 0.45))
  const l2 = l < 0.4 ? Math.max(0.72, Math.min(0.86, l + 0.28)) : Math.max(0.5, Math.min(0.62, l - 0.14))

  const css = (h: number, sa: number, li: number, a: number): string => {
    const hh = ((h % 360) + 360) % 360
    const c0 = (1 - Math.abs(2 * li - 1)) * sa
    const x = c0 * (1 - Math.abs(((hh / 60) % 2) - 1))
    const mm = li - c0 / 2
    const seg = Math.floor(hh / 60) % 6
    const rgb = [
      [c0, x, 0],
      [x, c0, 0],
      [0, c0, x],
      [0, x, c0],
      [x, 0, c0],
      [c0, 0, x],
    ][seg] as [number, number, number]
    const to255 = (v: number): number => Math.round((v + mm) * 255)
    return 'rgba(' + to255(rgb[0]) + ',' + to255(rgb[1]) + ',' + to255(rgb[2]) + ',' + a + ')'
  }

  return [css(hue - 70, s2, l2, 0.92), css(hue + 80, s2, l2, 0.88), css(hue + 200, s2 * 0.95, l2, 0.9)]
}

function mmss(ms: number): string {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const mm = Math.floor(total / 60)
  const ss = total % 60
  return (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss
}

function newScratch() {
  return {
    /** ⭐ 直接跟 InnerAudioContext 的节拍器（高亮 + 三原色，见 startAudioTick） */
    audioTick: null as ReturnType<typeof setInterval> | null,
    audioTickInfo: null as PlayItemInfo | null,
    audioTickAt: 0,
    audioTickFrom: 0,
    /** ⭐ 临时：屏幕调试行（定位回刷问题，确认后删） */
    dbg: '',
    /** 上一帧读到的引擎位置（用来判断"声音是不是真的在走"，见 applyAudioFrame） */
    audioTickLastReal: -1,
    /** 当前 activeWord 属于哪一句（换句才允许重置，见 patchActiveWord） */
    activeWordFor: '',
    /** 连续几帧"引擎不在响"（见 applyAudioFrame 的说明） */
    audioTickSilent: 0,
    /** ⭐ 外部提前调 `play()` 时先记下位置，等这一屏切开再真播（见 play 的说明） */
    pendingPlayFrom: null as number | null,
    /** ⭐ 手指是否还在屏上：`transition` 只在 true 时对外报 touchmove（见 onFeedTransition） */
    gestureActive: false,
    /** 生命周期是否已经跑过（观察者可能早于 attached） */
    booted: false,
    destroyed: false,
    /** 外部刚喂进来的"这一句"（state='loading' 时先收着，等 browsing 再切开） */
    pendingItem: null as PlayItemInfo | null,
    /** 当前这一屏对应的完整信息（播放 / 点词 / pb 都读它） */
    item: null as PlayItemInfo | null,
    /** 播放器状态订阅的取消函数 */
    unsubPlayer: null as null | (() => void),
    /** 缓冲回调的解除函数 */
    unsubBuffer: null as null | (() => void),
    /** 本次手势里顶栏/底部按钮是否已经淡出过（防止重复触发动画） */
    chromeFaded: false,
    /** 落屏后恢复透明度的兜底定时器 */
    chromeTimer: null as ReturnType<typeof setTimeout> | null,
    /** 正在滑屏（禁止 props 回包重排 swiper） */
    swiping: false,
    /** swiper 的真实 current（bindchange 回传） */
    swiperIdx: 0,
    /** 滑屏期间被挡下的那次同步，等手指抬起后补一次 */
    pendingSync: false,
    swipeTimer: null as ReturnType<typeof setTimeout> | null,
    /** 录音计时器 */
    recTimer: null as ReturnType<typeof setInterval> | null,
    recStartedAt: 0,
    /** 本机这一段录音（录完到提交之间；提交后所有权归外部） */
    recording: null as Recorded | null,
    /** 已经解码过的头像 URL（避免每次重建 slides 都重新淡入一次） */
    avaLoadedUrls: {} as Record<string, true>,
    /** 上一帧的播放状态 / 曲目（用来只在"翻转"时抛事件） */
    lastStatus: 'idle' as string,
    lastArticle: '',
    /** 上一次已经推给页面的主题（配色没变就不重复抛） */
    lastTheme: '',
    /** 正在等外部回包的那一句（换页后 state='loading' 的那一句） */
    awaiting: '',
    /** 录音中的计时/处理标记 */
    recordingPending: false,
  }
}

Component({
  properties: {
    /**
     * 当前这一句的完整信息（唯一的数据属性）。
     * ⚠️ 微信的 Object 属性**不能**以 null 为默认值（类型定义只收对象）——
     *    用空对象占位，读取处统一归一成「还没有这一句」（见 syncFromProps）。
     */
    playItemInfo: { type: Object, value: {} as Record<string, unknown> },
    /** 六态：loading / browsing / recording / recorded / checking / personalBest */
    state: { type: String, value: 'loading' },
  },

  data: {
    /** 录音状态行：与微信胶囊按钮垂直居中对齐 */
    rcHeadTop: 0,
    rcHeadH: 44,
    /** 顶部安全区（组件自己量；`navPadTop()` 不读业务数据） */
    navTop: 0,
    /** 整条滑屏队列（story / ending 两种 kind） */
    slides: INITIAL_SLIDES.slice(),
    /** 当前停在第几屏 */
    cur: 0,
    /** swiper 的受控下标（只在需要跳屏 / 窗口裁剪时改） */
    swiperJump: 0,
    /** 内部相位（由 props.state 映射）：idle / recording / recorded / checking / pb */
    phase: 'idle' as 'idle' | 'recording' | 'recorded' | 'checking' | 'pb',
    /**
     * ⚠️ 整屏呼吸光用：**标准音或我自己的录音**在播都算（两处写同一个字段会互相清掉，
     *    所以逐词高亮**不再用它**，见 `stdPlayingId`）。
     */
    playingId: '',
    /**
     * ⭐ **只在"标准音在播/暂停"时等于那一句的 id** —— 逐词高亮的唯一判据。
     * ⚠️ 与 `playingId` 分开是必须的：`playingId` 会被「用户声音」按钮的播放状态写，
     *    那个 handler 停一下就会把值清成空串 ⇒ 标准音明明在放，词块却一个字都不亮。
     */
    stdPlayingId: '',
    /**
     * ⭐ **当前这一句是不是"标准音曲目"**（在播 / 暂停都算，只要它是当前那条）。
     * ⚠️ 与 `stdPlayingId` 分开：那个只表示"此刻真的在响"（给三原色用）；
     *    这个给"读到哪"的明暗用 —— **暂停时未读的词必须还是 50%**，
     *    不能因为没在响就全变黑（用户 2026-12-06 报的就是这个）。
     */
    stdTrackId: '',
    /** 原声是否暂停（保留位置） */
    paused: false,
    /** 原声逐词高亮：当前读到第几个词（-1 = 没有） */
    activeWord: -1,
    /** 原声渐变光的亮度（0–1）与三团颜色 */
    npLevel: 0.55,
    glowColors: ['rgba(168,140,255,0.9)', 'rgba(96,214,168,0.85)', 'rgba(110,170,255,0.88)'],
    /** 没有包络的老句子 ⇒ 走呼吸动画 */
    npBreath: true,
    /** 正在等整条缓冲完（词块做呼吸） */
    npBuffering: false,
    /** 原声加载失败的人话原因（空 = 正常） */
    audioError: '',
    /** 顶栏 / 底部按钮的透明度（唯一来源是 applyChrome） */
    chromeOpacity: 0,
    /** 透明度是否走过渡 */
    chromeAnim: true,
    /** 当前这一屏还在等外部数据（loading 屏） */
    slideLoading: false,
    /** 当前停在收尾屏（全部浏览完）—— dock 不出现 */
    onEnding: false,
    /** 底部条的就绪态：数据齐了才画（否则透明度 0 + 骨架） */
    dockReady: false,
    dockLoading: true,
    dockJoined: false,
    /** ⭐ 分数滚动：每一位的目标数字（h/t = -1 ⇒ 不显示该位） */
    dockScore: { h: -1, t: -1, o: 0, d: 0, showDot: true },
    dockScoreText: '',
    /** 0–9 的竖条内容 */
    rollDigits: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    dockRankNum: '',
    dockRankTotal: '',
    dockPendingText: '',
    dockFg: '#131311',
    dockBg: '#ffffff',
    /** 当前这一屏的底色 / 前景色（loading 屏与透明层用） */
    activeBg: '#ffffff',
    activeFg: '#131311',
    /** 录音中：当前说话强度（0–1，驱动底部多重渐变光） */
    recLevel: 0,
    /** 录音计时（mm:ss） */
    recTimeText: '00:00',
    /** 录音面板开关（chrome=false：只录音，四态 UI 在组件自己画） */
    recorderVisible: false,
    /** 顶部「用户声音」按钮的来源（本机录音 / 已提交那一段）与时长 */
    voiceSrc: '',
    voiceSubmissionId: '',
    voiceDurMs: 0,
    /** 录音 / 已录态：整句 IPA（占译文的位置） */
    activeIpa: '',
    /** 录音面板的逐词数据（有音标就逐词排，没有就整句） */
    recWords: [] as { text: string; ipa: string }[],
    /** 当前这一句的正文 / 标准音时长 / 词数（录音面板用） */
    activeText: '',
    activeStdMs: 0,
    activeWords: 0,
    /** pb 态：正文逐词上色的类（下标与 parts 一一对应） */
    checkArticleId: '',
    checkWordCls: [] as string[],
    /** pb 态：分数卡 */
    checkScoreText: '',
    checkDims: [] as { key: string; label: string; value: string; pct: number }[],
    checkDurMs: 0,
    /** pb 态：被采纳录音的可播地址 */
    checkAudioSrc: '',
    /** pb 态底部那句（位列 / 距前一位） */
    pbRankText: '',
    /** 收尾屏：本库共几句 / 本次队列给了几句 */
    poolTotal: 0,
    queueCount: 0,
    /**
     * ⚠️ 不参与渲染的内部状态 —— 放 `data.scratch` 而不是自定义实例字段：
     *    小程序的 TS 会因自定义实例字段把 methods 全推成可选。
     */
    scratch: newScratch(),
  },

  observers: {
    /**
     * ⭐⭐ **数据与状态的唯一入口**：外部永远把 `playItemInfo` + `state` 放在**同一次**
     * `setData` 里喂进来，所以这里一次就能把"是哪一句 / 到哪一态"一起处理掉。
     * ⚠️ 拆成两个观察者的话，先 handle Item 再 handle State 会出现中间态
     *    （新句已进、状态还是旧态）—— 那是"元素一个个跳出来"的根因。
     */
    'playItemInfo, state'() {
      this.syncFromProps()
    },
  },

  lifetimes: {
    attached() {
      this.boot()
    },
    detached() {
      this.teardown()
    },
  },

  methods: {
    // ── 生命周期 ────────────────────────────────────────────────
    boot() {
      /** 每个实例一份 scratch（组件定义里的 data 对象可能被多个实例共享） */
      this.data.scratch = newScratch()
      const s = this.data.scratch

      /**
       * ⭐ **播放态**全部由 `lib/playback` 持有；这里只把状态镜像到 data 给 WXML，
       * 并在状态**翻转**时对外抛事件（`audioplaying` / `pause` / `stop`）。
       * ⚠️ 每次 tick 都 triggerEvent 会是每 40ms 一次跨层通信 —— 只在翻转时抛。
       */
      s.unsubPlayer = subscribePlayer((st) => {
        if (s.destroyed) return
        const playing = st.status === 'playing' || st.status === 'paused' || st.status === 'loading'
        /**
         * ⭐⭐ **高亮下标兜底自算**（用户 2026-12-06：有声音但词块不变色）。
         *
         * ⚠️ 只信播放器的 `wordIndex` 不够：它依赖"传进去的 words/时间戳"与这一屏完全对齐，
         *    任何一次错位（回刷、快速连滑、缓存里没有时间戳）都会让它一直是 -1，
         *    而界面看起来就是"一个字都不亮"。
         * ⇒ 这里用**组件自己手里这一句**（`scratch.item`）再算一遍，取两者较大的：
         *    有时间戳按时间戳，没有就按"时长 / 词数"等分 —— 至少能跟随。
         */
        const item = this.data.scratch.item
        /**
         * ⭐⭐ **"有没有在响"以引擎为准**（用户 2026-12-06：回弹后声音在放、
         *    三原色与逐词全灭）。
         *
         * 症状组合只可能是一种原因：**状态机说 paused，而引擎还在响**
         * （回弹不走 `change`，那次 pause 与后续恢复没对齐）。
         * 这时如果界面跟着状态走 ⇒ 光/高亮全灭，而耳朵仍然听得到。
         * ⇒ 这里直接问引擎 `isAudioPlaying()`：它才是"在不在响"的唯一真相。
         */
        /**
         * ⚠️⚠️ **不能只信 `audio.paused`**（用户 2026-12-06 真机：有声音、日志显示
         *    起播正常，但逐词与三原色都不动）。
         *    播放器既然收到过 `playing`，状态就是"在响"的强证据；
         *    引擎的 `paused` 标志在部分机型/时机不可靠。
         * ⇒ 两者取或：`状态是 playing` 或 `引擎报告在响`。
         */
        const audible = st.status === 'playing' || isAudioPlaying()
        const fallbackWord = this.wordIndexAt(item, st.positionMs)
        if (st.words > 0 && st.status !== 'idle' && item) {
          this.patchActiveWord(item.articleId, Math.max(st.wordIndex, fallbackWord))
        } else if (st.status === 'idle') {
          /** 停播（换句 / 主动停）才允许把高亮清掉 */
          this.data.scratch.activeWordFor = ''
          if (this.data.activeWord !== -1) this.setData({ activeWord: -1 })
        }
        const patch: Record<string, unknown> = {
          paused: !audible,
          playingId: audible && item ? item.articleId : '',
          stdPlayingId: audible && item ? item.articleId : '',
          /**
           * ⚠️ 暂停也要记住"这一句是当前曲目"：否则未读词的 50% 会被摘掉、全变黑。
           */
          stdTrackId: st.articleId || '',
        }
        /** ⭐ 引擎在响 ⇒ 保证节拍器在跑（幂等），并用它接管高亮/亮度 */
        if (audible && item && !item.ending) {
          if (this.data.scratch.audioTick === null) this.startAudioTick(item, Math.round(playbackTime() * 1000))
        }
        if (st.status === 'playing' || st.status === 'paused') {
          patch.slideLoading = false
          patch.npBuffering = false
        }
        if (!audible) {
          /**
           * ⭐ **确实没在响**（引擎说了）⇒ 三原色归零、节拍器退出。
           *    拖动暂停后光还亮着 100% 就是这里漏了；现在以引擎为准。
           */
          this.stopAudioTick()
          patch.npLevel = 0
        }
        if (st.status === 'playing') {
          patch.npBreath = !st.hasEnvelope
          patch.npLevel = Math.round(Math.sqrt(Math.max(0, Math.min(1, st.level))) * 100) / 100
          /**
           * ⭐⭐ **听到 playing 就把"跟音频的节拍器"重新武装**（幂等）。
           *    这是最可靠的一处：不管 `play()` 有多少条路径、回刷时序怎么变，
           *    只要引擎真的在响，这条 emit 就会到（它是引擎回调触发的）。
           */
          const cur = this.data.scratch.item
          if (cur && cur.articleId === st.articleId && this.data.scratch.audioTickInfo?.articleId !== st.articleId) {
            this.startAudioTick(cur, st.positionMs)
          }
        }
        this.setData(patch)
        /** 音频失败 = 界面上要有的状态（不是只写 console） */
        const audioError = st.status === 'error' ? st.error || '原声加载失败' : ''
        if (this.data.audioError !== audioError) this.setData({ audioError })

        /** ⭐ 状态翻转 ⇒ 对外事件（对外只读） */
        const flipped = s.lastStatus !== st.status
        s.lastStatus = st.status
        s.lastArticle = st.articleId
        if (!flipped) return
        if (st.status === 'playing') {
          s.chromeFaded = false
          this.applyChrome()
          this.triggerEvent('audioplaying', {
            articleId: st.articleId,
            positionMs: st.positionMs,
            wordIndex: st.wordIndex,
          })
        } else if (st.status === 'paused') {
          this.triggerEvent('audiopause', { articleId: st.articleId, positionMs: st.positionMs })
        } else if (st.status === 'idle' && st.articleId) {
          this.triggerEvent('audiostop', { articleId: st.articleId })
        } else if (st.status === 'error') {
          this.triggerEvent('audiopause', { articleId: st.articleId, positionMs: st.positionMs })
          this.emitStateChange({
            kind: 'error',
            articleId: st.articleId,
            stage: 'audio',
            message: st.error || '原声加载失败',
          })
        }
      })

      /**
       * ⭐⭐ **引擎真正出声的那一刻 ⇒ 武装"跟音频"的节拍器**（用户 2026-12-06）。
       *    这是唯一与"回弹 / 回刷 / 暂停后继续"全都无关的起点：
       *    只要 `InnerAudioContext` 出声，高亮与三原色就一定开始跟。
       */
      setAudioStartHandler(() => {
        if (s.destroyed) return
        const cur = this.data.scratch.item
        if (!cur || cur.ending) return
        const ms = Math.max(0, Math.round(playbackTime() * 1000))
        if (this.data.scratch.audioTickInfo?.articleId === cur.articleId && this.data.scratch.audioTick !== null) return
        this.startAudioTick(cur, ms)
      })

      /** **缓冲中**：整块词区做呼吸，且不进入逐词置灰 */
      const stopBuf = setBufferingHandler((b) => {
        if (s.destroyed) return
        if (this.data.npBuffering !== b) this.setData({ npBuffering: b })
      })
      s.unsubBuffer = typeof stopBuf === 'function' ? (stopBuf as () => void) : null

      /** 顶部安全区由组件自己量（`navPadTop()` 是纯读取系统信息） */
      let rcHeadTop = 0
      let rcHeadH = 44
      try {
        const rect = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null
        if (rect && rect.height > 0 && rect.top > 0) {
          rcHeadTop = rect.top
          rcHeadH = rect.height
        }
      } catch {
        /* 取不到就用兜底 */
      }
      const navTop = navPadTop()
      this.setData({
        navTop,
        rcHeadTop: rcHeadTop > 0 ? rcHeadTop : Math.max(0, navTop - 44),
        rcHeadH: rcHeadH > 0 ? rcHeadH : 44,
      })

      s.booted = true
      /** 首次进来：把已有属性处理一遍（观察者不一定会为初值触发） */
      this.syncFromProps()
    },

    /** 页面卸载：断开订阅、停掉声音、丢掉没提交的录音 */
    teardown() {
      const s = this.data.scratch
      s.destroyed = true
      this.stopAudioTick()
      s.unsubPlayer?.()
      s.unsubPlayer = null
      s.unsubBuffer?.()
      s.unsubBuffer = null
      this.stopRecTimer()
      stopAudio()
      const rec = this.selectComponent('#rec') as { requestStop?: () => void } | null
      rec?.requestStop?.()
    },

    // ── 属性 → 界面（唯一入口） ─────────────────────────────────
    /**
     * ⭐⭐ 把外部喂进来的 `{playItemInfo, state}` 落到界面上。
     *
     * 三种情况：
     *   ① `state='loading'`：**先收着**这一句（loading 屏沿用上一句的主题，用户 2026-12-06 定），
     *      对外抛 `loading`（外部开始拉这一句的数据）；
     *   ② `state='browsing'`：数据齐了 ⇒ 揭开当前这一屏（loading → 主题的过渡就在这里）；
     *      同一个 articleId 的回包 = **刷新**（收藏 / 参与 / 头像晚到），就地更新不重播过渡；
     *   ③ 覆盖态（recording / recorded / checking / personalBest）：改相位与那一态的渲染数据。
     */
    syncFromProps(): void {
      const s = this.data.scratch
      if (!s.booted || s.destroyed) return
      const state = String(this.data.state || 'browsing') as PlayerState
      const rawProp = this.data.playItemInfo as Partial<PlayItemInfo> | null
      /**
       * ⚠️ 空对象 = 还没有任何一句（组件首帧），归一成 null —— 别把缺字段当数据用。
       * ⚠️ 收尾屏的 `articleId` **就是空串**（它没有句子）⇒ 判据只能是"字段类型对不对"，
       *    不能再加 `!== ''`（加了就把收尾屏一起丢掉）。
       */
      const raw = rawProp && typeof rawProp.articleId === 'string' ? (rawProp as PlayItemInfo) : null
      this.applyPhase(state)
      if (state === 'loading') {
        this.applyLoading(raw)
        return
      }
      if (state === 'browsing') {
        this.applyBrowsing(raw)
        return
      }
      this.applyOverlay(state, raw)
    },

    /** 六态 → 内部相位（WXML 用 phase 判断画哪一层） */
    applyPhase(state: PlayerState): void {
      const phase =
        state === 'personalBest'
          ? 'pb'
          : state === 'recording' || state === 'recorded' || state === 'checking'
            ? state
            : 'idle'
      if (this.data.phase !== phase) {
        this.setData({ phase })
        if (phase === 'idle') this.clearCheckView()
      }
    },

    /** 等数据的那一屏：画 loading、底部透明度 0、并把"这一句"收进 pendingItem */
    applyLoading(info: PlayItemInfo | null): void {
      const s = this.data.scratch
      s.pendingItem = info
      const articleId = info?.articleId ?? ''
      s.awaiting = articleId
      const patch: Record<string, unknown> = {
        slideLoading: true,
        dockReady: false,
        dockLoading: true,
        onEnding: false,
      }
      /**
       * ⚠️ **第一屏没有"上一句的主题"**：用外部给的这一句主题铺底（点进来不是白屏）。
       *    其余情况沿用上一句主题（loading → 主题 的过渡才有起点）。
       */
      if (this.data.slides.length <= 1 && this.data.cur === 0 && info) {
        patch.activeBg = info.theme.bg
        patch.activeFg = info.theme.fg
        const slide = this.data.slides[0]
        if (slide && slide.articleId === '') {
          patch.slides = [{ ...slide, bg: info.theme.bg, fg: info.theme.fg, loading: true }]
        }
      } else {
        const list = this.data.slides.slice()
        const cur = list[this.data.cur]
        /** ⚠️ 收尾屏不是句子：它没有"loading"这回事（换分类时直接等新句填进来） */
        if (cur && !cur.loading && cur.kind !== 'ending') {
          list[this.data.cur] = { ...cur, loading: true }
          patch.slides = list
        }
      }
      this.setData(patch)
      this.triggerEvent('loading', { articleId })
    },

    /** 数据齐了：揭开当前这一屏（loading → 主题过渡），并重算底部三态 */
    applyBrowsing(info: PlayItemInfo | null): void {
      const s = this.data.scratch
      if (!info) return
      const curSlide = this.data.slides[this.data.cur]
      const isNew = !!s.pendingItem && s.pendingItem.articleId === info.articleId
      const sameAsCurrent = !!curSlide && curSlide.articleId === info.articleId
      if (!isNew && sameAsCurrent) {
        /** 同一句的回包 = 刷新（收藏 / 参与 / 头像晚到）：就地更新，不重播过渡 */
        s.item = info
        this.applyInfoToCurrent(info, false)
        return
      }
      /** 新的一句（或首屏占位）：填进当前槽位并切开 */
      s.pendingItem = null
      s.awaiting = ''
      s.item = info
      this.applyInfoToCurrent(info, true)
    },

    /** 覆盖态：录音四态 / pb 的渲染数据 */
    applyOverlay(state: PlayerState, info: PlayItemInfo | null): void {
      if (info) this.data.scratch.item = info
      const item = info ?? this.data.scratch.item
      if (state === 'recorded' || state === 'checking') {
        this.stopRecTimer()
        const rec = this.data.scratch.recording
        const src = rec?.audioPath || item?.recording?.src || ''
        const dur = rec?.durationMs || item?.recording?.durationMs || 0
        this.setData({ voiceSrc: src, voiceDurMs: dur, recorderVisible: false })
        if (rec) this.setData({ recTimeText: mmss(dur) })
      } else if (state === 'recording') {
        this.setData({ voiceSrc: '', voiceDurMs: 0 })
      } else if (state === 'personalBest') {
        this.stopRecTimer()
        const pb = item?.pb ?? null
        if (pb) {
          this.setData({
            checkArticleId: item?.articleId ?? '',
            checkWordCls: pb.wordClasses,
            checkScoreText: pb.scoreText,
            checkDims: pb.dims,
            checkDurMs: pb.durationMs,
            checkAudioSrc: pb.audioSrc,
            voiceSrc: '',
            voiceDurMs: pb.durationMs,
            pbRankText:
              pb.rankText +
              (pb.rankText && pb.gapToPrev > 0 ? '，距离前一位还差 ' + formatScore(pb.gapToPrev) + ' 分' : ''),
          })
        }
      }
    },

    /**
     * ⭐⭐ **写"读到第几个词"的唯一入口**（用户 2026-12-06：读到那个词反复放大缩小闪）。
     *
     * 闪的原因是 `activeWord` **来回跳**：它有两条写入路径（播放器状态订阅、
     * 跟音频的节拍器），两次算出来的值差 1 时，`.sl-word-read` 就会在两个词之间
     * 反复挂/摘 —— 而它带的是"入场缩放"动画，每次挂上都会从头放大一次。
     *
     * ⇒ 同一句之内**只许前进**（新值必须大于当前值才写）；
     *   只有换句（`articleId` 变了）或停播才允许重置成 -1。
     */
    patchActiveWord(articleId: string, word: number): void {
      const s = this.data.scratch
      if (s.activeWordFor !== articleId) {
        s.activeWordFor = articleId
        if (this.data.activeWord !== -1) this.setData({ activeWord: -1 })
      }
      const cur = this.data.activeWord
      /** ⚠️ 不能用 `Number(word) || -1`：**词下标 0 会被当成假值变成 -1**（第一个词永远不亮） */
      const raw = Number(word)
      const next = Number.isFinite(raw) ? Math.max(-1, raw) : -1
      if (next <= cur) return
      this.setData({ activeWord: next })
    },

    /**
     * ⭐ **按播放位置算"读到第几个词"**（高亮兜底，纯函数式）。
     * 有时间戳用时间戳；没有就按 `时长 / 词数` 等分。
     */
    wordIndexAt(info: PlayItemInfo | null, positionMs: number): number {
      const ms = Number(positionMs) || 0
      if (!info || ms <= 0) return -1
      const n = info.words.length || plainWordsOf(info.text).length
      if (n <= 0) return -1
      const starts = info.timing?.starts
      if (Array.isArray(starts) && starts.length === n) {
        let idx = -1
        for (let i = 0; i < n; i++) if (ms >= (starts[i] ?? 0)) idx = i
        return idx
      }
      const dur = Number(info.audio?.durationMs) || 0
      if (dur <= 0) return -1
      return Math.min(n - 1, Math.floor((ms / dur) * n))
    },

    /** 把一句的信息落成当前槽位的 Slide（`reveal=false` 时就地刷新） */
    applyInfoToCurrent(info: PlayItemInfo, reveal: boolean): void {
      const s = this.data.scratch
      const list = this.data.slides.slice()
      const at = Math.min(this.data.cur, Math.max(0, list.length - 1))
      const slide = this.buildSlide(info)
      list[at] = slide
      /** ⚠️ 新的一句揭开后：给它后面补一个占位屏，这样还能继续往上滑 */
      if (reveal && !info.ending && at === list.length - 1) {
        list.push(this.newPlaceholder())
      }
      /** 内存护栏：窗口过大就从队首丢最老的（不丢掉正在看的那一屏） */
      let cur = at
      let jump: number | null = null
      if (list.length > MAX_CARDS && at > 20) {
        const drop = list.length - MAX_CARDS
        list.splice(0, drop)
        cur = at - drop
        s.swiperIdx = cur
        jump = cur
      }
      const theme = info.ending
        ? { bg: '#ffffff', fg: '#131311' }
        : { bg: info.theme.bg, fg: info.theme.fg }
      const patch: Record<string, unknown> = {
        slides: list,
        cur,
        slideLoading: false,
        onEnding: !!info.ending,
        activeText: info.text,
        activeStdMs: info.audio?.durationMs ?? 0,
        activeWords: info.words.length,
        recWords: info.words.map((w, i) => ({ text: w, ipa: (info.wordIpas ?? [])[i] ?? '' })),
        ...(jump === null ? {} : { swiperJump: jump }),
      }
      /** ⚠️ 揭开那一刻才换主题（loading 屏沿用上一句，见 applyLoading） */
      if (reveal) {
        patch.activeBg = theme.bg
        patch.activeFg = theme.fg
      }
      this.setData(patch)
      if (info.ending) {
        this.setData({
          poolTotal: info.ending.total,
          queueCount: info.ending.count,
          dockReady: false,
          dockLoading: false,
          dockJoined: false,
        })
        if (reveal) {
          this.restoreChrome()
          this.emitTheme({ bg: theme.bg, fg: theme.fg, title: info.title ?? '' })
        }
        return
      }
      this.applyDock(info)
      if (reveal) {
        /** ⚠️ 揭开这一屏 = 一次"落屏"：顶栏/底部按钮必须淡回 100%（否则底部永远透明度 0） */
        this.restoreChrome()
        this.emitTheme({ bg: theme.bg, fg: theme.fg, title: info.title ?? '' })
      } else if (this.data.slideLoading) {
        /**
         * ⭐ **"就地刷新"也算一次就位**（用户 2026-12-06：回刷高亮失效）。
         *    回刷到**已经有数据**的那一屏时走的是 `reveal=false` 这条：如果这里
         *    还留着 `slideLoading=true`（换屏时强制的），`play()` 的就位判据会失败，
         *    而补播又只在 reveal 分支里做 ⇒ 这一屏永远不开播、逐词自然不亮。
         */
        this.setData({ slideLoading: false })
      }
      /**
       * ⭐⭐ **起播只有一个来源：外部显式请求**（用户 2026-12-06 定）。
       *
       * 组件自己**不再**自动起播 —— 那会和控制器那次 `play()` 撞车，
       * 表现为"播 0.1 秒又从 0 重播一次"。
       * 组件只负责：外部请求时如果"还没就位"就记下来（`pendingPlayFrom`），
       * 等这一屏切开后补播一次。
       */
      const pendingFrom = s.pendingPlayFrom
      if (pendingFrom !== null) {
        s.pendingPlayFrom = null
        wx.nextTick(() => {
          if (s.destroyed) return
          this.play(pendingFrom)
        })
      }
      /** 录音 / 已录态用的是这一句的 IPA 与词数：刷新时同步一次 */
      if (this.data.phase === 'recording' || this.data.phase === 'recorded' || this.data.phase === 'checking') {
        this.setData({ activeIpa: this.ipaOf(info) })
      }
    },

    /** 一条 Slide 从契约对象来 */
    buildSlide(info: PlayItemInfo): Slide {
      if (info.ending) {
        return {
          ...blankSlide(),
          kind: 'ending',
          key: '__ending__',
          tagItems: info.ending.tags,
        }
      }
      const participants = info.stats.participants
      const avatars = info.avatars.slice(0, 4)
      /**
       * ⭐ 头像槽位：人数已知 ⇒ 预留 min(4, 人数) 个；头像先到就先占它的位数。
       *    槽位在切句那一刻定死，之后只做「占位圈 ↔ 真头像」的替换。
       */
      const known = typeof participants === 'number'
      const slots = Math.min(4, known ? Math.max(0, participants) : avatars.length)
      const len = Math.max(slots, Math.min(4, avatars.length))
      const avaItems: (string | null)[] = Array.from({ length: len }, (_, i) => avatars[i] ?? null)
      const avaLoaded = avaItems.map((u) => !!u && this.data.scratch.avaLoadedUrls[u] === true)
      const best = info.mine.bestScore
      const peopleText = typeof participants === 'number' ? participants + ' 人朗读' : ''
      const rank = info.mine.rank ?? 0
      return {
        kind: 'story',
        key: info.articleId,
        articleId: info.articleId,
        loading: false,
        text: info.text,
        words: info.words.length > 0 ? info.words : plainWordsOf(info.text),
        parts: (info.words.length > 0 ? info.words : plainWordsOf(info.text)).map(splitWord),
        insetRpx: Math.round(Math.max(0, info.fontRpx) * 0.15),
        bodyTopRpx: Math.round(Math.max(0, info.fontRpx) * 0.8),
        fav: info.fav,
        translation: info.translation,
        bg: info.theme.bg,
        fg: info.theme.fg,
        fontRpx: info.fontRpx,
        joined: info.mine.joined,
        pending: !!info.mine.pending,
        pendingScore: info.mine.pending?.score ?? 0,
        avatars,
        avaItems,
        avaLoaded,
        peopleText,
        score: typeof best === 'number' ? best : -1,
        scoreText: typeof best === 'number' ? formatScore(best) : '',
        rank,
        rankText: rank > 0 && typeof participants === 'number' && participants > 0 ? '位列 ' + rank + '/' + participants : '',
        tagItems: [],
      }
    },

    /** 底部三态（CTA / 待确认 / 战绩胶囊）+ 分数滚动 + 人数 */
    applyDock(info: PlayItemInfo): void {
      const stats: PlayItemStats = info.stats
      const rank = info.mine.rank ?? 0
      const total = stats.participants
      this.setData({
        dockJoined: info.mine.joined,
        dockReady: true,
        dockLoading: false,
        dockFg: info.theme.fg,
        dockBg: info.theme.bg,
        dockPendingText:
          info.mine.pending && typeof info.mine.pending.score === 'number'
            ? formatScore(info.mine.pending.score)
            : '',
        dockRankNum: rank > 0 ? String(rank) : '',
        dockRankTotal: rank > 0 && typeof total === 'number' ? '/' + total : '',
      })
      this.syncDockScore(info.mine.bestScore !== null ? formatScore(info.mine.bestScore) : '')
    },

    /** ⭐ 底部胶囊里的分数滚动（纯 CSS：这里只写目标数字） */
    syncDockScore(text: string): void {
      const target = Number(text)
      if (!text || !Number.isFinite(target)) {
        if (this.data.dockScoreText !== '') this.setData({ dockScoreText: '' })
        return
      }
      const v = Math.max(0, Math.min(100, target))
      const tenths = Math.round(v * 10)
      const intPart = Math.floor(tenths / 10)
      const d = tenths % 10
      const o = intPart % 10
      const t = Math.floor(intPart / 10) % 10
      const h = Math.floor(intPart / 100) % 10
      const next = { h: h > 0 ? h : -1, t: h > 0 || t > 0 ? t : -1, o, d, showDot: true }
      const prev = this.data.dockScore
      if (prev.h === next.h && prev.t === next.t && prev.o === next.o && prev.d === next.d) {
        if (this.data.dockScoreText !== text) this.setData({ dockScoreText: text })
        return
      }
      this.setData({ dockScore: next, dockScoreText: text })
    },

    /** 整句 IPA（词表音标剥掉各自的斜杠，整句只包一对） */
    ipaOf(info: PlayItemInfo): string {
      const list = (info.wordIpas ?? []).map((x) => String(x ?? '').replace(/^\/+|\/+$/g, '').trim()).filter(Boolean)
      return list.length > 0 ? '/' + list.join(' ') + '/' : ''
    },

    /** 清掉 pb 态挂在正文上的那些染色 / 分数卡 */
    clearCheckView(): void {
      if (this.data.checkArticleId || this.data.checkWordCls.length > 0 || this.data.checkScoreText) {
        this.setData({ checkArticleId: '', checkWordCls: [], checkScoreText: '', checkDims: [], pbRankText: '' })
      }
    },

    // ── 对外方法（父级 selectComponent 调） ────────────────────
    /**
     * ⭐ **开始播放**（从指定毫秒处）。组件不加载音频 —— `src` 已在 `playItemInfo.audio` 里。
     * ⚠️ 没有标准音 ⇒ 界面进「原声加载失败」并把原因抛给外部（stage='audio'）。
     */
    play(fromMs = 0): void {
      const info = this.data.scratch.item
      /**
       * ⚠️⚠️ **外部调 `play()` 的时刻可能比 props 落定更早**（用户 2026-12-06：
       *    自动播放时逐词不亮，点一下屏幕暂停/继续才亮）。
       *
       * 控制器是 `setData({playItemInfo, state})` 之后 ~40ms 调 `play()`，但在真机上
       * 属性观察者 / 渲染是异步的：这一刻组件里可能还是**上一句**的 item，或者
       * `slideLoading` 还没落成 false ⇒ 直接 return ⇒ 没开播；而声音是后面某个
       * 时机才起来的（于是播放器有状态、界面没收到翻转）。
       * ⇒ 这里把"要播"记下来，等 `applyBrowsing` 把这一屏切开时再真正开始。
       */
      const ready =
        !!info &&
        !info.ending &&
        this.data.phase === 'idle' &&
        !this.data.slideLoading &&
        this.data.slides[this.data.cur]?.articleId === info.articleId
      if (!ready) {
        this.data.scratch.pendingPlayFrom = Math.max(0, Number(fromMs) || 0)
        return
      }
      const src = info.audio?.src
      if (!src) {
        this.setData({ audioError: '这一句没有标准音' })
        this.emitStateChange({
          kind: 'error',
          articleId: info.articleId,
          stage: 'audio',
          message: '标准音没准备好',
        })
        return
      }
      const words = info.words.length > 0 ? info.words.length : plainWordsOf(info.text).length
      /**
       * ⭐⭐ **开播成功就把界面状态一次性落定**（用户 2026-12-06：点一下屏幕才亮）。
       *
       * 逐词高亮原来**完全依赖播放器状态翻转时的那次 emit**：只要那次 emit 没送到
       * （属性/渲染时序、实例刚挂载、emit 去重……），界面就停在"没在播"的样子，
       * 而声音已经在放 —— 直到用户点一下触发 pause/resume 才补上。
       * ⇒ `play()` 自己 `await` 播放器起播，然后**直接**把 `stdPlayingId / paused /
       *   npBuffering / activeWord` 写成"正在播"的样子；后续 tick 再按进度推进。
       */
      void playTrack(
        {
          articleId: info.articleId,
          src,
          starts: info.timing?.starts ?? null,
          words,
          durationMs: Number(info.audio?.durationMs) || playerDurationMs(),
          levels: info.timing?.levels ?? [],
          frameMs: info.timing?.frameMs ?? 0,
        },
        { positionMs: Math.max(0, Number(fromMs) || 0) },
      ).then(() => {
        const s = this.data.scratch
        if (s.destroyed) return
        /** 起播期间用户已经换句 / 停了 ⇒ 不要用上一句的结果去写状态 */
        if (s.item?.articleId !== info.articleId) return
        const at = Math.max(0, Number(fromMs) || 0)
        this.setData({ npBuffering: false, slideLoading: false })
        /** ⭐ 起播成功 ⇒ 界面开始**直接跟引擎**（高亮 + 三原色） */
        this.startAudioTick(info, at)
      })
    },

    /**
     * ⭐⭐ **界面直接跟 `InnerAudioContext` 的节拍器**（用户 2026-12-06 定的思路）。
     *
     * 逐词高亮与底部三原色**只**依赖"引擎在不在播 + 播到哪"：
     * · 位置：优先读引擎的 `playbackTime()`，读不到（部分机型会冻住）就用本地墙钟；
     * · 在不在播：`isAudioPlaying()`。
     *
     * ⚠️⚠️ 为什么不走播放器状态事件：回刷 / 连滑时状态同步一旦漏一次，
     *    这两个效果就**同时**死掉（它们同源）。这里改成"只要引擎在响，界面就跟"，
     *    状态机只负责它擅长的部分（暂停/错误/停止）。
     */
    startAudioTick(info: PlayItemInfo, fromMs: number): void {
      const s = this.data.scratch
      this.stopAudioTick()
      /**
       * ⚠️⚠️ **每次起播都要把逐词下标清零重来**（用户 2026-12-06：回刷必然不跟随）。
       *
       * `patchActiveWord` 有"同一句之内只许前进"的守卫（它防的是闪烁）。
       * 回刷到**同一句**时 `activeWordFor` 还是这一句、`activeWord` 停在上一遍的
       * 词下标（比如 11）—— 新的一遍从 0 开始算，永远 `next <= cur`
       * ⇒ 一个词都不会变色。**必然是回刷才出现**，正是用户看到的现象。
       * ⇒ 起播（含重播）时显式重置：`activeWordFor = ''` + `activeWord = -1`。
       */
      s.activeWordFor = ''
      if (this.data.activeWord !== -1) this.setData({ activeWord: -1 })
      s.audioTickLastReal = -1
      s.audioTickInfo = info
      s.audioTickAt = Date.now()
      s.audioTickFrom = Math.max(0, Number(fromMs) || 0)
      /** 立刻落一次（不等第一个 80ms），起播瞬间就该有光/有第一个词 */
      this.applyAudioFrame()
      s.audioTick = setInterval(() => this.applyAudioFrame(), 80)
    },

    stopAudioTick(): void {
      const s = this.data.scratch
      if (s.audioTick !== null) {
        clearInterval(s.audioTick)
        s.audioTick = null
      }
      s.audioTickInfo = null
    },

    applyAudioFrame(): void {
      const s = this.data.scratch
      const info = s.audioTickInfo
      if (s.destroyed || !info) return
      /**
       * ⚠️ 引擎不在响 ⇒ **自己停掉**（暂停/结束/被系统打断都算）：
       *    界面该停在"暂停"的样子由状态机负责；节拍器继续跑只是白耗电。
       *    下次 `play()` 会重新启动它。
       */
      const realEarly = Math.round(playbackTime() * 1000)
      /**
       * ⭐ **"在响"的判据 = 引擎说在响 或 位置在前进**（用户 2026-12-06）。
       *    `InnerAudioContext.paused` 在部分机型上不可靠（异步翻 / 干脆一直是 true），
       *    而"currentTime 涨了"是**声音真的在走**的铁证。
       * ⚠️ 也不能一次采样就退出：起播瞬间 `paused` 还没翻过来，连续静音 5 帧（约 400ms）
       *    才认定确实没在放。
       */
      const advancing = realEarly > s.audioTickLastReal
      if (!isAudioPlaying() && !advancing) {
        s.audioTickSilent += 1
        if (s.audioTickSilent >= 5) this.stopAudioTick()
        return
      }
      s.audioTickSilent = 0
      if (advancing) s.audioTickLastReal = realEarly
      const real = Math.round(playbackTime() * 1000)
      const wall = s.audioTickFrom + (Date.now() - s.audioTickAt)
      /** 取较大的那个：引擎值冻住时靠墙钟继续走（同 lib/player 的做法） */
      const ms = Math.max(real, wall, s.audioTickFrom)
      const word = this.wordIndexAt(info, ms)
      /** 响度：有包络就查表，没有就交给呼吸动画 */
      const levels = info.timing?.levels
      const frameMs = info.timing?.frameMs ?? 0
      let level = 0
      if (Array.isArray(levels) && levels.length > 0 && frameMs > 0) {
        const fi = Math.min(levels.length - 1, Math.max(0, Math.floor(ms / frameMs)))
        level = Math.max(0, Math.min(1, Number(levels[fi]) || 0))
      }
      this.patchActiveWord(info.articleId, word)
      /** ⭐ 临时：屏幕调试行 */
      this.setData({
        dbg:
          'w=' + word + ' aw=' + this.data.activeWord +
          ' track=' + (this.data.stdTrackId || '-').slice(0, 4) +
          ' play=' + (this.data.stdPlayingId || '-').slice(0, 4) +
          ' item=' + info.articleId.slice(0, 4) +
          ' paused=' + (this.data.paused ? 1 : 0) +
          ' ms=' + ms,
      })
      this.setData({
        stdPlayingId: info.articleId,
        playingId: info.articleId,
        paused: false,
        npBreath: !(Array.isArray(levels) && levels.length > 0),
        npLevel: level > 0 ? Math.round(Math.sqrt(level) * 100) / 100 : 0,
      })
    },

    /** 暂停（保留位置） */
    pause(): void {
      this.stopAudioTick()
      pause()
    },

    /** 停止（位置清零） */
    stop(): void {
      this.stopAudioTick()
      stopPlayer()
    },

    /**
     * ⭐ 外部强制开始 / 结束录音（可选能力；页面的四态按钮也走同一套内部方法）。
     * ⚠️ 只对 `browsing` / `recorded` 态有效，其余态（检测中 / pb）不抢用户的流程。
     */
    setRecord(recording: boolean): void {
      if (recording) {
        this.startRecording()
      } else {
        const rec = this.selectComponent('#rec') as { requestStop?: () => void } | null
        rec?.requestStop?.()
      }
    },

    // ── 滑屏手势 ────────────────────────────────────────────────
    /** 手指一碰 swiper 就标记「滑动中」 */
    onFeedTouchStart(): void {
      const s = this.data.scratch
      /** ⭐ 只有"手指真的在屏上"期间才报 touchmove（见 onFeedTransition 的说明） */
      s.gestureActive = true
      if (s.chromeTimer !== null) {
        clearTimeout(s.chromeTimer)
        s.chromeTimer = null
      }
      s.swiping = true
      if (s.swipeTimer !== null) clearTimeout(s.swipeTimer)
      s.swipeTimer = setTimeout(() => {
        s.swipeTimer = null
        s.swiping = false
        if (s.pendingSync) {
          s.pendingSync = false
          this.restoreChrome()
        }
      }, 320)
    },

    /**
     * ⭐⭐ **滑屏跟手**：对外抛 `touchmove {offset, articleId, direction}`（顶栏淡出 / 预取用），
     * 并在过阈值时做一次整段淡出、把原声暂停（用户 2026-12-04 定）。
     *
     * ⚠️ 驱动来源是 swiper 的 `transition` 事件（`e.detail.dy`）——
     *    原生 swiper 会吃掉 touchmove，真机上收不到那个事件。
     */
    onFeedTransition(e: WechatMiniprogram.CustomEvent<{ dy?: number; dx?: number }>): void {
      const raw = Number(e.detail?.dy ?? 0)
      const dy = Math.abs(raw)
      const dx = Math.abs(Number(e.detail?.dx ?? 0))
      const direction: 'up' | 'down' = raw > 0 ? 'down' : 'up'
      const slide = this.data.slides[this.data.cur]
      /**
       * ⚠️⚠️ **只在手指还在屏上时报 `touchmove`**（用户 2026-12-06：顶部隐藏了回不来）。
       *
       * 真机时序：抬手（touchend → offset 0 → 显示）之后，swiper 的**落位动画**
       * 还会继续发 `transition`（dy 可能仍 ≥40）⇒ 页面又收到一次"偏移很大"⇒ 再次隐藏。
       * 而这时已经没有下一次 touchend 了 ⇒ 顶部条**永远回不来**。
       * ⇒ 抬手之后一律不报；显示只由 `sweeped` / 那次 offset 0 负责。
       */
      if (dy > 0 && this.data.scratch.gestureActive) {
        this.triggerEvent('touchmove', {
          offset: raw,
          articleId: slide?.articleId ?? '',
          direction,
        })
      }
      if (dy < CHROME_FADE_PX || dy <= dx) return
      if (this.data.scratch.chromeFaded) return
      this.data.scratch.chromeFaded = true
      this.applyChrome()
      /** 过阈值 = 用户真的在换页了 ⇒ 先把原声暂停（暂停不隐藏界面） */
      pause()
    },

    /** ⭐ 顶栏 / 底部按钮的透明度只在这里算（滑动手势过阈值 ⇒ 0%） */
    applyChrome(): void {
      const opacity = this.data.scratch.chromeFaded ? 0 : 1
      if (this.data.chromeOpacity !== opacity) this.setData({ chromeOpacity: opacity })
    },

    /** 落屏后把顶栏/底部按钮淡回 100% */
    restoreChrome(): void {
      const s = this.data.scratch
      if (s.chromeTimer !== null) {
        clearTimeout(s.chromeTimer)
        s.chromeTimer = null
      }
      s.chromeFaded = false
      this.applyChrome()
    },

    /**
     * ⭐ **抬手 = 偏移归零**（用户 2026-12-06 定的规则：偏移 < 40 就显示）。
     *
     * ⚠️ 必须显式报一次 offset 0：回弹 / 手势没成的时候没有 `change` 事件，
     *    页面就收不到"手势结束了"这件事 —— 顶部条会停在隐藏态。
     */
    onFeedTouchEnd(): void {
      /** ⚠️ 抬手 = 手势结束：之后再来的 transition 不再算"跟手"（见 onFeedTransition） */
      this.data.scratch.gestureActive = false
      this.triggerEvent('touchmove', {
        offset: 0,
        articleId: this.data.slides[this.data.cur]?.articleId ?? '',
        direction: 'up',
      })
      const s = this.data.scratch
      if (s.chromeTimer !== null) clearTimeout(s.chromeTimer)
      s.chromeTimer = setTimeout(() => {
        s.chromeTimer = null
        this.restoreChrome()
      }, 1200)
    },

    /**
     * ⭐⭐ **落到新的一屏 = 换句**：停掉上一句的声音、把这一屏先画成 loading、
     * 然后由 `sweeped` 把 `{direction, articleId, prev, next}` 报给外部。
     *
     * ⚠️ 上/下句**不在组件的属性里**：`prev` / `next` 只报"组件手里已知的相邻 id"
     *    （刚换到的占位屏 ⇒ `next=null`），外部据此决定"复用已有数据还是去拉新的"。
     */
    onSwiperChange(e: WechatMiniprogram.CustomEvent<{ current: number }>): void {
      const s = this.data.scratch
      const active = Number(e.detail.current)
      const prev = this.data.cur
      if (!Number.isFinite(active) || active === prev) return
      const leaving = this.data.slides[prev]
      const leavingId = leaving?.articleId ?? ''
      s.swiperIdx = active
      s.swiping = true
      if (s.swipeTimer !== null) clearTimeout(s.swipeTimer)
      s.swipeTimer = setTimeout(() => {
        s.swipeTimer = null
        s.swiping = false
        if (s.pendingSync) {
          s.pendingSync = false
          this.restoreChrome()
        }
      }, 320)
      this.setData({ cur: active, swiperJump: active })
      /** 换屏 = 停掉播放（不带着上一句的声音走） */
      stopPlayer()
      this.setData({ npBuffering: false, audioError: '' })

      const target = this.data.slides[active]
      if (!target) return
      if (target.kind === 'ending') {
        this.setData({ onEnding: true, dockReady: false, dockLoading: false })
        return
      }
      this.setData({ onEnding: false })
      /** 滑过去一定先显示 loading 屏（loading → 主题的过渡从这里开始） */
      const list = this.data.slides.slice()
      const incoming = list[active]
      if (incoming) list[active] = { ...incoming, loading: true }
      this.setData({ slides: list, slideLoading: true, dockReady: false, dockLoading: true })
      /** 方向：下标变大 = 往下滑（下一句）；变小 = 往上滑（上一句） */
      const direction: 'up' | 'down' = active > prev ? 'up' : 'down'
      const prevId = this.data.slides[active - 1]?.articleId || null
      const nextId = this.data.slides[active + 1]?.articleId || null
      /**
       * ⚠️ **必须把"落到了哪一句"一起报**（用户 2026-12-06：1→2→1→2 的刷屏）。
       *    只报"离开的那句 + 相邻 id"时，外部只能靠下标推算 —— 连滑/回弹时
       *    两边一差就会喂错句，表现为来回刷同一两句。
       *    ⇒ `current` = 这一屏的 articleId（占位屏时是空串，外部据此走下标记）。
       */
      this.triggerEvent('sweeped', {
        direction,
        articleId: leavingId,
        current: target.articleId || '',
        prev: prevId,
        next: nextId,
      })
      this.triggerEvent('loading', { articleId: target.articleId })
    },

    /** swiper 动画结束 = 这次滑动真的落定了（比固定延时可靠） */
    onSwiperAnimFinish(): void {
      const s = this.data.scratch
      this.restoreChrome()
      if (s.swipeTimer !== null) clearTimeout(s.swipeTimer)
      s.swipeTimer = null
      s.swiping = false
      if (s.pendingSync) {
        s.pendingSync = false
      }
    },

    // ── 句子屏的三个动作（收藏 / 榜单 / 分享按钮在页面）─────────
    /** ⭐ 播 / 暂停 / 继续（点句子空白处） */
    onSlideTap(): void {
      const info = this.data.scratch.item
      /** ⚠️ 还在等新的一句时点空白 = 什么都不做（否则会播**上一句**的声音，画面与声音错位） */
      if (!info || this.data.phase !== 'idle' || this.data.slideLoading) return
      const ps = playerState()
      if (ps.articleId === info.articleId) {
        if (ps.status === 'paused') {
          resumeByUser()
          return
        }
        if (ps.status === 'playing') {
          pause()
          return
        }
      }
      this.play(0)
    },

    /** ⭐ 收藏按钮 ⇒ 只报意图（写入 / 回滚都在外部控制器） */
    onActionFav(): void {
      const info = this.data.scratch.item
      if (!info || info.ending) return
      this.emitStateChange({ kind: 'favorite', articleId: info.articleId, fav: !info.fav })
    },

    /** ⭐ 点「N 人朗读」/名次 ⇒ 停原声、把"看哪一句的榜单"报出去（导航归页面） */
    onOpenBoard(): void {
      const info = this.data.scratch.item
      if (!info || info.ending) return
      pause()
      this.emitStateChange({ kind: 'board', articleId: info.articleId })
    },

    /** ⭐ 最佳战绩胶囊 ⇒ 外部去拉这一句的参与记录并回喂 `state='personalBest'` */
    onOpenPb(): void {
      const info = this.data.scratch.item
      if (!info || info.ending) return
      this.emitStateChange({ kind: 'state', state: 'personalBest', articleId: info.articleId })
    },

    /** ⭐ 待确认测评胶囊 ⇒ 外部拉这一把的状态并弹面板 */
    onOpenPending(): void {
      const info = this.data.scratch.item
      if (!info || info.ending) return
      this.emitStateChange({ kind: 'pending', articleId: info.articleId })
    },

    /** ⭐ 点词 ⇒ 报 `wordtap`（词卡 / 逐词结果抽屉都是页面弹窗） */
    onWordTap(e: WechatMiniprogram.TouchEvent): void {
      const info = this.data.scratch.item
      if (!info || info.ending) return
      if (this.data.phase === 'idle' && this.data.playingId === info.articleId && !this.data.paused) return
      const wi = Number(e.currentTarget.dataset.wi)
      const raw = (info.words.length > 0 ? info.words : plainWordsOf(info.text))[wi] ?? ''
      if (!raw) return
      const clean = raw.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || raw
      this.triggerEvent('wordtap', { articleId: info.articleId, word: clean, index: wi })
    },

    /** 收尾屏点一个标签 ⇒ 换分类继续读（外部据此重建播放列表） */
    onPickCategory(e: WechatMiniprogram.TouchEvent): void {
      const tag = String(e.currentTarget.dataset.tag ?? '')
      this.emitStateChange({ kind: 'category', tag })
    },

    // ── 原声失败 ────────────────────────────────────────────────
    /** ⭐ 重试原声 ⇒ 只报意图（重新下载音频是外部的事） */
    onAudioRetry(): void {
      const info = this.data.scratch.item
      if (!info || info.ending) return
      this.emitStateChange({ kind: 'retry', articleId: info.articleId, stage: 'audio' })
    },

    // ── 录音四态 ────────────────────────────────────────────────
    /** 透明拦截层点空白：recorded / checking / pb 里等价于点顶部「用户声音」 */
    onBlankTap(): void {
      const phase = this.data.phase
      if (phase !== 'recorded' && phase !== 'checking' && phase !== 'pb') return
      const voice = this.selectComponent('#voice') as { onTap?: () => void } | null
      voice?.onTap?.()
    },

    /** 空处理器：给拦截层吞掉触摸事件用 */
    noop() {},

    /**
     * ⭐ **开始录音**（麦克风 / 波形 / 静音自停都在 `components/recorder` 里）。
     * ⚠️ 录音是纯本地动作 ⇒ 不做任何登录 / 能量拦截（唯一拦截点在外部提交那一步）。
     */
    startRecording(): void {
      /**
       * ⚠️ 只在「录音中 / 检测中」拒绝：pb 态「重读挑战」与已录态「↺ 重录」
       *    都是**开新的一次录音**（v1 就是这两条路）。
       */
      if (this.data.phase === 'recording' || this.data.phase === 'checking') return
      this.stopAllSound()
      this.clearRecording()
      this.setData({ recorderVisible: true, recTimeText: '00:00', recLevel: 0 })
      this.startRecTimer()
      const info = this.data.scratch.item
      if (info) this.setData({ activeIpa: this.ipaOf(info) })
      this.emitStateChange({
        kind: 'state',
        state: 'recording',
        articleId: info?.articleId ?? '',
        payload: { startedAt: Date.now() },
      })
    },

    /** 底部 CTA / 重录按钮 */
    onRecord(): void {
      this.startRecording()
    },

    /** 录音真正开始（麦克风已开）⇒ 刷新计时起点 */
    onRecorderStarted(): void {
      this.data.scratch.recordingPending = false
      this.startRecTimer()
    },

    /** 录音音量（0–1）⇒ 驱动底部多重渐变光 */
    onRecLevel(e: WechatMiniprogram.CustomEvent<{ v: number }>): void {
      const v = Number(e.detail?.v) || 0
      this.setData({ recLevel: v })
    },

    /**
     * ⭐ 录完 ⇒ 只把这一段**交给外部**（`state:'recorded'` + 本机路径），不上传、不判定。
     * ⚠️ "录完"就是"录完"：粗筛 / 能量 / 门禁都在外部点 ✓ 之后做。
     */
    onRecorderDone(
      e: WechatMiniprogram.CustomEvent<{
        audioPath: string
        durationMs: number
        voicedMs?: number
        peakRms?: number
      }>,
    ): void {
      this.stopRecTimer()
      const audioPath = String(e.detail?.audioPath ?? '')
      const durationMs = Number(e.detail?.durationMs) || 0
      if (!audioPath) {
        this.onRecorderFail({ detail: { message: '录音没保存下来' } } as never)
        return
      }
      this.data.scratch.recording = {
        audioPath,
        durationMs,
        voicedMs: Number(e.detail?.voicedMs) || 0,
        peakRms: Number(e.detail?.peakRms) || 0,
      }
      this.setData({
        recorderVisible: false,
        voiceSrc: audioPath,
        voiceDurMs: durationMs,
        recTimeText: mmss(durationMs),
        recLevel: 0,
      })
      const info = this.data.scratch.item
      this.emitStateChange({
        kind: 'state',
        state: 'recorded',
        articleId: info?.articleId ?? '',
        payload: {
          tempFilePath: audioPath,
          durationMs,
          levelPeak: Number(e.detail?.peakRms) || 0,
          voicedMs: Number(e.detail?.voicedMs) || 0,
          peakRms: Number(e.detail?.peakRms) || 0,
        },
      })
    },

    /** 录音失败 ⇒ 复位并报 `error`（stage='record'） */
    onRecorderFail(e: WechatMiniprogram.CustomEvent<{ message?: string }>): void {
      this.stopRecTimer()
      this.data.scratch.recordingPending = false
      this.setData({ recorderVisible: false, recLevel: 0 })
      this.emitStateChange({
        kind: 'error',
        articleId: this.data.scratch.item?.articleId ?? '',
        stage: 'record',
        message: String(e.detail?.message ?? '') || '录音失败，请重试',
      })
    },

    /** 结束录音（手动） */
    onRecStop(): void {
      const rec = this.selectComponent('#rec') as { requestStop?: () => void } | null
      rec?.requestStop?.()
    },

    /** 已录态：× 删除这一段录音 */
    onRecDiscard(): void {
      this.clearRecording()
      this.stopRecTimer()
      this.setData({ recorderVisible: false, recTimeText: '00:00', recLevel: 0, voiceSrc: '', voiceDurMs: 0 })
      const info = this.data.scratch.item
      this.emitStateChange({ kind: 'recordCancel', articleId: info?.articleId ?? '' })
      this.emitStateChange({
        kind: 'state',
        state: 'browsing',
        articleId: info?.articleId ?? '',
      })
    },

    /** 已录态：↺ 重录（丢掉这一段直接开新的一次） */
    onRecRedo(): void {
      this.clearRecording()
      this.setData({ recorderVisible: false, voiceSrc: '', voiceDurMs: 0 })
      this.startRecording()
    },

    /**
     * ⭐ 已录态：✓ 提交检测 —— **只报意图**（本机路径 + 质量），
     * 门禁 / 粗筛 / 能量 / 上传 / 轮询全在外部控制器里。
     */
    onRecSubmit(): void {
      const rec = this.data.scratch.recording
      const info = this.data.scratch.item
      if (!rec || !info) return
      this.emitStateChange({
        kind: 'state',
        state: 'checking',
        articleId: info.articleId,
        payload: {
          tempFilePath: rec.audioPath,
          durationMs: rec.durationMs,
          wordScores: [],
          startMs: 0,
          endMs: 0,
          voicedMs: rec.voicedMs,
          peakRms: rec.peakRms,
        },
      })
    },

    /** pb 态：返回句子浏览态 */
    onPbBack(): void {
      this.stopAllSound()
      this.setData({ phase: 'idle' })
      this.clearCheckView()
      const info = this.data.scratch.item
      this.emitStateChange({
        kind: 'state',
        state: 'browsing',
        articleId: info?.articleId ?? '',
        payload: { from: 'pb' },
      })
    },

    /** pb 态：重读挑战（直接开新的一次录音） */
    onPbRerecord(): void {
      this.startRecording()
    },

    /** pb 态：分享占位（真正的分享面板在页面） */
    onPbSharePlaceholder(): void {
      const info = this.data.scratch.item
      this.emitStateChange({ kind: 'share', articleId: info?.articleId ?? '' })
    },

    /** 录音计时器 */
    startRecTimer(): void {
      this.stopRecTimer()
      this.data.scratch.recStartedAt = Date.now()
      this.data.scratch.recTimer = setInterval(() => {
        const secs = Math.floor((Date.now() - this.data.scratch.recStartedAt) / 1000)
        const mm = String(Math.floor(secs / 60)).padStart(2, '0')
        const ss = String(secs % 60).padStart(2, '0')
        this.setData({ recTimeText: mm + ':' + ss })
      }, 200)
    },

    stopRecTimer(): void {
      if (this.data.scratch.recTimer !== null) {
        clearInterval(this.data.scratch.recTimer)
        this.data.scratch.recTimer = null
      }
    },

    /** 丢掉本机这一段录音（文件 + 内存） */
    clearRecording(): void {
      const rec = this.data.scratch.recording
      this.data.scratch.recording = null
      if (!rec?.audioPath) return
      try {
        wx.getFileSystemManager().unlink({ filePath: rec.audioPath, fail: () => {} })
      } catch {
        /* 文件可能已被系统清掉 */
      }
    },

    /** 顶部「用户声音」按钮播放状态 ⇒ 整屏呼吸光 */
    onVoicePlaying(e: WechatMiniprogram.CustomEvent<{ playing?: boolean }>): void {
      const info = this.data.scratch.item
      const id = e.detail?.playing && info ? info.articleId : ''
      if (this.data.playingId === id) return
      this.setData({ playingId: id })
    },

    onVoiceError(e: WechatMiniprogram.CustomEvent<{ message?: string }>): void {
      this.emitStateChange({
        kind: 'error',
        articleId: this.data.scratch.item?.articleId ?? '',
        stage: 'record',
        message: String(e.detail?.message ?? '') || '这段录音播不出来',
      })
    },

    /** ⭐ 头像解码完成 ⇒ 翻成"可显示"（CSS 接着做淡入） */
    onAvaLoad(e: WechatMiniprogram.CustomEvent): void {
      const ds = e.currentTarget.dataset as { i?: number; j?: number }
      const i = Number(ds.i)
      const j = Number(ds.j)
      if (!Number.isFinite(i) || !Number.isFinite(j)) return
      const url = this.data.slides[i]?.avaItems?.[j]
      if (url) this.data.scratch.avaLoadedUrls[url] = true
      const cur = this.data.slides[i]
      if (!cur) return
      const avaLoaded = (cur.avaLoaded ?? []).slice()
      avaLoaded[j] = true
      const list = this.data.slides.slice()
      list[i] = { ...cur, avaLoaded }
      this.setData({ slides: list })
    },

    // ── 对外事件（组件 → 外部） ────────────────────────────────
    /**
     * ⭐ 主题 / 标题变化（配色与"导航该不该淡出"是两件事：淡出走 `touchmove`）。
     * ⚠️ 同一个主题不重复抛（播放态每帧都会 setData，不能每帧都跨层一次）。
     */
    emitTheme(d: { bg: string; fg: string; title: string }): void {
      const key = d.bg + '|' + d.fg + '|' + d.title
      if (this.data.scratch.lastTheme === key) return
      this.data.scratch.lastTheme = key
      this.triggerEvent('themechange', d)
    },

    /** 状态 / 交互意图的统一出口（`kind` 区分，见设计稿 §4.2） */
    emitStateChange(detail: Record<string, unknown> & { kind: string }): void {
      this.triggerEvent('statechange', detail)
    },

    /** 当前这一屏的占位（等外部回包的 loading 屏） */
    newPlaceholder(): Slide {
      const theme = this.data.scratch.item?.theme ?? { bg: '#ffffff', fg: '#131311' }
      return {
        ...blankSlide(),
        kind: 'story',
        key: '__placeholder__',
        articleId: '',
        loading: true,
        bg: theme.bg,
        fg: theme.fg,
      }
    },

    /** 停掉一切声音（录音前 / 跳二级页前） */
    stopAllSound(): void {
      stopPlayer()
      stopAudio()
    },

    /** 当前这一句的契约对象（播放 / 点词 / 录音面板都读它） */
    currentInfo(): PlayItemInfo | null {
      return this.data.scratch.item
    },

    /** 给 WXML 用的"这是第几屏"（调试/分享）—— 不参与逻辑 */
    currentArticleId(): string {
      return this.data.scratch.item?.articleId ?? ''
    },
  },
})
