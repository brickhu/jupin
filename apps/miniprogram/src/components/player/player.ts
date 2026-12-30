/**
 * ⭐⭐ **`<player>` v2 —— 受控功能组件**（用户 2026-12-06 定，B126）。
 *
 * ## 它是什么（只做交互与渲染）
 *
 * 滑屏手势、loading → 主题过渡、底部三态、录音四态、confirm、原声播放与渐变光、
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
 * |      | `loading` / `statechange` / `themechange` / `wordtap` / `wordplay` / `wordscoreplay` |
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
 *    │                    │◀── 不确认只能关小程序（异常路径）──── confirm ◀──出分── checking
 *    └──── 换句（外部 setData state='loading'）──────────────────────┘
 * ```
 *
 * ⚠️ **`confirm` 没有退出**（用户 2026-12-11 定）：不画返回、也不允许上下滑 ——
 *    它只有「确认」这一条主路；唯一的"未确认离开"是用户直接关掉小程序。
 *    下一次进来时底部是「待确认战绩」胶囊，点它原地回 `confirm`。
 * ⚠️ 「最佳战绩」**不在这个状态机里**：它是另一个二级页（`pages/personal-best`），
 *    由首页跳过去（组件只报"点了最佳战绩胶囊"）。
 *
 * ## 录音为什么在这里
 *
 * 录音采集（`lib/audio/mic-recorder.ts`）是**交互本体**：麦克风、帧解码、VAD、
 * 静音自停、音量都在这一侧；**提交检测**（上传 / 轮询 / 确认）在外部控制器。
 * 所以本组件只把"录完了"这件事连同一段本机录音路径报出去（`statechange` 的
 * `state:'recorded'`），绝不上传、不轮询。
 */
import { formatScore, plainWordsOf, splitWordBlock } from '@jushuo/shared'
import { syllablePartsOfWord, type SyllablePart } from '../../lib/syllable-view'
import { scoreClassOf } from '../../lib/score-colors'
import { wordVariantOf } from '../../lib/word-colors'
import { confirmRevealTimeline } from '../../lib/confirm-reveal'
import { translationBoxMaxRpx } from '../../lib/article-font'
import { readerLabelOf } from '../../lib/reader-label'

import { navPadTop } from '../../lib/nav'
import { stopVoice, webAudioAvailable, webAudioStatus } from '../../lib/audio/webaudio'
import { standardAudioAudible } from '../../lib/audio/standard-audible'
import { createMicRecorder, type MicRecorder } from '../../lib/audio/mic-recorder'
import { isAudioPlaying, playButtonClick, playSound, stopCues } from '../../lib/audio/play'
import {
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
import type { PlayItemCheck, PlayItemInfo, PlayerState } from './play-item-info'
import { COPY } from '../../copy/zh-CN'

/** ⭐ 统一主题：所有句子页都用全局 page / page-on，不再跟每句 theme 变 */
const PAGE_BG = 'var(--colors-page-1)'
const PAGE_FG = 'var(--colors-page-on, #111111)'

/** ⭐ 每个 player 实例自己的录音管线（不进 data：录音通道不需要重渲染） */
const micByInstance = new WeakMap<object, MicRecorder>()

/** 一屏的展示视图 —— 文案在 TS 里拼好，WXML 只负责画 */
interface Slide {
  /** swiper 的稳定 key */
  key: string
  articleId: string
  /** ⭐ 这一屏的数据还没齐（画 loading，等外部 state='browsing'） */
  loading: boolean
  text: string
  /** 逐词拆开（点词查释义用） */
  words: string[]
  /** ⭐ 词间连读（与 words 对齐，长度 = words-1；空串 = 不连） */
  links: string[]
  /** ⭐ study v2 读法（录音态）：与 words 一一对应的重读 / 弱读 / 意群停顿 / 词间音变 */
  wordStress: number[]
  wordPauseAfter: string[]
  wordAfter: string[]
  /** 默认标准音逐词起止（浏览态点词播原声用；-1 = 没有） */
  wordStartMs: number[]
  wordEndMs: number[]
  /** 词与标点分开的渲染数据（下标与 `words` 一一对应） */
  parts: { lead: string; word: string; trail: string; syllables: SyllablePart[] }[]
  /** 词块自身左右内边距（0.15em）换算成 rpx —— 译文/播放行要跟着它缩进才对得齐 */
  insetRpx: number
  /** 句子顶部留白（rpx）—— 跟着字号走 */
  bodyTopRpx: number
  /** 我收藏过这一句吗 */
  fav: boolean
  translation: string
  /** 作者署名（空串 = 没有）—— 译文尾部独立的 inline-block，一行放不下会折到下一行 */
  author: string
  /** idle 态译文容器的 max-height（rpx）—— 按实际折行算，不能写死 400rpx 把署名裁掉 */
  translationMaxRpx: number
  bg: string
  fg: string
  /** ⭐ 封面背景（已解析地址；空串 = 没有） */
  coverUrl: string
  coverCredit: string
  coverColor: string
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
  /** 「N人跟读」/ 点名关注者的文案（空 = 还没拉到人数） */
  peopleText: string
  score: number
  scoreText: string
  rank: number
  rankText: string
}

/** 一次换页的窗口上限（内存护栏）：超过就从队首丢掉最老的 */
const MAX_CARDS = 60
/**
 * ⭐⭐ **loading → 句子的主题过渡**时长（与 .sl 的 background-color / color transition 对齐）。
 *    滑屏锁要等这段过渡跑完，**再多等 200ms** 才放开（用户 2026-12-08）：
 *    · 过渡中途放开 ⇒ 用户正好滑走，看到半截配色；
 *    · 而且这个锁的真正目的不只是视觉：**它是节流** ——
 *      防止用户无限制地快速滑动，导致每一句都重复"加载 → 状态重置 → 再请求"，
 *      既浪费请求也把播放器状态搅乱。所以宁可多锁一会儿。
 */
const THEME_TRANSITION_MS = 280
/** 主题过渡跑完后再多锁这么久才允许下一次上下滑（节流窗口，见上面说明） */
/** 滑屏时顶栏/底部按钮开始淡出的位移阈值（px） */
const CHROME_FADE_PX = 40

/** 一笔本机录音（录完到提交之间由组件持有；路径随后报给外部） */
interface Recorded {
  audioPath: string
  durationMs: number
  voicedMs: number
  peakRms: number
}

/** 空白屏基座（占位屏用） */
function blankSlide(): Slide {
  return {
    key: '',
    articleId: '',
    loading: false,
    text: '',
    words: [],
    links: [],
    wordStress: [],
    wordPauseAfter: [],
    wordAfter: [],
    wordStartMs: [],
    wordEndMs: [],
    parts: [],
    insetRpx: 0,
    bodyTopRpx: 0,
    fav: false,
    translation: '',
    author: '',
    translationMaxRpx: 0,
    bg: '#ffffff',
    fg: '#111111',
    coverUrl: '',
    coverCredit: '',
    coverColor: '',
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
  }
}

/** 首帧的占位 loading 屏（点进来不能白屏） */
/**
 * ⭐ **抬手判定"明确要切屏"的位移阈值**（用户 2026-12-07）。
 * ⚠️ 它和 `CHROME_FADE_PX`（40，跟手淡出顶栏）**不是一回事**：
 *    40 只表示"手指动了"，这里的值才表示"这一下会切到下一屏"。
 *    真机上 swiper 在位移超过约 1/6 屏高时就会切，取 120px 保守一些；
 *    快速小位移会被 swiper 切走 ⇒ `onSwiperChange` 里有兜底提交。
 */

const INITIAL_SLIDES: Slide[] = [{ ...blankSlide(), key: '__placeholder__', loading: true }]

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
    /** ⭐ 抬手时最后一次跟手位移（touchend 判"会不会切屏"用） */
    /** ⭐ 这一次切屏是否已经"原子提交"过（幂等标记） */
    committed: false,
    /** ⭐ 本次要说：这一屏是不是换了一句（见 applyBrowsing / applyInfoToCurrent） */
    articleChanged: false,
    /** ⭐ 这一屏开始"等音频"的时刻（0 = 没在等；3s 超时兜底，见采样器） */
    waitAudioSince: 0,
    /** ⭐ 已经"出过声"的那一句（出过声之后，暂停/停止都不再算 loading） */
    startedFor: '',
    /** ⭐ 唯一的"跟随"采样器（见 boot 里的说明） */
    followTimer: null as ReturnType<typeof setInterval> | null,
    /** ⭐ 错误态延迟确认的定时器（见订阅里的说明） */
    errorTimer: null as ReturnType<typeof setTimeout> | null,
    /** ⭐ slide 的唯一 key 自增序号（见 nextSlideKey） */
    slideSeq: 0,
    /** ⭐ 外部提前调 `play()` 时先记下位置，等这一屏切开再真播（见 play 的说明） */
    pendingPlayFrom: null as number | null,
    /** ⭐ 手指是否还在屏上：`transition` 只在 true 时对外报 touchmove（见 onFeedTransition） */
    gestureActive: false,
    /** 生命周期是否已经跑过（观察者可能早于 attached） */
    booted: false,
    destroyed: false,
    /** 上一次点击的时间戳 —— 双击收藏用（< 350ms 认作双击） */
    lastTapAt: 0,
    /** 本次点「开始录音」的时间戳：只给 mic-perf 分段计时用 */
    micClickAt: 0,
    /** 刚刚录完进入 recorded：这一次要自动放用户录音（只消费一次） */
    autoPlayVoice: false,
    /** 录完自动播放用户录音的延迟计时器（离开 recorded / 点检测要取消） */
    autoPlayVoiceTimer: null as ReturnType<typeof setTimeout> | null,
    /** 出分音效：延迟计时器 + 已排队的 submission+src（同一把只播一次） */
    scoreSoundTimer: null as ReturnType<typeof setTimeout> | null,
    scoreSoundFor: '',
    /** ⭐ confirm 入场：footer 到点解禁的计时器（离开 confirm / 重进时清掉） */
    checkFooterTimer: null as ReturnType<typeof setTimeout> | null,
    /** ⭐ confirm 入场：同一次确认的 key（livePatch 再进来时不再重置 / 重播） */
    confirmRevealKey: '',
    /** 候选单击（等一等看是不是双击第一下）的定时器；双击时清掉 */
    tapTimer: null as ReturnType<typeof setTimeout> | null,
    /** 长按触发时刻：此后 ~600ms 内的 tap 都是长按的尾巴，直接忽略 */
    suppressTapAt: 0,
    /** 外部刚喂进来的"这一句"（state='loading' 时先收着，等 browsing 再切开） */
    pendingItem: null as PlayItemInfo | null,
    /** 当前这一屏对应的完整信息（播放 / 点词 / confirm 都读它） */
    item: null as PlayItemInfo | null,
    /** 播放器状态订阅的取消函数 */
    unsubPlayer: null as null | (() => void),
    /** 缓冲回调的解除函数 */
    unsubBuffer: null as null | (() => void),
    /** 本次手势里顶栏/底部按钮是否已经淡出过（防止重复触发动画） */
    chromeFaded: false,
    /** 落屏后恢复透明度的兜底定时器 */
    chromeTimer: null as ReturnType<typeof setTimeout> | null,
    /** 滑屏锁的延迟解锁定时器（主题过渡跑完再放开，见 THEME_TRANSITION_MS） */
    /** 手指还按着时 swiper 提前报的落点；抬手后才提交 */
    pendingChange: null as number | null,
    /** 抬手时的跟手位移（负=上滑，正=下滑） */
    lastDy: 0,
    /** browsing 渲染后延迟 200ms 解锁滑屏 */
    swipeUnlockTimer: null as ReturnType<typeof setTimeout> | null,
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
    /** 上一帧的播放位置（判断"状态说 paused、但位置还在走"） */
    lastPosMs: -1,
    /** ⭐ 用户主动暂停（不是播完 / 切句 / 系统打断）——暂停时保留逐词进度 */
    userPaused: false,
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
    /** 六态：loading / browsing / recording / recorded / checking / confirm */
    state: { type: String, value: 'loading' },
    /** 未读通知数（首页浏览态底部入口）：0 = 灰色 note 提示；>0 = 强调色闪烁 */
    unreadCount: { type: Number, value: 0 },
  },

  data: {
    /** 录音状态行：与微信胶囊按钮垂直居中对齐 */
    copy: COPY.components.player,
    rcHeadTop: 0,
    rcHeadH: 44,
    /** 顶部安全区（组件自己量；`navPadTop()` 不读业务数据） */
    navTop: 0,
    /** 整条滑屏队列 */
    slides: INITIAL_SLIDES.slice(),
    /** 当前停在第几屏 */
    cur: 0,
    /** swiper 的受控下标（只在需要跳屏 / 窗口裁剪时改） */
    swiperJump: 0,
    /** 内部相位（由 props.state 映射）：idle / recording / recorded / checking / confirm */
    phase: 'idle' as 'idle' | 'recording' | 'recorded' | 'checking' | 'confirm',
    /**
     * ⚠️ **整屏呼吸光用**：标准音或我自己的录音在播都算。
     * ONLY 用于 `.pulse` 那个很淡的呼吸层；**逐词高亮不要用它**（用 `playing`）。
     */
    /** ⭐ 派生：此刻是否"正在播这一句"（由 100ms 采样得出，WXML 用它判读到的词） */
    playing: false,

    /**
     * ⭐ **这一句数据加载失败的原因**（空 = 正常）。
     *    非空 ⇒ loading 屏中间画「加载失败 + 重试」，并**放开滑屏**（用户可以滑走）。
     */
    /**
     * ⭐ **loading 期间锁滑屏**（用户 2026-12-08 定）：
     *    true 时 `disable-touch` 打开、上下滑无效。**加载失败 / 超时**会把它解开
     *    （那一屏换成「加载失败 + 重试」，可正常滑走）。
     */
    swiperLocked: false,
    sentenceError: '',
    /** ⭐ 滑屏锁：loading 期间锁住，失败后放开（见 sentenceError） */
    /**
     * ⭐ **麦克风授权检查中**（用户 2026-12-07）：
     *    true ⇒ 所有"开始录音"的入口都 disabled（录音 CTA / 快捷录音 / 重录 / 重读挑战），
     *    避免用户在授权框还开着时连点、或反复触发检查。
     */
    micChecking: false,
    /** 原声是否暂停（保留位置） */
    paused: false,
    /** 原声逐词高亮：当前读到第几个词（-1 = 没有） */
    activeWord: -1,
    /** 刚到达的词先挂一帧 1.05 的起手态，下一帧切到 1.0 走 transition */
    popWord: -1,
    /** 原声渐变光的亮度（0–1）与三团颜色 */
    npLevel: 0.55,
    /** ⭐ 有封面时，背景图随响度放大（1.00–1.20）；遮罩不缩放 */
    coverScale: 1,
    /** 中间遮盖透明度：安静 0.80，响度最高 0.70 */
    coverCenterOpacity: 0.85,
    /** ⭐ 图片模糊度：1.00 时 0px，放大到 1.20 时 10px */
    coverBlur: 0,
    /** ⭐ 当前句有封面 ⇒ 隐藏底部三原色光，改用背景图呼吸 */
    coverBackdrop: false,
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
    /** 底部条的就绪态：数据齐了才画（否则透明度 0 + 骨架） */
    dockReady: false,
    dockLoading: true,
    dockJoined: false,
    /** ⭐ 账号是否已加入句拼：已加入显示未读通知入口，未加入显示操作提示 */
    dockAccountJoined: true,
    /** ⭐ 分数滚动：每一位的目标数字（h/t = -1 ⇒ 不显示该位） */
    dockScore: { h: -1, t: -1, o: 0, d: 0, showDot: true },
    dockScoreText: '',
    /** 0–9 的竖条内容 */
    rollDigits: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    /** 浏览态胶囊右侧名次文案：`No.N`（不显示总人数） */
    dockRankText: '',
    dockPendingText: '',
    dockFg: PAGE_FG,
    dockBg: PAGE_BG,
    /** 当前这一屏的底色 / 前景色（loading 屏与透明层用） */
    activeBg: PAGE_BG,
    activeFg: PAGE_FG,
    /** 录音中：当前说话强度（0–1，驱动底部多重渐变光） */
    recLevel: 0,
    /** 录音计时（mm:ss） */
    recTimeText: '00:00',
    /** 录音面板开关（chrome=false：只录音，四态 UI 在组件自己画） */
    /** 顶部「用户声音」按钮的来源（本机录音 / 已提交那一段）与时长 */
    voiceSrc: '',
    voiceSubmissionId: '',
    voiceDurMs: 0,
    /** 当前这一句的正文 / 标准音时长 / 词数（录音面板用） */
    activeStdMs: 0,
    activeWords: 0,
    /** confirm 态：正文逐词上色的类（下标与 parts 一一对应） */
    checkArticleId: '',
    checkWordVariants: [] as string[],
    /** WXML 里非 confirm 态用的空数组（避免三元里写 [] 字面量） */
    emptyVariants: [] as string[],
    /** 浏览/检测/confirm 不画连读弧，只有录音态传真实 links */
    emptyLinks: [] as string[],
    /** 非录音态传空数组：读法标注只在录音态显示 */
    emptyWordStress: [] as number[],
    emptyWordPauseAfter: [] as string[],
    emptyWordAfter: [] as string[],
    /** confirm 态：分数卡（分 + 分项环） */
    checkScoreText: '',
    /** 总分四档色（text-score-bad/low/normal/high） */
    checkScoreCls: '',
    checkDims: [] as { key: string; label: string; value: string; pct: number }[],
    checkDurMs: 0,
    /** confirm 态：这一把录音的可播地址 */
    checkAudioSrc: '',
    /** ⭐ confirm 态：这一把 submission 的 id（user-voice 用它向服务端要可播地址） */
    checkSubmissionId: '',
    /** ⭐ confirm 态：底部对比行（前高 / 本次 / 勾在哪边 / 首次只有一边） */
    checkPrevText: '',
    checkPrevCls: '',
    checkIsUpdate: false,
    checkFirstEver: false,
    /** confirm 态：大按钮文案 */
    checkBtnText: '',
    /** confirm 态：👍 点评行（空 = 整行不渲染） */
    checkTipText: '',
    /** 这一把是这句的第几次挑战（0 = 老数据没有） */
    checkAttemptNo: 0,
    /** ⭐ confirm 顶部的得分点评（替代「👍 第N次挑战」）；空 = 缺维分，WXML 回退旧文案 */
    checkPraiseEmoji: '',
    checkPraiseText: '',
    /**
     * ⭐ confirm 入场时间轴（从进入 confirm 起算的 ms）：词动画结束 → 分数 → footer。
     * WXML 直接把它们当 animation-delay / revealDelay 用（见 lib/confirm-reveal）。
     */
    checkScoreDelayMs: 0,
    checkFooterDelayMs: 0,
    /** footer 到点后才允许点确认；之前只有占位（pointer-events-none） */
    checkFooterReady: false,
    /** confirm 态：展开的提交信息 */
    checkInfoRows: [] as { label: string; value: string }[],
    /** confirm 态：确认请求在飞（按钮转圈 / 防连点） */
    checkBusy: false,
    /** 收尾屏：本库共几句 / 本次队列给了几句 */
    /**
     * ⚠️ 不参与渲染的内部状态 —— 放 `data.scratch` 而不是自定义实例字段：
     *    小程序的 TS 会因自定义实例字段把 methods 全推成可选。
     */
    scratch: newScratch(),
  },

  /**
   * ⭐⭐ **纯数据字段**（用户 2026-12-07：继续降重渲染）。
   *
   * 这些字段只在 JS 里读写、**WXML 从不引用**（`paused` / `chromeAnim` /
   * `dockLoading` / `dockScoreText` / `voiceSubmissionId`）。
   * 声明成纯数据字段后，它们参与 `setData` 但**不进入渲染 diff** ——
   * 每次状态更新少算一部分，也让"只改内部标记"的调用不再牵动视图层。
   * ⚠️ 以后新增"只给 JS 用"的字段，名字加进这个正则即可；反过来，
   *    一旦 WXML 要读它，就必须从正则里去掉。
   */
  options: {
    pureDataPattern: /^(paused|chromeAnim|dockLoading|dockScoreText|voiceSubmissionId)$/,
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
        /**
         * ⚠️⚠️ **一切都以播放器状态为准，不读引擎的 currentTime / paused**
         *    （用户 2026-12-06 截图：声音在放，但 `currentTime` 恒 0、`paused` 恒 true）。
         *    播放器自己的位置有**墙钟兜底**（lib/player 的 currentMs），它就是为这种机型写的。
         */
        /**
         * ⚠️ **订阅只处理"离散事件"**（错误 / 停止 / 缓冲），
         *    `activeWord`、`npLevel`、`playing` 全部由 boot 里那个 100ms 采样器算 —— 唯一写入者。
         */
        const patch: Record<string, unknown> = {}

        if (st.status === 'playing' || st.status === 'paused') {
          patch.npBuffering = false
        }
        if (st.status === 'playing') {
          void st
        }
        this.setData(patch)
        /** 音频失败 = 界面上要有的状态（不是只写 console） */
        /**
         * ⚠️⚠️ **错误态要"延迟确认"**（用户 2026-12-07：首句一定闪一下
         *    「原声加载失败 · 重试」，播放期间也闪一下全黑）。
         *
         * 音频层在换源瞬间会偶发一次 `onError`，紧接着就自动重试成功；
         * 但这一次瞬时 `error` 已经让界面进入错误分支 —— 错误条闪一下、
         * 词块/主题也跟着抖一下。
         * ⇒ 出现 `error` 后等 **400ms** 再确认：期间若恢复成 playing/paused，
         *   就当没发生过（不显示错误条、不动渲染）。
         */
        if (st.status === 'error') {
          if (s.errorTimer === null) {
            s.errorTimer = setTimeout(() => {
              s.errorTimer = null
              const now = playerState()
              if (now.status !== 'error') return
              this.setData({ audioError: now.error || COPY.messages.common.originalAudioFailed })
            }, 400)
          }
        } else {
          if (s.errorTimer !== null) {
            clearTimeout(s.errorTimer)
            s.errorTimer = null
          }
          if (this.data.audioError) this.setData({ audioError: '' })
        }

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
            message: st.error || COPY.messages.common.originalAudioFailed,
          })
        }
      })

      /**
       * ⭐⭐⭐ **唯一的"跟随"采样器**（用户 2026-12-06 定的最简实现）。
       *
       * 渲染只依赖 `(item, positionMs, status)`，不存在任何"上次残留"：
       *   · `activeWord = wordIndexAt(item, playerState().positionMs)`；
       *   · `npLevel   = sqrt(level)`（0 就是 0）；
       *   · 不在播（或不是这一句）⇒ 冻结；idle ⇒ 清成 -1。
       * ⚠️ 换屏/回刷/回弹/暂停/恢复都只是"状态变了下一次采样重算"，**没有任何分支**。
       * ⚠️ 只有这一个地方写 `activeWord`（多写入者 = 抖动）。
       */
      s.followTimer = setInterval(() => {
        if (s.destroyed) return
        const st = playerState()
        const cur = s.item
        const pos = Number(st.positionMs) || 0
        const advanced = s.lastPosMs >= 0 && pos > s.lastPosMs + 1
        s.lastPosMs = pos
        /**
         * ⚠️ 真机上会出现"声音在放、状态却是 paused"（见上面的订阅注释）。
         *   用引擎/WebAudio 的播放状态 + 位置是否推进来兜底；
         *   只信 st.status 会在这种机型上把 activeWord 每 50ms 清成 -1，
         *   表现就是逐词高亮/动画完全失效。
         * ⚠️ WebAudio 路径下只能看 WebAudio 状态：`isAudioPlaying()` 读的是共用
         *   InnerAudioContext，单词发音也会让它为真 ⇒ 会把暂停的原声误判成在播，
         *   底部响度光 / 背景缩放就跟着单词音动了（B383）。
         */
        const engineAudible = standardAudioAudible({
          webAudioAvailable,
          webAudioStatus,
          legacyPlaying: isAudioPlaying,
        })
        const audible = st.status === 'playing' || engineAudible || (st.status === 'paused' && advanced)
        const playing = audible && !!cur && cur.articleId === st.articleId
        const patch: Record<string, unknown> = {}
        if (this.data.playing !== playing) patch.playing = playing
        /**
         * ⭐⭐⭐ **`slideLoading` 也由这里单一派生**（用户 2026-12-07：总是局部修补，
         *    不关注整体 —— 这就是那条整体缺陷）。
         *
         * 判据只有一条：**这一句还没出声、且有音频、也没等太久 ⇒ 就是 loading。**
         *   · 出声了 ⇒ 揭开；
         *   · 没有音频（收尾屏 / 没标准音）⇒ 立刻揭开（本来也没有声音可等）；
         *   · 等了 3s 还没声 ⇒ 兜底揭开（否则永远转圈）。
         * ⚠️ 其它任何地方**都不许再写 `slideLoading`**（那正是四个写入点互相覆盖的根源）。
         */
        const hasAudio = !!cur?.audio?.src
        const waited = s.waitAudioSince > 0 ? Date.now() - s.waitAudioSince : 0
        /**
         * ⭐ loading 只「进一次、出一次」。
         *
         * 进入只发生在数据到达处（applyLoading / applyInfoToCurrent）；
         * 采样器只负责退出：这一句真的在响 / 这块屏已经出过声 / 出错 → 关掉 loading。
         * ⚠️ 不要按「没在播就 loading」判：暂停/停止也会命中，底部会在按钮与骨架间反复闪。
         * ⚠️ loading 同时是底部显隐的判据，反复写入会造成同一屏「揭开→盖住→揭开」。
         */
        if (playing && cur) s.startedFor = cur.articleId
        const alreadyPlayed = !!cur && s.startedFor === cur.articleId
        const shouldExitLoading = !!cur && (playing || alreadyPlayed || st.status === 'error')
        if (shouldExitLoading) {
          if (this.data.slideLoading) patch.slideLoading = false
          const idx = this.data.cur
          const curSlide = this.data.slides[idx]
          if (curSlide && curSlide.loading) patch['slides[' + idx + '].loading'] = false
        }
        if (playing && cur) {
          const word = this.wordIndexAt(cur, st.positionMs)
          if (this.data.activeWord !== word) {
            patch.activeWord = word
            patch.popWord = word
          }
          const level = Math.max(0, Math.min(1, Number(st.level) || 0))
          /**
           * ⭐ **亮度量化到 0.05**（用户 2026-12-07：降低 setData 频率）。
           *    光的变化很细腻但**不需要每 1% 都写一次**：量化后同样的观感，
           *    整屏 setData 次数大约降到原来的 1/5；中间值由 CSS 的 90ms 过渡补平。
           */
          const np = level > 0 ? Math.round(Math.sqrt(level) * 20) / 20 : 0
          if (this.data.npLevel !== np) {
            patch.npLevel = np
            /** ⭐ 响度 → 背景图 scale；过渡交给 CSS，值只量化到 0.001 避免无意义重排 */
            const scale = np > 0 ? Math.round((1 + np * 0.2) * 1000) / 1000 : 1
            /** 0（scale=1）→ 10px blur；中间遮罩固定 80%，不再随响度变 */
            const t = Math.max(0, Math.min(1, (scale - 1) / 0.2))
            const blur = Math.round(t * 10 * 10) / 10
            const center = Math.round((0.85 - t * 0.2) * 100) / 100
            if (this.data.coverScale !== scale) patch.coverScale = scale
            if (this.data.coverBlur !== blur) patch.coverBlur = blur
            if (this.data.coverCenterOpacity !== center) patch.coverCenterOpacity = center
          }
          const breath = !(cur.timing && cur.timing.levels.length > 0)
          if (this.data.npBreath !== breath) patch.npBreath = breath
        } else {
          if (this.data.npLevel !== 0) {
            patch.npLevel = 0
            if (this.data.coverScale !== 1) patch.coverScale = 1
            if (this.data.coverBlur !== 0) patch.coverBlur = 0
            if (this.data.coverCenterOpacity !== 0.85) patch.coverCenterOpacity = 0.855
          }
          /**
           * ⭐ **暂停 ≠ 停止**：
           *   · status='paused'（用户按暂停）⇒ **保留 activeWord**，
           *     读过的词亮、没读到的词继续 50% —— 暂停只是冻结，不是"全读完"；
           *   · status='idle'/'error'（停止 / 播完 / 失败）⇒ 清成 -1，全部 100%。
           *
           * ⚠️ 不能在一律 !playing 时清：真机上"状态 paused、但音频在响"会被
           *    判定成暂停，清掉 activeWord 后所有词都亮，和实际进度不符。
           */
          /**
           * ⚠️ 用户暂停时，部分真机会把状态直接落成 idle（不是 paused）。
           *    只看 status 会把"暂停"误判成"播完"，导致全部单词变亮。
           *    `userPaused` 由暂停入口显式写入，比状态可靠。
           */
          const endedOrStopped =
            st.status === 'error' ||
            !cur ||
            (st.status === 'idle' && !s.userPaused)
          if (endedOrStopped && this.data.activeWord !== -1) {
            patch.activeWord = -1
            patch.popWord = -1
          }
        }
        if (Object.keys(patch).length > 0) {
          this.setData(patch)
          if (typeof patch.popWord === 'number') {
            const pop = patch.popWord
            /**
             * ⚠️ 不能用 wx.nextTick：真机上它可能早于首帧绘制，
             *    pop 和 read 会被合并成一次渲染 ⇒ 没有 1.05 起点，过渡消失。
             *    等 180ms 确保 1.05 真的画出来，再回落。
             */
            setTimeout(() => {
              if (!s.destroyed && this.data.popWord === pop) this.setData({ popWord: -1 })
            }, 180)
          }
        }
      }, 50)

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
      if (s.swipeUnlockTimer !== null) {
        clearTimeout(s.swipeUnlockTimer)
        s.swipeUnlockTimer = null
      }
      s.destroyed = true
      if (s.followTimer !== null) {
        clearInterval(s.followTimer)
        s.followTimer = null
      }
      s.unsubPlayer?.()
      s.unsubPlayer = null
      s.unsubBuffer?.()
      s.unsubBuffer = null
      this.stopRecTimer()
      this.stopScoreSound()
      this.stopConfirmFooterReveal()
      stopAudio()
      this.disposeMic()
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
     *   ③ 覆盖态（recording / recorded / checking / confirm）：改相位与那一态的渲染数据。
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
        state === 'confirm'
          ? 'confirm'
          : state === 'recording' || state === 'recorded' || state === 'checking'
            ? state
            : 'idle'
      if (this.data.phase !== phase) {
        /** 离开 confirm 时停掉尚未播 / 正在播的出分音效，并取消 footer 的解禁计时器 */
        if (phase !== 'confirm' && this.data.phase === 'confirm') {
          this.stopScoreSound()
          this.stopConfirmFooterReveal()
          this.data.scratch.confirmRevealKey = ''
        }
        /** 离开 recorded 时取消尚未触发的「自动播放刚录的录音」 */
        if (phase !== 'recorded' && this.data.scratch.autoPlayVoiceTimer !== null) {
          clearTimeout(this.data.scratch.autoPlayVoiceTimer)
          this.data.scratch.autoPlayVoiceTimer = null
        }
        /** 授权通过、真的进入 recording 才解除 onRecord 的同步锁 */
        const phasePatch: Record<string, unknown> = { phase }
        if (phase === 'recording' && this.data.micChecking) phasePatch.micChecking = false
        if (phase !== 'confirm' && this.data.phase === 'confirm') {
          /** 别让上一轮的「可点 / 延迟」留在 data 里污染下一次 confirm */
          phasePatch.checkFooterReady = false
          phasePatch.checkScoreDelayMs = 0
          phasePatch.checkFooterDelayMs = 0
        }
        this.setData(phasePatch)
        if (phase === 'idle') this.clearCheckView()
        /**
         * ⚠️⚠️ **从浏览态进入覆盖态（录音 / 已录 / 检测中 / confirm）时，直接 `stop()` 而不是 `pause()`**
         *    （用户 2026-12-07）。
         *
         * `pause()` 会把"读到第几个词"冻在中间：覆盖态下的句子就成了
         * **一半高亮、一半半透明**（因为减淡是按 `activeWord` 逐词算的）。
         * 覆盖态展示的是"整句 + 译文 + 操作"，需要的是**统一的完成态**：
         * 所有词一样亮 ⇒ 只能 `stop()`（位置清零、`activeWord` 清掉）。
         * ⚠️ 反过来（覆盖态 → 浏览态）由控制器负责重新起播，不在组件里猜。
         */
        if (phase !== 'idle') {
          this.data.scratch.userPaused = false
          /** 停原声放在权限通过、真的进入录音态之后（点一下只查权限，不提前停播） */
          if (phase === 'recording') this.stopAllSound()
          else stopPlayer()
          /**
           * ⚠️⚠️ **停音频还不够，必须同时把 `activeWord` 清成 -1**（用户 2026-12-07）。
           *
           * 采样器在 idle 时**故意不清** `activeWord`（那是为了滑屏时不闪黑），
           * 所以只 `stopPlayer()` 的话，逐词减淡仍按旧下标画
           * ⇒ 覆盖态里还是"一半亮、一半半透明"。
           * `-1` 的含义是"一个词都没读" ⇒ 模板里 `activeWord >= 0` 不成立
           * ⇒ **所有词一样亮**，正是覆盖态要的完成态。
           */
          if (this.data.activeWord !== -1) this.setData({ activeWord: -1, popWord: -1 })
        }
      }
    },

    /**
     * 释放滑屏锁。
     * delay=200：内容 browsing 后等渲染；
     * delay=0：加载失败，立即让用户重试/滑走。
     */
    releaseSwipe(delay = 200): void {
      const s = this.data.scratch
      if (s.swipeUnlockTimer !== null) {
        clearTimeout(s.swipeUnlockTimer)
        s.swipeUnlockTimer = null
      }
      if (!this.data.swiperLocked) return
      if (delay <= 0) {
        this.setData({ swiperLocked: false })
        return
      }
      s.swipeUnlockTimer = setTimeout(() => {
        s.swipeUnlockTimer = null
        if (!s.destroyed && this.data.swiperLocked) this.setData({ swiperLocked: false })
      }, delay)
    },

    /** 等数据的那一屏：画 loading、底部透明度 0、并把"这一句"收进 pendingItem */
    applyLoading(info: PlayItemInfo | null): void {
      const s = this.data.scratch
      if (s.swipeUnlockTimer !== null) {
        clearTimeout(s.swipeUnlockTimer)
        s.swipeUnlockTimer = null
      }
      /**
       * ⭐⭐ **loading 期间锁住上下滑**（用户 2026-12-08 明确：loading 不要支持上下刷屏）。
       *    两屏同时加载会互相覆盖，而且用户滑动时根本不确定自己在等哪一句。
       *    ⚠️ 但**锁必须有出路**：加载失败 / 超时 ⇒ 外部把 `loadError` 写进来，
       *       这一屏就变成「重试按钮」的普通内容，并**同时放开滑屏**（见下面 loadError 分支）。
       */
      const loadError = String(info?.loadError || '')
      if (this.data.sentenceError !== loadError) this.setData({ sentenceError: loadError })
      if (this.data.swiperLocked !== !loadError) this.setData({ swiperLocked: !loadError })
      /**
       * ⚠️ **进入 loading 不在这里写 `activeWord`**：
       *    换屏时旧屏还在屏幕上（滑出动画），此刻改成 -1 会让旧屏的减淡整段消失。
       *    阅读进度的重置只在"新的一句内容真正落到这一屏"时做 ——
       *    与内容**同一次 setData**（见 `applyInfoToCurrent`）。
       */
      if (this.data.playing) this.setData({ playing: false })
      s.pendingItem = info
      const articleId = info?.articleId ?? ''
      s.awaiting = articleId
      const patch: Record<string, unknown> = {
        dockReady: false,
        dockLoading: true,
      }
      /**
       * ⚠️ **第一屏没有"上一句的主题"**：用外部给的这一句主题铺底（点进来不是白屏）。
       *    其余情况沿用上一句主题（loading → 主题 的过渡才有起点）。
       */
      if (this.data.slides.length <= 1 && this.data.cur === 0 && info) {
        patch.activeBg = PAGE_BG
        patch.activeFg = PAGE_FG
        const slide = this.data.slides[0]
        if (slide && slide.articleId === '') {
          patch.slides = [{ ...slide, bg: info.theme.bg, fg: info.theme.fg, loading: true }]
        }
      } else {
        /**
         * ⚠️⚠️ **不要在这里把当前屏改成 loading**。
         *    换句时旧句子还占着这一屏，立刻置 loading 会让正文瞬间消失，
         *    表现为"整屏白闪一下"；新数据到了由 applyInfoToCurrent 一次性替换。
         *    占位屏本来就是 loading，不需要再补。
         */
      }
      this.setData(patch)
      this.triggerEvent('loading', { articleId })
    },

    /** 数据齐了：揭开当前这一屏（loading → 主题过渡），并重算底部三态 */
    applyBrowsing(info: PlayItemInfo | null): void {
      const s = this.data.scratch
      if (!info) return
      /** ⭐ 内容到了 ⇒ 清掉错误态并解锁（这两项只在 loading 期间有意义） */
      /**
       * 内容 browsing ⇒ 等这一屏真正渲染出来后再释放滑屏 200ms。
       * ⚠️ 新的 loading 会先清掉这个 timer（见 applyLoading），
       *    避免旧 timer 把新一句的锁提前解开。
       */
      if (this.data.sentenceError) this.setData({ sentenceError: '' })
      this.releaseSwipe(500)
      /**
       * ⭐ 回刷与换屏走同一条路：只要有 item 就当作「这一屏要展示它」（reveal=true），
       *    是否重播由播放器状态决定（同一句正在播就不重播，见 applyInfoToCurrent）。
       */
      const playingSame = playerState().articleId === info.articleId &&
        (playerState().status === 'playing' || playerState().status === 'paused')
      /**
       * ⚠️ 阅读进度（activeWord）的重置**不能在这里单独做**：它必须和「换 slide 内容」
       *    在同一次 setData（applyInfoToCurrent 的 changed 分支），否则会出现一帧
       *    旧屏有词块而 activeWord 已清成 -1 ⇒ 文字全黑。
       */
      s.pendingItem = null
      s.awaiting = ''
      /**
       * ⚠️ 必须在覆盖 `s.item` 之前判断「是不是换了一句」：覆盖后再比较永远为 false，
       *    换句时从不重置阅读进度，新句子会沿用上一句的下标（前一句的已读位置残留）。
       */
      s.articleChanged = !s.item || s.item.articleId !== info.articleId
      /**
       * ⭐ 只有"换了一句"才揭开并自动起播。
       *    同一句的统计/头像/收藏回包，哪怕此刻音频暂停，也只能就地更新，
       *    不能重新 reveal（那会重复起播，真机上就是破音/叠音）。
       */
      const livePatch = (info as unknown as { livePatch?: boolean }).livePatch === true
      s.item = info
      this.applyInfoToCurrent(info, s.articleChanged && !livePatch)
    },

    /** 覆盖态：录音四态 / confirm 的渲染数据 */
    applyOverlay(state: PlayerState, info: PlayItemInfo | null): void {
      /** ⚠️ 离开 recording（recorded / checking / confirm / browsing）就丢掉采集会话 */
      if (state !== 'recording') this.disposeMic()
      if (info) this.data.scratch.item = info
      const item = info ?? this.data.scratch.item
      if (state === 'recorded' || state === 'checking') {
        this.stopRecTimer()
        const rec = this.data.scratch.recording
        const src = rec?.audioPath || item?.recording?.src || ''
        const dur = rec?.durationMs || item?.recording?.durationMs || 0
        const autoPlay = state === 'recorded' && this.data.scratch.autoPlayVoice
        this.data.scratch.autoPlayVoice = false
        const voicePatch: Record<string, unknown> = { voiceSrc: src, voiceDurMs: dur }
        if (rec) voicePatch.recTimeText = mmss(dur)
        this.setData(voicePatch)
        if (autoPlay) {
          /**
           * 录完先由 mic-recorder 响 220ms 提示音；等它收尾再自动放一遍录音。
           * 计时器存下来：用户点「提交检测 / 删除 / 重录」时立刻取消，不能把录音又放起来。
           */
          if (this.data.scratch.autoPlayVoiceTimer !== null) {
            clearTimeout(this.data.scratch.autoPlayVoiceTimer)
          }
          this.data.scratch.autoPlayVoiceTimer = setTimeout(() => {
            this.data.scratch.autoPlayVoiceTimer = null
            if (this.data.scratch.destroyed || this.data.phase !== 'recorded') return
            const voice = this.selectComponent('#voice') as { autoPlay?: () => void } | null
            voice?.autoPlay?.()
          }, 240)
        }
      } else if (state === 'recording') {
        /**
         * ⭐ 权限已通过、状态真的切到 recording 时才开麦。
         *    不要在点按钮那一刻就开：权限被拒的用户会「先听到自己、再被打回浏览态」。
         */
        this.setData({
          voiceSrc: '',
          voiceDurMs: 0,
          recTimeText: '00:00',
          recLevel: 0,
        })
        if (!this.micOf()) this.startMic()
        this.startRecTimer()
        const clickAt = this.data.scratch.micClickAt
        if (clickAt) console.info('[mic-perf] click→recordingUI ' + (Date.now() - clickAt) + 'ms')
      } else if (state === 'confirm') {
        this.stopRecTimer()
        const check = item?.check ?? null
        if (check) {
          const timeline = confirmRevealTimeline(check.wordClasses.length)
          /**
           * ⚠️ confirm 期间父级还会因收藏 / 人数 / 头像晚到而就地刷新 playItemInfo 并再进来一次
           *    （livePatch）。同一次确认的战绩只播一次入场：同一个 key 不再重置 footer 占位 / 计时器。
           */
          const revealKey =
            (item?.articleId ?? '') + ':' + (check.submissionId ?? '') + ':' + check.scoreText
          const firstReveal = this.data.scratch.confirmRevealKey !== revealKey
          const patch: Record<string, unknown> = {
            checkArticleId: item?.articleId ?? '',
            checkWordVariants: check.wordClasses.map(wordVariantOf),
            checkScoreText: check.scoreText,
            checkScoreCls: scoreClassOf(check.scoreText),
            checkDims: check.dims,
            checkDurMs: check.durationMs,
            checkAudioSrc: check.audioSrc,
            checkSubmissionId: check.submissionId ?? '',
            checkPrevText: check.prevText,
            checkPrevCls: scoreClassOf(check.prevText),
            checkIsUpdate: check.isUpdate,
            checkFirstEver: check.firstEver,
            checkBtnText: check.btnText,
            checkTipText: check.tipText,
            checkAttemptNo: check.attemptNo ?? 0,
            checkPraiseEmoji: check.praiseEmoji ?? '',
            checkPraiseText: check.praiseText ?? '',
            checkInfoRows: check.infoRows,
            voiceSrc: '',
            voiceDurMs: check.durationMs,
          }
          if (firstReveal) {
            patch.checkScoreDelayMs = timeline.scoreMs
            patch.checkFooterDelayMs = timeline.footerMs
            patch.checkFooterReady = false
            this.data.scratch.confirmRevealKey = revealKey
          }
          this.setData(patch)
          if (firstReveal) this.armConfirmFooterReveal(timeline.footerMs)
          this.queueScoreSound(check, item?.articleId ?? '')
        }
      }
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
      /**
       * ⭐⭐ **刷完了 ⇒ 弹回上一屏**（用户 2026-12-07：去掉收尾/分类展示屏）。
       *    控制器在"没有更多句子"时给最后一句打 `bounce` 标记；
       *    此刻 `cur` 停在那个**空占位屏**上 —— 这里把 `cur` 退一格再填最后一句，
       *    视觉上就是"被弹回最后一句"，而不是压出一屏收尾页。
       * ⚠️ 只在占位屏（没有 articleId）时退，正常换句不受影响。
       */
      const bounce = (info as unknown as { bounce?: boolean }).bounce === true
      const curBase =
        bounce && this.data.cur > 0 && !list[this.data.cur]?.articleId ? this.data.cur - 1 : this.data.cur
      const at = Math.min(curBase, Math.max(0, list.length - 1))
      const slide = this.buildSlide(info)
      /**
       * ⚠️⚠️ **填数据时保留这一屏原有的 key**（用户 2026-12-07：主题 A → B 没有过渡动画）。
       *
       * `buildSlide()` 产出的 key 是 `articleId`，而占位屏的 key 是 `s<N>` ——
       * 填内容时 key 一变，微信会**重建这个 swiper-item 节点**：
       * 新节点直接以 B 的主题出生 ⇒ `.sl` 上的 `background-color 280ms` 过渡根本不会跑。
       * ⇒ 只要这一屏原来有 key，就沿用它（占位屏的 key 本来就是唯一的）。
       *    节点身份不变，主题变化才会真正走过渡。
       */
      const prevKey = this.data.slides[at]?.key
      if (prevKey) slide.key = prevKey
      /**
       * ⭐ **内容没变就不要重写这一屏**（用户 2026-12-07：降低重渲染）。
       *    次要数据晚到（收藏 / 人数 / 头像 / 统计）会再走一次 `applyInfoToCurrent`，
       *    但正文与词表完全没变 —— 此时若仍然 `setData('slides[at]', slide)`，
       *    `swiper-item` 内部节点会被替换、逐词动画重播、整屏重渲染。
       * ⇒ 只有"正文 / 词数 / 这一屏的句子 id"变了才写 slide；
       *    其余字段（主题 / 底部 / 头像）走各自的路径更新。
       */
      const prevSlide = this.data.slides[at]
      const sameContent =
        !!prevSlide &&
        prevSlide.articleId === info.articleId &&
        prevSlide.text === info.text &&
        prevSlide.words.length === slide.words.length &&
        /**
         * ⚠️⚠️ **头像堆栈也算内容**（用户 2026-12-07：浏览态头像变成空白占位）。
         *    头像来自"参与人数"那次异步回包（晚于正文到达）——
         *    如果只比正文/词数，就会判成"没变"而跳过写 slide ⇒ 头像永远不更新。
         */
        (prevSlide.avaItems ?? []).join('|') === (slide.avaItems ?? []).join('|') &&
        /**
         * ⚠️⚠️ **收藏态也算内容**（用户 2026-12-08：双击收藏后底部按钮不变实心）。
         *    收藏是"就地刷新"（正文没变），不加这一条就会被 `sameContent` 判成"没变"
         *    而跳过写 slide ⇒ 按钮、双击下发的 `fav` 全都停在旧值。
         */
        prevSlide.fav === slide.fav
      /**
       * ⚠️ 「是否等音频」必须和「内容落下」在同一次 setData 里决定：
       *    交给采样器下一拍改会先闪现正文，再跳到 loading。
       *    这里按「这一句现在有没有在响」预判一次，之后由采样器校正（采样器只退出）。
       */
      const ps0 = playerState()
      const playingNow = ps0.articleId === info.articleId && ps0.status === 'playing'
      /**
       * ⭐ 分享邀请（`autoPlay === false`）要**显示但不播放**：不等音频起播就揭开，
       *    否则带 audio=true 的分享链接关闭半屏后，首页会一直停在等音频的 loading 屏。
       *    普通换句仍按原规则等音频真开始再揭开。
       */
      const waitAudio = !!info.audio?.src && !playingNow && info.autoPlay !== false
      /** ⭐ "换了一句"由 `applyBrowsing` 在覆盖 `scratch.item` 之前判定（见那里的说明） */
      const changedArticle = s.articleChanged
      s.articleChanged = false
      /**
       * ⚠️⚠️ **只有"换了一句 / 占位屏第一次填"才进入 loading**。
       *    收藏、统计、头像这类回包是同一句的就地刷新（sameContent 里 fav 变了也会写 slide），
       *    无条件置 loading 会把正文藏起来 ⇒ autoplay 再揭开 = 用户看到"句子闪一下"。
       */
      const differentArticle = !prevSlide || prevSlide.articleId !== info.articleId
      slide.loading = waitAudio && (changedArticle || differentArticle || prevSlide?.loading === true)
      if (changedArticle) {
        s.lastPosMs = -1
        s.userPaused = false
      }
      /**
       * ⚠️⚠️ **不要用"整条数组替换"来更新这一屏**（用户 2026-12-06：词块抖动两次）。
       *    `setData({ slides: list })` 会让 swiper 里所有 `swiper-item` 重新渲染 ——
       *    正在放大的那个词的 `animation` 会**从头再播一次** ⇒ 看起来就是"抖一下"。
       *    换屏时会有好几次这样的数组替换（loading 标记一次、真正填数据一次…），
       *    于是抖动两三次。
       * ⇒ 这里只改**当前这一项**（组件内部的 data，路径 setData 完全安全），
       *    swiper 结构不变，其它节点不会重建。
       */
      list[at] = slide
      /** ⚠️ 新的一句揭开后：给它后面补一个占位屏，这样还能继续往上滑 */
      let grew = false
      /**
       * ⭐⭐ **刷完弹回时截掉后面的屏**（用户 2026-12-07：`wx:key` 重复 + 回归）。
       *    弹回时 `at` 指向最后一句，后面那个空占位屏（或已被填成同一句的屏）**直接丢掉**：
       *    既不产生重复 key，也不会让"同一句"在列表里出现两次。
       */
      if (bounce && list.length > at + 1) {
        list.length = at + 1
        grew = true
      }
      if (!bounce && reveal && at === list.length - 1) {
        list.push(this.newPlaceholder())
        grew = true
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
      const theme = { bg: info.theme.bg, fg: info.theme.fg }
      /**
       * ⭐ 有音频的屏：先保持 loading，等引擎真的开始出声再揭开；
       *    没有音频的屏（占位 / 错误态等）直接揭开。
       *    ⚠️ 进入 loading 只在这里（数据到达那一刻）；退出由采样器单一负责（见 applyLoading）。
       *    ⚠️ 底部显隐与 slideLoading 同源，必须在同一次 setData 决定，否则底部会闪一下。
       */
      if (reveal) s.waitAudioSince = Date.now()
      const patch: Record<string, unknown> = {
        ...(grew ? { slides: list } : sameContent ? {} : { ['slides[' + at + ']']: slide }),
        cur,
        /** ⚠️ 底部显隐与"等音频"同源，不能等下一拍（否则底部会闪一下） */
        ...(reveal ? { slideLoading: waitAudio } : {}),
        /**
         * ⚠️ 换句子 ⇒ **同一次 setData** 里重置阅读进度（不能单独一次 setData：
         *    中间会有一帧"词块还在、进度已清"的错位）。
         * ⚠️ 为什么是 0 而不是 -1：-1 会让模板摘掉减淡（全黑）；
         *    0 表示"刚开始读第一个词" ⇒ 第一个词亮、其余 50%，视觉上是"从头开始"。
         */
        ...(changedArticle ? { activeWord: -1, popWord: -1, playing: false } : {}),
        activeStdMs: info.audio?.durationMs ?? 0,
        activeWords: info.words.length,
        ...(jump === null ? {} : { swiperJump: jump }),
        /** ⭐ 弹回上一屏时，swiper 也要跟着跳回去（否则界面停在那块空占位屏上） */
        ...(bounce ? { swiperJump: at } : {}),
      }
      /** ⚠️ 揭开那一刻才换主题（loading 屏沿用上一句，见 applyLoading） */
      if (reveal) {
        patch.activeBg = PAGE_BG
        patch.activeFg = PAGE_FG
        patch.coverBackdrop = !!info.cover
        patch.coverScale = 1
        patch.coverBlur = 0
        patch.coverCenterOpacity = 0.85
      }
      this.setData(patch)
      this.applyDock(info)
      if (reveal) {
        /** ⚠️ 揭开这一屏 = 一次"落屏"：顶栏/底部按钮必须淡回 100%（否则底部永远透明度 0） */
        this.restoreChrome()
        this.emitTheme({ bg: theme.bg, fg: theme.fg, title: info.title ?? '' })
      }
      /**
       * ⭐⭐ **起播的两个来源**（别再加第三个）：
       *   ① 新的一屏揭开（reveal）且 `autoPlay !== false` ⇒ 从 0 起播；
       *   ② 外部显式 `play()` 时这一屏还没就位 ⇒ 记进 `pendingPlayFrom`，揭开后补播一次。
       *
       * ⚠️ `autoPlay === false` 只有一个来源：带 `participation` 的分享链接
       *    （prd §7.11a：首页加载完就显示默认推荐流，但不出声）。
       *    ⚠️ 这种屏在上面的 `waitAudio` 里已经不等音频 ⇒ 立即揭开；用户点空白 / 滑动才播。
       * ⚠️ 同一句的就地刷新（reveal=false）不重播。
       */
      if (reveal && info.autoPlay !== false && !!info.audio?.src) {
        const pendingFrom = s.pendingPlayFrom
        s.pendingPlayFrom = null
        wx.nextTick(() => {
          if (s.destroyed) return
          this.play(pendingFrom ?? 0)
        })
      } else if (s.pendingPlayFrom !== null) {
        /** 外部显式请求过位置（就地刷新场景）：补播它指定的一次 */
        const from = s.pendingPlayFrom
        s.pendingPlayFrom = null
        wx.nextTick(() => {
          if (s.destroyed) return
          this.play(from)
        })
      }
    },

    /** 一条 Slide 从契约对象来 */
    buildSlide(info: PlayItemInfo): Slide {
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
      /** ⭐ 统一走 reader-label：普通 `N人跟读`，有关注的人跟读时点名（最多两位） */
      const peopleText = readerLabelOf(participants, info.stats.followeeNames)
      const rank = info.mine.rank ?? 0
      const slideWords = info.words.length > 0 ? info.words : plainWordsOf(info.text)
      const wAfter = info.wordAfter ?? []
      return {
        key: info.articleId,
        articleId: info.articleId,
        loading: false,
        text: info.text,
        words: slideWords,
        links: wAfter.some((t) => t && t !== '') ? wAfter.map((t) => (t === 'link' ? 'link' : '')) : (info.links ?? []),
        wordStress: info.wordStress && info.wordStress.length === slideWords.length ? info.wordStress : [],
        wordPauseAfter: info.wordPauseAfter && info.wordPauseAfter.length === slideWords.length ? info.wordPauseAfter : [],
        wordAfter: wAfter.length === slideWords.length ? wAfter : [],
        wordStartMs: info.wordStartMs && info.wordStartMs.length === slideWords.length ? info.wordStartMs : [],
        wordEndMs: info.wordEndMs && info.wordEndMs.length === slideWords.length ? info.wordEndMs : [],
        parts: slideWords.map((w, i) => {
          const p = splitWordBlock(w)
          return { ...p, syllables: syllablePartsOfWord(p.word, (info.wordSyllables ?? [])[i]) }
        }),
        insetRpx: Math.round(Math.max(0, info.fontRpx) * 0.15),
        bodyTopRpx: Math.round(Math.max(0, info.fontRpx) * 0.8),
        fav: info.fav,
        translation: info.translation,
        author: info.author,
        translationMaxRpx: translationBoxMaxRpx(info.translation, info.author, info.fontRpx),
        bg: info.theme.bg,
        fg: info.theme.fg,
        coverUrl: info.cover?.url ?? '',
        coverCredit: info.cover?.credit ?? '',
        coverColor: info.cover?.color ?? '',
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
        rankText: rank > 0 && typeof participants === 'number' && participants > 0 ? COPY.messages.components.player.buildSlide + rank + '/' + participants : '',
      }
    },

    /** 底部三态（CTA / 待确认 / 战绩胶囊）+ 分数滚动 + 人数 */
    applyDock(info: PlayItemInfo): void {
      const rank = info.mine.rank ?? 0
      this.setData({
        dockJoined: info.mine.joined,
        dockAccountJoined: info.accountJoined !== false,
        /** ⚠️ 参与未知不能画未参与 CTA：保持骨架，等 store 有结论后再 applyDock */
        dockReady: info.participationReady !== false,
        dockLoading: false,
        dockFg: PAGE_FG,
        dockBg: PAGE_BG,
        dockPendingText:
          info.mine.pending && typeof info.mine.pending.score === 'number'
            ? formatScore(info.mine.pending.score)
            : '',
        dockRankText: rank > 0 ? 'No.' + rank : '',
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

    /** 清掉 confirm 态挂在正文上的那些染色 / 分数卡 / 提交信息 */
    clearCheckView(): void {
      this.stopConfirmFooterReveal()
      this.data.scratch.confirmRevealKey = ''
      if (this.data.checkArticleId || this.data.checkWordVariants.length > 0 || this.data.checkScoreText) {
        this.setData({
          checkArticleId: '',
          checkWordVariants: [],
          checkScoreText: '',
          checkScoreCls: '',
          checkDims: [],
          checkPrevText: '',
          checkPrevCls: '',
          checkIsUpdate: false,
          checkFirstEver: false,
          checkBtnText: '',
          checkTipText: '',
          checkInfoRows: [],
          checkAttemptNo: 0,
          checkPraiseEmoji: '',
          checkPraiseText: '',
          checkScoreDelayMs: 0,
          checkFooterDelayMs: 0,
          checkFooterReady: false,
          checkBusy: false,
        })
      }
    },

    // ── 对外方法（父级 selectComponent 调） ────────────────────
    /**
     * ⭐ **开始播放**（从指定毫秒处）。组件不加载音频 —— `src` 已在 `playItemInfo.audio` 里。
     * ⚠️ 没有标准音 ⇒ 界面进「原声加载失败」并把原因抛给外部（stage='audio'）。
     */
    play(fromMs = 0): void {
      const s0 = this.data.scratch
      s0.userPaused = false
      const info = this.data.scratch.item
      const psNow = playerState()
      /** 同一句已经在响：重复的自动 reveal 不要再 play 一次（叠音/破音） */
      if (info?.articleId && psNow.articleId === info.articleId && psNow.status === 'playing' && fromMs === 0) return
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
      /**
       * ⚠️ **不再用 `slideLoading` 当就位判据**：现在"等音频"那一屏本身就是 loading
       *    （用户 2026-12-07），如果这里也要求它 false，就会形成
       *    "等音频 → 不放 → 永远等"的死锁。
       */
      const ready =
        !!info &&
        this.data.phase === 'idle' &&
        this.data.slides[this.data.cur]?.articleId === info.articleId
      if (!ready) {
        this.data.scratch.pendingPlayFrom = Math.max(0, Number(fromMs) || 0)
        return
      }
      const src = info.audio?.src
      if (!src) {
        this.setData({ audioError: COPY.messages.common.noStandardAudio })
        this.emitStateChange({
          kind: 'error',
          articleId: info.articleId,
          stage: 'audio',
          message: COPY.messages.components.player.playMessage,
        })
        return
      }
      const words = info.words.length > 0 ? info.words.length : plainWordsOf(info.text).length
      /**
       * ⭐⭐ 开播成功就把界面状态一次性落定。
       *
       * ⚠️ 不要只依赖播放器状态翻转时的那次 emit：emit 没送到（时序 / 实例刚挂载 / 去重）时，
       *    界面停在「没在播」而声音已经在放，直到用户点一下才补上。
       * ⇒ play() 自己 await 起播，然后直接把 stdPlayingId / paused / npBuffering /
       *   activeWord 写成「正在播」；后续 tick 再按进度推进。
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
        /**
         * ⭐⭐ **起播成功 ⇒ 界面立刻进入"在播"**
         *    （用户 2026-12-06：点一下屏幕才亮；以及回刷后不跟）。
         *    ⚠️ 这里只落"离散状态"，**位置/词下标交给播放器状态订阅** ——
         *    本机实测引擎的 `currentTime`/`paused` 不可靠，位置必须用
         *    播放器那条**带墙钟兜底**的 `positionMs`。
         */
        if (s.item?.articleId !== info.articleId) return
        const at = Math.max(0, Number(fromMs) || 0)
        this.setData({
          paused: false,
          npBuffering: false,
        })
      })
    },

    /** 暂停（保留位置） */
    pause(): void {
      if (this.data.phase === 'confirm') this.stopScoreSound()
      this.data.scratch.userPaused = true
      pause()
    },

    /** 停止（位置清零） */
    stop(): void {
      this.data.scratch.userPaused = false
      stopPlayer()
      /** 显式停止 = 全读完态，不等下一次采样 */
      if (this.data.activeWord !== -1) this.setData({ activeWord: -1, popWord: -1 })
    },

    /**
     * ⭐⭐ **重开一次 feed**（用户 2026-12-07：从二级页选句 = "打开带 ID 的句子链接"）。
     *
     * 那个动作本质是**重跑一遍列表初始化 + 加载第一条**，不是"就地换一句" ——
     * 所以这里把句子容器清回**单屏占位**（主题先用 id 算出来的那个），
     * 之后外部照常喂 `playItemInfo`：第一屏就变成"这句的 loading → 这句"。
     *
     * ⚠️ 不清的话，组件里还挂着上一个列表的几十屏旧内容，
     *    返回首页会看到"旧句子还在"，而不是新句子的 loading。
     */
    resetFeed(): void {
      const s = this.data.scratch
      /**
       * ⚠️⚠️ **loading 期主题停在"上一句"**（用户 2026-12-07）：
       *    B 的信息都还没加载出来，就不该先把主题换成 B 的。
       *    这与刷屏 1→2 完全同一条规则：loading 停 1 的主题，2 到位才过渡过去。
       * ⇒ 这里**保留当前主题**（`scratch.item?.theme`）；冷启动没有上一句 ⇒ 用统一默认主题。
       */
      const keep = s.item?.theme
      const bg = keep?.bg ?? 'var(--colors-page-1)'
      const fg = keep?.fg ?? 'var(--colors-page-on, #111111)'
      s.item = null
      s.pendingItem = null
      s.awaiting = ''
      s.userPaused = false
      s.lastPosMs = -1
      this.setData({
        slides: [{ ...this.newPlaceholder(), bg, fg }],
        cur: 0,
        swiperJump: 0,
        activeWord: -1,
        popWord: -1,
        sentenceError: '',
        npLevel: 0,
          })
    },

    /**
     * ⭐ 外部强制开始 / 结束录音（可选能力；页面的四态按钮也走同一套内部方法）。
     * ⚠️ 只对 `browsing` / `recorded` 态有效，其余态（检测中 / confirm）不抢用户的流程。
     */
    setRecord(recording: boolean): void {
      if (recording) {
        this.startRecording()
      } else {
        this.micOf()?.stop()
      }
    },

    // ── 滑屏手势 ────────────────────────────────────────────────
    /** 手指一碰 swiper 就标记「滑动中」 */
    onFeedTouchStart(): void {
      const s = this.data.scratch
      s.pendingChange = null
      s.lastDy = 0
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
      if (this.data.scratch.gestureActive) this.data.scratch.lastDy = raw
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
      /**
       * ⚠️⚠️ **只在手指还在屏上时才暂停**（用户 2026-12-06：回刷后播放器停在 paused，
       *    点一下才能继续；不点的话后面每一句都是全黑）。
       *
       * 触发链路：抬手之后 swiper 的**落位动画**仍会发 `transition`（dy 可能仍 ≥40）——
       * 如果那时还调 `pause()`，被暂停的就是**刚落位、刚开始播的新那一句**：
       *   · 播放器状态 = paused ⇒ 采样器 `playing=false` ⇒ 词块全黑、三原色为 0；
       *   · 点一下屏幕 = pause→resume ⇒ 状态翻回 playing ⇒ 立刻跟上（正是用户看到的现象）。
       * ⇒ 落位动画期间的 transition 一律**不暂停**；暂停只属于"手指还按着"的阶段。
       */
      if (!this.data.scratch.gestureActive) return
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

    /**
     * ⭐⭐ **切屏的统一收尾**（用户 2026-12-06 定的模型）：
     *    停播 → 清组件内部的这一句 → 状态回 loading，等外部喂新的 `playItemInfo`。
     *
     * ⚠️ 清空是**刻意**的：`playItemInfo` 是外部喂的、切屏后会滞后一拍；
     *    组件若还留着旧 item，就会出现"画面是新的、声音/高亮还是旧的"。
     * ⚠️ 组件**不猜**下一句、也不自己加载 —— 只把状态交还给"等数据"。
     */
    stopPlaybackAndClear(): void {
      const s = this.data.scratch
      stopPlayer()
      s.pendingItem = null
      s.awaiting = ''
      s.item = null
      this.setData({
            paused: false,
        npLevel: 0,
        npBuffering: false,
      })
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
      const s = this.data.scratch
      /** ⚠️ 抬手 = 手势结束：之后再来的 transition 不再算"跟手"（见 onFeedTransition） */
      s.gestureActive = false
      const pull = s.lastDy
      s.lastDy = 0
      /** 第一屏继续往下拉：dy 向下为负，不切屏，只提示 */
      if (this.data.cur === 0 && pull < -40) {
        this.emitStateChange({ kind: 'first', articleId: this.data.slides[0]?.articleId ?? '' })
      }
      /**
       * ⚠️ 抬手不 commit：commit 会停播并切 loading。
       *    swiper 可能弹回原屏，那时 change 不触发，播放器会永久停在 loading。
       * ⚠️ 按住期间 swiper 若提前报过落点，只在抬手后提交。
       */
      if (s.pendingChange !== null) {
        const active = s.pendingChange
        s.pendingChange = null
        this.applySwiperChange(active)
      }
      this.triggerEvent('touchmove', {
        offset: 0,
        articleId: this.data.slides[this.data.cur]?.articleId ?? '',
        direction: 'up',
      })
      if (s.chromeTimer !== null) clearTimeout(s.chromeTimer)
      s.chromeTimer = setTimeout(() => {
        s.chromeTimer = null
        this.restoreChrome()
      }, 1200)
    },

    /**
     * ⭐ **"确定要切屏"的原子提交**（用户 2026-12-07 定的时机）：
     *    停上一句 → 清掉"读到哪" → 目标屏进 loading（底部透明）。
     *
     * ⚠️ 幂等：抬手判定与 `change` 兜底都会调它，只生效一次（`s.committed`）。
     * ⚠️ 它**不改 cur、不抛事件** —— 那些归 `onSwiperChange`（swiper 真正落位时）。
     */
    commitSwitch(): void {
      const s = this.data.scratch
      if (s.committed) return
      s.committed = true
      stopPlayer()
      /**
       * ⚠️⚠️ **这里绝不能清 `activeWord`**（用户 2026-12-07：播到一半切屏，文字全黑）。
       *
       * 「全黑」只有一个成因：`activeWord = -1` ⇒ 模板里的 `activeWord >= 0 && index > activeWord`
       * 不成立 ⇒ dim 类被摘掉 ⇒ 所有词都是 100%。
       * 而切屏时旧屏**还在屏幕上**（滑出动画 200~260ms），此刻把 `activeWord` 清掉，
       * 旧屏就当场从"读到一半"变成"一个词都没读" —— 那就是用户看到的全黑闪一下。
       * ⇒ 提交切屏只停声音与亮度，**冻结**旧屏的阅读进度；新屏由它自己的 loading 屏覆盖。
       */
      this.setData({ npLevel: 0, npBuffering: false, dockReady: false, dockLoading: true })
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
      if (!Number.isFinite(active)) return
      /** 手指还按着：只记落点，绝不提交/锁滑；也不能改 swiperJump（会把方向反掉） */
      if (s.gestureActive) {
        s.pendingChange = active
        return
      }
      this.applySwiperChange(active)
    },

    applySwiperChange(active: number): void {
      const s = this.data.scratch
      const prev = this.data.cur
      if (!Number.isFinite(active) || active === prev) return
      /**
       * ⭐⭐ **最后一条的"继续下翻"由组件本地吃掉**（用户 2026-12-07，方案 A）：
       *    最后一条后面固定留一个**虚拟尾屏**（永远不填内容），手指能拖过去、松手落上去，
       *    这里立刻把它**弹回最后一条**，并且：
       *      · **不 emit `sweeped`** ⇒ 控制器完全不知道 ⇒ 不 loading、不 load、不换句；
       *      · 不 `stop`/不清状态 ⇒ 音频继续播最后一条；
       *      · 只 emit `statechange {kind:'end'}` ⇒ 外部只负责弹「最后一条啦」。
       */
      const tailItem = this.data.scratch.item
      const landingTail =
        tailItem?.noMore === true &&
        !!this.data.slides[active] &&
        !this.data.slides[active].articleId &&
        !!this.data.slides[prev]?.articleId
      if (landingTail) {
        this.setData({ cur: prev, swiperJump: prev })
        this.emitStateChange({ kind: 'end', articleId: this.data.slides[prev]?.articleId ?? '' })
        return
      }
      /**
       * ⚠️ **兜底提交**：快速小位移可能没触发 touchend 的判定，但 swiper 已经切过去了。
       *    这里补一次（幂等）。
       */
      this.commitSwitch()
      s.committed = false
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
      /**
       * 换屏 = 停播 + 清掉组件内部这一句 + 回到 loading（等外部喂新 item）。
       * 见 `stopPlaybackAndClear` 的说明。
       */
      this.stopPlaybackAndClear()
      this.setData({ npBuffering: false, audioError: '' })

      const target = this.data.slides[active]
      if (!target) return
      /** 滑过去一定先显示 loading 屏（loading → 主题的过渡从这里开始） */
      const list = this.data.slides.slice()
      const incoming = list[active]
      if (incoming) list[active] = { ...incoming, loading: true }
      /**
       * ⚠️ 不写 `slideLoading` / `dockReady` / `dockLoading`：
       *    这些都由"这一屏是否就绪"**单一派生**（采样器 + applyDock），
       *    换屏时手动置一次会和它们打架 —— 那就是底部按钮反复闪现的来源。
       */
      this.setData({ slides: list, swiperLocked: true })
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
    /**
     * ⭐⭐ **双击判据**（整屏正文都参与：词块、词间空隙、译文、空白）：
     *    < 350ms 内的第二下即为双击。
     * ⚠️ 判据必须是**整片区域**：只挂在词块字形上时，第二下落到词间标点 / 译文
     *    就会退回单击，用户双击十次有八次"无效"。
     */
    noteTap(): boolean {
      const s = this.data.scratch
      const now = Date.now()
      if (now - s.lastTapAt < 350) {
        s.lastTapAt = 0
        this.clearPendingTap()
        return true
      }
      s.lastTapAt = now
      return false
    },

    /** 清掉"候选单击"（双击成立时，那次暂停/继续不能再生效） */
    clearPendingTap(): void {
      const s = this.data.scratch
      if (s.tapTimer !== null) {
        clearTimeout(s.tapTimer)
        s.tapTimer = null
      }
    },

    /** 双击 ⇒ 只报意图（写入 / 回滚 / toast 都在外部控制器） */
    toggleFavByDoubleTap(): void {
      const info = this.data.scratch.item
      if (!info || this.data.phase !== 'idle') return
      this.emitStateChange({ kind: 'favorite', articleId: info.articleId, fav: !info.fav })
    },

    /** 单击正文空白处：暂停 / 继续 / 从头播（原 onSlideTap 的行为） */
    togglePlayByTap(): void {
      const info = this.data.scratch.item
      /** ⚠️ 还在等新的一句时点空白 = 什么都不做（否则会播**上一句**的声音，画面与声音错位） */
      if (!info || this.data.phase !== 'idle' || this.data.slideLoading) return
      const ps = playerState()
      if (ps.articleId === info.articleId) {
        if (ps.status === 'paused') {
          this.data.scratch.userPaused = false
          resumeByUser()
          return
        }
        if (ps.status === 'playing') {
          this.data.scratch.userPaused = true
          pause()
          return
        }
      }
      this.play(0)
    },

    /**
     * ⭐⭐ **点击语义**（用户 2026-12-08）：
     *
     * | 手势 | 结果 |
     * |---|---|
     * | 单击正文/空白 | 暂停 / 继续 / 从头播（**延迟 260ms**，等一等看是不是双击第一下） |
     * | **双击任意正文区域** | **收藏 / 取消收藏**（那次单击被取消，不会顺带暂停） |
     * | 单击词块字形 | 发这个词的音（立即，不等） |
     *
     * ⚠️ 为什么单击要延迟：不让延迟就会"双击 = 先暂停再恢复"，画面闪一下；
     *    延迟窗口 260ms 小于双击判定 350ms，所以双击一定能抢在单击执行前取消它。
     */
    onSlideTap(): void {
      /** ⚠️ 长按会补一个 tap：它是"看释义"的尾巴，不能顺带暂停/收藏 */
      const st = this.data.scratch
      if (Date.now() - st.suppressTapAt < 600) {
        st.suppressTapAt = 0
        this.clearPendingTap()
        return
      }
      if (this.noteTap()) {
        this.toggleFavByDoubleTap()
        return
      }
      const s = this.data.scratch
      this.clearPendingTap()
      s.tapTimer = setTimeout(() => {
        s.tapTimer = null
        if (!s.destroyed) this.togglePlayByTap()
      }, 260)
    },

    /** ⭐ 收藏按钮 ⇒ 只报意图（写入 / 回滚都在外部控制器） */
    onActionFav(): void {
      const info = this.data.scratch.item
      if (!info) return
      this.emitStateChange({ kind: 'favorite', articleId: info.articleId, fav: !info.fav })
    },

    /**
     * ⭐ 动作排「查看句子详情」⇒ **先把声音停下来，再报意图**（跳页归控制器 / 页面）。
     *
     * ⚠️ 停声要分两路：`pause()` 停的是标准音那一路；用户录音 / 词典试听走旁路通道
     *    （见 lib/audio/webaudio 的 `stopVoice`），不一起停的话跳页后它还在响。
     * ⚠️ 标准音用 `pause()` 而不是 `stop()`：位置留住，从详情页返回后点空白能接着读
     *    （恢复入口只有「点句子空白处」这一条，见 B127 的口径）。
     */
    onActionDetail(): void {
      const info = this.data.scratch.item
      if (!info || !info.articleId) return
      pause()
      stopVoice()
      this.emitStateChange({ kind: 'detail', articleId: info.articleId })
    },

    /**
     * ⭐ 动作排「分享」⇒ 报给页面，由页面弹「分享金句」菜单（prd §7.11b）。
     * ⚠️ 菜单不在这里：`half-screen-dialog` 是 fixed，放进被 transform 的 swiper 里会错位。
     */
    onActionShare(): void {
      const info = this.data.scratch.item
      if (!info || !info.articleId) return
      this.triggerEvent('share', { articleId: info.articleId })
    },

    /** ⭐ 点「N人跟读」/名次 ⇒ 停原声、把"看哪一句的榜单"报出去（导航归页面） */
    onOpenBoard(): void {
      const info = this.data.scratch.item
      if (!info) return
      pause()
      this.emitStateChange({ kind: 'board', articleId: info.articleId })
    },

    /** ⭐ 浏览态底部通知入口 ⇒ 只报给页面导航（组件不跳页、不发请求） */
    onOpenNotifications(): void {
      this.triggerEvent('opennotifications')
    },

    /**
     * ⭐ 「最佳战绩」胶囊 ⇒ 只报意图：**跳二级页**（数据 / 导航都在页面那一侧）。
     * ⚠️ 不再切组件状态 —— 组件的状态机里没有"最佳战绩"这一态了（用户 2026-12-11）。
     */
    onOpenBest(): void {
      const info = this.data.scratch.item
      if (!info) return
      this.emitStateChange({ kind: 'best', articleId: info.articleId })
    },

    /**
     * ⭐ 浏览态·战绩胶囊里的「分享战绩」按钮 ⇒ 只报意图。
     *    它与整颗胶囊的 onOpenBest 是两条路：按钮自己 catch 掉了 tap（内层 ui-button），
     *    弹 best-share（action-sheet）/ 出卡 / 取页面 canvas 都在页面那边（同一个 shareBestRecordFromPage）。
     */
    onOpenShareBest(): void {
      const info = this.data.scratch.item
      if (!info || !info.articleId) return
      this.emitStateChange({ kind: 'shareBest', articleId: info.articleId })
    },

    /** ⭐ 「待确认战绩」胶囊 ⇒ 外部拉这一把的状态并**原地进 confirm**（不跳页） */
    onOpenPending(): void {
      const info = this.data.scratch.item
      if (!info) return
      this.emitStateChange({ kind: 'pending', articleId: info.articleId })
    },

    /**
     * ⭐ **「加载失败」中间的重试按钮**（用户 2026-12-07）：
     *    组件不自己拉数据 —— 只把"要重试这一句"报给外部，由控制器重新 `feed()`。
     */
    onRetrySentence(): void {
      const info = this.data.scratch.item
      if (!info) return
      this.emitStateChange({ kind: 'retry', stage: 'sentence', articleId: info.articleId })
    },

    /**
     * ⭐ **点词块**：
     *
     * | 相位 | 短按词块 = |
     * |---|---|
     * | browsing | 直接播这个词的发音（`wordplay`，立即出声，不弹词卡） |
     * | recording / recorded / checking | 什么都不做（与点空白一致） |
     * | confirm | 播放这一把录音里该词的一段 + 带分数提示条（`wordscoreplay`）；长按才开评测详情 |
     *
     * ⭐ 浏览态短按**不等双击判定**，立刻报 `wordplay`；`noteTap()` 仍让 350ms 内的
     *    第二下变成收藏 / 取消收藏（双击正文的既有口径），第二下不再触发一次发音。
     * ⚠️ 词块用 `catchtap` 拦住冒泡：点词不会走 `.sl` 的 `onSlideTap`（暂停 / 继续）；
     *    长按后微信补的 tap 由 `suppressTapAt` 吞掉。
     */
    onWordTap(e: WechatMiniprogram.CustomEvent<{ index?: number; text?: string }>): void {
      /** ⚠️ 长按之后微信还会补一个 tap：那是"看详情"的尾巴，不能再算一次点击 */
      if (Date.now() - this.data.scratch.suppressTapAt < 600) {
        this.data.scratch.suppressTapAt = 0
        return
      }
      if (this.data.phase !== 'confirm') {
        if (this.data.phase !== 'idle' || this.data.slideLoading) return
        const info = this.data.scratch.item
        if (!info) return
        const wi = Number(e.detail?.index)
        const raw = (info.words.length > 0 ? info.words : plainWordsOf(info.text))[wi] ?? ''
        if (!raw) return
        /** 前端兜底把词内 dash 拆成多块时，用被点的那一块子词查词/发音；下标仍用原 token */
        const rawCore = raw.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || raw
        const tapped = String(e.detail?.text ?? '').trim()
        const clean = (tapped || rawCore).replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || tapped || rawCore
        const split = tapped !== '' && clean !== rawCore
        /** 双击的判定仍覆盖词块（第二下只收藏，不再重新发音） */
        if (this.noteTap()) {
          this.toggleFavByDoubleTap()
          return
        }
        /** 单击词块：把上一处空白单击排队的"等双击"取消 —— 这一次只发单词音 */
        this.clearPendingTap()
        /** ⭐ 有逐词起止就交给页面播标准音里的原声段；没有（老内容）页面回退词典发音 */
        const startMs = Number(info.wordStartMs?.[wi])
        const endMs = Number(info.wordEndMs?.[wi])
        this.triggerEvent('wordplay', {
          articleId: info.articleId,
          word: clean,
          index: wi,
          /** 子块只是兜底拆分、原音频是整 token 的区间：别把整段糊给其中一个词，交给词典单词语音 */
          ...(!split && Number.isFinite(startMs) && Number.isFinite(endMs) && startMs >= 0 && endMs > startMs
            ? { startMs, endMs }
            : {}),
        })
        return
      }
      const info = this.data.scratch.item
      if (!info) return
      const wi = Number(e.detail?.index)
      const raw = (info.words.length > 0 ? info.words : plainWordsOf(info.text))[wi] ?? ''
      if (!raw) return
      /** 点词会听单词发音：先让出分音效让路 */
      this.stopScoreSound()
      const rawCore = raw.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || raw
      const tapped = String(e.detail?.text ?? '').trim()
      const clean = (tapped || rawCore).replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || tapped || rawCore
      this.triggerEvent('wordscoreplay', { articleId: info.articleId, word: clean, index: wi })
    },

    /**
     * ⭐⭐ 长按单词 ⇒ 看释义（`wordtap`，页面弹词卡）。
     *
     * 浏览态短按词块是 `wordplay`（只听发音，不弹面板）；长按仍走这里。
     * ⚠️ 长按后微信仍会补一个 tap ⇒ 用 `suppressTapAt` 让后续的 `onWordTap` /
     *    `onSlideTap` 忽略它，否则「看释义」的同时会发音或把播放暂停。
     */
    onWordLongPress(e: WechatMiniprogram.CustomEvent<{ index?: number; text?: string }>): void {
      const info = this.data.scratch.item
      if (!info) return
      this.data.scratch.suppressTapAt = Date.now()
      const wi = Number(e.detail?.index)
      const raw = (info.words.length > 0 ? info.words : plainWordsOf(info.text))[wi] ?? ''
      if (!raw) return
      const rawCore = raw.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || raw
      const tapped = String(e.detail?.text ?? '').trim()
      const clean = (tapped || rawCore).replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || tapped || rawCore
      /**
       * ⭐ 长按的触感反馈：轻震一下再弹词卡。
       * ⚠️ 模拟器 / 不支持震动的设备会失败，静默即可，不能影响弹词卡。
       */
      try {
        wx.vibrateShort({ type: 'light' })
      } catch {
        /* 没有震动能力 */
      }
      if (this.data.phase === 'confirm') this.stopScoreSound()
      this.triggerEvent('wordtap', { articleId: info.articleId, word: clean, index: wi })
    },

    // ── 原声失败 ────────────────────────────────────────────────
    /** ⭐ 重试原声 ⇒ 只报意图（重新下载音频是外部的事） */
    onAudioRetry(): void {
      const info = this.data.scratch.item
      if (!info) return
      this.emitStateChange({ kind: 'retry', articleId: info.articleId, stage: 'audio' })
    },

    // ── 录音四态 ────────────────────────────────────────────────
    /** 空处理器：给拦截层吞掉触摸事件用 */
    noop() {},

    /**
     * ⭐ **开始录音**（麦克风 / VAD / 静音自停都在 `lib/audio/mic-recorder.ts` 里）。
     * ⚠️ 录音是纯本地动作 ⇒ 不做任何登录 / 能量拦截（唯一拦截点在外部提交那一步）。
     */
    startRecording(): void {
      /**
       * ⚠️ 只在「录音中 / 检测中」拒绝：已录态「↺ 重录」是**开新的一次录音**。
       *    confirm 态没有重录入口（它只有"确认"）。
       */
      if (this.data.phase === 'recording' || this.data.phase === 'checking') return
      /**
       * ⚠️⚠️ **授权检查中不许再触发**（用户 2026-12-07）：
       *    点一次之后按钮要保持 disabled，直到授权结果回来 ——
       *    否则用户连点会重复弹授权框 / 重复发请求。
       */
      if (this.data.micChecking) return
      /**
       * ⚠️ 同步上锁：不能等页面的 statechange 回调里才 setMicChecking(true)，
       *    否则从点击到回写这段时间连点会重复发 statechange / 重复弹授权；
       *    成功进 recording 后由 applyPhase 解锁，拒绝 / 取消由控制器解锁。
       */
      const clickAt = Date.now()
      this.data.scratch.micClickAt = clickAt
      this.setData({ micChecking: true })
      this.clearRecording()
      /**
       * ⚠️ **不在这里打开录音面板**（用户 2026-12-07）：
       *    外部要先在 browsing 态查麦克风权限；权限没过就根本不该出现录音 UI。
       *    面板的打开/计时全部推迟到 `applyOverlay('recording')`（= 权限通过、状态真的切了）。
       */
      const info = this.data.scratch.item
      this.emitStateChange({
        kind: 'state',
        state: 'recording',
        articleId: info?.articleId ?? '',
        payload: { startedAt: clickAt },
      })
    },

    /**
     * ⭐ **外部控制"授权检查中"**（控制器在 `ensureMicPermission()` 前后调）：
     *    true ⇒ 所有开始录音的入口 disabled + 点击被忽略；false ⇒ 恢复。
     */
    setMicChecking(v: boolean): void {
      const next = v === true
      if (this.data.micChecking === next) return
      this.setData({ micChecking: next })
    },

    /** 底部 CTA / 重录按钮 */
    onRecord(): void {
      this.startRecording()
    },

    /** 当前实例的录音管线（WeakMap，不进 data） */
    micOf(): MicRecorder | null {
      return micByInstance.get(this as unknown as object) ?? null
    },

    /** 开始一次录音：先丢掉上一轮，再建管线；回调直接喂现有的 onRecorder* 方法 */
    startMic(): void {
      this.disposeMic()
      const mic = createMicRecorder({
        wordCount: this.data.activeWords,
        stdDurationMs: this.data.activeStdMs,
        onStarted: () => this.onRecorderStarted(),
        onLevel: (v) => this.onRecLevel({ detail: { v } } as never),
        onDone: (r) => this.onRecorderDone({ detail: r } as never),
        onFail: (message) => this.onRecorderFail({ detail: { message } } as never),
      })
      micByInstance.set(this as unknown as object, mic)
      mic.start()
    },

    /** 丢掉当前录音（关面板 / 离开这一屏 / 卸载）—— 不触发 done */
    disposeMic(): void {
      const key = this as unknown as object
      micByInstance.get(key)?.dispose()
      micByInstance.delete(key)
    },

    /** 录音真正开始（麦克风已开）⇒ 刷新计时起点 */
    onRecorderStarted(): void {
      this.data.scratch.recordingPending = false
      this.startRecTimer()
      const clickAt = this.data.scratch.micClickAt
      if (clickAt) console.info('[mic-perf] click→recorderStarted ' + (Date.now() - clickAt) + 'ms')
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
      this.disposeMic()
      const audioPath = String(e.detail?.audioPath ?? '')
      const durationMs = Number(e.detail?.durationMs) || 0
      if (!audioPath) {
        this.onRecorderFail({ detail: { message: COPY.messages.components.player.onRecorderDoneMessage } } as never)
        return
      }
      this.data.scratch.recording = {
        audioPath,
        durationMs,
        voicedMs: Number(e.detail?.voicedMs) || 0,
        peakRms: Number(e.detail?.peakRms) || 0,
      }
      this.setData({
        voiceSrc: audioPath,
        voiceDurMs: durationMs,
        recTimeText: mmss(durationMs),
        recLevel: 0,
      })
      this.data.scratch.autoPlayVoice = true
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
      this.disposeMic()
      this.data.scratch.recordingPending = false
      this.setData({ recLevel: 0 })
      this.emitStateChange({
        kind: 'error',
        articleId: this.data.scratch.item?.articleId ?? '',
        stage: 'record',
        message: String(e.detail?.message ?? '') || COPY.messages.common.recordingFailed,
      })
    },

    /**
     * ⭐ 出分确认页的音效（按总分十档，见 `lib/score-sound.ts`）。
     * 从 checking 出分、从「待确认战绩」胶囊回看，confirm 出现时都排；
     * 同一次提交同一句只排一次（重渲染不重播；src 已含档位）。
     * 延迟 300ms 起播；任何用户主动听录音 / 点词 / 确认都会先停掉它。
     */
    queueScoreSound(check: PlayItemCheck, articleId: string): void {
      const src = check.scoreSoundSrc
      if (!src) return
      const s = this.data.scratch
      const marker = articleId + ':' + (check.submissionId ?? '') + ':' + src
      if (s.scoreSoundFor === marker) return
      s.scoreSoundFor = marker
      if (s.scoreSoundTimer !== null) clearTimeout(s.scoreSoundTimer)
      s.scoreSoundTimer = setTimeout(() => {
        s.scoreSoundTimer = null
        if (s.destroyed || this.data.phase !== 'confirm') return
        playSound(src)
      }, 300)
    },

    /** 停掉出分音效（含还没到 300ms 的排队）；不影响用户录音的旁路通道 */
    stopScoreSound(): void {
      const s = this.data.scratch
      if (s.scoreSoundTimer !== null) {
        clearTimeout(s.scoreSoundTimer)
        s.scoreSoundTimer = null
      }
      stopCues()
    },

    /**
     * ⭐ confirm 的 footer 到点解禁（之前 pointer-events-none，动画没出来就点不到确认）。
     * 视觉上的延迟是 WXML 的 animation-delay；这里只负责"到点之后可点"。
     */
    armConfirmFooterReveal(ms: number): void {
      this.stopConfirmFooterReveal()
      const s = this.data.scratch
      s.checkFooterTimer = setTimeout(() => {
        s.checkFooterTimer = null
        if (s.destroyed || this.data.phase !== 'confirm') return
        this.setData({ checkFooterReady: true })
      }, Math.max(0, Number(ms) || 0))
    },

    stopConfirmFooterReveal(): void {
      const s = this.data.scratch
      if (s.checkFooterTimer !== null) {
        clearTimeout(s.checkFooterTimer)
        s.checkFooterTimer = null
      }
    },

    /** user-voice 开始播放 = 用户要听自己的录音，出分音效让路 */
    onVoicePlaying(e: WechatMiniprogram.CustomEvent<{ playing?: boolean }>): void {
      if (this.data.phase === 'confirm' && e.detail?.playing) this.stopScoreSound()
    },

    /** 结束录音（手动） */
    onRecStop(): void {
      this.micOf()?.stop()
    },

    /** 取消尚未触发的「录完自动放一遍」计时器（一次性） */
    cancelAutoPlayVoice(): void {
      if (this.data.scratch.autoPlayVoiceTimer !== null) {
        clearTimeout(this.data.scratch.autoPlayVoiceTimer)
        this.data.scratch.autoPlayVoiceTimer = null
      }
      this.data.scratch.autoPlayVoice = false
    },

    /** 已录态：× 删除这一段录音 */
    onRecDiscard(): void {
      this.cancelAutoPlayVoice()
      this.disposeMic()
      this.clearRecording()
      this.stopRecTimer()
      this.setData({ recTimeText: '00:00', recLevel: 0, voiceSrc: '', voiceDurMs: 0 })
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
      this.cancelAutoPlayVoice()
      this.disposeMic()
      this.clearRecording()
      this.setData({ voiceSrc: '', voiceDurMs: 0 })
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
      /**
       * ⭐ 用户点「提交检测」：先取消还在排队的自动播放，再立即 stop 用户自己的录音，
       *    最后才响按钮点击音 —— 不能等控制器权限/门禁那一串 await 回来才停。
       */
      this.cancelAutoPlayVoice()
      const voice = this.selectComponent('#voice') as { stop?: () => void } | null
      if (voice?.stop) voice.stop()
      else this.stopAllSound()
      playButtonClick()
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

    /**
     * ⭐ confirm 态：点大按钮 = 确认战绩。
     * ⚠️ 真正的写操作在控制器（它有完整上下文与失败处理）；组件只报意图。
     * ⚠️ 请求在飞时忽略连点（控制器那边还有一道）。
     */
    onConfirm(): void {
      if (this.data.checkBusy || !this.data.checkFooterReady) return
      this.stopScoreSound()
      this.emitStateChange({ kind: 'confirm' })
    },

    /**
     * ⭐ 外部控制"确认请求在飞"（控制器在 confirmCheck 前后调）：
     *    true ⇒ 按钮转圈 + 文字换掉 + 连点被忽略。
     */
    setCheckBusy(v: boolean): void {
      const next = v === true
      if (this.data.checkBusy === next) return
      this.setData({ checkBusy: next })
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

    onVoiceError(e: WechatMiniprogram.CustomEvent<{ message?: string }>): void {
      this.emitStateChange({
        kind: 'error',
        articleId: this.data.scratch.item?.articleId ?? '',
        stage: 'record',
        message: String(e.detail?.message ?? '') || COPY.messages.common.recordingPlayFailed,
      })
    },

    /** ⭐ 头像解码完成 ⇒ 翻成"可显示"（CSS 接着做淡入） */
    onAvaLoad(e: WechatMiniprogram.CustomEvent<{ i?: number; j?: number }>): void {
      const i = Number(e.detail?.i)
      const j = Number(e.detail?.j)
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
    /**
     * ⭐ **生成一个唯一的 slide key**（用户 2026-12-07：`wx:key` 重复告警）。
     *
     * ⚠️ 不能拿 `articleId` 当 key：刷完弹回时"最后一句"会同时出现在两个 slide 上；
     *    占位屏也都共用 `__placeholder__` ⇒ `wx:key` 重复（告警 + diff 可能认错节点）。
     * ⇒ 用一个自增序号，保证任何时刻所有 slide 的 key 都不同。
     */
    nextSlideKey(): string {
      const s = this.data.scratch
      s.slideSeq += 1
      return 's' + s.slideSeq
    },

    newPlaceholder(): Slide {
      const theme = this.data.scratch.item?.theme ?? { bg: '#ffffff', fg: '#111111' }
      return {
        ...blankSlide(),
        key: this.nextSlideKey(),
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
      /** ⚠️ 用户录音走 Web Audio 旁路通道，`stopAudio()` 停不到它 */
      stopVoice()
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
