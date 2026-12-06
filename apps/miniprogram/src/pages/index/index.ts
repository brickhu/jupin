declare const __MP_BUILD_TIME__: string
import { BRAND, alignWordScores, formatScore, isEnergyPassActive, plainWordsOf, resolveTheme, themeFromHash } from '@jushuo/shared'
import { renderParts } from '../../lib/score-parts'
import { renderWordColors } from '../../lib/word-colors'
import type { ArticleCard, ArticleTheme } from '@jushuo/shared'

import {
  fetchArticleLibrary,
  fetchPlaylist,
  reportArticleViews,
  fetchArticleParticipations,
  fetchFavorited,
  fetchParticipationSubmissions,
  fetchSubmissionAudio,
  confirmSubmission,
  fetchSubmissionStatus,
  fetchTags,
  setFavorite,
} from '../../lib/api/client'
import { ensureLocalAudio, hasLocalAudio, isAudioLoading } from '../../lib/audio/standard'
import {
  currentAudioDuration,
  currentAudioSrc,
  playbackTime,
  playAudioUrl,
  setBufferingHandler,
  stopAndResetAudio,
  stopAudio,
} from '../../lib/playback'
import { ENV } from '../../config'
import { refreshMe } from '../../lib/auth'
import { fetchArticleContent } from '../../lib/content'
import { flushSeen, markArticleSeen, seenArticleIds } from '../../lib/feed-seen'
import { preloadAudio, preloadAudioNow } from '../../lib/audio/preload'
import { speak } from '../../lib/audio/tts'
import {
  hasTrack,
  pause,
  playerDurationMs,
  playerState,
  playTrack,
  resumeByUser,
  retryTrack,
  updateTrackTiming,
  stop as stopPlayer,
  subscribePlayer,
} from '../../lib/playback'
import { overlayHidden, overlayShown } from '../../lib/overlay-pause'
import { dictAudioUrl, markDictWordKnown } from '../../lib/audio/dict-audio'
import { lookupWord } from '../../lib/api/dict'
import { attachAvatarSrc } from '../../lib/cloud-file'
import { navPadTop } from '../../lib/nav'
import { ROUTES, go } from '../../lib/route'
import { newSeed } from '../../lib/playlist-queue'
import { loadPlayItemInfo, PlayItemError } from '../../lib/play-item'
import { clearNextBatch, loadNextBatch, saveNextBatch } from '../../lib/next-batch'
import { flushBehaviors, trackPause, trackSkip } from '../../lib/behaviors'
import { relTimeText } from '../../lib/time-text'
import { ensureParticipation, refreshParticipation } from '../../lib/participation'
import { ensureStats } from '../../lib/stats'
import type { RecordState } from '../../lib/record-state'
import * as me from '../../lib/store'

/**
 * ⭐⭐ **单页滑屏（一屏一句）** —— prd §7.1。
 *
 * 首页 = 竖向 swiper：一屏就是一句的完整形态（整屏主题色 + 大字），往上滑换下一句。
 * 底部那一格是**六态**里属于"这一屏"的两态（idle / joined）；
 * recording / recorded / submitting 是**整页覆盖**（录音面板仍由 participate-flow 的弹层承担，
 * 这是本轮已知的差异，见 plan B109）。
 *
 * ## 数据从哪来
 *   · 第一屏 = `GET /api/articles/today`（每日推荐，24 小时窗口不变）
 *   · 其余   = `GET /api/articles`（未读优先 → 上线时间），滑到底续下一页
 *   · 参与状态 / 统计**一律走 store**（`lib/participation`、`lib/stats`），页面不自己存一份。
 *
 * ## ⚠️ 为什么用 swiper 而不是 scroll-view + 吸附
 * 竖向 swiper 自带"一屏一格"的手感与回弹，且 `disable-touch` 能在录音态整页锁住滑动。
 * 代价是**所有子项都在渲染树里** —— 所以这里只放轻量文本，重的东西（录音 canvas）在弹层里。
 */

/** 一屏的展示视图 —— 文案在 TS 里拼好，WXML 只负责画 */
interface Slide {
  /** 'story' = 一句；'ending' = 全部浏览完的收尾屏（放标签列表） */
  kind: 'story' | 'ending'
  /** swiper 的稳定 key（广告屏用 ad-<n>） */
  key: string
  articleId: string
  /** ⭐ 这一屏的数据还没齐（先画 loading，见同步逻辑里的说明） */
  loading: boolean
  text: string
  /** 逐词拆开（点词查释义用；与引擎的逐词下标同一套切法） */
  words: string[]
  /** 词块自身左右内边距（0.15em）换算成 rpx —— 译文/播放行要跟着它缩进才对得齐 */
  insetRpx: number
  /** 句子顶部留白（rpx）—— **跟着字号走**：字大留白大、字小留白小 */
  bodyTopRpx: number
  /** 我收藏过这一句吗（异步补；没拉到 = false） */
  fav: boolean
  /**
   * ⭐ **词与标点分开**的渲染数据（下标与 `words` 一一对应）。
   *    `lead`/`trail` = 词前 / 词后的标点，单独渲染成 inline-block ——
   *    句号、逗号不应该跟着被高亮，也不该进点词查询。
   */
  parts: { lead: string; word: string; trail: string }[]
  translation: string
  /** CEFR 标签；'' = 没难度（不画那一枚） */
  bg: string
  fg: string
  audio: { full: string; kind: 'cloud' | 'http' } | null
  durationMs: number
  participantsText: string
  /** 正文按长度挑字号（短句可以很大，长句必须收） */
  fontRpx: number
  joined: boolean
  /** ⭐ 有待确认成绩（三态里的「战绩待确认」） */
  pending: boolean
  pendingScore: number
  /** ⭐ 参与者头像（最多 5 个，译文下面那行左侧堆叠） */
  avatars: string[]
  /**
   * ⭐ **头像槽位**（用户 2026-12-06）：长度 = 需要预留的位置数（最多 4），
   * 元素为该位置的头像地址；`null` = 还没拉到（画占位圈，占住位置）。
   * ⚠️ 为什么要它：人数是异步来的，直接渲染真头像会让这一行宽度**一跳一跳**；
   *    槽位在**切句那一刻**就按人数定好，之后只换"占位圈 ↔ 真头像"。
   */
  avaItems: (string | null)[]
  /**
   * ⭐ **每个槽位的头像解码完了没有**（用户 2026-12-06：头像加透明过渡）。
   * `<image>` 在图片真正解码前是空白，直接给 opacity 0 + transition 没用 ——
   * 要靠 `bindload` 把这一位翻成 true，CSS 才会做那 240ms 的淡入。
   */
  avaLoaded: boolean[]
  /** ⭐ 「N 人朗读」文案（空 = 还没拉到人数） */
  peopleText: string
  score: number
  scoreText: string
  rank: number
  rankText: string
  /** ⭐ 收尾屏用的标签名录（其余屏为空数组） */
  tagItems: { tag: string; count: number }[]
}

/** 一次拉多少句喂给 feed */
const PAGE_SIZE = 20

/**
 * ⭐⭐ **feed 的窗口上限**（用户 2026-12-04 定：无限列表不能把内存吃满）。
 *    swiper 会把**所有**子项都渲染在树里 ⇒ 卡片无限增长 = 内存/渲染成本无限增长。
 *    超过这个数就从**队首**丢掉最老的（最近读过的这 60 句一定还在窗口里）。
 *    ⚠️ 丢掉只会影响"往上翻得更远"，不影响向后浏览——前者本来就不是主路径。
 */
const MAX_CARDS = 60

/** ⭐ 滑屏时顶栏/底部按钮开始淡出的位移阈值（px）——过了这个量就整段做一个 100%→0% 动画 */
const CHROME_FADE_PX = 40

/**
 * ⭐ 把一个词拆成「前标点 / 词 / 后标点」—— 渲染时标点单独一块。
 * ⚠️ 只把**词首/词尾**的标点拆出去；词内的撇号（Don't）与连字符保留在词里
 *    （那是拼写的一部分，不是句子标点）。
 * ⚠️ 纯标点的 token（比如破折号）会得到空 word —— 它不参与点词/高亮。
 */
function splitWord(t: string): { lead: string; word: string; trail: string } {
  const m = /^([^A-Za-z0-9']*)([\s\S]*?)([^A-Za-z0-9']*)$/.exec(t)
  if (!m) return { lead: '', word: t, trail: '' }
  return { lead: m[1] ?? '', word: m[2] ?? '', trail: m[3] ?? '' }
}

/**
 * ⭐ 空白屏基座（收尾屏用；**广告屏已删除**）。
 *
 * ⚠️ 广告位（`<ad-custom>`）在本地/大多数场景下都拉不到素材，只留下一屏空白 ——
 *    用户 2026-12-05 定：**整块信息流广告逻辑删掉**，别留"空屏等着填"。
 *    （激励视频广告是另一条链路，在能量页，与这里无关。）
 */
function blankSlide(): Slide {
  return {
    kind: 'ending',
    key: '',
    articleId: '',
    /** 收尾屏没有"数据没齐"这回事 */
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
    audio: null,
    durationMs: 0,
    participantsText: '',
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

/** ⭐ 收尾屏：全部读完之后停在这里，给一份标签列表（点一个去该分类继续读） */
function endingSlide(tags: { tag: string; count: number }[]): Slide {
  return { ...blankSlide(), kind: 'ending', key: 'ending', tagItems: tags }
}

/** participate-flow 对外暴露的那几个方法（页面通过 selectComponent 调） */
interface FlowHandle {
  open(): void
  onRedo(): void
  onConfirm(): void
  onPanelConfirm(): void
  stopRecording(): void
  playRecording(): Promise<void>
}

function themeOf(card: ArticleCard): ArticleTheme {
  return resolveTheme(card.theme, card.articleId)
}

/**
 * ⭐ 由当前卡的背景色算三团「搭配色」—— 底部渐变光用。
 *
 * ⚠️ 规则（类比 + 一个补色，不是随机彩虹）：
 *   · 两个类似色（背景色相 ∓30° / ±45°）负责和底色融在一起；
 *   · 第三团用**补色**（+180°）做一点对比，否则整团光会像底色的一层污渍。
 *   · 饱和度抬高、明度压在 0.72–0.86：背景是浅粉彩色，光要比它「亮一点点」才看得见。
 * ⚠️ 背景不是 #rrggbb（主题可能是渐变/命名色）⇒ 退回一组中性色，不抛错。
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

  /**
   * ⭐⭐ **对比度是"看不看得见"的关键**（用户 2026-12-05：还是不够明显）。
   *
   * ⚠️ 原来的取色是"和卡片同色系 + 高明度（0.72–0.86）"—— 在浅色卡上
   *    那团光与背景几乎同明度，无论 alpha 调多高都只是"一片朦胧"，看不出是光。
   * ⇒ 现在**压低明度、拉高饱和**：光比底色更深更艳，才真的能看见形状；
   *    深色卡（l < 0.4）反过来提亮，保证在任何卡上都有对比。
   */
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

  /**
   * ⭐ alpha 从 0.5 提到 0.85：这团光在**浅色卡**上原来几乎和底色同色，
   *    用户 2026-12-05 反馈"看不到"。现在三团都够亮，靠 opacity 的变化做起伏。
   */
  /**
   * ⚠️ 色相也拉开：三团分别是"偏冷 / 偏暖 / 补色"，否则同色系三团糊成一片。
   */
  return [css(hue - 70, s2, l2, 0.92), css(hue + 80, s2, l2, 0.88), css(hue + 200, s2 * 0.95, l2, 0.9)]
}

/**
 * ⭐ 分数拆成「整数 / 小数」两段（小数小一号，照设计稿）。
 * ⚠️ `formatScore` 会给 "—"（没有分）—— 那种情况整段塞进整数位，不做拆分。
 */
function scoreParts(text: string): { scoreInt: string; scoreDec: string } {
  const t = String(text ?? '')
  const dot = t.indexOf('.')
  if (dot < 0) return { scoreInt: t, scoreDec: '' }
  return { scoreInt: t.slice(0, dot), scoreDec: t.slice(dot) }
}

/** 分项进度条宽度（0–100）；非数就当 0，别把 NaN 写进 style */
function clampPct(v: number): number {
  const n = Number(v)
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0
}

function mmss(ms: number): string {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const mm = Math.floor(total / 60)
  const ss = total % 60
  return (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss
}

function newScratch() {
  return {
      offset: 0,
      /** ⭐ 续页失败是否已经自动重试过一次（避免网络真断时堆请求） */
      loadMoreRetried: false,
      seen: {} as Record<string, true>,
      /** ⭐ 这一次手势里顶栏/底部按钮是否已经淡出过（防止重复触发动画） */
      chromeFaded: false,
      /** ⭐ 落屏后恢复透明度的兜底定时器 */
      chromeTimer: null as ReturnType<typeof setTimeout> | null,
      viewTimer: null as ReturnType<typeof setTimeout> | null,
      unsub: null as null | (() => void),
      destroyed: false,
      /** 续页在飞（连划到尾部时别打两次） */
      loadingMore: false,
      /** 首屏在飞（重试连点 / 换分类并发时别打两次） */
      loadingFirst: false,
      /**
       * ⭐⭐ **播放列表 / 队列**（用户 2026-12-05 定）。
       * ⚠️ 这些字段必须在**工厂里**声明：漏了就是运行时
       *    `Cannot read properties of undefined (reading 'push')`（滑动时踩过）。
       */
      /** 本次会话的推荐 seed（同会话不变 = 翻页不漂移；冷启动换新 = 每次一批新句） */
      playlistSeed: '',
      /** 当前批次的游标（补货用） */
      playlistCursor: '',
      /** 下一批游标；null = 到底 */
      playlistNext: null as string | null,
      /**
       * ⭐ **最近一批新句的第一句**（`articleId`）—— 双击顶栏回到这里。
       * ⚠️ 用 id 不用下标：窗口裁剪会丢掉队首，下标会跟着漂。
       */
      latestId: '',
      /** 还没上报的"刷到"（攒一批再发，别每屏一次请求） */
      pendingViews: [] as string[],
      /** ⭐ 首屏自动播是否已经试过一次（只试一次，失败也不重试） */
      autoplayed: false,
      /** ⭐ 当前这一屏是第几次进入（判断"真的换屏了"才算停留时长） */
      slideAtId: '',
      /** ⭐ 进入当前屏的时刻（毫秒） */
      slideAt: 0,
      /** 播放器状态订阅的取消函数 */
      unsubPlayer: null as null | (() => void),
      /** 每句"我的录音"地址缓存（拿过一次就不再问） */
      /** dock 上一次的签名（句子 + 状态 + 分数）：真的变了才播动画 */
      dockSig: '',
      /** ⭐ 翻屏已发生、等动画结束后再开播（见 onSwiperAnimFinish） */
      pendingPlay: false,
      /**
       * ⭐ **这一句的词块边界**（逐词高亮用）。
       *
       * · `starts` = 逐词时间戳（毫秒）；为 `null` 时用 `fracs`（0–1 的相对落点）
       * · 判据只有一条：`currentTime < 落点 × (duration)` ⇒ 这个词 50%
       * · `src` 用来确认"播放器里装的还是这一条"
       *
       * ⚠️ 不需要时长数据、不需要预建表：`duration` 由播放器在播放时报上来。
       */
      hl: null as null | {
        articleId: string
        src: string
        starts: number[] | null
        fracs: number[]
        count: number
        levels: number[]
        frameMs: number
        durationMs: number
        logged: boolean
        toasted: boolean
      },
      /** 每句的逐词时间戳 + 响度包络（拿过一次就记住；null = 这句没有） */
      timing: {} as Record<string, { starts: number[]; frameMs: number; levels: number[] } | null>,
      /** 每句收藏状态（异步拉过就记住） */
      fav: {} as Record<string, boolean>,
      /** 每句**最新 5 个**参与者的头像（带抓取时间；超过 TTL 会重拉） */
      avatars: {} as Record<string, { at: number; list: string[] }>,
      /** 录音计时器（页面级四态的计时显示） */
      recTimer: null as ReturnType<typeof setInterval> | null,
      /** ⭐ 下一批预取是否在飞（防止 onHide 连点重复请求） */
      prefetchingNext: false,
      /** ⭐ 占位屏用的主题（锁定打开时按 id 算出来，见 placeholderSlide） */
      placeholderTheme: null as ArticleTheme | null,
      /** ⭐ 已经解码过的头像 URL（避免每次重建 slides 都重新淡入一次） */
      avaLoadedUrls: {} as Record<string, true>,
      /** ⭐ 换屏后被强制先走一次 loading 的句子 id（见 syncSlides 里的说明） */
      forceLoadingId: '',
      /** ⭐ 连续跳过次数：一句加载失败会自动滑到下一句，但最多连续跳 3 次（防止屏幕狂滑） */
      skipFails: 0,
      recStartedAt: 0,
      /** 抹除确认框是否已经开着（防重入） */
      discardModalOpen: false,
      /** 正在「重录」：清掉旧录音到新录音开始之间，忽略 try 的状态回退 */
      redoPending: false,
      /** 播放序号：stopAllSound 时自增，作废在飞的取音 */
      soundSeq: 0,
      /**
       * ⭐ 确认后**留在 pb 态**（用户 2026-12-03 定）。
       *    flow 确认完会 restore 一次，那次会抛 try/retry ⇒ 不加这个标记会被拽回浏览态。
       */
      pbHold: false,
      /** 能量环正在做数值动画（期间不接受 store 的直接覆盖） */
      animatingEnergy: false,
      energyTimer: null as ReturnType<typeof setInterval> | null,
      /**
       * ⭐ 正在滑屏（用户手指在 swiper 上）。
       *    ⚠️ 这期间**禁止** syncSlides 去 setData(`active`/`slides`)：
       *       音频、参与状态的回包会让 setData 重刷 swiper，而 current 还绑着 active
       *       ⇒ swiper 被拽回旧屏 → 又触发 change → 反复横跳的死循环（真机实测）。
       */
      swiping: false,
      /** ⭐ swiper 的真实 current（bindchange 回传）—— 算 slides 时用它，不用可能滞后的 data.active */
      swiperIdx: 0,
      /** ⭐ 收尾屏的标签是否在拉取中 */
      tagsLoading: false,
      swipeTimer: null as ReturnType<typeof setTimeout> | null,
      /** 滑屏期间被挡下的那次同步，等手指抬起后补一次 */
      pendingSync: false,
      /** flow 已经为哪些句子报过（非 checking 的）状态 —— 就绪判据之一 */
      flowStates: {} as Record<string, true>,
      /** 骨架兜底计时器（状态一直不齐也不能永远骨架） */
      dockSkeletonTimer: null as ReturnType<typeof setTimeout> | null,
      /** checked 态这一把的逐词分数（点词弹层用） */
      checkWordScores: [] as { word?: string; score: number; dp?: string }[],
      /** 窗口尺寸缓存（算字号用，避免每张卡都取一次） */
      win: undefined as WechatMiniprogram.WindowInfo | WechatMiniprogram.SystemInfo | undefined,
      /** 这一句我最好那把**有没有录音**（没有就别去取地址，接口会 404） */
      /** 这一批句子的原始卡片（同步 store 时要拿 text/theme 等不变字段） */
      cards: [] as ArticleCard[],
  }
}

Page({
  data: {
    brand: BRAND,
    navTop: 0,
    /** 录音状态行：与微信胶囊按钮**垂直居中对齐**（top / height 取自胶囊 rect） */
    rcHeadTop: 0,
    rcHeadH: 44,
    /** 排行榜抽屉的固定顶边（胶囊底边 + 8px） */
    /** 排行榜抽屉的**固定高度**（px）—— 顶边到屏幕底部，内容自己滚动 */
    slides: [] as Slide[],
    active: 0,
    /** 正在播 / 正在取音的那一句的**标准音** */
    playingId: '',
    loadingId: '',
    /**
     * 正在播 / 正在取音的那一句的**我的录音**（joined 横条左边那颗）。
     * ⚠️ 与标准音是**两个独立状态**：一次只响一路，但界面上各管各的图标 ——
     *    否则点「听原声」会把「听我读的」也点亮（用户 2026-11-28 报的）。
     */
    playingMine: '',
    /**
     * 整页覆盖态：'' = 不盖；'recorded' = 已录待提交；'submitting' = 提交中。
     * ⚠️ recording 由 participate-flow 的弹层承担（本轮差异）。
     */
    overlay: '' as '' | 'recorded' | 'submitting',
    /** 覆盖态要用的样式（跟着当前那一屏的主题走） */
    activeBg: '#ffffff',
    activeFg: '#131311',
    /** 当前这一屏的句子内容（覆盖态要画同一句） */
    activeId: '',
    activeText: '',
    activeTrans: '',
    activeParticipants: '',
    activeStdMs: 0,
    activeBest: -1,
    /** 传给 participate-flow 的那几个入参（显式字段，别在 WXML 里算下标） */
    flowArticleId: '',
    flowText: '',
    flowStdMs: 0,
    flowBest: -1,
    overlayDur: '00:00',
    overlayScore: -1,
    /** 当前这一句的流程状态（participate-flow 回传） */
    flowState: 'try' as RecordState,
    flowScore: -1,
    flowDuration: 0,
    loadingFeed: true,
    feedError: '',
    hasMore: true,
    /** 身份确认中（点胶囊那一下可能等几秒，不能让按钮毫无变化） */
    starting: false,
    /** 底部固定 dock：跟着当前这一屏变，换屏时播一次入场动画 */
    dockJoined: false,
    /** 操作按钮下方那一行：难度 + 参与人数 */
    /** 底部「28 人参与」前面那摞头像（前 4 个） */
    dockScoreText: '',
    /**
     * ⭐ 分数滚动（纯 CSS）：每一位的目标数字。
     * `h/t` 为 -1 表示"这一位不显示"（比如 9.8 没有十位/百位）。
     * `d` 是十分位；`showDot` 控制小数点。
     */
    dockScore: { h: -1, t: -1, o: 0, d: 0, showDot: true },
    /** ⭐ 0–9 的竖条内容（静态常量，WXML 里 `wx:for` 用） */
    rollDigits: ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
    dockRankText: '',
    /** 「位列」拆成三段：名次数加粗、其余 50% 透明 */
    dockRankNum: '',
    dockRankTotal: '',
    dockFg: '#131311',
    dockBg: '#ffffff',
    /** 点词释义的底部弹层 */
    /** ⚠️ `wi` = 这个词在句子里的下标（算标准音那一段要用它） */
    /**
     * 词卡：`meaning` 保留一句话（兼容老展示），`dict` 是**完整词典信息**
     * （音标 / 全部义项 / 双语例句，见 lib/api/dict）。
     */
    wordSheet: {
      visible: false,
      text: '',
      ipa: '',
      meaning: '',
      tip: '',
      wi: -1,
      dict: { usphone: '', ukphone: '', senses: [] as string[], sents: [] as { en: string; zh: string }[], loaded: false },
    },
    /** checked 态：点词弹层（讯飞逐词结果） */
    checkWordSheet: {
      visible: false,
      /** ⚠️ 这个词在句子里的下标（算标准音那一段要用它） */
      wi: -1,
      word: '',
      ipa: '',
      meaning: '',
      score: -1,
      dp: '',
      stress: '',
      levelClass: '',
      /** ⭐ 读不准的具体音素（如 /θ/ /s/）—— 引擎检出时才有 */
      badPhones: [] as string[],
      /** 这个词在**我这一遍录音**里的起止（毫秒），用于「听我这一遍」 */
      startMs: 0,
      endMs: 0,
    },
    /** 刚出分那一把的提交 id（播放「我这一遍」的录音用） */
    checkSubmissionId: '',
    /** ⭐ 待确认出分面板（底部滑入，覆盖在当前状态上） */
    checkPanel: { visible: false },
    /** 面板主按钮文案：「更新战绩：85.9 → 98.9」/「保留战绩：98.9」 */
    checkPanelBtn: '',
    /** 面板里的逐词着色（与正文分开，正文在面板背后） */
    checkPanelViews: [] as { i: number; text: string; cls: string }[],
    /** 面板头部时长 */
    checkPanelDur: '',
    /** 这一把录音时长（毫秒）—— pb 顶部声音按钮显示 00:23 */
    checkDurMs: 0,
    /** pb 态的一句提示（位列 / 距前一位还差几分） */
    pbRankText: '',
    /** 距离前一位还差几分（出分时服务端给） */
    gapToPrev: 0,
    /**
     * ⭐ 带 `?articleId=` 进来时的锁定句（分享链接 / 外部跳转用）。
     *    非空 ⇒ 只放这一屏，不加载推荐流，也不让滑走。
     */
    lockedId: '',
    /** 原生信息流广告位（空 = 不插广告） */
    /** 底部渐变光的亮度（0–1，来自响度包络）；没有包络时用呼吸动画兜底 */
    npLevel: 0.55,
    /** 底部渐变光的三团颜色（由当前卡背景色算出来） */
    glowColors: ['rgba(168,140,255,0.9)', 'rgba(96,214,168,0.85)', 'rgba(110,170,255,0.88)'],
    npBreath: true,
    /** ⭐ 原声是否**暂停**（保留位置，再点从暂停处继续） */
    paused: false,
    /** 当前停在一屏广告上（底部 dock / 自动播原声都要让开） */
    /** 当前停在一屏广告上（底部 dock / 自动播原声都要让开） */
    /** ⭐ 当前停在收尾屏（全部浏览完）—— dock 也不出现 */
    onEnding: false,
    /**
     * ⭐ 顶栏 / 底部按钮区的透明度。
     *    · 首屏从 0 开始：加载完成后 0% → 100% 过渡进来（用户 2026-12-04 定）；
     *    · 滑屏时跟手淡出，落屏后再淡回 100%。
     */
    /**
     * 顶栏 / 底部按钮的透明度 —— **唯一来源是 applyChrome()**。
     * 初值 0：首屏加载中不画按钮（避免"先闪一下再淡入"）。
     */
    chromeOpacity: 0,
    /** ⭐ 透明度是否走过渡（拖拽中 false，落屏后 true） */
    chromeAnim: true,
    /**
     * ⭐ 只在**裁剪窗口**时改变的 swiper 目标下标（其余时候不动）。
     *    ⚠️ 不要把它和用户滑动联动：那样每次 setData 都会把 swiper 拽回去（横跳）。
     */
    swiperJump: 0,
    /** ⭐ 原声播放时的逐词高亮：当前读到第几个词（-1 = 没有） */
    activeWordId: '',
    activeWord: -1,
    /**
     * ⭐⭐ **词块样式的判据（用户 2026-12-04 定）**：
     *     `npArticle === item.articleId && npMs > 0 && npMs < 该词的落点` ⇒ 半透，否则一律 100%。
     * ⚠️ 换页那一刻必须**立刻**把它们清空（`npMs = 0`）—— 否则第二页会拿上一句的进度
     *    去判词块（用户报的"没有重置 currentTime"）。
     */
    /**
     * ⭐⭐ **词块样式的唯一依据**（用户 2026-12-04 定）：
     *    默认全部 100%；只有「播放器装的正是这一句」且「currentTime < 该词时间戳」⇒ 该词 50%。
     *    这里直接给**每个词一个布尔值**，视图不做任何计算。换页/停播清空 ⇒ 全部 100%。
     */
    /** 当前连的环境（空态里显示 —— 「句库是空的」与「连错环境」在这里一眼可分） */
    envName: ENV as string,
    /** ⭐ 列表侧是否还在加载（与 playLoading 分开，只用于文案区分） */
    feedLoading: true,
    /**
     * ⭐ **原声加载/播放失败的人话原因**（空 = 正常）。
     * ⚠️ 与 `feedError`（句库列表拉不到）是两件事：一个是"没有句子"，一个是"有句子但没声音"。
     */
    audioError: '',
    /** ⭐ 首屏失败的具体原因（小字）；大标题固定是「句库加载失败」 */
    feedDetail: '',
    /** ⭐ 候选池总数（服务端给的 `total`）—— 结束屏用它说明"库里有几句" */
    poolTotal: 0,
    /** ⭐ 队列里有几句（去重后）—— 与 `poolTotal` 对不上就是补货/去重的问题 */
    queueCount: 0,
    /** ⭐ 正在等整条缓冲完（词块做呼吸，且不置灰） */
    npBuffering: false,
    /** ⭐ pb 顶部录音的可播地址（**来自参与记录**，服务端已解析好） */
    checkAudioSrc: '',
    /** ⭐ 待确认面板的确认按钮正在请求 */
    checkPanelBusy: false,
    /** ⭐ 当前屏的标准音还在取（显示系统底色 + 居中 spinner） */
    slideLoading: false,
    /** ⭐ 音频没就绪时锁住滑动（只在动画结束后置上，避免中途切断手势造成回弹） */
    /**
     * ⭐ 点「已参与」那颗胶囊弹出的战绩面板（设计图右侧）。
     *    ⚠️ 数据来自这一句**最好那把**的提交结果（words / dimensions / durationMs），
     *       所以打开时要拉一次；拉不到就只显示分数和名次，不编造分项。
     */
    joinedPanel: {
      visible: false,
      loading: false,
      /** 分数：整段给 score-card（组件内部拆整数/小数） */
      scoreText: '',
      scoreInt: '',
      scoreDec: '',
      rankText: '',
      durationText: '',
      dims: [] as { label: string; pct: number }[],
      wordViews: [] as { i: number; text: string; cls: string }[],
      /** ⭐ 用户声音播放（user-voice）要的被采纳提交与时长 */
      submissionId: '',
      durMs: 0,
      hasAudio: false,
    },
    /** ⭐ 当前分类（空 = 全部）；标题跟着它走 */
    category: '',
    navTitle: BRAND.name as string,
    /** 分类选择浮层 */
    catVisible: false,
    catLoading: false,
    cats: [] as { tag: string; count: number }[],
    /**
     * ⭐ 本会话里刚提交、还在等结果（只由"刚点 ✓"置上）。
     *    与"进页面补问上一次"分开：后者也是 checking，但**不该**弹整页 loading。
     */
    submitting: false,
    /**
     * ⭐ 录音→检测四态（用户 2026-12-01 定）：
     *   idle → recording（点录音）→ recorded（录完）→ checking（提交）→ checked（出分）
     * ⚠️ 状态只在**当前页面生命周期**里有效：卸载时丢弃未提交的录音（见 onUnload）。
     */
    phase: 'idle' as 'idle' | 'recording' | 'recorded' | 'checking' | 'pb',
    /** ⭐ 顶部「用户声音」按钮的来源（本机录音 / 已提交那一段）与时长 */
    voiceSrc: '',
    voiceSubmissionId: '',
    voiceDurMs: 0,
    /** 导航头像外圈的能量环（0–100） */
    energyPct: 0,
    /** 头像旁小字：连战天数（如 `5🔥`） */
    /** ⭐ 连胜天数（导航条上「火焰 + 数字」，见 nav-bar 的 streakDays/streakDone） */
    streakDays: 0,
    /** ⭐ 今天是否已经参与过（决定火焰灰/彩） */
    streakDone: false,
    /**
     * ⭐ 首屏是否就绪（第一批列表 + S1 的音频都好了才放行滑屏）。
     *    未就绪时显示「spinner + 句子正在加载中」。
     */
    feedReady: false,
    /** 录音中：当前说话强度（0–1，来自麦克风帧；模拟器无帧 ⇒ 恒 0 ⇒ 不画光） */
    recLevel: 0,
    /** 录音计时（mm:ss） */
    recTimeText: '00:00',
    /**
     * ⭐ 底部按钮的**状态是否已就绪**（参与记录 + flow 恢复都到齐）。
     *    未就绪时先画骨架，避免「录音按钮 → 最佳战绩 → 待确认」连续闪变。
     */
    dockLoading: true,
    /** ⭐ 这一句的 5 份数据齐了没有（底部条只画确定的状态，见 WXML 的说明） */
    dockReady: false,
    /**
     * ⭐ 「待确认测评」胶囊上的分数（空 = 不显示）。
     *    上次出分后没点确认就退出 ⇒ 下次回来停在句子浏览态，
     *    底部换成这颗胶囊（点它才进 checked 面板）。
     */
    dockPendingText: '',
    /** checking 态的备注：消耗 + 剩余能量（提交后从 /me 读到新的余额） */
    checkEnergyText: '',
    /** 出分卡：这一把的分 / 前高 / 四维 / 是否超越 */
    checkScore: -1,
    checkScoreText: '',
    checkPrev: -1,
    checkDims: [] as { key: string; label: string; value: string; pct: number }[],
    checkHint: '',
    /**
     * ⭐ 出分态：这份分数属于**哪一句**（`articleId`）—— 分数卡与逐词上色都按它过滤。
     * ⚠️ 不能用「现在是不是 checked」当代替：swiper 里所有屏都在，不过滤会让
     *    每一屏都冒出一张分数卡（补问上一次出分时尤其明显）。
     */
    checkArticleId: '',
    /** ⭐ 出分态：逐词上色的类，下标与当前这句 `parts` 一一对应；空数组 = 不上色 */
    checkWordCls: [] as string[],
    /** 录音/已录态：整句 IPA（放在译文的位置） */
    activeIpa: '',
  },

/**
 * ⭐⭐ **每个页面实例一份 scratch**（`Page({…})` 上的对象是**实例之间共享**的，见下）。
 *
 * ⚠️⚠️ 为什么必须是工厂：以前 `scratch` 直接写在 `Page({...})` 的配置里 ——
 *    那个对象**在多个页面实例之间是同一个引用**。于是：
 *      · 离开首页时 `onUnload` 把 `scratch.destroyed = true`；
 *      · 再进来（比如从排行榜返回）新实例拿到**同一个对象**，`destroyed` 还是 true；
 *      · `syncSlides` / `appendCards` 里的 `if (destroyed) return` 全部命中
 *        ⇒ **一句都加载不出来**，而且不报错；
 *      · 旧实例卸载时那个对象可能已被换掉 ⇒ `Cannot set properties of undefined`。
 *    ⇒ 每次 `onLoad` 调一次这个函数，实例之间彻底隔离。
 */

  onLoad(options?: Record<string, string | undefined>) {
    /** ⭐ 每个实例一份 scratch（见 newScratch 的说明：配置上的对象是共享的） */
    this.scratch = newScratch()
    /**
     * ⭐⭐ **第一帧就要有句子面板**（用户 2026-12-06：点进来不能白屏）。
     *    队列此刻还是空的 ⇒ `syncSlides()` 会放一条**占位 loading 屏**，
     *    playlist / loadPlayItemInfo 的等待都画在它上面。
     * ⚠️ 必须在任何 await 之前：晚了就会先闪一下白屏再出转圈。
     */
    this.syncSlides()
    /**
     * ⭐⭐ **本页只是全局播放器的一个视图**（用户 2026-12-05 定）。
     *
     * 播放态（playing / paused / 唱到第几个词）全部由 `lib/player` 持有；
     * 这里只做一件事件：**把状态镜像到 data** 供 WXML 渲染歌词。
     * ⚠️ 不再自己去读 `onTimeUpdate` / 起定时器 —— 那两套正是"跳页全实""暂停变停止"的来源。
     */
    this.scratch.unsubPlayer = subscribePlayer((st) => {
      if (this.scratch.destroyed) return
      const playing = st.status === 'playing' || st.status === 'paused' || st.status === 'loading'
      const patch: Record<string, unknown> = {
        activeWord: st.words > 0 && st.status !== 'idle' ? st.wordIndex : -1,
        paused: st.status === 'paused',
      }
      /** 只有"这一句"才点亮；别的句子/空状态一律清掉（词块回到 100%） */
      patch.playingId = st.status === 'playing' || st.status === 'paused' ? st.articleId : ''
      /**
       * ⚠️⚠️ **这里不能 setData**（用户 2026-12-05 的坑）：
       *    后面还会往 `patch` 里补 `npLevel` / `slideLoading` 等，
       *    提前发出去等于**后半段全丢**（表现：loading 卡住、渐变光不动）。
       * ⇒ 所有字段都算完，末尾一次 setData。
       */
      /**
       * ⭐⭐ **播放器的曲目 = 屏幕上显示的句子**（用户 2026-12-05 定：
       *    「播放的音频决定字幕和 theme」）。
       *
       * ⚠️ 只在**播放中 / 暂停中**对齐：换句的过程中 `stop` 会让曲目瞬间变成空，
       *    那时不该反过来把屏幕拽走。
       * ⚠️ 用 `slides[active].articleId` 比较而不是 `activeId`：后者由 `syncSlides` 稍后写入，
       *    拿它比会在同一帧里反复跳。
       */
      const shown = this.data.slides[this.data.active]
      const shownId = shown && shown.kind === 'story' ? shown.articleId : ''
      if ((st.status === 'playing' || st.status === 'paused') && st.articleId && st.articleId !== shownId) {
        const idx = this.data.slides.findIndex((x) => x.kind === 'story' && x.articleId === st.articleId)
        if (idx >= 0) this.jumpTo(idx)
      }
      /**
       * ⭐⭐ **页面 loading 只认播放器状态**（用户 2026-12-05 定）。
       *    loading / buffering = 还在路上；playing / paused = 已经有声音了。
       * ⚠️ `playing` 时顺手把 `slideLoading` / `npBuffering` 清掉 ——
       *    它们是辅助标志，任何一个没清都会让页面永远停在 loading（已踩）。
       */
      /**
       * ⭐ 整页 loading **不跟音频走**（用户 2026-12-05 定案）：
       *    换屏时**这一屏自己**就是 loading 屏（系统底色 + 转圈），
       *    音频就绪后正文淡入、底色过渡到主题（见 WXML 的 .sl-load 与 .sl-body-in）。
       */
      /** ⚠️ 两种 loading 分开显示：一张截图就能看出卡在"列表"还是"音频" */
      patch.feedLoading = !this.data.feedReady || this.data.loadingFeed
      if (st.status === 'playing' || st.status === 'paused') {
        patch.slideLoading = false
        patch.npBuffering = false
      }
      /** ⭐ 音频失败 = 界面上要有的状态（不是只写 console） */
      const audioError = st.status === 'error' ? st.error || '原声加载失败' : ''
      if (this.data.audioError !== audioError) this.setData({ audioError })
      /**
       * ⭐⭐ **渐变光跟拍**：响度由**播放器**按播放位置从包络里取（见 lib/player 的 ticker），
       *    页面只做映射。⚠️ 以前页面自己起 40ms 定时器读 `scratch.timing`，
       *    但换屏/命中缓存等路径下那条缓存可能没有 ⇒ 永远读不到 ⇒ "光不跟声音动"。
       */
      if (st.status === 'playing') {
        /**
         * ⚠️⚠️ **没有包络就别画"跟着响度走"的静态暗光**（用户 2026-12-05：光不生效）。
         *    很多句子没有生成响度包络（`content/audio/<id>.json` 缺 levels），
         *    那时 `level` 恒为 0 ⇒ 光停在最暗的一档，看起来就是"不动"。
         * ⇒ 没有包络 ⇒ 交给呼吸动画（`np-glow-breath`，0.3→1 循环），至少是"在动"的。
         */
        patch.npBreath = !st.hasEnvelope
        /**
         * ⭐ **响度 0 ⇒ 透明度 0**（用户 2026-12-05 定）：
         *    静音/停顿处那团光应当**完全消失**，而不是留一个最小值在那儿亮着。
         * ⚠️ 仍然开方（`sqrt`）而不是线性：语音包络的峰值很尖，
         *    线性映射会让一句话里大部分时间都几乎看不见光。
         *    ⚠️ 开方后 0 仍然是 0 —— 满足"响度 0 ⇒ 0%"。
         */
        patch.npLevel = Math.round(Math.sqrt(Math.max(0, Math.min(1, st.level))) * 100) / 100
      }
      /** ⭐ 所有字段算完，**一次** setData（见上面那条说明） */
      this.setData(patch)
      /**
       * ⭐ **play 事件 ⇒ 顶栏 / 底部一定显示**（用户 2026-12-05 定）：
       *    手滑淡出之后只要声音起来了，就把它拉回 100%；
       *    已经 100% 的话这一步没有任何视觉变化。
       */
      if (st.status === 'playing') this.scratch.chromeFaded = false
      this.applyChrome()
    })
    /**
     * ⭐ **缓冲中**：整块词区做 50%↔100% 呼吸，且**不进入逐词置灰**
     *    （还没下完就置灰，会和"读到哪"混在一起，看不出到底是在等还是没读到）。
     */
    setBufferingHandler((b) => {
      if (this.scratch.destroyed) return
      if (this.data.npBuffering !== b) this.setData({ npBuffering: b })
    })
    /**
     * ⚠️ 首屏硬兜底：无论列表/音频/身份卡在哪一步，**最多 8s** 必须撤掉
     *    「句子正在加载中」，让用户看到内容或错误态 —— 不能永远停在那句话上。
     */
    setTimeout(() => {
      if (this.scratch && !this.scratch.destroyed && !this.data.feedReady) {
        /**
         * ⚠️⚠️ **兜底放行时必须说真话**：原来只撤加载态、不给 `feedError`，
         *    于是空态会显示默认那句「句库里还没有句子」——
         *    而真实情况往往是**请求还在路上 / 卡住了**（用户 2026-12-04 报的就是它）。
         *    ⇒ 还在加载 ⇒ 说"加载超时，点重试"；真的加载完且没句子 ⇒ 才说句库空。
         */
        const stillLoading = this.data.loadingFeed
        this.setData({
          feedReady: true,
          ...(stillLoading ? { feedError: '句库加载失败，点重试', loadingFeed: false } : {}),
        })
        this.applyChrome()
      }
    }, 8000)
    /**
     * ⭐ 把**本机记住的「刷过的句子」**灌进 `seen`：
     *    · appendCards 据此去重（刷过的不会再插回来）；
     *    · 窗口裁剪（MAX_CARDS）只丢内存里的卡片，不丢这份记录。
     */
    this.scratch.seen = seenArticleIds()
    this.scratch.unsub = me.subscribe(() => this.syncSlides())
    let rcHeadTop = 0
    let rcHeadH = 44
    try {
      const rect = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null
      if (rect && rect.height > 0 && rect.top > 0) {
        rcHeadTop = rect.top
        rcHeadH = rect.height
      }
    } catch {
      /* 取不到就用 navTop-44 / 44 的兜底 */
    }
    const navTop = navPadTop()
    /**
     * ⚠️ 胶囊 rect 在部分环境返回 0（模拟器/老基础库）—— 高度为 0 会把状态行裁没，
     *    所以 top/height 都做兜底。
     */
    this.setData({
      navTop,
      rcHeadTop: rcHeadTop > 0 ? rcHeadTop : Math.max(0, navTop - 44),
      rcHeadH: rcHeadH > 0 ? rcHeadH : 44,
    })
    /** ⭐ 首页支持 `?articleId=`（锁定到这一句）；没有参数就是正常的推荐流 */
    const lockedId = typeof options?.articleId === 'string' ? options.articleId : ''
    if (lockedId) {
      this.setData({ lockedId })
      void this.loadLocked(lockedId)
      return
    }
    void this.loadFirst()
  },

  /**
   * ⭐ **带 `?articleId=` 进入**：把这一句放到**第一屏**，后面照常接推荐流
   *    （用户 2026-11-29 定：进来要停在这一句，但上下滑动照样能刷别的 —— 跟抖音一样）。
   * ⚠️ 用详情接口（`fetchArticleContent`，会话缓存）而不是句库查询 ——
   *    按 id 取单句只有详情这一条路。
   * ⚠️ 拿不到（句子下架 / id 写错）⇒ 给"看今日推荐"的出口，别把人锁在一张错误卡上。
   * ⚠️ 推荐流拉失败**不影响**这一句：至少把指定的那句显示出来。
   */
  async loadLocked(articleId: string) {
    /**
     * ⭐⭐ **锁定打开也走同一套 loading**（用户 2026-12-06）：
     *    · 状态先锁到"句子 loading"（`slideLoading` + `forceLoadingId`），底部透明度 0；
     *    · 数据走**统一入口** `loadPlayItemInfo`（详情 + 音频 + 参与 + 统计，逐层查缓存）；
     *    · 齐了之后由 `playSlide` 揭开 → 同样的 0% → 100% 主题过渡。
     *
     * ⚠️ 以前这里直接 `fetchArticleContent` + 立刻 `feedReady`，于是"点句子进来"
     *    没有任何 loading，也没有主题过渡 —— 与滑动进入是两种观感。
     */
    this.setData({ loadingFeed: true, feedError: '', slideLoading: true, dockReady: false, dockLoading: true })
    this.scratch.forceLoadingId = articleId
    /** ⭐ 占位屏就用这一句的主题（纯函数，不需请求） */
    this.scratch.placeholderTheme = themeFromHash(articleId)
    /**
     * ⭐⭐ **先把"这一句的 loading 面板"画出来**（用户 2026-12-06：点进来是白屏）。
     *
     * 白屏的原因：这条路径要等 `feedReady` 才有 `slides`，而 `slides.length===0` 时
     * 页面只剩全屏 loading（白底）—— 用户看到的就是"白屏"，不是句子面板的 loading。
     *
     * ⇒ 先用 `themeFromHash(articleId)`（纯函数，**不需要请求**）铺一条占位卡：
     *    它带着正确的主题色、`loading:true`，于是第一帧就是"这张卡的 loading 屏"。
     *    真正的数据到了再由 appendCards 覆盖。
     */
    this.scratch.seen = {}
    this.scratch.cards = []
    this.appendCards(
      [
        {
          articleId,
          text: '',
          translation: '',
          difficulty: null,
          tags: [],
          audio: null,
          theme: themeFromHash(articleId),
        } as ArticleCard,
      ],
      { force: true },
    )
    this.setData({ feedReady: true })
    this.applyChrome()
    let locked: ArticleCard
    try {
      /** ⭐ 统一入口：详情/音频/参与/统计一次拉齐（缓存命中就零请求） */
      const info = await loadPlayItemInfo(articleId)
      const d = info.detail
      locked = {
        articleId: d.id,
        text: d.text,
        translation: d.translation,
        difficulty: d.difficulty,
        tags: d.tags,
        audio: d.audio,
        theme: d.theme,
      }
    } catch (err) {
      this.setData({ loadingFeed: false, feedError: (err as Error).message || '这一句打不开', feedReady: true })
      return
    }

    const cards: ArticleCard[] = [locked]
    /**
     * ⭐⭐ **指定句打开 = 用 `lockId` 生成一条围绕它的队列**（用户 2026-12-05 定）。
     *
     * ⚠️ 不再"今日推荐 + 最新上线"拼一条（那是两套推荐并存的做法）：
     *    现在只有一条管线 —— 播放列表；`lockId` 保证点进来那一句**置顶且不移位**。
     * ⚠️ 新 seed：这属于"换了一条队列"，与上一次浏览的队列无关。
     */
    this.scratch.playlistSeed = newSeed()
    try {
      const page = await fetchPlaylist({
        seed: this.scratch.playlistSeed,
        limit: 10,
        lockId: articleId,
        ...(this.data.category ? { tag: this.data.category } : {}),
      })
      for (const c of page.items) if (c.articleId !== articleId) cards.push(c)
      this.scratch.playlistCursor = page.cursor
      this.scratch.playlistNext = page.nextCursor
      this.setData({ hasMore: page.nextCursor !== null })
    } catch {
      this.setData({ hasMore: false })
    }

    /** 真正的卡片到了 ⇒ 用完整队列替换掉刚才那条占位卡 */
    this.scratch.seen = {}
    this.scratch.cards = []
    const batch = this.appendCards(cards)
    this.scratch.latestId = batch.firstId
    this.jumpTo(0, { loadingFeed: false })
    void this.fill()
    /** ⚠️ 同上：**不等音频**（音频在后台取，`playSlide` 自己会等它） */
    this.setData({ feedReady: true })
    this.applyChrome()
    /**
     * ⭐ 从「读过的 / 收藏的」列表点进来（`?articleId=` 锁定）⇒ **自动播这一句的原声**：
     *    用户点的那一条，进来最想先听一遍标准音（用户 2026-12-02 定）。
     */
    if (this.scratch && !this.scratch.destroyed) {
      /** ⚠️ 同上：界面展示完再开声 */
      void (async () => {
        if (await this.waitUiShown()) void this.playSlide(0, { silent: true })
      })()
    }
  },

  // ── 分类（导航标题下拉）──────────────────────────────────────
  /** 打开分类浮层（第一次打开才拉标签名录） */
  async onOpenCategory() {
    overlayShown()
    this.setData({ catVisible: true })
    if (this.data.cats.length > 0 || this.data.catLoading) return
    this.setData({ catLoading: true })
    try {
      const r = await fetchTags()
      this.setData({ cats: r.items.map((t) => ({ tag: t.tag, count: t.count })) })
    } catch {
      /* 拉不到就先只给「全部」—— 不拦住浮层 */
    } finally {
      this.setData({ catLoading: false })
    }
  },

  onCloseCategory() {
    this.setData({ catVisible: false })
    overlayHidden()
  },

  /**
   * ⭐ 选一个分类 ⇒ 标题变成分类名，整条 feed 只放这个标签的句子。
   * ⚠️ 分类切换会清掉 `?articleId=` 的锁定（那是"看某一句"，与"看某个分类"互斥）。
   */
  onPickCategory(e: WechatMiniprogram.TouchEvent) {
    const tag = String(e.currentTarget.dataset.tag ?? '')
    if (tag === this.data.category) {
      this.setData({ catVisible: false })
      overlayHidden()
      return
    }
    /** 换分类要重载整条 feed ⇒ 先停声音 */
    this.stopAllSound()
    this.setData({
      category: tag,
      navTitle: tag || BRAND.name,
      catVisible: false,
      lockedId: '',
      feedError: '',
    })
    overlayHidden()
    this.resetFeed()
    void this.loadFirst()
  },

  /** 换分类时把已加载的句子清空（否则新旧混在一条 feed 里） */
  resetFeed() {
    this.scratch.seen = {}
    this.scratch.cards = []
    this.scratch.offset = 0
    this.scratch.dockSig = ''
    /**
     * ⚠️ **swiper 的真实下标也要归零**：`syncSlides` 用的是 `scratch.swiperIdx`，
     *    只清 cards 不清它，下一次同步会把 active 算回旧下标（屏幕与声音错位）。
     */
    this.scratch.swiperIdx = 0
    this.scratch.playlistSeed = ''
    this.scratch.playlistCursor = ''
    this.scratch.playlistNext = null
    this.scratch.latestId = ''
    this.setData({ hasMore: true, slides: [], active: 0, swiperJump: 0 })
  },

  /** 锁定失败时的出口：退回正常的推荐流 */
  /** ⭐ 从"锁定某一句"退回到正常推荐流（不再是"看今日推荐"—— 今日推荐已删） */
  onUnlock() {
    this.stopAllSound()
    this.setData({ lockedId: '', feedError: '' })
    this.scratch.seen = {}
    this.scratch.cards = []
    this.scratch.latestId = ''
    this.syncSlides()
    void this.loadFirst()
  },

  /**
   * ⭐ **原声加载失败 ⇒ 重试**（用户 2026-12-05 定：一切由音频事件驱动界面）。
   * ⚠️ 曲目信息还在播放器里，所以这里不需要重新取列表，直接让播放器再播一次。
   */
  async onAudioRetry() {
    if (!hasTrack()) {
      /** 曲目都没了（比如刚换屏就被清掉）⇒ 退回"重播当前这一屏" */
      await this.playSlide(this.data.active, { silent: true })
      return
    }
    await retryTrack()
  },

  /** 锁定模式下的重试 */
  onRetryFeed() {
    if (this.data.lockedId) void this.loadLocked(this.data.lockedId)
    else void this.loadFirst()
  },

  onUnload() {
    flushSeen()
    /**
     * ⚠️ `scratch` 可能还不存在（`onLoad` 没跑完就被卸载，或老实例）——
     *    以前这里裸写 `this.scratch.destroyed = true`，直接抛
     *    `Cannot set properties of undefined`，后面的清理全被跳过（声音还在响）。
     */
    if (this.scratch) {
      this.scratch.destroyed = true
      this.scratch.unsub?.()
      this.scratch.unsub = null
      this.scratch.unsubPlayer?.()
      this.scratch.unsubPlayer = null
    }
    stopAudio()
    this.stopRecTimer()
    /**
     * ⭐ 录音状态**不跨页面生命周期**（用户 2026-12-01 定）：
     *    异常退出页面时，把这一段没提交的录音（缓存 + 本地文件）一起丢掉，
     *    下次进来回到默认的句子卡片，而不是「已录」。
     * ⚠️ 只丢"还没提交"的（recording/recorded）；已提交、正在评测的那一把在服务端，
     *    缓存里是 submissionId，丢了反而看不到结果。
     */
    if (this.data.phase === 'recording' || this.data.phase === 'recorded') {
      this.flow()?.discardRecording()
    }
  },

  onShow() {
    /**
     * ⚠️ **回来不自动续播**（用户 2026-12-05 定）：
     *    离开时原声已暂停，回到本页仍停在暂停处；继续播放只能由用户点句子空白处。
     */
    /**
     * ⭐⭐ **回来时把顶栏/底部恢复成 100%**（用户 2026-12-06：切屏回来后头和底都是 0%）。
     *
     * 原因：离开前的那次手势把 `chromeFaded` 置成了 true（透明度 0），
     * 而"恢复"只挂在**播放事件 / 落屏 / 点句子**上 —— 回来后没在播，于是没人恢复它。
     * ⚠️ 这里不是"自动续播"：只恢复**界面**，声音仍然停在暂停处等用户点。
     */
    this.restoreChrome()
    this.syncNavState()
    this.syncSlides()
    void this.fill()
  },

  /**
   * ⭐⭐ **离开页面 / 切后台时，把"下一批"备好并落盘**（用户 2026-12-06 问的"退出时预取"）。
   *
   * ⚠️ 事件选择：
   *   · 页面 `onHide`（跳二级页）—— 可靠；
   *   · App 进后台（`wx.onAppHide`）—— 也能跑，但小程序在后台几秒后网络会被挂起，
   *     所以这里只做"发出去就完"，不依赖它一定成功。
   * ⚠️ 拉的是 `playlistNext`（**还没展示过**的那一段），落进 `next-batch` 缓存；
   *    下次打开先用它秒开，再后台换新 seed 追加（落点永远是第 0 条）。
   */
  async prefetchNextBatch(): Promise<void> {
    if (!this.data.hasMore || !this.scratch.playlistNext) return
    if (this.scratch.prefetchingNext) return
    this.scratch.prefetchingNext = true
    try {
      const page = await fetchPlaylist({
        seed: this.scratch.playlistSeed,
        cursor: this.scratch.playlistNext,
        limit: 10,
        ...(this.data.category ? { tag: this.data.category } : {}),
      })
      if (page.items.length > 0) {
        saveNextBatch({ cards: page.items, seed: this.scratch.playlistSeed, cursor: page.cursor })
        /** 顺手把这批的第一句的数据备齐（下次打开就是"5 份齐全"的状态） */
        const first = page.items[0]
        if (first?.articleId) void loadPlayItemInfo(first.articleId, { preload: true }).catch(() => undefined)
      }
    } catch {
      /* 预取失败无所谓：下次打开时再拉 */
    } finally {
      this.scratch.prefetchingNext = false
    }
  },

  onHide() {
    flushSeen()
    void this.flushViews()
    void flushBehaviors()
    /** ⭐ 离开时把下一批备好（见 prefetchNextBatch） */
    void this.prefetchNextBatch()
    /**
     * ⭐ **离开本页 = 暂停，不是停掉**（用户 2026-12-05 定）：
     *    位置保留，回到本页时仍停在暂停处；**不会自动续播** —— 恢复只能点句子空白处。
     * ⚠️ 切后台也走这里 —— 后台继续出声是不对的。
     * ⚠️ 不要在这里直接 `pauseAudio()`：绕过播放器会让状态停在 `playing`。
     * ⚠️ 也不要清 `playingId`：它决定"这一句是不是当前这句"，词块的灰白全靠它。
     */
    pause()
  },

  /**
   * ⭐ **把攒下的"刷到"批量上报**（服务端据此算未读 / 复习 / 下一批推荐）。
   * ⚠️ 失败静默：上报是优化，不该打断浏览；攒的批次直接丢掉（下次再报新的）。
   */
  async flushViews(): Promise<void> {
    const ids = this.scratch.pendingViews.splice(0, this.scratch.pendingViews.length)
    if (ids.length === 0) return
    try {
      await reportArticleViews(ids.map((articleId: string) => ({ articleId })))
    } catch {
      /* 静默 */
    }
  },

  /**
   * ⭐ **回到最新**：双击顶部状态条 / 顶栏（含标题区）触发；浮动按钮已去掉。
   * ⚠️ 只认**最近一批新句的第一句**（`latestId`），且只在当前在它之前时才跳 ——
   *    已经在最新或更后面就不动，否则会把用户往回拽。
   * ⚠️ 用 id 找下标而不是记下标：窗口裁剪（MAX_CARDS）会丢掉队首，旧下标会漂。
   */
  onBackToLatest() {
    const id = this.scratch.latestId
    if (!id) return
    const at = this.data.slides.findIndex((s) => s.kind === 'story' && s.articleId === id)
    if (at <= 0 || this.data.active >= at) return
    this.jumpTo(at)
  },

  // ── 取数 ────────────────────────────────────────────────────
  async loadFirst() {
    /** 锁定模式下不走推荐流 */
    if (this.data.lockedId) return
    /**
     * ⚠️ **重入保护**：重试按钮能连点、换分类也会走这条 ——
     *    不加的话两次加载的卡片会叠在一起（同一句出现两遍）。
     */
    if (this.scratch.loadingFirst) return
    this.scratch.loadingFirst = true
    /**
     * ⚠️ **重新加载 = 清空重来**：不 reset 的话，重试/换分类会把新一页**追加**到旧卡片后面。
     *    清空的是页面里的 `cards` 与这一轮的 `seen`，**不动** storage 里那份浏览记录。
     */
    this.setData({ loadingFeed: true, feedError: '' })
    /**
     * ⭐⭐ **数据源换成播放列表**（用户 2026-12-05 定）。
     *
     * ⚠️ 一次只要 **10 条**，不预取一大串：滑到剩 3 条时再补（见 loadMore），
     *    这样用户"刚滑过去的那几下反馈"能进下一批（抖音/汽水就是这么补货的）。
     * ⚠️ 冷启动**换新 seed** ⇒ 每次打开是新的一批；同一会话内 seed 不变 ⇒ 翻页不漂移。
     * ⚠️ 分类浏览 = 召回层硬过滤（`tag`），不混入别的分类，也不做"相似标签放宽"。
     */
    /**
     * ⭐⭐ **本地优先**（用户 2026-12-06）：上次退出前备好的"下一批"如果还新鲜，
     *    先铺上 ⇒ 打开即有内容（落点仍是第 0 条），然后再拉新的一批**追加**在后面。
     * ⚠️ 只铺"下一批"（没展示过的），**不铺展示过的旧队列** ——
     *    那种快照会把落点顶到第 6 句（用户实测"只刷到 15"）。
     */
    const cached = loadNextBatch()
    if (cached && this.scratch.cards.length === 0) {
      this.appendCards(cached.cards, { force: true })
      clearNextBatch()
      this.setData({ feedReady: true, loadingFeed: false })
      this.applyChrome()
    }
    if (!this.scratch.playlistSeed) this.scratch.playlistSeed = newSeed()
    const seed = this.scratch.playlistSeed
    const cards: ArticleCard[] = []
    try {
      const page = await fetchPlaylist({
        seed,
        limit: 10,
        ...(this.data.category ? { tag: this.data.category } : {}),
      })
      /**
       * ⭐⭐ **首屏只要一批**（用户 2026-12-06：真机加载太慢）。
       *
       * ⚠️⚠️ 原来这里会**连续取 2–3 批**（凑够 14 条）再渲染 —— 每批一个 RTT，
       *    首屏白等多出 200–600ms，后面补货本来就会做这件事（滑到剩 3 条时）。
       *    ⇒ 首屏只等**第一批**，够渲染就出；剩下的交给 `loadMore`。
       */
      for (const c of page.items) cards.push(c)
      const cursor = page.cursor
      const next = page.nextCursor
      this.scratch.playlistCursor = cursor
      this.scratch.playlistNext = next
      this.setData({ poolTotal: page.total })
      /** ⚠️ `nextCursor === null` = 这个分类/池子**到底了**（分类浏览下的"读完了"） */
      this.setData({ hasMore: next !== null })
    } catch (err) {
      /** 首屏彻底失败：放行去显示错误态，不能一直停在加载中 */
      /**
       * ⭐ 首屏失败 = **句库加载失败**（用户 2026-12-05 定）。
       * ⚠️ 具体原因（`request:fail …` / `timeout`）写在下面那行小字里，
       *    大标题只给一句人话 —— 用户要的是"重试"，不是看报错原文。
       */
      this.setData({
        loadingFeed: false,
        feedError: '句库加载失败',
        feedDetail: (err as Error).message || '没连上服务器',
        feedReady: true,
      })
      this.applyChrome()
      return
    } finally {
      this.scratch.loadingFirst = false
    }
    /**
     * ⚠️ **新批次要与已铺上的旧队列去重**（同一句不能在队列里出现两次）；
     *    但"一整批都被去重"时必须强制加 —— 宁可重复，也不能空屏（见 appendCards）。
     */
    const fresh = cards.filter(
      (c: ArticleCard) => c?.articleId && !this.scratch.cards.some((x: ArticleCard) => x.articleId === c.articleId),
    )
    const batch = this.appendCards(fresh.length > 0 ? fresh : cards, { force: true })
    /** ⭐ 这一批的第一句 = 「回到最新」的落点（用 id，裁剪后下标会漂） */
    this.scratch.latestId = batch.firstId
    /**
     * ⚠️⚠️ **加载完了必须把 `loadingFeed` 关掉**（用户 2026-12-05：声音在播、页面还在
     *    「句子正在加载中」）。列表侧加载的标志只有这里能收尾：
     *    开了不关，整页 loading 就会永远挂着，而句子/声音其实一切都正常。
     */
    this.setData({ loadingFeed: false })
    /**
     * ⭐⭐ **列表一到就出画面**（用户 2026-12-06：真机加载太慢）。
     *
     * ⚠️⚠️ 原来首帧被"音频下载"卡住：`feedReady` 只在音频预取（最多 3s）之后才置真，
     *    而 swiper 是 `wx:if="slides.length>0 && feedReady"` ⇒ 最多白等 3 秒。
     *    这是真机"打开很慢"的主因。
     * ⇒ 现在：列表到了就置 `feedReady`、淡入顶栏与按钮；音频**后台**取，
     *    `playSlide` 自己会等音（拿不到就进 error 状态，界面有"原声加载失败 · 重试"）。
     */
    this.setData({ feedReady: true })
    this.applyChrome()
    void this.fill()
    /**
     * ⭐⭐ **B 口径**（用户 2026-12-06 定）：5 份数据齐了才展示。
     *    ⇒ 先按"内存里齐不齐"决定这一屏要不要转圈；不齐就交给
     *      `playSlide → loadPlayItemInfo` 拉齐（最多 1.2s 次要数据超时）。
     */
    const firstId = this.data.slides[this.data.active]?.articleId ?? ''
    this.setData({ slideLoading: !!firstId && !this.itemReady(firstId) })
    /**
     * ⭐ **进入首屏就自动播当前这一屏的标准音**（用户 2026-12-03 定）。
     *
     * ⚠️⚠️ 播的是 `this.data.active`，**不是 0**（用户 2026-12-05 报「播放 A 句、
     *    首页显示的是 B」）：冷启动会先铺上次的队列（旧条目在前），
     *    再把落点跳到新批次首条 —— 那时 `slides[0]` 是**旧队列的第一句**，
     *    拿它去播就会出现"画面是 A、声音是 B"。
     * ⚠️ 只播一次（`autoplayed`）；失败静默 —— 用户还没操作，不该被 toast 打断。
     */
    if (this.scratch && !this.scratch.destroyed && !this.scratch.autoplayed) {
      this.scratch.autoplayed = true
      /**
       * ⚠️ **界面先展示完，再开声**（用户 2026-12-06）：
       *    按钮/顶栏是 220ms 淡入、正文 260ms —— 先出声会"声音抢在界面之前"。
       */
      void (async () => {
        if (await this.waitUiShown()) void this.playSlide(this.data.active, { silent: true })
      })()
    }
  },

  /**
   * ⭐⭐ **等界面真的"展示完"再开声**（用户 2026-12-06）。
   *
   * 口径：底部按钮 / 顶栏是 `opacity 220ms` 过渡进来的，正文是 260ms 淡入 ——
   *    一进页面就出声的话，声音会抢在按钮出现之前，用户看到的是"先有声音、后出界面"。
   *
   * ⚠️ 判据用**实际状态**而不是固定延时：等待 `chromeOpacity === 1` 且当前屏
   *    不是 loading 态；最多等 1.2s（异常情况下不能把播放一直卡住）。
   * ⚠️ 每 50ms 轮询一次，等待期间用户如果换了屏/离开页面，直接放弃（不硬播）。
   */
  async waitUiShown(): Promise<boolean> {
    const startedAt = Date.now()
    while (Date.now() - startedAt < 1200) {
      if (!this.scratch || this.scratch.destroyed) return false
      /**
       * ⚠️ **不再判断 `slideLoading`**（用户 2026-12-06）：
       *    "句子还在 loading"正是要等 `playSlide` 去做的事 ——
       *    如果这里也要求它不是 loading，两边会互相等（帧上表现为白等 1.2s 超时）。
       */
      const ready =
        this.data.chromeOpacity >= 1 &&
        this.data.feedReady &&
        this.data.phase === 'idle' &&
        this.data.slides.length > 0
      if (ready) return true
      await new Promise<void>((r) => setTimeout(r, 50))
    }
    /** 超时也别把播放锁死：按当前状态放行（真的没好，playSlide 自己会失败并给状态） */
    return !this.scratch?.destroyed
  },

  async loadMore() {
    if (!this.data.hasMore || this.data.loadingFeed || this.scratch.loadingMore) return
    this.scratch.loadingMore = true
    try {
      /**
       * ⭐⭐ **补货走播放列表，并且"补够为止"**（每批 10 条，游标分页）。
       *
       * ⚠️⚠️ 为什么要循环：新批次里可能有几句**已经在队列里**（恢复的历史、上一批重复），
       *    去重会丢掉它们 —— 而 `nextCursor` 是按**候选池的偏移**给的，
       *    丢掉的不会重来。只取一批的话，结果就是"全库 19 句、队列只到 14 条就显示刷完了"
       *    （用户 2026-12-05 报的）。⇒ 一直取到**补进足够多**或**服务端确实没有下一批**。
       * ⚠️ 上限 4 轮：句库很小时最多多花 3 次请求，不会无限转。
       */
      let addedTotal = 0
      let rounds = 0
      /** ⭐ 这一轮补货里**第一句真正加进来的** = 「回到最新」的落点（多轮时取第一轮） */
      let latestNewId = ''
      while (rounds < 4) {
        rounds++
        const page = await fetchPlaylist({
          seed: this.scratch.playlistSeed,
          cursor: this.scratch.playlistCursor,
          limit: 10,
          ...(this.data.category ? { tag: this.data.category } : {}),
        })
        this.scratch.playlistCursor = page.cursor
        this.scratch.playlistNext = page.nextCursor
        /**
         * ⚠️⚠️ **补货必须 `force`**（用户 2026-12-06：dev 全库 34 句，只能刷到 20）。
         *
         * 不加 force 时，`appendCards` 会用 `scratch.seen`（**本机记住的"刷过的句子"**，
         * 落 storage、跨会话还在）过滤 —— 老用户本机早就把大部分句子记成"刷过"了，
         * 于是补货批次几乎全被跳过：`added` 一直是 0 ⇒ 循环跑完、候选池也到底
         * ⇒ `hasMore=false`、队列停在首屏那 20 条 ⇒ 结束屏写"本库 34 句，本次给你 20 句"。
         *
         * ⚠️ `force` 只绕过 `seen`，**不绕过"已在队列里"**（inQueue 照样去重）——
         *    所以既能把老句子补进来，也不会让同一句在一条流里出现两次。
         */
        const batch = this.appendCards(page.items, { force: true })
        addedTotal += batch.added
        if (batch.added > 0 && !latestNewId) latestNewId = batch.firstId
        const exhausted = page.nextCursor === null
        this.setData({ hasMore: !exhausted, poolTotal: page.total })
        /** 到底了 / 已经补进足够多（≥6 条）⇒ 停，保持"小批量"的手感 */
        if (exhausted || addedTotal >= 6) break
      }
      if (latestNewId) this.scratch.latestId = latestNewId
      void this.fill()
      this.scratch.loadMoreRetried = false
    } catch {
      /**
       * ⭐⭐ **续页失败要自己重试一次**（用户 2026-12-04 报「经常加载不出来句子」）。
       *
       * ⚠️ 原来这里是纯静默：失败就当没发生，只能*再滑一屏*才会重试。
       *    真机网络抖一下 ⇒ 用户已经滑到底、前面没有内容、也没有任何"重试"入口
       *    ⇒ 表现就是"卡在最后一句，怎么滑都没有新句子"。
       * ⚠️ 只自动重试**一次**：反复失败多半是网络真断了，继续重试只会堆请求；
       *    这一次仍然失败就等用户下一次滑到底（那时会再走一遍）。
       */
      if (!this.scratch.loadMoreRetried) {
        this.scratch.loadMoreRetried = true
        await new Promise<void>((resolve) => setTimeout(resolve, 600))
        this.scratch.loadingMore = false
        void this.loadMore()
      }
    } finally {
      this.scratch.loadingMore = false
    }
  },

  /**
   * 追加卡片并重算视图。
   *
   * ⚠️⚠️ **`force = true`：不去重**（首屏专用，用户 2026-12-04 报的"本地也加载不出来句子"）。
   *
   * `scratch.seen` 是**持久化**的「刷过的句子」（`lib/feed-seen`）。它原本只用来防止
   * 翻页时把同一句插第二遍 —— 但它同样会把**首屏**过滤干净：
   * 本地句库只有 19 句，用户来回刷过几轮之后，首屏那 20 条**全部**命中 seen ⇒
   * `cards` 空 ⇒ 界面显示「句库里还没有句子」，而服务端明明 200 / 10ms 返回了数据。
   *
   * ⇒ **首屏永远不去重**：宁可让用户再看到刷过的句子，也不能给他一个空屏。
   *   翻页（loadMore）仍然去重，那里才是它真正的用武之地。
   *
   * ⭐ 返回 `firstId` = **这一批真正加进去的第一句**：`syncSlides()` 可能已经裁剪了队首，
   *    调用方按 `cards[base]` 取下标会取错；在追加过程中抓 id 才不受裁剪影响。
   */
  appendCards(cards: ArticleCard[], opts: { force?: boolean } = {}): { added: number; firstId: string } {
    if (!this.scratch || this.scratch.destroyed) return { added: 0, firstId: '' }
    let added = 0
    let firstId = ''
    /** ⚠️ 队列里已有的 articleId：**任何 force 都不许重复插入**（重复 = wx:key 撞车 + 同一句出现两遍） */
    const inQueue = new Set(this.scratch.cards.map((c: ArticleCard) => c.articleId))
    for (const c of cards) {
      if (!c?.articleId) continue
      if (inQueue.has(c.articleId)) continue
      if (!opts.force && this.scratch.seen[c.articleId]) continue
      if (!firstId) firstId = c.articleId
      this.scratch.seen[c.articleId] = true
      this.scratch.cards.push(c)
      inQueue.add(c.articleId)
      added++
    }
    /**
     * ⭐⭐ **追加完必须重建 slides**（`syncSlides` 是唯一的渲染入口）。
     *
     * ⚠️⚠️ 这里漏掉过一次：追加了卡片但没重建 ⇒ `data.slides` 还是空的
     *    ⇒ 首屏自动播拿到 `slides[0] === undefined` 直接 return（**静默失败**），
     *    用户看到的就是"打开不自动播语音"，而卡片过一会儿又被别的路径补出来。
     */
    this.syncSlides()
    return { added, firstId }
  },

  /** 把 store 的参与记录 / 统计灌进每一屏 */
  syncSlides() {
    if (!this.scratch || this.scratch.destroyed) return
    /**
     * ⚠️⚠️ 滑屏期间不许重算 slides / 重写 active —— 见 scratch.swiping 的说明。
     *    记下来，等滑屏结束后补一次。
     */
    if (this.scratch.swiping) {
      this.scratch.pendingSync = true
      return
    }
    /**
     * ⭐ **内存护栏**：只在浏览态、且卡片数超限时从队首丢最老的。
     *    ⚠️ 不掉正在看的那一句：丢掉后按 articleId 重新定位 active。
     *    ⚠️ 录音/检测等覆盖态期间不动（那会把屏幕从用户脚下抽走）。
     */
    /**
     * ⚠️ **兜底去重**：`wx:key` 用的是 articleId，重复会报
     *    「Do not set same key … in wx:key」且渲染可能错乱。
     *    正常路径不会重复（见 appendCards），这里再挡一次 —— 渲染层不该被数据脏污染。
     */
    const seenIds = new Set<string>()
    const uniqueCards = this.scratch.cards.filter((c: ArticleCard) => {
      if (!c?.articleId || seenIds.has(c.articleId)) return false
      seenIds.add(c.articleId)
      return true
    })
    const activeArticle = this.data.slides[this.data.active]?.articleId ?? ''
    let trimmed = false
    if (this.data.phase === 'idle' && uniqueCards.length > MAX_CARDS) {
      const dropped = uniqueCards.slice(0, uniqueCards.length - MAX_CARDS)
      /** ⚠️ 按 articleId 丢，不按下标 —— 万一 cards 里有重复，下标会错位 */
      const dropIds = new Set(dropped.map((c: ArticleCard) => c.articleId))
      this.scratch.cards = this.scratch.cards.filter((c: ArticleCard) => !dropIds.has(c.articleId))
      /** ⭐ 同时释放这一批的**逐句缓存**（时间戳包络 / 头像）—— 它们比文本占得更多 */
      for (const c of dropped) {
        delete this.scratch.timing[c.articleId]
        delete this.scratch.avatars[c.articleId]
      }
      trimmed = true
    }
    const storySlides: Slide[] = uniqueCards.map((card: ArticleCard) => {
      const theme = themeOf(card)
      const mine = me.participationOf(card.articleId)
      const stats = me.getArticleStats(card.articleId)
      const record = mine.record
      const best = record ? Number(record.bestScore) : -1
      /**
       * 字号按正文字符数分四档（1px = 2rpx）：
       *   ≤60 → 76rpx（38px）· ≤96 → 66rpx（33px）· ≤150 → 56rpx（28px）
       *   **>150 → 40rpx（20px）** —— 最长的档，再长也不继续缩。
       */
      const fontRpx = this.fontRpxFor(card.text)
      /**
       * ⭐ 「N 人读过」**拉到过就画，0 也画**（用户 2026-11-28 定：没人读就显示 0 人读过）。
       * ⚠️ 但「还没拉到」与「确实是 0」必须分开：没有记录、也没有统计时写空串，
       *    不能拿默认值 0 冒充结论（那正是本仓库反复踩的那条）。
       */
      const countKnown = !!record || stats !== null
      const count = record?.participantCount ?? stats?.participantCount ?? 0
      /**
       * ⭐⭐ **头像槽位**（用户 2026-12-06）：按人数预留，最多 4 个。
       *    · 人数已知 ⇒ 预留 min(4, count) 个位置；
       *    · 已有头像但人数未知 ⇒ 按头像数预留（别把已经能显示的人藏掉）。
       *    ⚠️ 槽位在**切句这一刻**就定死，之后只做「占位圈 ↔ 真头像」的替换，
       *       所以这一行的宽度不会因为人数晚到而跳。
       */
      const avaList = this.scratch.avatars[card.articleId]?.list ?? []
      const slots = Math.min(4, countKnown ? count : avaList.length)
      const avaItems = Array.from({ length: Math.max(slots, Math.min(4, avaList.length)) }, (_, i2) => avaList[i2] ?? null)
      /**
       * ⚠️ **已加载过的不再重新淡入**：`syncSlides` 会因为参与/统计广播频繁重建 slides，
       *    每次都从 false 开始的话，头像会一格一格地反复闪。
       * ⇒ 按 URL 记住"这张图解码过没有"（同一张头像跨句子也复用它）。
       */
      const avaLoaded = avaItems.map((u) => !!u && this.scratch.avaLoadedUrls[u] === true)
      return {
        kind: 'story' as const,
        key: card.articleId,
        articleId: card.articleId,
        text: card.text,
        words: plainWordsOf(card.text),
        parts: plainWordsOf(card.text).map(splitWord),
        insetRpx: Math.round(fontRpx * 0.15),
        bodyTopRpx: Math.round(fontRpx * 0.8),
        fav: this.scratch.fav[card.articleId] === true,
        translation: card.translation,
        bg: theme.background,
        fg: theme.foreground,
        audio: card.audio ? { full: card.audio.full, kind: card.audio.kind } : null,
        durationMs: card.audio?.durationMs ?? 0,
        participantsText: countKnown ? count + ' 人朗读' : '',
        avatars: avaList,
        avaItems,
        avaLoaded,
        peopleText: countKnown ? count + ' 人朗读' : '',
        fontRpx,
        /** ⚠️ 只有**确认过**（有 bestSubmissionId）才算「已参与」—— 三态见 prd */
        /**
         * ⭐⭐ **这一屏自己带"还没就绪"标记**（用户 2026-12-06）。
         * ⚠️⚠️ 以前"要不要画 loading"绑在 `index === active` 上，而 `active` 要等
         *    `bindchange`（过渡**结束**才触发）—— 那 260ms 里新的一屏已经可见了，
         *    于是它的底色和正文先画出来、loading 才跟上，看起来就是"没加载就渲染"。
         * ⇒ 判据改成**每一屏自己的数据齐不齐**：滑到它之前就决定好。
         */
        /**
         * ⚠️ `forceLoadingId`：换屏那一刻**强制**让新屏先走一次 loading。
         *    没有它的话，store 广播触发的 `syncSlides` 会用"数据其实齐了"把
         *    loading 抹掉 ⇒ loading → theme 的过渡又被跳过（用户 2026-12-06 定的那条）。
         */
        loading: card.articleId === this.scratch.forceLoadingId || !this.itemReady(card.articleId),
        joined: !!record && !!record.bestSubmissionId,
        pending: !!record?.pendingSubmissionId,
        pendingScore: record?.pendingScore ?? 0,
        score: best,
        scoreText: best >= 0 ? formatScore(best) : '',
        rank: record?.rank ?? 0,
        rankText: record && count > 0 ? '位列 ' + record.rank + '/' + count : '',
        tagItems: [],
      }
    })
    /** ⭐ 句子屏（广告屏已删除，现在只有句子与收尾屏） */
    const slides: Slide[] = storySlides
    /**
     * ⭐⭐ **还没有任何句子时，也画一条"占位的 loading 屏"**（用户 2026-12-06）。
     *
     * 以前：`slides.length === 0` ⇒ 页面上没有句子面板，只剩一层全屏 loading（白底）
     *       ⇒ 从列表点进来那一下看到的是**白屏**，而不是"这张卡在转圈"。
     * 现在：**playlist 与 loadPlayItemInfo 的等待都画在同一块句子面板上** ——
     *       首帧就是带主题色的 loading 屏，数据到了才切开。
     *
     * ⚠️ 占位屏的主题：`placeholderTheme`（锁定打开的句子按 id 算出来的主题，其余用页面色）。
     */
    if (slides.length === 0) {
      const ph = this.placeholderSlide()
      if (ph) slides.push(ph)
    }
    /**
     * ⭐ **全部浏览完** ⇒ 末尾加一屏收尾屏（标签列表）。
     * ⚠️ 只在 `hasMore === false` 时加：还有下一页时不该让用户看到"结束"。
     * ⚠️ 标签还没拉到时先拉一次再重算（拉失败就只显示标题，不拦住）。
     */
    if (!this.data.hasMore && storySlides.length > 0) {
      if (this.data.cats.length === 0) void this.loadTagsForEnding()
      slides.push(endingSlide(this.data.cats))
    }

    /** ⚠️ 用 swiper 回传的真实下标：拖拽期间 data.active 可能还是旧的 —— 用它算会把屏弹回去 */
    let active = Math.min(this.scratch.swiperIdx, Math.max(0, slides.length - 1))
    let jump: number | null = null
    if (trimmed) {
      const idx = activeArticle ? slides.findIndex((x) => x.kind === 'story' && x.articleId === activeArticle) : -1
      active = idx >= 0 ? idx : Math.min(this.data.active, Math.max(0, slides.length - 1))
      this.scratch.swiperIdx = active
      jump = active
    }
    const cur = slides[active]
    this.setData({
      slides,
      active,
      /** ⚠️ 只有裁剪时才改它（见 data 里的说明） */
      ...(jump === null ? {} : { swiperJump: jump }),
      /**
       * ⚠️ 这一屏还在 loading ⇒ **不覆盖** `activeBg/activeFg`：
       *    那两个值此刻仍是"上一句的主题"，loading 屏就画在它上面（用户 2026-12-06 定）。
       *    揭开时才换成新句主题（见 playSlide 里的 reveal）。
       */
      ...(cur && cur.loading ? {} : { activeBg: cur ? cur.bg : '#ffffff', activeFg: cur ? cur.fg : '#131311' }),
      activeId: cur ? cur.articleId : '',
      activeText: cur ? cur.text : '',
      activeTrans: cur ? cur.translation : '',
      activeParticipants: cur ? cur.participantsText : '',
      activeStdMs: cur ? cur.durationMs : 0,
      activeBest: cur && cur.score >= 0 ? cur.score : -1,
      flowArticleId: cur ? cur.articleId : '',
      flowText: cur ? cur.text : '',
      flowStdMs: cur ? cur.durationMs : 0,
      flowBest: cur ? cur.score : -1,
    })
    /** ⭐ 队列实际给了几句（去重后）—— 结束屏与 poolTotal 对照，能一眼看出漏没漏 */
    if (this.data.queueCount !== uniqueCards.length) this.setData({ queueCount: uniqueCards.length })
    this.applyDock(cur)
    /** 参与记录可能刚刚到齐 ⇒ 撤骨架 */
    this.checkDockReady()
    /** ⭐ 首屏也预热下一句的标准音（切屏时 onSwiperChange 会继续接力） */
    const nextSlide = slides[this.data.active + 1]
    if (nextSlide && nextSlide.kind === 'story') preloadAudio(nextSlide.audio?.full)
  },

  /**
   * ⭐ **按「目标行高」反推字号**：让英文词块稳定占 36–45vh（目标 40.5vh）。
   *
   * 用户的表述：**字号 = 容器宽度 ÷ 每行字符数**。
   *   每行字符数本身又取决于字号（字宽 ≈ 0.5em），所以联立：
   *   blockHeight ≈ lines × fontPx × 1.35，lines ≈ len / (availW / (fontPx × 0.5))
   *   ⇒ fontPx² ≈ (targetH × availW) / (len × 0.5 × 1.35)
   *   ⇒ fontPx = availW / charsPerLine，其中 charsPerLine 由目标行高解出。
   *
   * ⚠️ **纯公式、不做渲染后测量**：字号的唯一来源就是这里，
   *    所以滑动时不会出现"先渲染、再量、再改"的跳动。
   * ⚠️ 字号夹在 40–96rpx：太短句封顶（真的填满要 150rpx+，会破坏设计），
   *    太长句保底 40rpx（再压就不可读）。
   */
  fontRpxFor(text: string): number {
    let win: WechatMiniprogram.WindowInfo | WechatMiniprogram.SystemInfo
    try {
      win = this.scratch.win ?? (this.scratch.win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync())
    } catch {
      return 66
    }
    /** 目标 38vh（36–45 的中间偏下）：给译文 / 操作行 / 底部胶囊留出空间，避免压住 */
    const targetH = win.windowHeight * 0.38
    /** 左右各 56rpx（≈ 58px）内边距后的可用宽度 */
    const textW = Math.max(120, win.windowWidth - 70)
    const len = Math.max(8, text.length)
    const px = Math.sqrt((targetH * textW) / (len * 0.5 * 1.35))
    const rpx = Math.round(px * (750 / win.windowWidth))
    /** 上限 32px（64rpx）、下限 20px（40rpx）—— 用户 2026-12-01 定 */
    return Math.max(40, Math.min(64, rpx))
  },

  /** ⭐ 收尾屏的标签名录（复用分类浮层那份数据；拉一次就够） */
  async loadTagsForEnding() {
    if (this.scratch.tagsLoading) return
    this.scratch.tagsLoading = true
    try {
      const r = await fetchTags()
      this.setData({ cats: r.items.map((t) => ({ tag: t.tag, count: t.count })) })
      /** 目录到了 ⇒ 重算一次，把标签塞进收尾屏 */
      this.syncSlides()
    } catch {
      /* 拉不到就只显示"浏览完了"标题 */
    } finally {
      this.scratch.tagsLoading = false
    }
  },

  /**
   * ⭐ 底部 dock 的展示状态（固定位置，不跟着 swiper 滑走）。
   * ⚠️ 只有"真的换了一套"（句子 / 参与状态 / 分数）才播入场动画 ——
   *    store 的普通广播（人数刷新）不该让按钮抖一下。
   */
  /**
   * ⭐⭐ **跳屏的唯一入口**（用户 2026-12-05 报"播放 A、显示 B"）。
   *
   * ⚠️⚠️ 三个状态必须**同时**改：
   *    · `active`（视图层判据）
   *    · `swiperJump`（swiper 的 `current`，真正让屏幕动）
   *    · `scratch.swiperIdx`（`syncSlides` 算 active 用的"真实下标"）
   *    只改前两个的话，下一次 `syncSlides()`（appendCards / store 广播都会触发）
   *    会用**旧的 swiperIdx** 把 active 算回去 ⇒ 屏幕停在一句、声音在另一句。
   */
  jumpTo(index: number, extra: Record<string, unknown> = {}): void {
    const last = Math.max(0, this.data.slides.length - 1)
    /**
     * ⚠️ 越界（slides 比预期少）时落到**第一屏**：落到最后一屏的话，
     *    `circular=false` 的 swiper 往下滑不动，看起来就是"滑屏失效"。
     */
    const at = index > last ? 0 : Math.max(0, index)
    this.scratch.swiperIdx = at
    this.setData({ active: at, swiperJump: at, ...extra })
  },

  applyDock(cur: Slide | null | undefined) {
    const sig = !cur ? 'none|' + this.data.active : cur.articleId + '|' + cur.joined + '|' + cur.scoreText
    const changed = sig !== this.scratch.dockSig
    this.scratch.dockSig = sig
    this.setData({
      dockJoined: cur && cur.kind === 'story' ? cur.joined : false,
      glowColors: cur && cur.kind === 'story' ? glowPaletteOf(cur.bg) : this.data.glowColors,
      /** ⚠️ 真正的文本由 `syncDockScore()` 做数字滚动（这里不直接写，避免一帧跳变） */
      dockPendingText:
        cur && cur.kind === 'story' && cur.pending
          ? formatScore(cur.pendingScore)
          : '',
      dockRankText: cur ? cur.rankText : '',
      dockRankNum: (() => {
        const m = /位列 (\d+)\/(\d+)/.exec(cur?.rankText || '')
        return m ? m[1] : ''
      })(),
      dockRankTotal: (() => {
        const m = /位列 (\d+)\/(\d+)/.exec(cur?.rankText || '')
        return m ? '/' + m[2] : ''
      })(),
      dockFg: cur ? cur.fg : '#131311',
      dockBg: cur ? cur.bg : '#ffffff',
    })
    /**
     * ⭐⭐ **就绪判据 = 这一句的 5 份数据齐了**（用户 2026-12-06）。
     *    不齐 ⇒ 底部条透明度 0 + 骨架（不画任何按钮）；
     *    齐了 ⇒ 直接渲染目标态，再做 0→100% 淡入。不再有"先闪一下点击录音"。
     */
    const readyId = cur && cur.kind === 'story' ? cur.articleId : ''
    /**
     * ⚠️ **句子还在 loading 时底部必须透明度 0**（用户 2026-12-06 定的顺序：
     *    先锁到 loading 状态，再拉数据，数据齐了底部才淡入）。
     *    只看 `dockReadyOf` 不够：相邻预取会让它提前为真，底部会抢在句子前面出现。
     */
    const stillLoading = !!this.data.slides[this.data.active]?.loading
    const ready = !!readyId && !stillLoading && this.dockReadyOf(readyId)
    if (this.data.dockReady !== ready) this.setData({ dockReady: ready })
    if (this.data.dockLoading !== !ready) this.setData({ dockLoading: !ready })
    /** ⭐ 分数文本：变化时做数字滚动（0 → N 也走这条路，所以"出现"也有动画） */
    this.syncDockScore(cur && cur.kind === 'story' ? cur.scoreText : '')
    /**
     * ⭐⭐ **骨架必有兜底**（用户 2026-12-05 报「底部按钮像加载被阻塞」）。
     *
     * `armDockSkeleton()` 原来只在 `onSwiperChange` 里调 —— 而**首屏没有 change 事件**，
     * 于是第一句的底部只要 flow 没及时报状态，就永远停在骨架（看起来像卡死）。
     * ⇒ 兜底挂在这里：只要还处于骨架态，就保证 2 秒内一定撤掉。
     */
    if (this.data.dockLoading) this.armDockSkeleton()
    /**
     * ⭐ 当前句的收藏状态 / 参与者头像（缓存里有就不发请求）。
     * ⚠️ 必须在这里触发：初始进页、换屏、store 广播都会经过 applyDock，
     *    而头像/收藏是**异步补**的 —— 单独写一处调用就会漏掉某条路径。
     */
    if (cur && cur.kind === 'story') void this.warmActive()
  },

  /**
   * 补拉参与状态与统计（store 广播会触发 syncSlides）。
   * ⚠️ 只拉**当前屏附近** 5 句：一屏一句的 feed 可以很长，一次把 20+ 句的参与状态全打出去
   *    就是一次并发风暴（`ensureParticipation` 自己限 4，但那只是单个批次的限）。
   */
  async fill() {
    const start = Math.max(0, this.data.active - 1)
    const ids = this.scratch.cards.slice(start, start + 5).map((c: ArticleCard) => c.articleId)
    if (ids.length === 0) return
    await Promise.all([ensureParticipation(ids), ensureStats(ids)])
    /**
     * ⚠️⚠️ **取回后必须自己再算一次**（用户 2026-12-06：回刷句子参与状态丢了）。
     *    store 广播确实会调 syncSlides，但它可能被"滑动中"守卫挡下（`pendingSync`），
     *    而那个补算只挂在手势计时器上 —— 计时器早跑完的话这次广播就**永远丢了**。
     *    ⇒ 这里直接补一次，保证"数据到了界面就更新"，不依赖别人。
     */
    if (!this.scratch || this.scratch.destroyed) return
    this.syncSlides()
  },

  // ── 滑屏 ────────────────────────────────────────────────────
  /** ⭐ 手指一碰 swiper 就标记「滑动中」（bindchange 要等 current 变了才来，来不及挡 store 广播） */
  onFeedTouchStart() {
    if (this.scratch.chromeTimer !== null) {
      clearTimeout(this.scratch.chromeTimer)
      this.scratch.chromeTimer = null
    }
    this.scratch.swiping = true
    if (this.scratch.swipeTimer !== null) clearTimeout(this.scratch.swipeTimer)
    this.scratch.swipeTimer = setTimeout(() => {
      this.scratch.swipeTimer = null
      this.scratch.swiping = false
      if (this.scratch.pendingSync) {
        this.scratch.pendingSync = false
        this.syncSlides()
      }
    }, 320)
  },

  /**
   * ⭐⭐ **滑屏时的顶栏 / 底部按钮：过阈值就做一次整段淡出**（用户 2026-12-04 定）。
   *
   * 口径（不是"跟手连续变化"）：
   *    ① 拖动位移超过 `CHROME_FADE_PX` ⇒ 触发**一次** 100% → 0% 的过渡（之后不再重复）；
   *    ② 用户松手回弹到原句 或 落到新句、且新句容器**回到原位**后 ⇒ 0% → 100% 过渡；
   *    ③ 没到阈值 ⇒ 什么都不动。
   *
   * ⚠️ 驱动来源是 swiper 的 **transition 事件**（`e.detail.dy`）——
   *    原生 swiper 会吃掉 touchmove，真机上那个事件收不到；
   *    transition 在滑动过程中持续触发，正好用来判断"有没有过阈值"。
   */
  onFeedTransition(e: WechatMiniprogram.CustomEvent<{ dy?: number; dx?: number }>) {
    const dy = Math.abs(Number(e.detail?.dy ?? 0))
    const dx = Math.abs(Number(e.detail?.dx ?? 0))
    if (dy < CHROME_FADE_PX || dy <= dx) return
    if (this.scratch.chromeFaded) return
    this.scratch.chromeFaded = true
    this.applyChrome()
    /**
     * ⭐⭐ **过阈值 = 用户真的在换页了 ⇒ 先把原声暂停**（用户 2026-12-04 定）。
     *
     * `pause()` 只停输出、**保留 `currentTime`**：真的翻过去时 onSwiperChange 会
     * stop + 换 src；回弹到原句也**不会自动续播**（用户 2026-12-05 定）——
     * 恢复只能点句子空白处。
     * ⚠️ 必须走播放器（`pause()`），不能直接 `pauseAudio()`：
     *    直接 pause 的话播放器状态还停在 `playing`，界面与声音就对不上。
     */
    pause()
  },

  /**
   * ⭐⭐ **顶栏 / 底部按钮的透明度只在这里算**（用户 2026-12-05 定）。
   *
   * 口径（**只有两个来源**）：
   *   · **滑动手势过 40px** ⇒ 0%（滑完 `restoreChrome` 再算回 100%）；
   *   · **播放器的 play 事件** ⇒ 100%（已经 100% 时视觉上无变化）。
   *
   * ⚠️⚠️ **暂停不再隐藏它们**（用户 2026-12-05 纠正）：
   *    上一版把"暂停 ⇒ 0%"也写进来了 ⇒ 单击暂停时头部/底部一起消失，
   *    而用户点暂停只是想停声音，不是想把界面收起来。
   * ⚠️⚠️ 透明度**只有一个来源**：不要在内联 style 里再写一条 transition、
   *    也不要再挂一个会动 opacity 的入场动画 —— 两条同时跑真机就会闪缩（已踩）。
   */
  applyChrome(): void {
    const opacity = this.scratch.chromeFaded ? 0 : 1
    if (this.data.chromeOpacity !== opacity) this.setData({ chromeOpacity: opacity })
  },

  /**
   * ⭐⭐ **这一句的 5 份数据都齐了吗**（用户 2026-12-06 选 **B**：齐了才展示）。
   *
   * 判据全部只看**内存**（store / 本地音频 / 内存缓存），不发请求：
   *   ① 详情（词表 / 时间戳）  → `store.articleDetail`
   *   ② 标准音                → `hasLocalAudio`
   *   ③ 我的参与记录          → `me.participationOf().loaded`
   *   ④ 参与人数 + ⑤ 收藏人数 → `store.articleStats` / `articleFavoriteCounts`
   *
   * ⚠️ 缺任何一份 ⇒ 这一屏先显示 loading（`slideLoading`），
   *    由 `loadPlayItemInfo` 拉齐后再切开（见 playSlide）。
   */
  /**
   * ⭐⭐ **改某一屏的字段**（用户 2026-12-06 之后 `slides` 是**子组件的属性**）。
   *
   * ⚠️⚠️ 不能再用 `setData({'slides[i].loading': …})` 这种**深层路径**：
   *    那只是 page 的 data 变了，`<player slides="{{slides}}">` 收到的属性值
   *    引用没变 ⇒ 子组件不会重渲染（症状：下一句 loading 屏不揭开、收藏不亮）。
   * ⇒ 统一走这里：**复制数组 + 换掉那一项 + 整体 setData**，属性值是新数组。
   */
  patchSlide(index: number, patch: Record<string, unknown>): void {
    const list = this.data.slides
    if (!Array.isArray(list) || index < 0 || index >= list.length) return
    const slides = list.slice()
    slides[index] = { ...slides[index], ...patch } as never
    this.setData({ slides })
  },

  /**
   * ⭐ **"还没有句子时"的占位屏**（用户 2026-12-06）：
   *    它承载 playlist / loadPlayItemInfo 这两段等待，画出来就是**句子面板上的 loading**，
   *    而不是整页白屏。
   * ⚠️ 主题优先用 `scratch.placeholderTheme`（锁定打开时 = `themeFromHash(id)`，
   *    不需要请求就能算出来）；没有就用系统默认色。
   */
  placeholderSlide(): Slide | null {
    /** 已经结束 / 有错误时不占位（那两种状态有自己的界面） */
    if (this.data.feedError) return null
    const theme = this.scratch.placeholderTheme
    const slide = blankSlide()
    return {
      ...slide,
      /** ⚠️ kind 必须是 story：收尾屏会被 dock / 播放逻辑特殊对待 */
      kind: 'story',
      key: '__placeholder__',
      articleId: '',
      loading: true,
      bg: theme?.background ?? '#ffffff',
      fg: theme?.foreground ?? '#131311',
    }
  },

  /**
   * ⭐⭐ **底部条这一格所依赖的数据齐了吗** —— 只看"决定按钮长什么样"的那两份：
   *    · 参与记录（joined / 待确认 / 未参与）
   *    · 详情（没有详情就没有这一句，也无从判断）
   *
   * ⚠️ **不要**把音频、人数、收藏也算进来（用户 2026-12-06）：
   *    那三份与"底部显示哪个按钮"无关，算进来只会让按钮迟迟不出现
   *    （人数接口慢一次，整条底部就一直透明度 0）。
   */
  dockReadyOf(articleId: string): boolean {
    if (!articleId) return false
    if (!me.getArticleDetail(articleId)) return false
    const st = me.getState()
    return me.participationOf(articleId).loaded || (!st.userInfo && st.session === 'ready')
  },

  itemReady(articleId: string): boolean {
    if (!articleId) return false
    const detail = me.getArticleDetail(articleId)
    if (!detail) return false
    const audio = detail.audio
    if (audio?.full && !hasLocalAudio(audio.full, audio.kind)) return false
    /**
     * ⚠️ **"未注册"也是已知结论**：服务端明确说过库里没有我这一行（session=ready 且无
     *    userInfo）⇒ 这一句必然是"没参与过"，不必等一个永远不会来的参与记录。
     *    没有这一条，未加入的用户会永远看不到底部按钮（永远在等参与数据）。
     */
    const st = me.getState()
    const partKnown =
      me.participationOf(articleId).loaded || (!st.userInfo && st.session === 'ready')
    if (!partKnown) return false
    if (me.getArticleStats(articleId) === null) return false
    /** ⑤ 收藏人数（null = 还没数过） */
    if (me.getFavoriteCount(articleId) === null) return false
    return true
  },

  /**
   * ⭐ **参与状态没拿到时的补拉**（最多两次，然后放行 —— 见下）。
   *
   * 为什么要它：底部条现在只在"参与状态已知"时才画（否则整条透明度 0 + 骨架）。
   * 如果那个接口偶发失败，用户会看到一个**永远没有按钮**的底部。
   *
   * ⚠️ 最后一次仍失败 ⇒ **放行成「点击录音」**并在控制台留一行：
   *    与"闪一下错误态"相比，**没有按钮可用**是更严重的坏结果
   *    （用户连录都录不了）；而这条路径只在真实网络故障时才走到。
   */
  async ensureDockReady(articleId: string): Promise<void> {
    if (this.dockReadyOf(articleId)) {
      this.setData({ dockReady: true, dockLoading: false })
      return
    }
    for (const delay of [600, 1500]) {
      await new Promise<void>((r) => setTimeout(r, delay))
      if (!this.scratch || this.scratch.destroyed) return
      try {
        await ensureParticipation([articleId], { force: true })
      } catch {
        /* 失败就继续等下一次 */
      }
      if (this.dockReadyOf(articleId)) {
        this.setData({ dockReady: true, dockLoading: false })
        return
      }
    }
    if (this.scratch.destroyed) return
    console.warn('[dock] 参与状态始终没拿到，按未参与放行：' + articleId)
    this.setData({ dockReady: true, dockLoading: false })
  },

  /**
   * ⭐⭐ **底部胶囊里的分数滚动**（用户 2026-12-06）。
   *
   * ⚠️⚠️ 第一版是 JS 每 16ms 插值 setData —— 用户评价"很生硬"，而且那是**逐帧跨层通信**，
   *    真机上会掉帧。现在改成**纯 CSS**：
   *    · 每一位渲染一列 0–9 的竖条（`.roll-strip`），窗口只露一格；
   *    · 这里只把"目标数字"写进 data，CSS 用 `translateY(-N em)` + `transition` 滚过去；
   *    · 整个过程**零逐帧 setData**，由合成层自己跑，顺滑且不吃主线程。
   *
   * 口径：改变与出现仍是同一件事 —— 首次出现从 0 滚到 N（初始 data 就是 0）。
   * 没有分数（未参与 / 广告屏）⇒ 整体隐藏（`dockScoreText` 清空，roll 不渲染）。
   */
  syncDockScore(text: string): void {
    const target = Number(text)
    if (!text || !Number.isFinite(target)) {
      if (this.data.dockScoreText !== '') this.setData({ dockScoreText: '' })
      return
    }
    /** 0–100，一位小数（与 formatScore 的展示口径一致） */
    const v = Math.max(0, Math.min(100, target))
    const tenths = Math.round(v * 10)
    const intPart = Math.floor(tenths / 10)
    const d = tenths % 10
    const o = intPart % 10
    const t = Math.floor(intPart / 10) % 10
    const h = Math.floor(intPart / 100) % 10

    const next = {
      /** -1 = 这一位不显示（避免 "09.8" 这种前导零） */
      h: h > 0 ? h : -1,
      t: h > 0 || t > 0 ? t : -1,
      o,
      d,
      showDot: true,
    }
    const prev = this.data.dockScore
    /** ⚠️ 只有真的变了才 setData（applyDock 每次同步都会调到这里） */
    if (prev.h === next.h && prev.t === next.t && prev.o === next.o && prev.d === next.d) {
      if (this.data.dockScoreText !== text) this.setData({ dockScoreText: text })
      return
    }
    this.setData({ dockScore: next, dockScoreText: text })
  },

  /** ⭐ 打滑后把顶栏/底部按钮淡回 100%（落屏时调用；另有 450ms 兜底） */
  restoreChrome() {
    if (this.scratch.chromeTimer !== null) {
      clearTimeout(this.scratch.chromeTimer)
      this.scratch.chromeTimer = null
    }
    /** ⭐ 回弹 / 落屏 ⇒ 清掉"已淡出"标记（透明度唯一来源就是它） */
    this.scratch.chromeFaded = false
    this.applyChrome()
  },

  /** ⭐ swiper 动画结束 = 这一次滑动真的落定了（比固定延时可靠） */
  onSwiperAnimFinish() {
    /** ⭐ 落屏 ⇒ 顶栏 / 底部按钮从当前透明度淡回 100% */
    this.restoreChrome()
    /**
     * ⭐⭐ **翻屏动画结束 ⇒ 才播下一句**（用户 2026-12-04 定）。
     * ⚠️ 与 `onSwiperChange` 里那个"暂停 + 重置"是一对：
     *    那边负责把上一句停干净，这边负责在新画面落定后开播。
     * ⚠️ 回弹到原句**不续播**（用户 2026-12-05 定）：那一次走了 `pause()`，
     *    恢复只能由用户点句子空白处。
     */
    if (this.scratch.pendingPlay) {
      this.scratch.pendingPlay = false
      void this.playSlide(this.data.active)
      /** ⭐ 这一句没有标准音 / 被跳过时也要预热下一句（inflight 去重，无副作用） */
      this.prefetchNeighbors()
    }
    if (this.scratch.swipeTimer !== null) clearTimeout(this.scratch.swipeTimer)
    this.scratch.swipeTimer = null
    this.scratch.swiping = false
    /**
     * ⭐ 音频还没就绪 ⇒ 上锁：下一次滑动被 disable-touch 挡住。
     *    ⚠️ 必须等动画结束再上锁 —— 在滑动过程中改 disable-touch 会把这次手势切断，
     *       表现就是"滑到一半被弹回前一屏"（真机横跳的根源）。
     */
    if (this.scratch.pendingSync) {
      this.scratch.pendingSync = false
      this.syncSlides()
    }
  },

  /**
   * ⭐ 抬手后**兜底**恢复（改屏失败 / 手势被吞时不至于一直透明）。
   *
   * ⚠️⚠️ **必须比 swiper 的滑动动画长得多**（用户 2026-12-04 报的"顶栏闪现"）：
   *    兜底原来是 450ms，而真机上「滑屏动画 260ms + `onSwiperChange` 里那一大坨 setData」
   *    经常排到 450ms 之后才结束 —— 于是兜底先到、用**上一句的颜色**把顶栏淡回来，
   *    等 `animationfinish` 真正触发时才换成新句子的颜色 ⇒ 眼睛看到的就是
   *    「前一句的顶栏闪一下，然后又变成第二句的」。
   *    ⇒ 提到 1200ms：正常情况永远由 `animationfinish` 收尾，兜底只在真的卡死时救场。
   */
  onFeedTouchEnd() {
    if (this.scratch.chromeTimer !== null) clearTimeout(this.scratch.chromeTimer)
    this.scratch.chromeTimer = setTimeout(() => {
      this.scratch.chromeTimer = null
      this.restoreChrome()
    }, 1200)
  },

  onSwiperChange(e: WechatMiniprogram.CustomEvent<{ current: number }>) {
    const active = e.detail.current
    /**
     * ⭐ **上一屏的停留时长**（用户 2026-12-05 定）：
     *    `at` 是进入这一屏的时刻，翻走时算差值上报（刷到但没听也照样有时间）。
     * ⚠️ 只在**真的换了屏**时结算，回弹（同一屏）不结算 —— 那会把它拆成两段。
     */
    const prevId = this.data.activeId
    if (prevId && this.scratch.slideAt > 0) {
      trackSkip(prevId, Date.now() - this.scratch.slideAt)
    }
    this.scratch.slideAt = Date.now()
    /** ⭐ 记下 swiper 的真实下标（syncSlides 用它算 active） */
    this.scratch.swiperIdx = active
    /** ⭐ 标记「滑动中」：同步逻辑在手指抬起前一律让路（见 syncSlides 的守卫） */
    this.scratch.swiping = true
    if (this.scratch.swipeTimer !== null) clearTimeout(this.scratch.swipeTimer)
    this.scratch.swipeTimer = setTimeout(() => {
      this.scratch.swipeTimer = null
      this.scratch.swiping = false
      if (this.scratch.pendingSync) {
        this.scratch.pendingSync = false
        this.syncSlides()
      }
    }, 320)
    this.setData({
      active,
      /**
       * ⚠️⚠️ **`swiperJump` 必须跟着走**（它是 swiper 的 `current`，受控属性）。
       *
       *    只更新 `active` 的话，`current` 会一直停在旧值（实测 `jump=0` 而 `active=1`）——
       *    下一次任何 setData 重渲染都把屏幕**拽回那一屏**，用户的感觉就是"滑不动 / 滑了弹回"。
       *    同步写等于告诉 swiper"这就是当前页"，它不会再跟我们抢。
       */
      swiperJump: active,
    })
    /** ⭐ 这一屏的进入时刻（停留时长从这里算） */
    if (this.data.activeId !== this.scratch.slideAtId) {
      this.scratch.slideAtId = this.data.activeId
      this.scratch.slideAt = Date.now()
    }
    /** ⭐ 新的一屏：先按"音频未就绪"渲染（系统底色 + spinner），等 playSlide 拿到音再放行 */
    const audio = this.data.slides[active]?.audio
    /**
     * ⭐⭐ **判据只看"下完了没有"**（用户 2026-12-04 报：滑过去要等 5–10 秒才出声，
     *    而且这期间**没有 loading**）。
     *
     * ⚠️⚠️ 以前这里还排除了 `isAudioLoading(...)` —— 意思是"正在预加载就不算未就绪"。
     *    那是错的：预加载只是**开始下载**，5–10 秒的等待恰恰发生在这一段，
     *    于是 spinner 被藏起来，用户面对一片静止的句子不知道在等什么。
     *    ⇒ 只要**还没落到本地**，就是未就绪，就转圈（**不锁滑动**）。
     * ⚠️ 已缓存（`hasLocalAudio`）时仍然不闪 spinner —— 相邻预取让大多情况走这一支。
     */
    /**
     * ⭐ B 口径（用户 2026-12-06）：这一屏要显示的 5 份数据齐了才展示，
     *    不齐就先画 loading（`sl-load`），由 playSlide 拉齐后再切开。
     * ⚠️ 以前这里只看"音频在不在本地"，所以会出现"句子先出来、按钮/人数还是空的"。
     */
    const needAudio = !this.itemReady(String(this.data.slides[active]?.articleId ?? ''))
    /**
     * ⚠️⚠️ **这里只显示 spinner，绝不因此禁滑**（用户 2026-12-05 第 N 次报"滑不动"）。
     *
     *    以前的 `lockSwipe` 想在"音频没就绪"时挡住滑动，结果它一旦没被清掉就把
     *    整个滑屏弄死（`disable-touch` 是全局开关）。现在**彻底删掉这条机制**：
     *    音频没就绪就转圈，用户想滑就滑 —— 滑走时下面的 `soundSeq++` 会作废那一路取音，
     *    不会出现"人走了声音才来"。
     */
    /**
     * ⭐⭐ **滑过去一定先显示 loading 屏**（用户 2026-12-06）。
     *    `loading: true` 与数据到没到无关 —— 它是一次**状态过渡**的起点：
     *    底色从"页面色"过渡到"这一句的主题色"。哪怕数据已在本地（0 秒），
     *    这一帧也不能省，否则 `transition` 不成立，主题色是"跳"出来的。
     */
    const incoming = this.data.slides[active]
    if (incoming && incoming.kind === 'story') {
      this.scratch.forceLoadingId = incoming.articleId
      /**
       * ⭐⭐ **loading 屏沿用"上一句"的主题**（用户 2026-12-06 定）。
       *
       * 所以这里**不**把主题切成页面色 —— `activeBg/activeFg` 此刻还是上一句的，
       * 就一直保持到揭开那一刻；揭开时再设成新句的主题，由 `.sl` 的 280ms 过渡完成。
       * ⇒ 视觉上：上一句的配色 → （转圈）→ 新句的配色，中途没有白底闪一下。
       */
      this.patchSlide(active, { loading: true })
      this.setData({
        slideLoading: true,
        /** 底部也跟着进入 loading：透明度 0 + 骨架（见 dockReady） */
        dockReady: false,
        dockLoading: true,
      })
    } else {
      this.setData({ slideLoading: needAudio })
    }
    /**
     * ⚠️⚠️ **换屏 = 播放被中断**（用户 2026-12-04 报的漏掉的情况）：
     *    要同时处理三件事，否则会出现"划过去了还在念上一句 / 上一句的高亮还在跑"：
     *    ① `soundSeq++` 作废**还在取音**的那一路（它 await 回来会 setData 到旧 id 上）；
     *    ② 停播 + 一次 setData 清掉播放态与高亮（避免闪一帧 50%）；
     *    ③ 清 `loadingId`。
     */
    this.scratch.soundSeq++
    /**
     * ⭐⭐ **翻页触发的那一刻就把这一句的时间轴清零**（用户 2026-12-04 定）：
     *    不然第二页会拿上一句的 `currentTime` 去判词块。
     *    ⚠️ 与下面的 `stopAudio()` 是一对：stop 让播放器 currentTime 归零，
     *      这里让**视图层**的依据同步归零（视图不读播放器，读的是 npMs）。
     */
    this.setData({ npBuffering: false, loadingId: '', activeIpa: '', dockPendingText: '', dockLoading: true, dockReady: false })
    const stoppingId = this.data.activeId
    stopAndResetAudio()
    /** ⭐ 换句 = 停（词块回 100% 由播放器状态订阅负责） */
    stopPlayer()
    if (stoppingId) void stoppingId
    this.armDockSkeleton()
    const cur = this.data.slides[active]
    /** ⭐ 滑到收尾屏：不播放、不拉数据、底部 dock 也不出现（再往上滑没有内容了） */
    if (cur?.kind === 'ending') {
      this.setData({
            onEnding: true,
        flowArticleId: '',
        dockJoined: false,
        dockPendingText: '',
        activeId: '',
        activeBg: 'var(--tk-page, #ffffff)',
        activeFg: 'var(--tk-page-on, #131311)',
      } as never)
      return
    }
    this.setData({ onEnding: false })
    /**
     * ⭐ 记「刷过」：停在这一屏 700ms 以上才算（快速滑过不算），只记 articleId；
     *    写入由 lib/feed-seen 节流到 1.5s。
     */
    if (this.scratch.viewTimer !== null) clearTimeout(this.scratch.viewTimer)
    if (cur?.kind === 'story' && cur.articleId) {
      const seenId = cur.articleId
      this.scratch.viewTimer = setTimeout(() => {
        this.scratch.viewTimer = null
        markArticleSeen(seenId)
        /** ⭐ 攒起来批量上报（服务端据此算"未读"与下一批推荐） */
        this.scratch.pendingViews.push(seenId)
        if (this.scratch.pendingViews.length >= 8) void this.flushViews()
      }, 700)
    }
    if (cur) {
      this.setData({
        /**
         * ⚠️ 还在 loading 的这一屏**不要**把主题换过来（用户 2026-12-06）：
         *    loading 视图要沿用**上一句**的主题，等揭开时才过渡到这一句。
         */
        ...(cur.loading ? {} : { activeBg: cur.bg, activeFg: cur.fg }),
        activeId: cur.articleId,
        activeText: cur.text,
        activeTrans: cur.translation,
        activeParticipants: cur.participantsText,
        activeStdMs: cur.durationMs,
        activeBest: cur.score >= 0 ? cur.score : -1,
        flowArticleId: cur.articleId,
        flowText: cur.text,
        flowStdMs: cur.durationMs,
        flowBest: cur.score,
      })
    }
    /**
     * ⚠️⚠️ **不要在这里清覆盖态** —— 清掉会把"这一句有未提交的录音"的提示一起抹掉
     *    （用户 2026-11-28 报的：录完没提交，滑走再回来，已录态消失了）。
     *    覆盖态由 participate-flow 在新的一句 restore 之后回传：
     *    · 新的一句有缓存录音 ⇒ state=recoded ⇒ 覆盖态出来
     *    · 没有 ⇒ state=try/retry ⇒ 覆盖态自然为空
     *    ⇒ 这里的顺序问题很隐蔽：setData 会把新 articleId 传给子组件，
     *      子组件的 observer **可能同步**回传 state，随后那句 resetOverlay 又把它清掉。
     */
    /** ⭐ 预加载下一句的标准音（S1 时暖 S2，S2 时暖 S3…） */
    const next = this.data.slides[active + 1]
    if (next && next.kind === 'story') preloadAudio(next.audio?.full)
    /** 快到底了就续页 */
    if (active >= this.data.slides.length - 3) void this.loadMore()
    if (cur?.articleId) void this.fill()
    /** 换到别的句子了：上一句的"刚提交"不该再控制本屏 */
    this.setData({ submitting: false })
    /**
     * ⭐⭐ **不在 change 里开播 —— 等翻屏动画结束再播**（用户 2026-12-04 定）。
     *
     * ⚠️ `change` 在下标一切换就触发，此时 swiper 还在做 260ms 的翻页动画；
     *    在这时开播会出现「画面还在飞、声音已经起」的错位。
     * ⇒ 这里只打一个标记，真正开播放在 `onSwiperAnimFinish`。
     */
    this.scratch.pendingPlay = true
  },

  // ── 标准音 ──────────────────────────────────────────────────
  /**
   * ⭐ **点这一屏的空白处 = 播 / 停原声**（用户 2026-11-29 定）。
   * ⚠️ 点词（catchtap）、点播放钮（catchtap）都不会冒泡到这里。
   * ⚠️ 正在播的那一句再点一次 ⇒ 停（`stopAudio` 复位；播放器没有 pause 语义）。
   */
  async onSlideTap(e: WechatMiniprogram.TouchEvent) {
    await this.togglePlay(Number(e.currentTarget.dataset.i))
  },

  /**
   * ⭐ 播 / 暂停 / 继续（点句子空白处、点动作排那颗喇叭都走这里）。
   *
   * ⚠️ 三种情况都只是对**全局播放器**说话，页面不再自己维护播放态：
   *    · 正在播这一句 ⇒ `pause()`（保留位置，"唱到哪"冻结）；
   *    · 暂停中这一句 ⇒ `resumeByUser()`（**唯一恢复入口**，从原处继续）；
   *    · 别的句子 ⇒ `playSlide()`（换曲目）。
   */
  async togglePlay(index: number) {
    const slide = this.data.slides[index]
    if (!slide || slide.kind !== 'story') return
    const ps = playerState()
    if (ps.articleId === slide.articleId) {
      if (ps.status === 'paused') {
        resumeByUser()
        return
      }
      if (ps.status === 'playing') {
        /** ⭐ 暂停时把"这一段播了多久"带上（累计播放时长靠它） */
        if (ps.positionMs > 0) trackPause(ps.articleId, ps.positionMs)
        pause()
        return
      }
    }
    await this.playSlide(index)
  },

  /**
   * ⭐ **预取相邻两句的标准音**（用户 2026-12-04 定）：
   *    · 下一屏：往前滑能立刻出声，不出现 loading；
   *    · **上一屏**：用户可能往回滑，而本地音频缓存有 LRU 上限（30 条）——
   *      被清掉的那一条要能重新热起来，否则回去又要等。
   *    ⚠️ 已经缓存 / 正在下载的都跳过（`ensureLocalAudio` 内部也去重，这里只是省调用）。
   */
  prefetchNeighbors() {
    const at = this.data.active
    for (const idx of [at + 1, at - 1]) {
      const s = this.data.slides[idx]
      if (!s || s.kind !== 'story' || !s.articleId) continue
      /**
       * ⭐ **B 口径下的预取 = 连参与/统计一起备好**（用户 2026-12-06）：
       *    这样滑到下一句时 5 份数据都已就绪，`itemReady()` 直接为真，不再转圈。
       * ⚠️ 统一走 `loadPlayItemInfo`，不再各自 ensureLocalAudio —— 一处入口。
       */
      void loadPlayItemInfo(s.articleId, { preload: true }).catch(() => {
        /* 预取失败不影响当前播放；滑过去时会再走一次（那时失败才会 toast + 跳过） */
      })
    }
  },

  /**
   * ⭐ **这一句的逐词时间戳 + 响度包络**（拿过一次就记住；`null` = 这句没有）。
   *
   * ⚠️ 时间戳并入**句子详情**（`audio.timing`），详情本身是会话级缓存，
   *    所以同一个词通常一次网络都不用再发。
   * ⚠️ 失败也缓存成 `null`：同一句不会再问第二次（高亮退回等分估算）。
   */
  async ensureTiming(
    articleId: string,
  ): Promise<{ starts: number[]; frameMs: number; levels: number[] } | null> {
    const hit = this.scratch.timing[articleId]
    if (hit !== undefined) return hit
    try {
      const detail = await fetchArticleContent(articleId)
      const t = detail.audio?.timing
      const env =
        t && Array.isArray(t.items) && t.items.length > 0
          ? {
              starts: t.items.map((it: { startMs: number }) => it.startMs),
              frameMs: Number(t.frameMs) || 0,
              levels: Array.isArray(t.levels) ? t.levels : [],
            }
          : null
      this.scratch.timing[articleId] = env
      return env
    } catch {
      this.scratch.timing[articleId] = null
      return null
    }
  },

  /**
   * ⭐ **播放 / 暂停这一屏的原声** —— 页面对播放器只做两件事：`playTrack` / `pause`。
   *
   * ⚠️ 页面上**不再持有** playingId / paused / activeWord 的真相：
   *    它们全部来自 `lib/player` 的状态，页面只是把状态镜像到 data 给 WXML 用。
   *    ⇒ 浮层、二级页、录音流程都调同一个播放器，不需要各自补规则。
   */
  async playSlide(index: number, opts: { silent?: boolean } = {}) {
    const slide = this.data.slides[index]
    const full = slide?.audio?.full
    if (!slide || !full) return
    const id = slide.articleId
    /** 已经在放这一句 ⇒ 当作"停"（点一下正在播的那句） */
    if (playerState().articleId === id && playerState().status === 'playing') {
      stopPlayer()
      return
    }
    if (this.data.loadingId === id) {
      this.setData({ loadingId: '' })
      return
    }
    const seq = ++this.scratch.soundSeq
    this.setData({ loadingId: id, audioError: '' })
    try {
      /**
       * ⭐⭐ **一句的完整数据走同一个入口**（用户 2026-12-06 定的 `loadPlayItemInfo`）：
       *    详情 + 标准音（关键，失败会抛），参与/统计在内部并发补（次要，失败不抛）。
       *
       * ⚠️⚠️ 详情里**已经带 `audio.timing`**（迁移 0085 起时间戳存 `articles.timing`）
       *    ⇒ 这里不再单独发一次"取时间戳"的请求，少一个 RTT。
       */
      const info = await loadPlayItemInfo(id, { withAudio: true })
      if (seq !== this.scratch.soundSeq || this.data.loadingId !== id) return
      const src = info.audioSrc
      if (!src) throw new PlayItemError('标准音没准备好')

      /** 时间戳：详情里带了就用（顺手塞进本页缓存，下次零请求） */
      const t = info.detail.audio?.timing
      const env =
        t && Array.isArray(t.items) && t.items.length > 0
          ? {
              starts: t.items.map((it: { startMs: number }) => it.startMs),
              frameMs: Number(t.frameMs) || 0,
              levels: Array.isArray(t.levels) ? t.levels : [],
            }
          : null
      if (env) this.scratch.timing[id] = env
      else if (this.scratch.timing[id] === undefined) this.scratch.timing[id] = null

      /**
       * ⭐ **这一屏此刻才切开 loading**（它的数据已经齐了）。
       * ⚠️ 只改这一屏自己的标记，不要重算整个 slides（滑屏期间那是禁区）。
       */
      /**
       * ⭐ **先让 loading 屏画出一帧，再切开**（用户 2026-12-06：loading 可以是 0 秒，
       *    但"loading → theme"的过渡不能丢）。
       * ⚠️ 同一次 setData 里把 loading 关掉的话，界面上根本没出现过 loading 状态，
       *    `.sl` 的 `background-color/color` 过渡就不会触发 —— 主题色会"跳"一下。
       *    用 `wx.nextTick` 排到渲染之后：一帧 loading，然后 280ms 过渡到主题。
       */
      const revealSlide = this.data.slides[index]
      /** ⚠️ 先放开强制 loading，再排到渲染后揭开（否则 syncSlides 会一直压着它） */
      this.scratch.forceLoadingId = ''
      wx.nextTick(() => {
        if (this.scratch.destroyed) return
        const readyId = revealSlide?.articleId ?? ''
        const dockOk = !!readyId && this.dockReadyOf(readyId)
        this.patchSlide(index, { loading: false })
        this.setData({
          loadingId: '',
          slideLoading: false,
          activeBg: revealSlide ? revealSlide.bg : this.data.activeBg,
          activeFg: revealSlide ? revealSlide.fg : this.data.activeFg,
          /** ⭐ 数据齐了 ⇒ 底部此刻才淡入（0 → 100%） */
          dockReady: dockOk,
          dockLoading: !dockOk,
        })
        if (!dockOk && readyId) void this.ensureDockReady(readyId)
      })
      if (seq !== this.scratch.soundSeq) return
      await playTrack({
        articleId: id,
        src,
        starts: env?.starts ?? null,
        words: slide.words.length,
        durationMs: Number(slide.durationMs) || playerDurationMs(),
        levels: env?.levels ?? [],
        frameMs: env?.frameMs ?? 0,
      })
      this.setData({ playingMine: '', npBreath: !(env && env.levels.length > 0) })
      /**
       * ⭐ **底部条此刻才淡入**（之前一直透明度 0）。
       * ⚠️ 参与状态还没到 ⇒ 去补拉（最多两次），不要留一个没有按钮的底部。
       */
      const dockReady = this.dockReadyOf(id)
      this.setData({ dockReady, dockLoading: !dockReady })
      if (!dockReady) void this.ensureDockReady(id)
      this.scratch.skipFails = 0
      this.prefetchNeighbors()
    } catch (err) {
      if (this.data.loadingId === id) this.setData({ loadingId: '' })
      this.setData({ slideLoading: false })
      this.onPlayItemFailed(err as Error)
    }
  },

  /**
   * ⭐⭐ **一句加载失败 ⇒ toast「句子加载失败」+ 自动滑到下一句**（用户 2026-12-06 定）。
   *
   * ⚠️ 连续失败**有上限**（`skipFails < 3`）：句库整体挂掉时不能一路狂滑，
   *    否则屏幕自己在飞。到上限就停下，把错误交还界面（`audioError` → 浮条 + 重试）。
   * ⚠️ 只在**浏览态**跳：录音/检测/出分期间屏幕不能自己动。
   */
  onPlayItemFailed(err: Error): void {
    wx.showToast({ title: '句子加载失败', icon: 'none' })
    this.setData({ audioError: err?.message || '句子加载失败' })

    const total = this.data.slides.length
    const next = this.data.active + 1
    const canSkip =
      this.data.phase === 'idle' &&
      (this.scratch.skipFails ?? 0) < 3 &&
      next < total &&
      !!this.data.slides[next]
    if (!canSkip) return

    this.scratch.skipFails = (this.scratch.skipFails ?? 0) + 1
    console.warn('[play] 这一句加载失败，自动滑到下一句：' + (err?.message || ''))
    this.jumpTo(next)
    void this.playSlide(next, { silent: true })
  },

  /**
   * ⭐⭐ **只要页面上要出现浮层 / 跳新页面，先把声音停干净**（用户 2026-11-30 定的原则）。
   *    覆盖三路：标准音（含还在取音的那一路）、我自己的录音回放、逐词高亮计时器。
   * ⚠️ 清 `loadingId` 是为了掐掉"取音回来才开始播"的那一路 —— 只 `stopAudio()`
   *    挡不住它（它还没开始播）。
   */
  stopAllSound() {
    /** ⭐ 自增序号：作废"正在取音、还没出声"的那一路（否则它会在新录音开始后才响） */
    this.scratch.soundSeq++
    this.setData({ loadingId: '', playingMine: '' })
    stopPlayer()
  },

  /**
   * ⭐ 播放结束的统一收尾 —— 现在只剩一句话：**让播放器停**。
   *
   * ⚠️ `playingId` / `paused` / `activeWord` 的清理由播放器状态订阅统一做
   *    （页面不再自己逐个清，那正是"一闪一帧全实"的来源）。
   */
  finishPlayback(articleId: string): void {
    if (playerState().articleId !== articleId) return
    stopPlayer()
  },

  // ── 参与（六态）─────────────────────────────────────────────
  /** 这一屏当前那句 */
  activeSlide(): Slide | null {
    const s = this.data.slides[this.data.active]
    return s && s.kind === 'story' ? s : null
  },

  /**
   * 胶囊 / 圆钮 ⇒ **直接开录音**。
   *
   * ⚠️⚠️ **录音不做用户拦截**（用户 2026-12-04 定）：
   *    录音是免费的本地动作（麦克风 + 本地分析，不花服务端任何资源），
   *    在这里拦一次"你还没加入"只会把还没有账号的人挡在门外，
   *    而他想做的第一件事往往就是**先读一句试试**。
   *    ⇒ 唯一的拦截点在**提交**（`participate-flow.submit()` 里那一次 `ensureAuthed()`），
   *      那是真的会写服务端数据的动作。
   * ⚠️ 不要在别处再加第二个拦截点 —— 全站只有 `lib/auth` 的 `ensureAuthed()` 一份。
   */
  onRecord() {
    const slide = this.activeSlide()
    if (!slide || this.data.starting) return
    /**
     * ⚠️⚠️ **按下录音的那一刻就先掐掉原声**（用户 2026-11-29 定）：
     *    先停播 + 清掉"正在取音"的那一路，否则它们会在录音开始后才出声。
     * ⭐ 连逐词高亮一起停（只停播放器的话词块还在跳）。
     */
    this.stopAllSound()
    this.scratch.redoPending = true
    this.startRecTimer()
    this.setData({ phase: 'recording', starting: false })
    this.flow()?.open()
  },

  /**
   * ⭐ 点句子里的某个词 ⇒ 底部弹层给释义。
   * 释义来自这一句自带的词表（`ArticleWordItem.meaning`，内容生成时从 ECDICT 挑的"这句里的意思"），
   * 不是外部词典 API —— 句子屏点词不该依赖外网，而且"这句里什么意思"才是用户要的。
   * ⚠️ 词表是**详情**里的（列表不带词表）⇒ 第一次点才拉，之后走会话缓存。
   */
  async onWordTap(e: WechatMiniprogram.TouchEvent) {
    /** ⭐ checked 态点词 = 看这一词的讯飞结果（走底部抽屉），不是空闲态的词典 */
    if (this.data.phase === 'pb') {
      void this.onCheckWordTap(e)
      return
    }
    /**
     * ⭐ **原声正在播时，点词不弹面板**（用户 2026-12-05 定）。
     *
     * 理由：播放中词块本来就跟着声音在变色，这时候点词弹出一张卡会把视线从
     * "读到哪了"拽走；而用户此刻想要的其实是**停/继续播放**（点空白处）。
     * ⚠️ 只挡"正在播"（`!paused`）：暂停后仍可点词查释义。
     * ⚠️ 这里**不要**顺手把它转发成"暂停"—— 点词的语义是"查这个词"，
     *    没弹面板已经足够，再改变播放状态会让"我点了一下怎么停了"更困惑。
     */
    const playingSlide = this.activeSlide()
    if (playingSlide && this.data.playingId === playingSlide.articleId && !this.data.paused) return

    const wi = Number(e.currentTarget.dataset.wi)
    const slide = this.activeSlide()
    const raw = slide?.words[wi] ?? ''
    if (!slide || !raw) return
    const clean = raw.replace(/^[^A-Za-z0-9'-]+|[^A-Za-z0-9'-]+$/g, '') || raw
    /** 浮层要出来了 ⇒ **暂停**（关掉后不自动续播，恢复只能点句子空白处） */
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
    /**
     * ⭐⭐ **词典查询与词表无关**（用户 2026-12-05 报"make 显示词库里没有这个词"）。
     *
     * ⚠️ 原来的结构是：先查词表 `detail.words?.[wi]` —— 拿不到就直接显示
     *    「词库里没有这个词」并**结束**，于是**根本走不到词典**。
     *    而实测词表本身是**不全的**（`words[]` 可能短于正文词数，下标也对不上），
     *    于是出现"词表没有 ⇒ 词典也不查"——用户看到的就是一张空卡。
     * ⇒ 现在：**先查词典**（这是卡片的主体），词表只用来补 IPA / tip（拿不到就算了）。
     */
    let ipa = ''
    let tip = ''
    try {
      const detail = await fetchArticleContent(slide.articleId)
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

    void lookupWord(clean).then(({ entry, error }) => {
      /** ⚠️ 期间用户可能已经关了 / 换了词 ⇒ 只更新还停在同一个词上的那一次 */
      if (!this.data.wordSheet.visible || this.data.wordSheet.text !== clean) return
      if (!entry) {
        /** ⭐ 失败原因**直接写在卡上**：域名/网络/解析 三种一眼可分，不用再猜 */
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

  /**
   * ⭐ 「听我这一遍」—— 只播**这个词**在我录音里的那一段（按词级时间戳切片）。
   *    与「听标准」并排，用户才能真正听出差别在哪（用户 2026-12-02 的诉求：
   *    只知道这个词错了，不知道错在哪）。
   */
  async onWordPlayMine() {
    const { submissionId, startMs, endMs } = { submissionId: this.data.checkSubmissionId, startMs: this.data.checkWordSheet.startMs, endMs: this.data.checkWordSheet.endMs }
    if (!submissionId || !(endMs > startMs)) {
      wx.showToast({ title: '这一遍没有分段录音', icon: 'none' })
      return
    }
    try {
      const r = await fetchSubmissionAudio(submissionId)
      const src = r.audio?.src
      if (!src) throw new Error('录音已经不在了')
      this.stopAllSound()
      await playAudioUrl(src, '我的发音', () => {}, { startMs, endMs })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || '放不出来', icon: 'none' })
    }
  },

  /**
   * ⭐⭐ **一个词的发音**，三个来源按顺序退（两处词卡共用这一条路）。
   *
   *   ① **标准音里这个词那一段**（离线，句中读音；`timing` 有就用，条数不等就等分估）
   *   ② **词典发音**（有道 dictvoice，孤立读音；需 downloadFile 白名单含 dict.youdao.com）
   *   ③ **微信同声传译**（最后兜底；它要求公众平台添加插件）
   *
   * ⚠️ 三处都失败才报错 —— 而且报的是"最后一步"的原因。
   */
  async playWordAudio(wi: number, rawWord: string): Promise<void> {
    const word = String(rawWord ?? '')
    if (!word) return
    this.stopAllSound()

    /**
     * ⭐⭐ **① 词典发音优先**（用户 2026-12-05 定）。
     *
     * 词卡上的喇叭 = "这个**词**怎么念" ⇒ 就该用词典给的那条读音。
     * ⚠️ 之前顺序是「标准音切片 → 词典」，于是点喇叭听到的是**这句里那一段**
     *    （连读/弱读、甚至有上下文噪音），用户明确要求改成从有道拉。
     */
    const dictUrl = dictAudioUrl(word, 1)
    if (dictUrl) {
      try {
        await playAudioUrl(dictUrl, '词典发音', () => {})
        markDictWordKnown(word)
        return
      } catch {
        /* 词典没这条 / 网络 / 白名单 ⇒ 下一步 */
      }
    }

    /** ② 标准音切片（离线；句中读音，作为没有词典音频时的替代） */
    const slide = this.activeSlide()
    const full = slide?.audio?.full
    if (slide && full && wi >= 0) {
      try {
        const detail = await fetchArticleContent(slide.articleId)
        const items = detail.audio?.timing?.items
        const starts = items && items.length > 0 ? items.map((it) => it.startMs) : null
        const n = slide.words.length
        let seg: { startMs: number; endMs: number } | null = null
        if (starts && wi < n) {
          if (starts.length === n) {
            const startMs = starts[wi] ?? 0
            const endMs = wi + 1 < n ? (starts[wi + 1] ?? startMs + 600) : startMs + 600
            seg = { startMs, endMs }
          } else {
            /** ⚠️ 条数对不上（老时间戳文件没重算）⇒ 等分估一段，别直接没声音 */
            const durMs = Number(slide.durationMs) || Math.round(currentAudioDuration() * 1000)
            if (durMs > 0) {
              seg = { startMs: Math.round((wi / n) * durMs), endMs: Math.round(((wi + 1) / n) * durMs) }
            }
          }
        }
        if (seg) {
          const src = await ensureLocalAudio(full, slide.audio!.kind)
          if (src) {
            await playAudioUrl(src, '这个词', () => {}, seg)
            return
          }
        }
      } catch {
        /* 切不出来 ⇒ 下一步 */
      }
    }

    /**
     * ③ 插件兜底。
     *
     * ⚠️⚠️ **`speak()` 只负责"合成并返回可播路径"，它自己不出声！**
     *    必须再走一次共用播放器。
     */
    const file = await speak(word)
    if (file) await playAudioUrl(file, '插件发音', () => {})
  },

  /** ⭐ 「听标准」—— 与词卡那颗喇叭**同一条链路**（别各写一套） */
  onWordPlayStd() {
    const { word, wi } = this.data.checkWordSheet
    void this.playWordAudio(wi, word).catch((err: Error) => {
      wx.showToast({ title: err?.message || '取不到这个词的发音', icon: 'none', duration: 2500 })
    })
  },


  /** 弹层里那颗喇叭：一个词的发音（见 playWordAudio 的三级来源） */
  onWordSpeak() {
    const { text: w, wi } = this.data.wordSheet
    void this.playWordAudio(wi, w).catch((err: Error) => {
      wx.showToast({ title: err?.message || '这个词的发音取不到', icon: 'none', duration: 2500 })
    })
  },

  // ── 句子屏的三个动作（收藏 / 榜单 / 分享）────────────
  /**
   * ⭐ 收藏：先改界面再发请求（失败翻回来）—— 与竞技场页同一套口径。
   * ⚠️ 收藏与参与是两件事（没读过也能收藏），所以状态独立拉、独立存。
   */
  async onActionFav(e: WechatMiniprogram.TouchEvent) {
    const index = Number(e.currentTarget.dataset.i)
    const slide = this.data.slides[index]
    if (!slide || slide.kind !== 'story') return
    const id = slide.articleId
    const want = !(this.scratch.fav[id] === true)
    this.scratch.fav[id] = want
    this.patchSlide(index, { fav: want })
    try {
      await setFavorite(id, want)
    } catch (err) {
      this.scratch.fav[id] = !want
      this.patchSlide(index, { fav: !want })
      wx.showToast({ title: (err as Error).message || '收藏没成功', icon: 'none' })
    }
  },

  /** 把「收藏 / 头像」这两个异步数据补到当前句（缓存里有就不再问；`forceAvatars` 强制重拉头像） */
  warmActive(forceAvatars = false) {
    const slide = this.activeSlide()
    if (!slide) return
    const id = slide.articleId

    if (this.scratch.fav[id] === undefined) {
      void fetchFavorited(id)
        .then((on) => {
          this.scratch.fav[id] = on
          const idx = this.data.slides.findIndex((s) => s.articleId === id)
          if (idx >= 0) this.patchSlide(idx, { fav: on })
        })
        .catch(() => {})
    }

    /**
     * ⚠️ 头像缓存设 **60 秒 TTL**：别人在你之后也提交了，滑回来时不能永远显示旧的那 5 个。
     *    自己的提交走 `forceAvatars`（确认之后立刻重拉）。
     */
    const cached = this.scratch.avatars[id]
    if (forceAvatars || !cached || Date.now() - cached.at > 60_000) {
      void fetchArticleParticipations(id, { sort: 'time', limit: 5 })
        .then((r) => attachAvatarSrc(r.items))
        .then((rows) => {
          /**
           * ⚠️ 服务端给的是**云存储 fileID**，必须换址之后才能塞进 <image src>；
           *    没头像 / 换址失败的人退回本地占位图 —— 头像堆叠不能因为一个人没头像就整排消失。
           */
          const list = rows
            .map((it) => it.avatarSrc || '/assets/avatar-placeholder.png')
            .slice(0, 5)
          this.scratch.avatars[id] = { at: Date.now(), list }
          if (this.data.activeId === id) this.syncSlides()
        })
        .catch(() => {})
    }
  },

  // ── 已参与胶囊 → 战绩面板 ─────────────────────────────────
  /**
   * ⭐ 打开战绩面板：分数/名次来自参与记录，**分项与逐词**来自这一句最好那把提交结果。
   * ⚠️ 分项是讯飞原始的四维（标准度/准确度/流利度/完整度），不是我们加权后的五项。
   */
  async onOpenJoined() {
    const slide = this.activeSlide()
    if (!slide) return
    /**
     * ⚠️ 这里**不再手动挂起**：`joinedPanel` 用的是 `bottom-sheet`，
     *    外壳组件已经在 show 的观察者里登记"浮层盖着"（见 lib/overlay-pause.ts）。
     *    ⚠️ 两处都登记会让计数翻倍 —— 恢复仍然正确（成对），但没必要。
     */
    const record = me.participationOf(slide.articleId).record
    const rankText =
      record && record.participantCount > 0
        ? '位列 ' + record.rank + '/' + record.participantCount
        : ''
    this.setData({
      joinedPanel: {
        visible: true,
        loading: true,
        scoreText: record ? formatScore(Number(record.bestScore)) : '',
        ...scoreParts(record ? formatScore(Number(record.bestScore)) : ''),
        rankText,
        durationText: '',
        dims: [],
        wordViews: [],
        /** ⭐ 用户声音播放（user-voice 组件）要的被采纳提交与时长 */
        submissionId: '',
        durMs: 0,
        hasAudio: false,
      },
    })

    try {
      const list = await fetchParticipationSubmissions(slide.articleId)
      const best = list.items
        .filter((it) => it.status === 'scored' && it.score !== null)
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0]
      if (!best) {
        this.setData({ 'joinedPanel.loading': false })
        return
      }
      const st = await fetchSubmissionStatus(best.submissionId)
      const r = st.result
      if (!r) {
        this.setData({ 'joinedPanel.loading': false })
        return
      }
      /**
       * ⭐ 用**我们自己的五项**（与最终分同一定义，用户 2026-12-02 定）；
       *    老成绩没有 parts 时退回讯飞四维（历史数据不重算）。
       */
      const partsView = renderParts((r.parts ?? null) as never)
      const dimsOut = partsView.length > 0
        ? partsView.map((v) => ({ label: v.label, pct: Math.round(v.pct) }))
        : r.dimensions
          ? [
              { label: '标准度', pct: clampPct(r.dimensions.standard) },
              { label: '准确度', pct: clampPct(r.dimensions.accuracy) },
              { label: '流利度', pct: clampPct(r.dimensions.fluency) },
              { label: '完整度', pct: clampPct(r.dimensions.integrity) },
            ]
          : []
      const wordViews = renderWordColors(slide.text, r.words ?? []).map((w, i) => ({
        i,
        text: w.text,
        cls: w.cls,
      }))
      this.setData({
        joinedPanel: {
          visible: true,
          loading: false,
          ...scoreParts(formatScore(r.score)),
          scoreText: formatScore(r.score),
          rankText: r.rank > 0 ? '位列 ' + r.rank + '/' + r.participantCount : rankText,
          durationText: mmss(r.durationMs ?? 0),
          dims: dimsOut,
          wordViews,
          /**
           * ⭐ 顶部声音按钮统一用 `<user-voice>`（图标来自 .icons.json）——
           *    它自己管取音/播/停；**不再**由面板自动播（否则组件状态与声音对不上）。
           */
          submissionId: best.submissionId,
          durMs: Number(r.durationMs ?? 0),
          hasAudio: best.hasAudio,
        },
      })
    } catch {
      this.setData({ 'joinedPanel.loading': false })
    }
  },

  onCloseJoined() {
    this.setData({ 'joinedPanel.visible': false })
    /**
     * ⭐ 面板一关就停掉「我的录音」那一路（用户 2026-12-01 定）：
     *    否则抽屉已经收起，声音还在响，用户找不到它在哪。
     * ⚠️ 只停「我的录音」；**不要** `stopAllSound()` —— 它会把句子原声的 `playingId`
     *    一起清掉，词块灰白与"这一句是不是当前曲目"就丢了。
     * ⚠️ 关面板**不会**自动恢复句子原声（用户 2026-12-05 定）：恢复只能点句子空白处。
     */
    stopAudio()
    this.setData({ playingMine: '', paused: this.data.paused })
  },

  /** 「重新朗读，再次挑战」⇒ 收面板、开录音弹窗（同一个参与流程） */
  onRerecord() {
    this.setData({ 'joinedPanel.visible': false })
    this.stopAllSound()
    /** ⭐ 同样乐观切到 recording，避免"已参与 → 浏览态闪一下 → 录音" */
    this.scratch.redoPending = true
    this.startRecTimer()
    this.setData({ phase: 'recording' })
    this.flow()?.open()
  },

  /**
   * ⭐ 点「N 人朗读」/名次 ⇒ **跳独立页**（用户 2026-12-05：抽屉改成独立页面）。
   *
   * ⚠️ 原来这里就地拉 100 条、在首页展开抽屉：遮住句子、也分享不出去。
   *    现在只做一件事：带上 articleId 跳过去，取数与排版都在那一页里。
   */
  onOpenBoard() {
    const slide = this.activeSlide()
    if (!slide) return
    /** 跳二级页 ⇒ 暂停；回来**不自动续播**（恢复只能点句子空白处） */
    pause()
    void go(ROUTES.leaderboard.url + '?articleId=' + encodeURIComponent(slide.articleId))
  },

  /** 流程回传状态 ⇒ 决定整页覆盖态 */
  /** 顶部声音按钮的播放状态 ⇒ 整屏呼吸光（playingMine） */
  onVoicePlaying(e: WechatMiniprogram.CustomEvent<{ playing?: boolean }>) {
    const slide = this.activeSlide()
    const id = e.detail?.playing && slide ? slide.articleId : ''
    this.setData({ playingMine: id })
  },

  onVoiceError(e: WechatMiniprogram.CustomEvent<{ message?: string }>) {
    wx.showToast({ title: e.detail?.message || '这段录音播不出来', icon: 'none' })
  },

  onFlowState(
    e: WechatMiniprogram.CustomEvent<{
      articleId: string
      state: RecordState
      score: number
      durationMs: number
      fresh?: boolean
    }>,
  ) {
    const { articleId, state, score, durationMs, fresh } = e.detail
    if (!articleId || articleId !== this.data.flowArticleId) return
    /** ⭐ 顶部「用户声音」按钮：本机录音 / 已提交那一段 + 时长（flow 是最新来源） */
    const v = this.flow()?.voiceInfo()
    if (v) this.setData({ voiceSrc: v.src, voiceSubmissionId: v.submissionId, voiceDurMs: v.durationMs })
    /**
     * ⭐ 只有「非 checking」才知道这一句最终该显示什么（checking 之后还会变 scored）
     *    ⇒ 用这些状态作为底部就绪的判据，避免骨架一撤又闪成别的按钮。
     */
    if (state !== 'checking') {
      this.scratch.flowStates[articleId] = true
      this.checkDockReady()
    }
    this.setData({ flowState: state, flowScore: score, flowDuration: durationMs || 0 })
    /**
     * ⭐ 出分（`scored`、结果浮层还开着）时，底部**仍然保留「已录」那一排**
     *    （× / 试听 / ✓，设计稿 3.pages/index/recorded）—— 用户 2026-11-29 定。
     *    ⚠️ 它被结果浮层的遮罩盖住、点不到；确认之后流程回传 retry/joined，才切到 dock。
     */
    /**
     * ⚠️⚠️ 整页「口语测评中」只给**刚提交的那一把**（fresh）看。
     *    进页面时补问上一次没结清的那一把也是 checking，但它不该一打开就盖住整屏
     *    （用户 2026-11-29 报的："每次打开页面都在显示正在口语评测"）。
     */
    if (state === 'checking' && fresh) this.setData({ submitting: true })
    if (state !== 'checking') this.setData({ submitting: false })
    /**
     * ⭐ 端侧状态 → 页面四态：
     *   recoded  = 录完了（可以提交）→ recorded
     *   checking = 刚提交、正在评测 → checking（补问上一次的那种不算，fresh 才算）
     *   scored   = 出分 → checked
     *   try/retry = 没录 / 语音不达标 → idle
     */
    /**
     * ⭐ 时长以 flow 回传的 `durationMs` 为准（服务端/缓存里的真实录音长度）：
     *    页面计时器只负责「录音中」的实时显示，异常中断时可能停在 00:00，
     *    而这里拿到的是这一段录音的真实时长。
     */
    if (durationMs > 0) this.setData({ recTimeText: mmss(durationMs) })
    if (state === 'recoded') {
      this.stopRecTimer()
      this.setData({ phase: 'recorded' })
    } else if (state === 'checking' && fresh) {
      this.setData({ phase: 'checking' })
      void this.loadCheckingEnergy()
    } else if (state === 'scored') {
      if (fresh) {
        /** ⭐ 刚出分：由 onFlowDetail（fresh=true）切 pb + 弹面板，这里只清待确认胶囊 */
        this.setData({ dockPendingText: '' })
      } else if (this.data.phase !== 'pb') {
        /**
         * ⭐ 上次没确认的那一把（本次会话不是「刚出分」）：
         *    留在句子浏览态，底部换成「待确认测评」胶囊。
         *    ⚠️ 已经在 pb 时忽略重复的非 fresh 事件，不能把用户踢回浏览态。
         */
        this.setData({ phase: 'idle', dockPendingText: this.data.checkScoreText })
      }
    } else if (state === 'try' || state === 'retry') {
      /**
       * ⚠️⚠️ **重录途中会先丢弃旧录音**（flow 回到 try）—— 这一下绝不能把 phase 拽回 idle，
       *    否则就是用户报的「recorded → 浏览态闪一下 → recording」。
       */
      if (this.scratch.redoPending || this.scratch.pbHold) return
      this.stopRecTimer()
      /** 回到默认态：把上一次出分的逐词染色一起清掉 */
      this.setData({ phase: 'idle', checkArticleId: '', checkWordCls: [], dockPendingText: '' })
    }
    /**
     * ⚠️ 旧的 recorded/submitting 浮层已经由四态（phase）接管 —— 这里**不再**写 `overlay`。
     *    之前它停在 'recorded' 会把底部 dock 的 `overlay === ''` 判假 ⇒ 底部整块消失（用户报的）。
     */
    this.setData({ overlay: '' })
  },

  /**
   * 确认之后 ⇒ 重拉这一句的参与记录（横条上的分数/名次要跟着变）。
   * ⚠️ 头像堆叠也要一起失效重拉：它是按「最新 5 个参与者」取的，确认后多了一个人，
   *    但缓存里还是上一次的 5 个 ⇒ 表现为"N 人参与变了、头像没变"。
   */
  onFlowSettled(e?: WechatMiniprogram.CustomEvent<{ articleId?: string; earned?: number }>) {
    this.stopRecTimer()
    /**
     * ⭐ 确认（更新 / 保留）⇒ **收起面板、留在 pb 态**（用户 2026-12-03 定）：
     *    pb 是"我的最佳战绩"页，正文的逐词上色与分数卡都保留。
     */
    this.stopAllSound()
    this.setData({ phase: 'pb', checkPanel: { visible: false }, dockPendingText: '' })
    const slide = this.activeSlide()
    if (!slide) return
    void refreshParticipation(slide.articleId).finally(() => {
      /** ⚠️ 强制重拉、但**先不删缓存** —— 删了会在新头像回来前闪一下空 */
      void this.warmActive(true)
      /** ⭐ pb 展示的是**最佳战绩**（待确认那把可能只是"保留"）—— 记录单源 */
      const rec2 = me.participationOf(slide.articleId).record
      if (rec2) {
        this.applyRecordToPb(rec2, slide.articleId)
      }
      /** ⭐ pb 的一句提示：位列 + 距离前一位还差几分 */
      const rec = me.participationOf(slide.articleId).record
      const rank = rec && rec.participantCount > 0 ? '位列第 ' + rec.rank + '/' + rec.participantCount : ''
      const gap = Number(this.data.gapToPrev) || 0
      this.setData({ pbRankText: rank + (rank && gap > 0 ? '，距离前一位还差 ' + formatScore(gap) + ' 分' : '') })
    })
    /** ⭐ 回到浏览态后提示这一把赚到的饼干（用户 2026-12-01 定） */
    const earned = Number(e?.detail?.earned ?? 0)
    if (earned > 0) wx.showToast({ title: '+' + earned + '🍪', icon: 'none' })
    /**
     * ⭐ 能量环动效：确认后能量被扣，重新读回余额并逐帧过渡
     *    （`animatingEnergy` 期间不让 store 广播直接覆盖，否则会跳变）。
     */
    const before = this.data.energyPct
    this.scratch.animatingEnergy = true
    void refreshMe()
      .catch(() => {})
      .finally(() => {
        const user = me.getState().userInfo as
          | { energy?: number; energyInfiniteUntil?: string | null }
          | null
        /** ⭐ 无限能量生效期：环画满（不显示"扣了 20%"的动画） */
        const after = isEnergyPassActive(user?.energyInfiniteUntil)
          ? 100
          : typeof user?.energy === 'number'
            ? user.energy
            : before
        this.syncNavState()
        this.animateEnergy(after)
      })
  },

  /**
   * ⭐ 某一张头像解码完成 ⇒ 把它翻成"可显示"，CSS 接着做 240ms 淡入（用户 2026-12-06）。
   * ⚠️ 用下标而不是 URL 当键：URL 含 `/`、`:`，拼 setData 路径会出错。
   */
  onAvaLoad(e: WechatMiniprogram.CustomEvent): void {
    const ds = e.currentTarget.dataset as { i?: number; j?: number }
    const i = Number(ds.i)
    const j = Number(ds.j)
    if (!Number.isFinite(i) || !Number.isFinite(j)) return
    const url = this.data.slides[i]?.avaItems?.[j]
    if (url) this.scratch.avaLoadedUrls[url] = true
    const cur = this.data.slides[i]
    if (!cur) return
    const avaLoaded = (cur.avaLoaded ?? []).slice()
    avaLoaded[j] = true
    this.patchSlide(i, { avaLoaded })
  },

  /** ⭐ 把 store 里的能量/连战同步到导航（动画期间不覆盖能量值） */
  syncNavState() {
    const user = me.getState().userInfo as
      | {
          energy?: number
          energyInfiniteUntil?: string | null
          streak?: { streakDays?: number; readToday?: boolean }
        }
      | null
    /** ⭐ 无限能量生效期：环画满 —— 百分比没有意义（prd §7.7） */
    const pct = isEnergyPassActive(user?.energyInfiniteUntil)
      ? 100
      : typeof user?.energy === 'number'
        ? Math.max(0, Math.min(100, Math.round(user.energy)))
        : 0
    const streak = Number(user?.streak?.streakDays ?? 0)
    /** ⭐ 今天是否已经参与过（= StreakView.readToday）⇒ 决定火焰灰/彩（用户 2026-12-06） */
    const done = !!(user?.streak as { readToday?: boolean } | undefined)?.readToday
    this.setData({
      ...(this.scratch.animatingEnergy ? {} : { energyPct: pct }),
      streakDays: streak,
      streakDone: done,
    })
  },

  /** ⭐ 能量环动效：从当前值逐帧过渡到目标值（checked 确认后调） */
  animateEnergy(to: number) {
    const target = Math.max(0, Math.min(100, Math.round(to)))
    if (this.scratch.energyTimer !== null) clearInterval(this.scratch.energyTimer)
    const from = this.data.energyPct
    if (from === target) return
    const steps = 14
    const stepMs = 28
    let i = 0
    this.scratch.animatingEnergy = true
    this.scratch.energyTimer = setInterval(() => {
      i += 1
      const v = Math.round(from + ((target - from) * i) / steps)
      this.setData({ energyPct: v })
      if (i >= steps) {
        if (this.scratch.energyTimer !== null) clearInterval(this.scratch.energyTimer)
        this.scratch.energyTimer = null
        this.scratch.animatingEnergy = false
      }
    }, stepMs)
  },

  /** 底部状态是否齐了：参与记录已拉到 + flow 报过这一句的最终状态 */
  checkDockReady() {
    if (!this.data.dockLoading) return
    const slide = this.activeSlide()
    if (!slide) return
    const { loaded } = me.participationOf(slide.articleId)
    if (loaded && this.scratch.flowStates[slide.articleId]) {
      this.clearDockSkeletonTimer()
      this.setData({ dockLoading: false })
    }
  },
  /**
   * ⚠️ **不再有"等 2s 就放行"的兜底**（用户 2026-12-06）：
   *    那条兜底会在数据没到时先画出「点击录音，朗读挑战」，等数据到了再切成战绩胶囊 ——
   *    正是"先闪一下错误状态"的来源。
   * ⇒ 现在只有两条路：数据齐了才画（`dockReady`），否则整条透明度 0 + 骨架。
   *    ⚠️ 极端情况（接口一直失败）由 playSlide 的失败处理兜：toast + 自动滑到下一句。
   */
  armDockSkeleton() {
    this.clearDockSkeletonTimer()
  },
  clearDockSkeletonTimer() {
    if (this.scratch.dockSkeletonTimer !== null) {
      clearTimeout(this.scratch.dockSkeletonTimer)
      this.scratch.dockSkeletonTimer = null
    }
  },

  /**
   * ⭐ 句子页底部「最佳战绩」胶囊 ⇒ 进入 **pb 态**（用户 2026-12-03 定）。
   *    内存里已有这一句的成绩就直接用；否则拉这一句最好的那次提交再拼。
   */
  /**
   * ⭐ 句子页「最佳战绩」胶囊 ⇒ pb 态。
   *
   * ⭐⭐ **唯一数据源：这一句的参与记录**（GET /api/user/participation/{articleId}）。
   *    记录里已经带齐 pb 要的全部东西：最佳分 / 四项 / 逐词 / 时长 / 名次 /
   *    以及 `bestSubmissionId`（被采纳、录音被保留的那一份）。
   *    录音按这个 id 走「单取一段录音」接口 —— 与旧战绩面板自动播放同一条路。
   *    ⚠️ 不要再拉「提交列表 / status」：那是第二套真相。
   */
  /**
   * ⭐ 句子页「最佳战绩」胶囊 ⇒ pb 态。
   *
   * ⭐⭐ **唯一数据源：这一句的参与记录**（GET /api/user/participation/{articleId}）。
   *    录音地址按记录里的 `bestSubmissionId` 换成可播 src，交给 `user-voice` 组件
   *    （与 recorded / checking 同一个组件、同一套参数；**不自动播**）。
   *    ⚠️ 不要再拉「提交列表 / status」：那是第二套真相。
   */
  async onOpenPb() {
    const slide = this.activeSlide()
    if (!slide) return
    const articleId = slide.articleId

    let rec = me.participationOf(articleId).record
    if (!rec) {
      wx.showLoading({ title: '加载中', mask: true })
      try {
        await refreshParticipation(articleId)
        rec = me.participationOf(articleId).record
      } catch (err) {
        wx.showToast({ title: (err as Error).message || '加载失败', icon: 'none' })
        return
      } finally {
        wx.hideLoading()
      }
    }
    if (!rec) {
      wx.showToast({ title: '这一句还没有战绩', icon: 'none' })
      return
    }
    /** ① 进 pb 先停掉浏览态的原声 */
    this.stopAllSound()
    this.applyRecordToPb(rec, articleId)
    this.setData({ phase: 'pb', checkPanel: { visible: false } })
    this.updatePbRank(articleId)
    /** ② 地址就绪后交给 user-voice（**不自动播**） */
  },

  /**
   * 参与记录 → pb 要的数据（分数 / 四项 / 逐词 / 时长 / 播放用的提交 id）。
   * ⚠️ 字段全部来自记录，不在这里另取任何接口。
   */
  applyRecordToPb(
    rec: {
      bestScore: number
      scoreParts?: unknown
      wordScores?: { word?: string; score: number; dp?: string }[] | null
      bestSubmissionId?: string
      bestDurationMs?: number
      audio?: { url: string; durationMs: number } | null
    },
    articleId: string,
  ) {
    const slide = this.activeSlide()
    const dims = renderParts((rec.scoreParts ?? null) as never).map((d) => ({
      key: d.key,
      label: d.label,
      value: d.value,
      pct: Math.round(d.pct),
    }))
    const views =
      slide && slide.articleId === articleId
        ? renderWordColors(slide.text, (rec.wordScores ?? []) as never).map((w) => ({ i: w.i, text: w.text, cls: w.cls }))
        : []
    this.setData({
      checkArticleId: articleId,
      checkScore: Number(rec.bestScore),
      checkScoreText: formatScore(Number(rec.bestScore)),
      ...(dims.length > 0 ? { checkDims: dims } : {}),
      ...(views.length > 0 ? { checkPanelViews: views, checkWordCls: views.map((v) => v.cls) } : {}),
      checkSubmissionId: rec.bestSubmissionId ?? '',
      /** ⭐ 录音地址直接用参与记录里的可播地址（不再拿 submissionId 去换） */
      checkAudioSrc: rec.audio?.url ?? '',
      checkDurMs: Number(rec.bestDurationMs ?? 0),
      checkPanelDur: mmss(Number(rec.bestDurationMs ?? 0)),
    })
  },



  /** pb 底部那句：位列第 N/M，距离前一位还差 X 分 */
  updatePbRank(articleId: string) {
    const rec = me.participationOf(articleId).record
    const rank = rec && rec.participantCount > 0 ? '位列第 ' + rec.rank + '/' + rec.participantCount : ''
    const gap = Number(this.data.gapToPrev) || 0
    this.setData({ pbRankText: rank + (rank && gap > 0 ? '，距离前一位还差 ' + formatScore(gap) + ' 分' : '') })
  },

  /**
   * ⭐ 点「待确认测评」胶囊 ⇒ 打开待确认面板（数据来自当前这一句待确认的提交）。
   *    ⚠️ 回到页面时 detail 事件可能还没到 ⇒ 这里**主动拉一次**那次提交的状态；
   *      拉不到就提示"还在检测中"。
   */
  async onOpenPending() {
    const slide = this.activeSlide()
    if (!slide) return
    const rec = me.participationOf(slide.articleId).record
    const sid = rec?.pendingSubmissionId
    if (!sid) {
      wx.showToast({ title: '没有待确认的成绩', icon: 'none' })
      return
    }
    wx.showLoading({ title: '加载中', mask: true })
    try {
      const st = await fetchSubmissionStatus(sid)
      const r = st.result
      if (!r) {
        wx.showToast({ title: '还在检测中，请稍候', icon: 'none' })
        return
      }
      this.setData({ checkSubmissionId: sid })
      this.applyDetailFromResult({ ...r, submissionId: sid })
      /** ⚠️ 面板盖在**当前状态**上（浏览态），确认后才切 pb */
      this.setData({ dockPendingText: '', checkPanel: { visible: true } })
    } catch (err) {
      wx.showToast({ title: (err as Error).message || '加载失败', icon: 'none' })
    } finally {
      wx.hideLoading()
    }
  },

  /** 把一份 SubmitResponse 变成面板/正文要的数据（detail 事件与待确认入口共用） */
  applyDetailFromResult(r: {
    submissionId?: string
    score: number
    previousBest?: number | null
    gapToPrev?: number | null
    durationMs?: number | null
    parts?: unknown
    words?: { word?: string; score: number; dp?: string; startMs?: number; endMs?: number }[]
    dimensions?: unknown
  }) {
    const slide = this.activeSlide()
    const prev = typeof r.previousBest === 'number' ? r.previousBest : -1
    const state: 'update' | 'keep' = prev >= 0 && r.score > prev ? 'update' : r.previousBest === null ? 'update' : 'keep'
    this.onFlowDetail({
      detail: {
        score: r.score,
        prev,
        durationMs: r.durationMs ?? 0,
        gapToPrev: r.gapToPrev ?? null,
        parts: r.parts ?? null,
        dimensions: r.dimensions ?? null,
        words: (r.words ?? []) as unknown[],
        text: slide?.text ?? '',
        state,
      },
    } as unknown as WechatMiniprogram.CustomEvent<never>)
  },

  /** checked 态点词：底部抽屉展示讯飞的逐词结果（分 + 诊断 + 音标/释义） */
  async onCheckWordTap(e: WechatMiniprogram.TouchEvent) {
    const wi = Number(e.currentTarget.dataset.wi)
    const slide = this.activeSlide()
    if (!slide) return
    const scores = this.scratch.checkWordScores
    /** ⚠️ 引擎词表可能与正文字数不一致（多读/漏读）⇒ 必须用对齐表，不能按下标硬套 */
    const align = alignWordScores(
      slide.text,
      scores.map((s: { word?: string }) => s.word ?? ''),
    )
    const at = align[wi]
    const hit = at === null || at === undefined ? null : scores[at]
    let ipa = ''
    let meaning = ''
    let stress = ''
    try {
      const detail = await fetchArticleContent(slide.articleId)
      const w = detail.words?.[wi]
      if (w) {
        ipa = w.ipa || ''
        /**
         * ⚠️ **释义不用词表那份**（用户 2026-12-05 定：要词典义，不要"这句里的意思"）。
         *    下面在 setData 之后异步查一次词典补上；这里先留空。
         */
        meaning = ''
        /** ⭐ 句重音：1 重读 / 0 普通 / -1 弱读（词表里按句算的） */
        stress = w.stress === 1 ? '重读' : w.stress === -1 ? '弱读' : '普通'
      }
    } catch {
      /* 没词表就只显示分数 */
    }
    const dpLabel: Record<string, string> = {
      normal: '发音正常',
      omission: '漏读',
      insertion: '多读',
      repetition: '重复读',
      mispronunciation: '发音不准',
    }
    const score = hit ? Math.round(hit.score) : -1
    this.setData({
      checkWordSheet: {
        visible: true,
        wi,
        word: slide.words[wi] ?? '',
        ipa,
        meaning: meaning || '查询中…',
        score,
        dp: hit ? dpLabel[hit.dp ?? 'normal'] ?? '' : '没有这一词的评分',
        stress,
        levelClass: score < 0 ? '' : score >= 80 ? 'cws-score-ok' : 'cws-score-warn',
        badPhones: hit && Array.isArray((hit as { badPhones?: string[] }).badPhones) ? ((hit as { badPhones?: string[] }).badPhones as string[]) : [],
        startMs: hit ? Number((hit as { startMs?: number }).startMs ?? 0) : 0,
        endMs: hit ? Number((hit as { endMs?: number }).endMs ?? 0) : 0,
      },
    })
    /** ⭐ 释义走词典（与浏览态词卡同一条：见 lib/api/dict） */
    const word = slide.words[wi] ?? ''
    void lookupWord(word).then(({ entry, error }) => {
      if (!this.data.checkWordSheet.visible || this.data.checkWordSheet.word !== word) return
      this.setData({
        'checkWordSheet.meaning': entry?.senses?.[0] ?? '词典没取到：' + (error || '未知原因'),
      })
    })
  },
  onCheckWordClose() {
    this.setData({ 'checkWordSheet.visible': false })
  },

  /**
   * ⭐ 覆盖态（recorded / checking / pb）点**空白区域** = 顶栏那颗用户录音按钮的播放/暂停
   *    （用户 2026-12-04 定：空白区点击等价于点顶部图标）。
   * ⚠️ 只在这三态生效；录音中/浏览态点空白各有别的含义（录音态由流程吞掉）。
   */
  onBlankTap() {
    const phase = this.data.phase
    if (phase !== 'recorded' && phase !== 'checking' && phase !== 'pb') return
    /**
     * ⚠️ 顶部那颗「用户声音」按钮已随 rc-head 搬进 `<player>`（B126 第 1 步）——
     *    页面自己不再直接持有 `#voice`，要穿过组件去拿它的实例。
     */
    const player = this.selectComponent('#player') as unknown as {
      selectComponent?: (sel: string) => unknown
    } | null
    const voice = player?.selectComponent?.('#voice') as { onTap?: () => void } | null
    voice?.onTap?.()
  },

  /** 空处理器：给拦截层吞掉触摸事件用 */
  noop() {},

  // ── 录音→检测四态（页面自绘） ───────────────────────────────
  /** 开始/刷新录音计时 */
  startRecTimer() {
    this.stopRecTimer()
    this.scratch.recStartedAt = Date.now()
    this.setData({ recTimeText: '00:00' })
    this.scratch.recTimer = setInterval(() => {
      const secs = Math.floor((Date.now() - this.scratch.recStartedAt) / 1000)
      const mm = String(Math.floor(secs / 60)).padStart(2, '0')
      const ss = String(secs % 60).padStart(2, '0')
      this.setData({ recTimeText: mm + ':' + ss })
    }, 200)
  },
  stopRecTimer() {
    if (this.scratch.recTimer !== null) {
      clearInterval(this.scratch.recTimer)
      this.scratch.recTimer = null
    }
  },
  /** 提交后：读回新的能量余额，画「本次检测消耗20%能量，剩余N%」 */
  async loadCheckingEnergy() {
    try {
      await refreshMe()
    } catch {
      /* 问不到就只显示消耗，不编余额 */
    }
    const e = me.getState().userInfo?.energy
    const pct = typeof e === 'number' ? Math.max(0, Math.min(100, Math.round(e))) : null
    this.setData({
      checkEnergyText: pct === null ? '本次检测消耗20%能量' : '本次检测消耗20%能量，剩余' + pct + '%',
    })
  },

  /** 录音音量（0–1）⇒ 驱动底部多重渐变光 */
  onRecLevel(e: WechatMiniprogram.CustomEvent<{ v: number }>) {
    const v = Number(e.detail?.v) || 0
    this.setData({ recLevel: v })
  },

  /** 录音失败（麦克风没开/权限等）⇒ 复位乐观切过去的「录音中」 */
  onRecFail() {
    this.scratch.redoPending = false
    this.stopRecTimer()
    this.setData({ phase: 'idle' })
  },

  /** 录音真正开始（麦克风已开）⇒ 切「录音中」并起计时 */
  onRecStarted() {
    this.scratch.redoPending = false
    this.startRecTimer()
    /** ⭐ 新的一把 ⇒ 上一把的逐词颜色作废（否则一开录还挂着上次的红绿） */
    this.setData({ phase: 'recording', checkArticleId: '', checkWordCls: [], checkEnergyText: '' })
    void this.loadIpa()
  },
  /**
   * ⭐ 整句 IPA —— 录音 / 已录态显示在**译文的位置**（用户 2026-12-01 定：不做逐词标注）。
   * 词表来自句子详情（会话级缓存），拼起来就是整句音标。
   */
  async loadIpa() {
    const slide = this.activeSlide()
    if (!slide) return
    try {
      const detail = await fetchArticleContent(slide.articleId)
      /**
       * ⚠️ 词表里**每个词的 `ipa` 自带一对斜杠**（如 `/ðə/`），
       *    所以必须先**剥掉**再拼，最后整句只包一对 ——
       *    否则会出现「//ðə/ /pɹɪˈsɪpɪtəs/ … /」（用户 2026-12-04 报的那个）。
       */
      const ipa = (detail.words ?? [])
        .map((w) => String(w.ipa ?? '').replace(/^\/+|\/+$/g, '').trim())
        .filter((x) => !!x)
        .join(' ')
      this.setData({ activeIpa: ipa ? '/' + ipa + '/' : '' })
    } catch {
      this.setData({ activeIpa: '' })
    }
  },
  /**
   * ⭐ 顶部「波形 + 时长」＝ 播放/暂停**用户自己的录音**（用户 2026-12-01 定）。
   *    · 录音中不响应（正在录，不能放）；
   *    · 正在放 ⇒ 再点一次停掉；
   *    · `playingMine` 驱动图标状态，播完自动复位。
   */
  /** 状态 1：结束录音（用户手动停） */
  onRecStop() {
    this.flow()?.stopRecording()
  },
  /** 状态 2：× 删除这一段录音 ⇒ 回到 idle */
  onRecDiscard() {
    /**
     * ⚠️ 确认框由 flow 统一弹（onRedo）—— 页面**不再自己弹**，否则会叠两个。
     *    确认后 flow 丢弃录音并抛 `discarded`，宿主再 toast。
     */
    this.stopAllSound()
    this.flow()?.onRedo()
  },
  /** flow 确认丢弃之后：toast 提示（状态由 flow 的 restore 驱动回浏览态） */
  onRecDiscarded() {
    this.stopRecTimer()
    this.setData({ checkArticleId: '', checkWordCls: [], dockPendingText: '' })
    wx.showToast({ title: '录音已清除', icon: 'none' })
  },

    /**
   * 状态 2：右侧「重录」——清掉当前录音并**直接开始新的一次录音**。
   * ⚠️ 清完会短暂经过 try 状态：用 redoPending 挡住那一下，避免 phase 闪回浏览态。
   */
  onRecRedo() {
    this.stopAllSound()
    this.scratch.redoPending = true
    this.startRecTimer()
    this.setData({ phase: 'recording' })
    this.flow()?.restartRecording()
  },
  /** 状态 2：提交检测 */
  onRecSubmit() {
    this.flow()?.onConfirm()
  },
  /** 状态 4：确认/保留战绩 ⇒ 回到 idle（结算由 flow 完成） */
  /**
   * ⭐⭐ **确认 = 页面自己发请求**（用户 2026-12-03 定）：
   *    点头立刻置灰 + 转圈 → 调 confirm → 成功后收起面板、重画 pb、toast 饼干；
   *    失败则恢复按钮并提示。
   *    ⚠️ 不走 flow 的 onPanelConfirm：待确认入口是页面自己取的状态，
   *      flow 的缓存里可能没有这一把（那样点了会"没反应"）。
   */
  async onCheckConfirm() {
    if (this.data.checkPanelBusy) return
    /** ⚠️ 兜底：面板可能是从「待确认」入口开的，而记录里就存着那个 submissionId */
    const slide = this.activeSlide()
    const sid =
      this.data.checkSubmissionId ||
      (slide ? (me.participationOf(slide.articleId).record?.pendingSubmissionId ?? '') : '')
    if (!sid) {
      wx.showToast({ title: '没有可确认的成绩', icon: 'none' })
      return
    }
    /** ⭐ 确认完要**留在 pb**：flow 的 restore 会抛 try/retry，用这个标记挡住 */
    this.scratch.pbHold = true
    this.setData({ checkPanelBusy: true })
    try {
      const res = await confirmSubmission(sid)
      /**
       * ⭐ 确认成功 ⇒ **收起面板 + 切 pb**（用户 2026-12-04 定）：
       *    ⚠️ 必须在这里显式切 —— 面板可能是从 `checking` 的背后弹出的，
       *       不切的话关掉面板后底部还停在「口语检测中」。
       */
      this.setData({
        checkPanelBusy: false,
        checkPanel: { visible: false },
        phase: 'pb',
        dockPendingText: '',
      })
      /** ⚠️ 让 flow 把本地缓存清掉（它可能还认为这一把待确认） */
      this.flow()?.onConfirmedExternally()
      if (slide) {
        await refreshParticipation(slide.articleId)
        const rec = me.participationOf(slide.articleId).record
        if (rec) {
          this.applyRecordToPb(rec, slide.articleId)
          this.updatePbRank(slide.articleId)
        }
      }
      /** ⭐ 饼干到账提示 */
      const earned = Number(res.claimed ?? 0)
      if (earned > 0) wx.showToast({ title: '+' + earned + '🍪', icon: 'none' })
      /** ⭐ 能量动画（与确认后的旧路径一致） */
      const before = this.data.energyPct
      this.scratch.animatingEnergy = true
      void refreshMe()
        .catch(() => {})
        .finally(() => {
          const user = me.getState().userInfo as { energy?: number } | null
          const after = typeof user?.energy === 'number' ? user.energy : before
          this.syncNavState()
          this.animateEnergy(after)
        })
    } catch {
      /**
       * ⭐ 失败 ⇒ **面板不关**、按钮恢复可点，只给一句提示（用户 2026-12-04 定）。
       *    ⚠️ 保持面板 = 让用户能直接再点一次，不用重新走一遍待确认入口。
       */
      this.setData({ checkPanelBusy: false })
      wx.showToast({ title: '更新战绩失败', icon: 'none' })
    }
  },
  /**
   * ⭐ 关闭待确认面板（用户 2026-12-04 定）：
   *    收起面板 → 回**浏览态**，底部胶囊变成「待确认测评：<分数>」。
   *    ⚠️ 关闭 ≠ 确认：这一把仍在服务端待确认，胶囊点开还能再确认。
   *    ⚠️ 确认请求在飞时不可关（按钮侧已挡，这里再兜一层）。
   */
  onCheckConfirmClose() {
    if (this.data.checkPanelBusy) return
    const slide = this.activeSlide()
    this.setData({
      checkPanel: { visible: false },
      checkPanelBusy: false,
      phase: 'idle',
      dockPendingText: this.data.checkScoreText,
      checkArticleId: '',
      checkWordCls: [],
    })
    /** 拉一次记录：胶囊以记录里的 pendingScore 为准（同时让三态与面板重开都对齐） */
    if (slide) {
      void refreshParticipation(slide.articleId).then(() => {
        const rec = me.participationOf(slide.articleId).record
        if (this.data.phase !== 'idle') return
        if (rec?.pendingSubmissionId) {
          this.setData({
            dockPendingText:
              typeof rec.pendingScore === 'number' ? formatScore(rec.pendingScore) : this.data.dockPendingText,
          })
        }
      })
    }
  },

  /** pb 态左键：回句子浏览态 */
  onPbBack() {
    this.stopAllSound()
    this.scratch.pbHold = false
    this.setData({ phase: 'idle', checkArticleId: '', checkWordCls: [], checkPanel: { visible: false }, checkHint: '', pbRankText: '' })
    /** ⭐ 回到浏览态 ⇒ 连胜状态可能刚变（今天第一次参与） */
    void this.syncStreakAfterParticipate()
  },

  /**
   * ⭐⭐ **参与之后刷新连胜图标**（用户 2026-12-06 定）。
   *
   * 口径：今天还没参与 ⇒ 灰色火焰；参与后（从 pb 回到浏览态那一刻）⇒ **彩色火焰**，
   *      天数变化，并 toast「连胜 N 天」。
   *
   * ⚠️ 只在**灰 → 彩**这一下 toast（用 `readToday` 的前后对比判断）。
   *    每次回浏览态都弹一遍会让"连胜"从反馈变成噪音。
   */
  async syncStreakAfterParticipate(): Promise<void> {
    if (!this.scratch || this.scratch.destroyed) return
    const wasDone = this.data.streakDone
    const beforeDays = this.data.streakDays
    try {
      await refreshMe()
    } catch {
      return
    }
    if (this.scratch.destroyed) return
    this.syncNavState()
    const justDone = !wasDone && this.data.streakDone
    if (!justDone) return
    const days = this.data.streakDays
    /**
     * ⚠️ 天数没变也要提示（同一天再读不叠加，但"今天已完成"这件事值得确认一次）——
     *    文案按服务端给的天数，别自己 +1（补签 / 断档都可能有别的算法）。
     */
    wx.showToast({ title: '连胜 ' + Math.max(1, days) + ' 天', icon: 'none' })
    void beforeDays
  },

  /**
   * pb 态右键：**分享占位**（用户 2026-12-03 定：这里后面是一个分享提示层，
   * 让用户选「截图分享 / 转发」，先不接系统转发）。
   */
  onPbSharePlaceholder() {
    wx.showToast({ title: '分享功能即将上线', icon: 'none' })
  },

  /** pb 态中间键：直接重录（乐观切 recording，见 onRerecord 的说明） */
  onPbRerecord() {
    this.stopAllSound()
    this.scratch.pbHold = false
    this.scratch.redoPending = true
    this.startRecTimer()
    this.setData({ phase: 'recording', checkPanel: { visible: false } })
    this.flow()?.open()
  },

  /** flow 透出这一把的分数/前高/四维 ⇒ 画分数卡 */
  onFlowDetail(
    e: WechatMiniprogram.CustomEvent<{
      submissionId?: string
      fresh?: boolean
      score: number
      prev: number
      durationMs?: number
      gapToPrev?: number | null
      parts: unknown
      dimensions: unknown
      words: unknown[]
      text: string
      state: 'update' | 'keep'
    }>,
  ) {
    const d = e.detail
    const { score, prev, parts, words, state, submissionId } = d
    const fresh = d.fresh === true
    /**
     * ⭐ 分数卡用**我们自己算的五项**（韵律 / 短板 / 准确 / 流利 / 完整）——
     *    与最终分同一套定义（用户 2026-12-02 定）；讯飞的 dimensions 只进快照，不再上屏。
     */
    /** ⚠️ 只有**拿到 id** 才覆盖：页面先 setData 的那一个不能被空值抹掉 */
    if (submissionId) this.setData({ checkSubmissionId: submissionId })
    const dims = renderParts(parts as never).map((d) => ({
      key: d.key,
      label: d.label,
      value: d.value,
      pct: Math.round(d.pct),
    }))
    /**
     * ⭐ 逐词上色：**这一把的**分数画在**这一句**的正文上。
     *    出分卡搬到词块后面之后，阅读顺序是「读过的句子逐词染色 → 分数卡」，
     *    颜色必须和卡片是同一份分数（同一次 `applyResult`），不能另起一次请求。
     * ⚠️ 对齐用 `slide.text`，不用事件里的 `text`：正文的 `parts` 就是从 `slide.text`
     *    切出来的，两边取同一个字符串，下标才对得上。
     * ⚠️ 只给**分数所属的那一句**上色：补问上一次出分时当前屏可能已经换了句子，
     *    按 `active` 硬套会把整句染成别人的颜色。
     */
    const slide = this.activeSlide()
    const ownArticle = !!slide && slide.articleId === this.data.flowArticleId
    const wordCls =
      ownArticle && Array.isArray(words) ? renderWordColors(slide.text, words as never).map((w) => w.cls) : []
    this.scratch.checkWordScores = Array.isArray(words) ? (words as { word?: string; score: number; dp?: string }[]) : []
    const prevKnown = Number.isFinite(prev) && prev >= 0
    const panelBtn =
      state === 'update'
        ? '更新战绩：' + (prevKnown ? formatScore(prev) + ' → ' : '') + formatScore(score)
        : '保留战绩：' + formatScore(prevKnown ? prev : score)
    const panelViews =
      ownArticle && Array.isArray(words)
        ? renderWordColors(slide.text, words as never).map((w) => ({ i: w.i, text: w.text, cls: w.cls }))
        : []
    this.setData({
      checkScore: score,
      checkScoreText: formatScore(score),
      checkPrev: prev,
      checkArticleId: ownArticle ? slide.articleId : '',
      checkWordCls: wordCls,
      checkDims: dims,
      checkHint: state === 'update' ? '' : '本次朗读未突破前高' + formatScore(prev),
      checkPanelBtn: panelBtn,
      checkPanelViews: panelViews,
      checkPanelDur: mmss(Number((e.detail as { durationMs?: number }).durationMs ?? 0)),
      checkDurMs: Number((e.detail as { durationMs?: number }).durationMs ?? 0),
      gapToPrev: Number((d as { gapToPrev?: number | null }).gapToPrev ?? 0),
    })
    /**
     * ⭐ **只有本会话刚出分**才自动弹面板；**phase 不动** ——
     *    checking 的句子页（灰化 + 检测中）继续在面板背后，确认后才切 pb
     *    （用户 2026-12-03 明确的口径）。
     *    补问到的旧成绩只在浏览态留「待确认测评」胶囊。
     */
    if (fresh) this.setData({ checkPanel: { visible: true }, dockPendingText: '' })
  },

  // ── 已录覆盖态上的三个动作 ──────────────────────────────────
  onOverlayDiscard() {
    this.flow()?.onRedo()
  },
  /**
   * ⭐ 已录态中间那颗「波形 + 时长」= 播**我自己刚录的**那一段。
   * ⚠️⚠️ 先把原声彻底停干净（页面自己的那一路）再播：
   *    · 可能正在播 ⇒ `stopAudio()` 停掉；
   *    · 可能还在**取音**（还没出声）⇒ 必须清掉 `loadingId`，否则取音回来会在我这段之后
   *      才开始播原声，把用户的录音盖掉（"点了播放，先听到自己，然后被原声打断"）。
   */
  onOverlayPlay() {
    this.setData({ loadingId: '', playingId: '' })
    stopAudio()
    void this.flow()?.playRecording()
  },
  onOverlaySubmit() {
    this.flow()?.onConfirm()
  },

  // ── <player> 的事件接线（B126 第 1 步：逻辑仍在本页） ──────────
  /**
   * ⭐ 把 `<player>` 抛上来的事件**原样转回本页原来的处理函数**。
   *
   * ⚠️ 原有处理函数的签名一个都不改（它们有的读 `e.currentTarget.dataset`、有的读 `e.detail`），
   *    所以这里只按它们要的形状把载荷拼回去：
   *    · 点击 / 加载类 → `currentTarget.dataset`（组件把 `data-*` 原样放进 `e.detail`）；
   *    · 手势 / 子组件类 → `detail`（组件把原 `e.detail` 原样透传）。
   * ⚠️ 第 3 步把逻辑搬进组件之后，这一整节删掉；不要再让页面反过来依赖组件内部。
   */
  onPlayerSlidetap(e: WechatMiniprogram.CustomEvent) {
    this.onSlideTap({ currentTarget: { dataset: e.detail } } as never)
  },
  onPlayerWordtap(e: WechatMiniprogram.CustomEvent) {
    this.onWordTap({ currentTarget: { dataset: e.detail } } as never)
  },
  onPlayerOpenboard(e: WechatMiniprogram.CustomEvent) {
    this.onOpenBoard({ currentTarget: { dataset: e.detail } } as never)
  },
  onPlayerActionfav(e: WechatMiniprogram.CustomEvent) {
    this.onActionFav({ currentTarget: { dataset: e.detail } } as never)
  },
  onPlayerPickcategory(e: WechatMiniprogram.CustomEvent) {
    this.onPickCategory({ currentTarget: { dataset: e.detail } } as never)
  },
  onPlayerAvaload(e: WechatMiniprogram.CustomEvent) {
    this.onAvaLoad({ currentTarget: { dataset: e.detail } } as never)
  },
  onPlayerRecord() {
    this.onRecord()
  },
  onPlayerOpenpending() {
    this.onOpenPending()
  },
  onPlayerOpenpb() {
    this.onOpenPb()
  },
  onPlayerRerecord() {
    this.onRerecord()
  },
  onPlayerAudioretry() {
    this.onAudioRetry()
  },
  onPlayerSwipetouchstart() {
    this.onFeedTouchStart()
  },
  onPlayerSwipetransition(e: WechatMiniprogram.CustomEvent) {
    this.onFeedTransition({ detail: e.detail } as never)
  },
  onPlayerSwipetouchend() {
    this.onFeedTouchEnd()
  },
  onPlayerSwipechange(e: WechatMiniprogram.CustomEvent) {
    this.onSwiperChange({ detail: e.detail } as never)
  },
  onPlayerSwiperanimfinish() {
    this.onSwiperAnimFinish()
  },
  onPlayerVoiceplaying(e: WechatMiniprogram.CustomEvent) {
    this.onVoicePlaying({ detail: e.detail } as never)
  },
  onPlayerVoiceerror(e: WechatMiniprogram.CustomEvent) {
    this.onVoiceError({ detail: e.detail } as never)
  },
  onPlayerRecstop() {
    this.onRecStop()
  },
  onPlayerRecdiscard() {
    this.onRecDiscard()
  },
  onPlayerRecsubmit() {
    this.onRecSubmit()
  },
  onPlayerReredo() {
    this.onRecRedo()
  },
  onPlayerPback() {
    this.onPbBack()
  },
  onPlayerPbrerecord() {
    this.onPbRerecord()
  },
  onPlayerPbshare() {
    this.onPbSharePlaceholder()
  },
  onPlayerFlowstate(e: WechatMiniprogram.CustomEvent) {
    this.onFlowState({ detail: e.detail } as never)
  },
  onPlayerFlowsettled(e: WechatMiniprogram.CustomEvent) {
    this.onFlowSettled({ detail: e.detail } as never)
  },
  onPlayerFlowdetail(e: WechatMiniprogram.CustomEvent) {
    this.onFlowDetail({ detail: e.detail } as never)
  },
  onPlayerRecstarted() {
    this.onRecStarted()
  },
  onPlayerReclevel(e: WechatMiniprogram.CustomEvent) {
    this.onRecLevel({ detail: e.detail } as never)
  },
  onPlayerRecdiscarded() {
    this.onRecDiscarded()
  },
  onPlayerRecfail() {
    this.onRecFail()
  },

  /**
   * 子组件实例（participate-flow 的公开方法）。
   * ⚠️ 它已经随底部操作区搬进 `<player>`（B126 第 1 步）—— 页面要穿过组件去拿它的实例，
   *    这样本页所有 `this.flow()?.xxx()` 的写法与行为都不用改。
   */
  flow(): FlowHandle | null {
    const player = this.selectComponent('#player') as unknown as {
      selectComponent?: (sel: string) => unknown
    } | null
    const cmp = player?.selectComponent?.('#flow')
    return (cmp as unknown as FlowHandle) ?? null
  },

  /**
   * ⭐ 分享：**分享当前这一句**（带 `articleId`），点开的人直接停在这一句上；
   *    没有句子（空态）才退回品牌分享。
   * ⚠️ 路径参数与「锁定首句」是同一个入口，见 onLoad。
   */
  onShareAppMessage() {
    /** 分享面板是系统浮层 ⇒ 先停声音 */
    this.stopAllSound()
    const slide = this.activeSlide()
    if (slide) {
      return { title: slide.text, path: '/pages/index/index?articleId=' + slide.articleId }
    }
    return { title: BRAND.name + ' · 每天读一句，AI 给你打分', path: '/pages/index/index' }
  },
})
