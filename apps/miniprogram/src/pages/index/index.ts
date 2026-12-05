declare const __MP_BUILD_TIME__: string
import { BRAND, alignWordScores, formatScore, plainWordsOf, resolveTheme } from '@jushuo/shared'
import { renderParts } from '../../lib/score-parts'
import { renderWordColors } from '../../lib/word-colors'
import type { ArticleCard, ArticleTheme } from '@jushuo/shared'

import {
  fetchArticleLibrary,
  fetchArticleParticipations,
  fetchFavorited,
  fetchParticipationSubmissions,
  fetchSubmissionAudio,
  confirmSubmission,
  fetchSubmissionStatus,
  fetchTags,
  fetchToday,
  setFavorite,
} from '../../lib/api/client'
import { ensureLocalAudio, hasLocalAudio, isAudioLoading } from '../../lib/audio/standard'
import { currentAudioDuration, currentAudioSrc, isAudioPlaying, pauseAudio, playbackTime, playAudioUrl, resumeAudio, setAudioProgressHandler, setBufferingHandler, stopAndResetAudio, stopAudio } from '../../lib/audio/play'
import { AD_FEED_UNIT_ID, ENV } from '../../config'
import { refreshMe } from '../../lib/auth'
import { fetchArticleContent } from '../../lib/content'
import { takeFocusArticle } from '../../lib/focus-article'
import { flushSeen, markArticleSeen, seenArticleIds } from '../../lib/feed-seen'
import { preloadAudio, preloadAudioNow } from '../../lib/audio/preload'
import { speak } from '../../lib/audio/tts'
import { dictAudioUrl, markDictWordKnown } from '../../lib/audio/dict-audio'
import { lookupWord } from '../../lib/api/dict'
import { attachAvatarSrc } from '../../lib/cloud-file'
import { navPadTop } from '../../lib/nav'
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
  /** 'story' = 一句；'ad' = 广告屏；'ending' = 全部浏览完的收尾屏（放标签列表） */
  kind: 'story' | 'ad' | 'ending'
  /** swiper 的稳定 key（广告屏用 ad-<n>） */
  key: string
  articleId: string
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

/** ⭐ 每滑过几句插一屏广告（用户 2026-11-29：滑几个就出一个，可以略过） */
const AD_EVERY = 6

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

/** 广告屏的占位结构（不参与任何句子状态） */
function adSlide(n: number): Slide {
  return {
    kind: 'ad',
    key: 'ad-' + n,
    articleId: '',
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
  return { ...adSlide(0), kind: 'ending', key: 'ending', tagItems: tags }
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

/** 榜单里的「9天前」——按服务端的参与时间算，不做时区换算（只做粗略展示） */
function relTimeText(iso?: string | null): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return ''
  const diff = Date.now() - t
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return min + '分钟前'
  const hr = Math.floor(min / 60)
  if (hr < 24) return hr + '小时前'
  const day = Math.floor(hr / 24)
  if (day < 30) return day + '天前'
  const mon = Math.floor(day / 30)
  if (mon < 12) return mon + '个月前'
  return Math.floor(mon / 12) + '年前'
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
  const fallback = ['rgba(188,166,255,0.55)', 'rgba(140,226,192,0.5)', 'rgba(150,192,255,0.55)']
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

  /** 浅底上要提饱和；深底（明度低）提亮，别让光变成一团黑 */
  const s2 = Math.max(0.5, Math.min(0.85, sat + 0.35))
  const l2 = Math.max(0.72, Math.min(0.86, l < 0.4 ? 0.8 : l))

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

  return [css(hue - 30, s2, l2, 0.55), css(hue + 45, s2, l2, 0.5), css(hue + 180, s2 * 0.9, l2, 0.5)]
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

Page({
  data: {
    brand: BRAND,
    navTop: 0,
    /** 录音状态行：与微信胶囊按钮**垂直居中对齐**（top / height 取自胶囊 rect） */
    rcHeadTop: 0,
    rcHeadH: 44,
    /** 排行榜抽屉的固定顶边（胶囊底边 + 8px） */
    boardTop: 0,
    /** 排行榜抽屉的**固定高度**（px）—— 顶边到屏幕底部，内容自己滚动 */
    boardH: 0,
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
    dockRankText: '',
    /** 「位列」拆成三段：名次数加粗、其余 50% 透明 */
    dockRankNum: '',
    dockRankTotal: '',
    dockFg: '#131311',
    dockBg: '#ffffff',
    dockAnim: false,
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
    adFeedUnitId: AD_FEED_UNIT_ID,
    /** 底部渐变光的亮度（0–1，来自响度包络）；没有包络时用呼吸动画兜底 */
    npLevel: 0.8,
    /** 底部渐变光的三团颜色（由当前卡背景色算出来） */
    glowColors: ['rgba(188,166,255,0.55)', 'rgba(140,226,192,0.5)', 'rgba(150,192,255,0.55)'],
    npBreath: true,
    /** ⭐ 原声是否**暂停**（保留位置，再点从暂停处继续） */
    paused: false,
    /** 当前停在一屏广告上（底部 dock / 自动播原声都要让开） */
    /** 当前停在一屏广告上（底部 dock / 自动播原声都要让开） */
    onAd: false,
    /** ⭐ 当前停在收尾屏（全部浏览完）—— dock 也不出现 */
    onEnding: false,
    /**
     * ⭐ 顶栏 / 底部按钮区的透明度。
     *    · 首屏从 0 开始：加载完成后 0% → 100% 过渡进来（用户 2026-12-04 定）；
     *    · 滑屏时跟手淡出，落屏后再淡回 100%。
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
    npDims: [] as boolean[],
    /** 当前连的环境（空态里显示 —— 「句库是空的」与「连错环境」在这里一眼可分） */
    envName: ENV as string,
    /** ⭐ 正在等整条缓冲完（词块做呼吸，且不置灰） */
    npBuffering: false,
    /** ⭐ pb 顶部录音的可播地址（**来自参与记录**，服务端已解析好） */
    checkAudioSrc: '',
    /** ⭐ 待确认面板的确认按钮正在请求 */
    checkPanelBusy: false,
    /** ⭐ 当前屏的标准音还在取（显示系统底色 + 居中 spinner） */
    slideLoading: false,
    /** ⭐ 音频没就绪时锁住滑动（只在动画结束后置上，避免中途切断手势造成回弹） */
    lockSwipe: false,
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
    /**
     * ⭐ 排行榜（当前页展开的底部抽屉）—— 不展示任何用户语音（用户 2026-12-01 定）。
     */
    board: {
      visible: false,
      loading: false,
      summary: '',
      rows: [] as {
        rank: number
        participationId: string
        nickname: string
        avatar: string
        timeText: string
        scoreText: string
        scoreCls: string
        rankCls: string
        isMe: boolean
      }[],
      footer: '',
    },
    /** ⭐ 顶部「用户声音」按钮的来源（本机录音 / 已提交那一段）与时长 */
    voiceSrc: '',
    voiceSubmissionId: '',
    voiceDurMs: 0,
    /** 导航头像外圈的能量环（0–100） */
    energyPct: 0,
    /** 头像旁小字：连战天数（如 `5🔥`） */
    streakText: '',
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

  /** 分页游标 + 已见 id（去重）+ 订阅句柄（不在 data 里，不需要渲染） */
  scratch: {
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
    /** 每句"我的录音"地址缓存（拿过一次就不再问） */
    /** dock 上一次的签名（句子 + 状态 + 分数）：真的变了才播动画 */
    dockSig: '',
    /**
     * ⭐ **手势过阈值时已经把原声暂停了**（用户 2026-12-04 定）。
     * 回弹要接着播；真的翻页则作废（那一屏会整体 stop + 换 src）。
     */
    pausedBySwipe: false,
    /** ⭐ 手势暂停时停在哪一句（下标）—— 回弹续播只认这一句 */
    pausedAtIdx: -1,
    /** ⭐ 翻屏已发生、等动画结束后再开播（见 onSwiperAnimFinish） */
    pendingPlay: false,
    /** ⭐ 上一次收到 onTimeUpdate 的时刻（看门狗据此判断"事件是不是没来"） */
    lastProgressAt: 0,
    /** ⭐ 高亮看门狗定时器 */
    hlTimer: null as ReturnType<typeof setInterval> | null,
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
  },

  onLoad(options?: Record<string, string | undefined>) {
    /**
     * ⭐⭐ **逐词高亮只认播放器自己报的进度**（2026-12-04 定）。
     *
     * ⚠️ 挂一次就够（播放器是单例，回调里会先校验 `playingId` 是不是当前这句，
     *    所以换屏、试听录音、点词发音这些都不会串进来）。
     */
    setAudioProgressHandler((p) => {
      this.scratch.lastProgressAt = Date.now()
      this.tickHighlight(p)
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
          chromeAnim: true,
          chromeOpacity: 1,
          ...(stillLoading ? { feedError: '加载超时，点重试', loadingFeed: false } : {}),
        })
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
    let boardTop = 0
    try {
      const cap = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null
      if (cap && cap.bottom > 0) boardTop = Math.round(cap.bottom + 8)
    } catch {
      /* 取不到就用 0 */
    }
    /** 排行榜抽屉固定高度：顶边 → 屏幕底部（扣掉安全区），不再依赖内容多高 */
    let boardH = 0
    try {
      const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
      const safeBottom = win.safeArea ? Math.max(0, win.windowHeight - win.safeArea.bottom) : 0
      boardH = Math.max(480, Math.round(win.windowHeight - boardTop - safeBottom))
    } catch {
      boardH = 0
    }
    const navTop = navPadTop()
    /**
     * ⚠️ 胶囊 rect 在部分环境返回 0（模拟器/老基础库）—— 高度为 0 会把状态行裁没，
     *    所以 top/height 都做兜底。
     */
    this.setData({
      boardTop,
      boardH,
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
    this.setData({ loadingFeed: true, feedError: '' })
    let locked: ArticleCard
    try {
      const d = await fetchArticleContent(articleId)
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
    try {
      const today = await fetchToday()
      if (today?.item) cards.push(today.item)
    } catch {
      /* 推荐挂了不影响指定的那一句 */
    }
    try {
      const list = await fetchArticleLibrary({ limit: PAGE_SIZE })
      cards.push(...list.items)
      this.scratch.offset = list.items.length
      this.setData({ hasMore: this.scratch.offset < list.total })
    } catch {
      this.setData({ hasMore: false })
    }

    this.scratch.seen = {}
    this.scratch.cards = []
    this.appendCards(cards)
    this.setData({ active: 0, swiperJump: 0, loadingFeed: false })
    void this.fill()
    await this.ensureFeedReady()
    /**
     * ⭐ 从「读过的 / 收藏的」列表点进来（`?articleId=` 锁定）⇒ **自动播这一句的原声**：
     *    用户点的那一条，进来最想先听一遍标准音（用户 2026-12-02 定）。
     */
    if (this.scratch && !this.scratch.destroyed) void this.playSlide(0)
  },

  // ── 分类（导航标题下拉）──────────────────────────────────────
  /** 打开分类浮层（第一次打开才拉标签名录） */
  async onOpenCategory() {
    this.stopAllSound()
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
  },

  /**
   * ⭐ 选一个分类 ⇒ 标题变成分类名，整条 feed 只放这个标签的句子。
   * ⚠️ 分类切换会清掉 `?articleId=` 的锁定（那是"看某一句"，与"看某个分类"互斥）。
   */
  onPickCategory(e: WechatMiniprogram.TouchEvent) {
    const tag = String(e.currentTarget.dataset.tag ?? '')
    if (tag === this.data.category) {
      this.setData({ catVisible: false })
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
      active: 0,
      swiperJump: 0,
    })
    this.resetFeed()
    void this.loadFirst()
  },

  /** 换分类时把已加载的句子清空（否则新旧混在一条 feed 里） */
  resetFeed() {
    this.scratch.seen = {}
    this.scratch.cards = []
    this.scratch.offset = 0
    this.scratch.dockSig = ''
    this.setData({ hasMore: true, slides: [] })
  },

  /** 锁定失败时的出口：退回正常的推荐流 */
  onUnlock() {
    this.stopAllSound()
    this.setData({ lockedId: '', feedError: '' })
    this.scratch.seen = {}
    this.scratch.cards = []
    this.syncSlides()
    void this.loadFirst()
  },

  /** 锁定模式下的重试 */
  onRetryFeed() {
    if (this.data.lockedId) void this.loadLocked(this.data.lockedId)
    else void this.loadFirst()
  },

  onUnload() {
    flushSeen()
    this.scratch.destroyed = true
    this.scratch.unsub?.()
    this.scratch.unsub = null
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
    /** 从加入页 / 档案页回来 ⇒ 先把 store 的结论画上，再补一次附近几屏 */
    this.syncNavState()
    this.syncSlides()
    void this.fill()
    /**
     * ⭐ 从「我读过的 / 我收藏的」点一条回来：**锁到那一句**（用户 2026-12 定）。
     * ⚠️ 一次性投递（take 即清）：再切回来不会再跳。
     */
    const focusId = takeFocusArticle()
    if (focusId) void this.loadLocked(focusId)
  },

  onHide() {
    flushSeen()
    stopAudio()
    this.setData({ playingId: '' })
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
    this.resetFeed()
    this.setData({ loadingFeed: true, feedError: '' })
    const cards: ArticleCard[] = []
    /** ⚠️ 有分类时不塞「今日推荐」—— 那一句不保证属于这个分类 */
    if (!this.data.category) {
      try {
        const today = await fetchToday()
        if (today?.item) cards.push(today.item)
      } catch {
        /* 今日推荐挂了不影响 feed —— 下面还有句库 */
      }
    }
    try {
      const list = await fetchArticleLibrary({
        limit: PAGE_SIZE,
        ...(this.data.category ? { tags: this.data.category } : {}),
      })
      for (const c of list.items) cards.push(c)
      this.scratch.offset = list.items.length
      this.setData({ hasMore: this.scratch.offset < list.total })
    } catch (err) {
      if (cards.length === 0) {
        /** 首屏彻底失败：放行去显示错误态，不能一直停在加载中 */
        this.setData({
          loadingFeed: false,
          feedError: (err as Error).message || '没连上服务器',
          feedReady: true,
          chromeAnim: true,
          chromeOpacity: 1,
        })
        return
      }
    } finally {
      this.scratch.loadingFirst = false
    }
    /** ⚠️ 首屏不去重（见 appendCards 的说明）：宁可重复，也不能空屏 */
    this.appendCards(cards, { force: true })
    this.setData({ loadingFeed: false })
    void this.fill()
    /** ⭐ 首屏也在"音频未就绪"里：系统底色 + spinner，取到音后再渐变到句子主题 */
    const firstAudio = this.data.slides[0]?.audio
    if (firstAudio?.full && !hasLocalAudio(firstAudio.full, firstAudio.kind)) this.setData({ slideLoading: true })
    await this.ensureFeedReady()
    /**
     * ⭐ **进入首屏就自动播第一句的标准音**（用户 2026-12-03 定）。
     * ⚠️ 只播一次（`autoplayed`）；失败静默 —— 用户还没操作，不该被 toast 打断。
     */
    if (this.scratch && !this.scratch.destroyed && !this.scratch.autoplayed) {
      this.scratch.autoplayed = true
      void this.playSlide(0, { silent: true })
    }
  },

  /**
   * ⭐ 首屏放行：等 S1 的标准音预加载完成（最多 8s，失败也放行）。
   *    ⚠️ 先出滑屏、声音后到的话，用户会在"还没声"的句子上滑走，体验很差。
   */
  async ensureFeedReady() {
    if (this.data.feedReady) return
    try {
      const first = this.data.slides[0]
      if (first && first.kind === 'story' && first.audio?.full) {
        /** ⚠️ 音频预热最多等 3s：网络/云存储卡住时不能把用户永远挡在加载页 */
        await Promise.race([
          preloadAudioNow(first.audio.full),
          new Promise<void>((resolve) => setTimeout(resolve, 3000)),
        ])
      }
    } catch {
      /* 预热失败不拦首屏 */
    } finally {
      if (this.scratch && !this.scratch.destroyed) {
        this.setData({ feedReady: true })
        /** ⭐ 首屏就绪：顶栏 / 底部按钮 0% → 100% 淡入 */
        this.setData({ chromeAnim: true, chromeOpacity: 1 })
      }
    }
  },

  async loadMore() {
    if (!this.data.hasMore || this.data.loadingFeed || this.scratch.loadingMore) return
    this.scratch.loadingMore = true
    try {
      const list = await fetchArticleLibrary({
        limit: PAGE_SIZE,
        offset: this.scratch.offset,
        ...(this.data.category ? { tags: this.data.category } : {}),
      })
      this.scratch.offset += list.items.length
      this.setData({ hasMore: this.scratch.offset < list.total })
      /**
       * ⚠️⚠️ **一整页都被"刷过的"去重掉 ⇒ 强制加进去**。
       *    否则：`offset` 往前走了、`hasMore` 还是 true、屏幕上一张新卡都没有 ——
       *    用户会一直滑，永远滑不出内容，而且**没有任何报错**。
       *    （与首屏同一个道理：去重只防"同一句插两遍"，不许把内容吞掉。）
       */
      const added = this.appendCards(list.items)
      if (added === 0 && list.items.length > 0) this.appendCards(list.items, { force: true })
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
   */
  appendCards(cards: ArticleCard[], opts: { force?: boolean } = {}): number {
    if (!this.scratch || this.scratch.destroyed) return 0
    let added = 0
    for (const c of cards) {
      if (!c?.articleId) continue
      if (!opts.force && this.scratch.seen[c.articleId]) continue
      this.scratch.seen[c.articleId] = true
      this.scratch.cards.push(c)
      added++
    }
    this.syncSlides()
    return added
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
    const activeArticle = this.data.slides[this.data.active]?.articleId ?? ''
    let trimmed = false
    if (this.data.phase === 'idle' && this.scratch.cards.length > MAX_CARDS) {
      const dropped = this.scratch.cards.slice(0, this.scratch.cards.length - MAX_CARDS)
      this.scratch.cards.splice(0, dropped.length)
      /** ⭐ 同时释放这一批的**逐句缓存**（时间戳包络 / 头像）—— 它们比文本占得更多 */
      for (const c of dropped) {
        delete this.scratch.timing[c.articleId]
        delete this.scratch.avatars[c.articleId]
      }
      trimmed = true
    }
    const storySlides: Slide[] = this.scratch.cards.map((card: ArticleCard) => {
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
        avatars: this.scratch.avatars[card.articleId]?.list ?? [],
        peopleText: countKnown ? count + ' 人朗读' : '',
        fontRpx,
        /** ⚠️ 只有**确认过**（有 bestSubmissionId）才算「已参与」—— 三态见 prd */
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
    /**
     * ⭐ 每 `AD_EVERY` 句插一屏广告（用户 2026-11-29 定：滑几个出一屏，可以略过）。
     * ⚠️ 广告位 id 没配就不插 —— 不画空白屏。
     * ⚠️ 只在"句子之间"插，不插在最后一句之后。
     */
    let slides: Slide[] = storySlides
    if (this.data.adFeedUnitId) {
      slides = []
      storySlides.forEach((s, i) => {
        slides.push(s)
        if ((i + 1) % AD_EVERY === 0 && i + 1 < storySlides.length) slides.push(adSlide(i))
      })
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
      activeBg: cur ? cur.bg : '#ffffff',
      activeFg: cur ? cur.fg : '#131311',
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
  applyDock(cur: Slide | null | undefined) {
    const isAd = cur?.kind === 'ad'
    const sig = isAd || !cur ? 'ad|' + this.data.active : cur.articleId + '|' + cur.joined + '|' + cur.scoreText
    const changed = sig !== this.scratch.dockSig
    this.scratch.dockSig = sig
    this.setData({
      onAd: isAd,
      dockJoined: cur && cur.kind === 'story' ? cur.joined : false,
      glowColors: cur && cur.kind === 'story' ? glowPaletteOf(cur.bg) : this.data.glowColors,
      dockScoreText: cur ? cur.scoreText : '',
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
    if (changed) this.playDockAnim()
    /**
     * ⭐ 当前句的收藏状态 / 参与者头像（缓存里有就不发请求）。
     * ⚠️ 必须在这里触发：初始进页、换屏、store 广播都会经过 applyDock，
     *    而头像/收藏是**异步补**的 —— 单独写一处调用就会漏掉某条路径。
     */
    if (cur && cur.kind === 'story') void this.warmActive()
  },

  /** 重新触发一次入场动画（先摘类、下一帧再挂上） */
  playDockAnim() {
    this.setData({ dockAnim: false })
    setTimeout(() => {
      if (this.scratch && !this.scratch.destroyed) this.setData({ dockAnim: true })
    }, 20)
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
    /** 过渡开着才会"动画"过去；否则是瞬间跳 */
    this.setData({ chromeAnim: true, chromeOpacity: 0 })
    /**
     * ⭐⭐ **过阈值 = 用户真的在换页了 ⇒ 先把原声暂停**（用户 2026-12-04 定）。
     *
     * `pause()` 只停输出、**保留 `currentTime`**：
     *   · 回弹到原来那句 ⇒ 从这一刻继续播（见 onSwiperAnimFinish）
     *   · 真的翻过去     ⇒ onSwiperChange 里 stop + 换 src（播放器自己重置到 0）
     * ⚠️ 不在这里 `stop()`：stop 会把位置清零，回弹就接不上了。
     */
    if (this.data.playingId && !this.data.paused) {
      pauseAudio()
      this.setData({ paused: true })
      this.scratch.pausedBySwipe = true
      /** ⭐ 记下"在哪一句上停的"——换页之后绝不允许再续播它（用户第 2 条） */
      this.scratch.pausedAtIdx = this.data.active
    }
  },

  /** ⭐ 打滑后把顶栏/底部按钮淡回 100%（落屏时调用；另有 450ms 兜底） */
  restoreChrome() {
    if (this.scratch.chromeTimer !== null) {
      clearTimeout(this.scratch.chromeTimer)
      this.scratch.chromeTimer = null
    }
    if (!this.scratch.chromeFaded) {
      this.setData({ chromeAnim: true })
      return
    }
    /** ⭐ 回弹 / 落屏 ⇒ 0% → 100% 过渡，并清掉"已淡出"标记，下一次手势可以再触发 */
    this.scratch.chromeFaded = false
    this.setData({ chromeAnim: true, chromeOpacity: 1 })
  },

  /** ⭐ swiper 动画结束 = 这一次滑动真的落定了（比固定延时可靠） */
  onSwiperAnimFinish() {
    /** ⭐ 落屏 ⇒ 顶栏 / 底部按钮从当前透明度淡回 100% */
    this.restoreChrome()
    /**
     * ⭐⭐ **回弹到原来那句 ⇒ 从暂停处继续播**（用户 2026-12-04 定）。
     * ⚠️ 判据是 `playingId` 还在原地（换页时 onSwiperChange 已经把它清空 + stop 了），
     *    所以这里只可能命中"滑了一半又弹回来"这一种情况。
     * ⚠️ 高亮跟着 `currentTime` 续上（`fromMs` 取播放器当前进度）。
     */
    if (this.scratch.pausedBySwipe) {
      this.scratch.pausedBySwipe = false
      /**
       * ⭐ **只有"还在同一句上"才续播**：真的翻页了就不许把上一句放起来
       *    （用户 2026-12-04 报的"翻到第二句，却听见上一句从 0.05s 接着播"）。
       */
      if (this.data.active === this.scratch.pausedAtIdx && this.data.playingId && this.data.paused) {
        resumeAudio()
        this.setData({ paused: false })
        const slide = this.data.slides[this.data.active]
        if (slide) {
          this.startKaraoke(slide, this.scratch.timing[slide.articleId] ?? null)
        }
        return
      }
    }
    /**
     * ⭐⭐ **翻屏动画结束 ⇒ 才播下一句**（用户 2026-12-04 定）。
     * ⚠️ 与 `onSwiperChange` 里那个"暂停 + 重置"是一对：
     *    那边负责把上一句停干净，这边负责在新画面落定后开播。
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
    if (this.data.slideLoading) this.setData({ lockSwipe: true })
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
    this.setData({ active })
    /** ⭐ 新的一屏：先按"音频未就绪"渲染（系统底色 + spinner），等 playSlide 拿到音再放行 */
    const audio = this.data.slides[active]?.audio
    /**
     * ⭐⭐ **判据只看"下完了没有"**（用户 2026-12-04 报：滑过去要等 5–10 秒才出声，
     *    而且这期间**没有 loading**）。
     *
     * ⚠️⚠️ 以前这里还排除了 `isAudioLoading(...)` —— 意思是"正在预加载就不算未就绪"。
     *    那是错的：预加载只是**开始下载**，5–10 秒的等待恰恰发生在这一段，
     *    于是 spinner 被藏起来，用户面对一片静止的句子不知道在等什么。
     *    ⇒ 只要**还没落到本地**，就是未就绪，就转圈 + 锁滑动。
     * ⚠️ 已缓存（`hasLocalAudio`）时仍然不闪 spinner —— 相邻预取让大多情况走这一支。
     */
    const needAudio = !!audio?.full && !hasLocalAudio(audio.full, audio.kind)
    /**
     * ⚠️ 这里**只显示 spinner，不动 `lockSwipe`**：`change` 触发时滑动动画还在跑，
     *    此刻改 `disable-touch` 会把这次手势切断（"滑到一半弹回去"的老问题）。
     *    锁滑动放到 `onSwiperAnimFinish`（那时动画已经结束）。
     */
    this.setData({ slideLoading: needAudio, lockSwipe: false })
    /**
     * ⚠️⚠️ **换屏 = 播放被中断**（用户 2026-12-04 报的漏掉的情况）：
     *    要同时处理三件事，否则会出现"划过去了还在念上一句 / 上一句的高亮还在跑"：
     *    ① `soundSeq++` 作废**还在取音**的那一路（它 await 回来会 setData 到旧 id 上）；
     *    ② 停播 + 一次 setData 清掉播放态与高亮（避免闪一帧 50%）；
     *    ③ 清 `loadingId`。
     */
    this.scratch.soundSeq++
    /** ⭐ 真的翻页了：手势暂停的标记作废（这一屏马上整体 stop） */
    this.scratch.pausedBySwipe = false
    /**
     * ⭐⭐ **翻页触发的那一刻就把这一句的时间轴清零**（用户 2026-12-04 定）：
     *    不然第二页会拿上一句的 `currentTime` 去判词块。
     *    ⚠️ 与下面的 `stopAudio()` 是一对：stop 让播放器 currentTime 归零，
     *      这里让**视图层**的依据同步归零（视图不读播放器，读的是 npMs）。
     */
    this.setData({ npDims: [], npBuffering: false })
    const prevId = this.data.activeId
    stopAudio()
    this.stopKaraoke(true)
    this.setData({ loadingId: '', playingId: '', paused: false, activeWord: -1, activeWordId: '', activeIpa: '', dockPendingText: '', dockLoading: true })
    if (prevId) void prevId
    this.armDockSkeleton()
    const cur = this.data.slides[active]
    /** ⭐ 滑到广告屏：停原声、不自动播、不拉数据、不绑句子流程 */
    if (cur?.kind === 'ad') {
      this.setData({ onAd: true, onEnding: false, flowArticleId: '', dockJoined: false, submitting: false })
      return
    }
    /** ⭐ 滑到收尾屏：不播放、不拉数据、底部 dock 也不出现（再往上滑没有内容了） */
    if (cur?.kind === 'ending') {
      this.setData({
        onAd: false,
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
      }, 700)
    }
    if (cur) {
      this.setData({ onAd: false })
      this.setData({
        activeBg: cur.bg,
        activeFg: cur.fg,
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
      this.applyDock(cur)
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
   * ⭐ 暂停时把高亮**冻结在当前词**上：用音频真实位置算一次词下标，再停计时器（保留高亮）。
   * ⚠️ 只是"停表"——不能清 `activeWord`，否则用户看不出自己停在哪儿。
   */
  freezeKaraokeAt(slide: Slide) {
    const env = this.scratch.timing[slide.articleId]
    if (env && env.starts.length === slide.words.length) {
      const t = playbackTime() * 1000
      let idx = -1
      for (let i = 0; i < env.starts.length; i++) {
        if (t >= (env.starts[i] ?? 0)) idx = i
      }
      this.setData({ activeWordId: slide.articleId, activeWord: idx })
    }
    this.stopKaraoke(true)
  },

  /**
   * ⭐ 播 / 暂停 / 继续（点句子空白处、点动作排那颗喇叭都走这里）。
   *
   * ⚠️ **暂停不是停止**：`pauseAudio()` 保留播放位置，再点一次 `resumeAudio()` 从原处继续。
   *    停止只发生在换屏 / 弹浮层 / 跳页（那些地方会复位）。
   * ⚠️ 恢复时重新起逐词高亮：计时器按 `playbackTime()`（音频真实位置）走，
   *    所以从暂停处接上仍然对齐。
   */
  async togglePlay(index: number) {
    const slide = this.data.slides[index]
    if (!slide || slide.kind !== 'story') return
    if (this.data.playingId === slide.articleId) {
      if (this.data.paused) {
        resumeAudio()
        this.setData({ paused: false })
        /**
         * ⭐ 继续播放：把**暂停点**传进去，逐词高亮从那里接着走
         *    （否则 estimate 分支会从第一个词重新开始 —— 用户 2026-12-03 报的）。
         */
        this.startKaraoke(slide, this.scratch.timing[slide.articleId] ?? null)
        return
      }
      pauseAudio()
      this.freezeKaraokeAt(slide)
      this.setData({ paused: true })
      return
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
      if (!s || s.kind !== 'story') continue
      const audio = s.audio
      if (!audio?.full) continue
      if (hasLocalAudio(audio.full, audio.kind) || isAudioLoading(audio.full, audio.kind)) continue
      void ensureLocalAudio(audio.full, audio.kind).catch(() => {
        /* 预取失败不影响当前播放；滑过去时再走一次 loading */
      })
    }
  },

  /**
   * ⭐ **进度看门狗**：如果 `onTimeUpdate` 超时没来，就主动问播放器一次
   * （读不到 currentTime 时 tickHighlight 内部会退回墙钟）。
   * ⚠️ 只在"正在播"时跑，停播/换页会清掉。
   */
  /**
   * ⭐ **逐词高亮的时钟：100ms 轮询 `playbackTime()`**。
   *
   * ⚠️⚠️ 不能只靠 `onTimeUpdate`：真机上它**只来一次**（`currentTime = 0`），
   *    之后再不来 ⇒ 高亮永远不动。轮询 `InnerAudioContext.currentTime` 才是可靠的那条路
   *    （这个字段本身是好的，问题在事件不来）。
   * ⚠️ 暂停时不推进（否则位置会跑）；停播由 `stopKaraoke` 清定时器。
   */
  armHighlightWatchdog() {
    this.stopHighlightWatchdog()
    this.scratch.hlTimer = setInterval(() => {
      if (!this.scratch.hl || !this.data.playingId || this.data.paused) return
      this.tickHighlight({ currentTime: playbackTime(), duration: currentAudioDuration() })
    }, 100)
  },

  stopHighlightWatchdog() {
    if (this.scratch.hlTimer !== null) {
      clearInterval(this.scratch.hlTimer)
      this.scratch.hlTimer = null
    }
  },

  async playSlide(index: number, opts: { silent?: boolean } = {}) {
    const slide = this.data.slides[index]
    const full = slide?.audio?.full
    if (!slide || !full) {
      if (this.data.slideLoading) this.setData({ slideLoading: false, lockSwipe: false })
      return
    }
    const id = slide.articleId
    if (this.data.playingId === id) {
      stopAudio()
      this.finishPlayback(id)
      return
    }
    if (this.data.loadingId === id) {
      this.setData({ loadingId: '' })
      return
    }
    /** ⭐ 这一次播放的序号：换屏 / 停声都会 ++，旧的那一路据此放弃（见 onSwiperChange） */
    const seq = ++this.scratch.soundSeq
    this.setData({ loadingId: id, playingId: '' })
    try {
      /** ⭐ 取音与逐词时间戳并行；时间戳拿不到也不影响播放（高亮退回估算） */
      const [src, env] = await Promise.all([
        ensureLocalAudio(full, slide.audio!.kind),
        this.ensureTiming(id),
      ])
      if (!src) throw new Error('拿不到标准音')
      /** ⚠️ 取音期间换了屏 / 被停掉 ⇒ 直接放弃（否则会在这里把旧句子播起来） */
      if (seq !== this.scratch.soundSeq || this.data.loadingId !== id) return
      /** ⭐ 音频就绪 ⇒ 收起 spinner、主题渐变过去、解锁滑动 */
      this.setData({ loadingId: '', slideLoading: false, lockSwipe: false })
      /** ⚠️ 真正调播放前再校验一次：换屏会让这一路的 seq 失效（不会再出声） */
      if (seq !== this.scratch.soundSeq) return
      /**
       * ⚠️⚠️ **等音频真的出声（onPlay）之后才把 UI 切到"正在播"**：
       *    `playingId` 一旦置上，词块就会按"正在播 + 一个词没读到"渲染成 50%。
       *    如果播放没起来（自动播放被拦 / 超时兜底），就会永远停在 50% 且没有声音
       *    （用户 2026-12-04 报的）。所以 `playingId` 只在确认出声之后才设。
       */
      await playAudioUrl(src, '标准音', () => this.finishPlayback(id))
      /** 期间被停掉 / 换了句子 ⇒ 放弃（不要在这里 stopAudio，会误杀新播放） */
      if (seq !== this.scratch.soundSeq) return
      /**
       * ⭐⭐ **`playAudioUrl` 的 resolve 就是 `onPlay` 本身** —— 它已经是"真的出声了"的证据。
       *
       * ⚠️⚠️ 以前这里还要再等 `playbackTime() > 0` 才算开始，那是**错的**：
       *    部分真机（尤其本地临时文件 / 某些 Android WebView）`currentTime` 会一直读回 0，
       *    于是这里等满 400ms 后 return ⇒ **声音已经在放，但 `playingId` 没置上、
       *    逐词高亮从没启动**（用户 2026-12-04 报的"有声没高亮"就是这条）。
       *    ⇒ 判据只留 `onPlay`；进度读数不可靠这件事由**高亮计时器**自己兜（见 startKaraoke）。
       */
      this.setData({
        playingId: id,
        playingMine: '',
        paused: false,
        npBreath: !(env && env.levels.length > 0),
      })
      /**
       * ⭐⭐ **起播瞬间就把高亮挂上，之后完全交给播放器的 onTimeUpdate**（2026-12-04 定）。
       *
       * ⚠️ 不需要等"第一个进度"了：那是在用定时器猜播放位置时留下的补丁。
       *    现在 `currentTime == 0` 就判"全部半透"、进度推到哪里就亮到哪里
       *    （见 tickHighlight），所以起播那一刻挂上就是对的。
       * ⚠️ 不在 setData(playingId) 之后再等：等待期间没有任何进度事件被消费，
       *    反而会错过开头那几个词。
       */
      this.startKaraoke(slide, env)
      this.prefetchNeighbors()
    } catch (err) {
      this.stopKaraoke()
      if (this.data.loadingId === id) this.setData({ loadingId: '' })
      /** ⭐ 取音失败也要放行：收起 spinner、解锁（否则这一屏永远转圈/滑不动） */
      this.setData({ slideLoading: false, lockSwipe: false })
      /**
       * ⚠️ 首屏自动播失败**不弹 toast**：用户还没操作，弹出来只是噪音
       *    （点一下屏幕重试即可；失败原因写控制台）。
       */
      if (opts.silent) console.warn('[audio] 首屏自动播放失败：' + ((err as Error).message || ''))
      else wx.showToast({ title: (err as Error).message || '播放失败', icon: 'none' })
    }
  },

  /**
   * ⭐⭐ **逐词高亮（跟读效果）** —— 原声播放期间把"现在读到哪个词"标出来。
   *
   * ⚠️ 标准音**没有逐词时间戳**（生成时只存了 mp3 与总时长），所以这里按
   *    "词长 + 标点停顿"把总时长**均摊**成每词一段，再用 60ms 的定时器跟着走。
   *    它不是精确对齐（会有半拍误差），但读起来是"视线跟着声音走"的感觉。
   * ⚠️ 要精确到词，得在生成标准音时把 Fish 的对齐数据一起存下来 —— 那是另一件事。
   */
  /**
   * 取这一句的逐词时间戳（ms，与 words 对齐）。
   * ⚠️ 失败缓存成 null：同一句不会再问第二次，高亮退回估算。
   */
  async ensureTiming(
    articleId: string,
  ): Promise<{ starts: number[]; frameMs: number; levels: number[] } | null> {
    const hit = this.scratch.timing[articleId]
    if (hit !== undefined) return hit
    /**
     * ⭐ 先从**句子详情**里取（2026-12-03 起时间戳并入详情，见 ArticleAudioDetail）；
     *    详情是会话级缓存，通常已经拉到，等于零请求。
     *    老服务端 / 老内容没带时，才退回单独的时间戳接口。
     */
    const detail = me.getArticleDetail(articleId)
    const inline = detail?.audio?.timing
    if (inline) {
      const env = {
        starts: inline.items.map((it: { startMs: number }) => it.startMs),
        frameMs: Number(inline.frameMs) || 0,
        levels: Array.isArray(inline.levels) ? inline.levels : [],
      }
      this.scratch.timing[articleId] = env
      return env
    }
    /**
     * ⭐ 时间戳只在**句子详情**里（`audio.timing`）—— 详情没拉到就等下一次播放再取，
     *    高亮先按"按时长估算"走。用户 2026-12-03 定：不再为它单开接口。
     */
    this.scratch.timing[articleId] = null
    return null
  },

  /**
   * ⭐⭐ **逐词高亮：数据准备 + 判据**（2026-12-04 重写，**不再用定时器**）。
   *
   * 口径（用户 2026-12-04 定）：
   *   · `currentTime == 0`            ⇒ 全部词半透（`activeWord = -1`）
   *   · `0 < currentTime < duration`  ⇒ 落点 `<= currentTime` 的词高亮，之后半透
   *   · `currentTime >= duration`     ⇒ 全部高亮
   *
   * ⚠️⚠️ **驱动源只有播放器的 `onTimeUpdate`**（见 lib/audio/play.ts 的
   *    `setAudioProgressHandler`）—— 这里只算「每个词的落点时间」，
   *    真正的"现在读到哪"在 `tickHighlight` 里按 `currentTime` 判。
   *    以前那套「定时器 + 墙钟 + 中途换时钟源」正是"高亮先跑 / 往回跳"的来源。
   */
  /**
   * ⭐⭐ **准备这一句的「词块边界」**——只用三样东西：
   *    ① `slide.words`（词）
   *    ② 有逐词时间戳（`env.starts`）就用**毫秒**边界
   *    ③ 没有就退成**比例边界**（0–1），播放时再乘播放器自己的 `duration`
   *
   * ⚠️ 不再需要"卡片时长 / 服务端时长 / 落点表补建"那一套：
   *    比例边界 × `InnerAudioContext.duration` 就是绝对时间，
   *    而 `duration` 播放器迟早会给 —— 它到之前一个词都不半透就是了。
   */
  startKaraoke(
    slide: Slide,
    env?: { starts: number[]; frameMs: number; levels: number[] } | null,
  ) {
    const words = slide.words
    if (words.length === 0) {
      this.scratch.hl = null
      return
    }
    const hasReal = !!env && env.starts.length === words.length
    /**
     * 比例边界：按「字母数 + 词尾标点停顿」权重均摊 —— 只是每个词的**相对落点**（0–1），
     * 与音频多长无关，所以不需要任何时长数据。
     */
    const weights = words.map((w: string) => {
      const letters = w.replace(/[^A-Za-z']/g, '').length
      const pause = /[,.!?;:]$/.test(w) ? 3 : 0
      return Math.max(1, letters) + pause
    })
    const total = weights.reduce((a: number, b: number) => a + b, 0)
    const fracs: number[] = []
    let acc = 0
    for (const w of weights) {
      fracs.push(acc / total)
      acc += w
    }
    this.scratch.hl = {
      articleId: slide.articleId,
      /** 播放器里装的必须还是这一条（换页后自动不匹配 ⇒ 谁都不半透） */
      src: currentAudioSrc(),
      /** 毫秒边界（有逐词时间戳时），否则 null ⇒ 用比例边界 */
      starts: hasReal ? env!.starts : null,
      fracs,
      count: words.length,
      levels: env?.levels ?? [],
      frameMs: env?.frameMs ?? 0,
      durationMs: 0,
    }
    /**
     * ⭐ **起播瞬间 = currentTime 还是 0 ⇒ 所有词 100%，且不触发"点亮"动画**。
     * 视图判据：`index > activeWord` ⇒ 未读；`index === activeWord` ⇒ 刚读到（弹一下）。
     * ⇒ "还没开始"用**哨兵值 count**（没有词等于它）：
     *    `index < activeWord` 成立 ⇒ 谁都不带那两个类 ⇒ 全部保持基础态 100%。
     * ⚠️ 不能用 count-1：那样**最后一个词**会被当成"刚读到"而弹一下。
     * ⚠️ 不能用 -1：那样**每一个词**都会进未读态（50%）。
     */
    this.setData({ activeWord: words.length, activeWordId: slide.articleId })
    this.armHighlightWatchdog()
  },

  /**
   * ⭐⭐ **每收到一次播放进度，就用播放器自己的数算一遍每个词该不该 50%**。
   *
   *     默认全部 100%；
   *     url 相等 且 currentTime < 该词的落点  ⇒ 这个词 50%
   *
   * 落点怎么来：
   *   · 有逐词时间戳 ⇒ 直接用毫秒边界；
   *   · 没有          ⇒ 比例边界 × **播放器报的 duration**（`InnerAudioContext.duration`）。
   *
   * ⚠️ 不需要任何服务端字段、不需要预建表、不需要卡片时长：
   *    `duration` 播放器迟早会报，报到之前一个词都不半透。
   * ⚠️ url 不相等（换页 / 停播）⇒ 清空，谁都不 50%。
   */
  tickHighlight(p: { currentTime: number; duration: number }) {
    const hl = this.scratch.hl
    if (!hl) return
    if (this.data.playingId !== hl.articleId) return
    /** ⭐ 暂停时不推进（位置冻结） */
    if (this.data.paused) return

    /** ① 播放器里装的必须还是这一条 */
    const live = currentAudioSrc()
    if (!live || !hl.src || live !== hl.src) {
      return
    }

    /**
     * ⭐ 时钟只有一个来源：`InnerAudioContext.currentTime`。
     * ⚠️ 不是从 `onTimeUpdate` 事件里拿的（它在真机上只来一次），
     *    而是由 `armHighlightWatchdog` 每 100ms 主动读 `playbackTime()`。
     */
    const t = Math.max(0, p.currentTime)
    /**
     * ② 算「读到第几个词」——`activeWord` 之前（含）的词 100%，之后的 50%。
     *
     * ⚠️ 视图层用 `index > activeWord` 判断，**不用数组下标**：
     *    `{{npDims[index]}}` 这种写法真机上不生效（试过，一片都不变色）。
     */
    /**
     * ⭐ **默认"全部 100% 且不弹"**（`activeWord = count`，哨兵），两个条件都满足才算下标：
     *    ① `currentTime > 0`（还是 0 = 一个字都没读）
     *    ② 落点算得出来（有逐词时间戳，或播放器已报到 duration）
     */
    let idx = hl.count
    if (t > 0) {
      if (hl.starts !== null) {
        idx = -1
        for (let i = 0; i < hl.starts.length; i++) if (t * 1000 >= hl.starts[i]) idx = i
      } else if (p.duration > 0) {
        idx = -1
        for (let i = 0; i < hl.fracs.length; i++) if (t >= hl.fracs[i] * p.duration) idx = i
      }
    }
    const patch: Record<string, unknown> = {}
    if (idx !== this.data.activeWord) patch.activeWord = idx
    if (hl.articleId !== this.data.activeWordId) patch.activeWordId = hl.articleId
    if (Object.keys(patch).length > 0) this.setData(patch)
    /** ④ 响度包络：同一个 currentTime 查格 */
    if (hl.levels.length > 0 && hl.frameMs > 0 && p.duration > 0) {
      const li = Math.floor((t * 1000) / hl.frameMs)
      const lv = Math.max(0, Math.min(1, Number(hl.levels[li] ?? 0)))
      const next = Math.round((0.22 + lv * 0.78) * 100) / 100
      if (Math.abs(next - this.data.npLevel) >= 0.03) this.setData({ npLevel: next })
    }

    /** ⑤ 播到结尾 ⇒ 收尾（下一帧 npDims 清空，全部 100%） */
    if (p.duration > 0 && p.currentTime >= p.duration - 0.05) this.finishPlayback(hl.articleId)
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
    this.setData({ loadingId: '', playingId: '', playingMine: '', paused: false })
    stopAudio()
    this.stopKaraoke()
  },

  /**
   * ⭐⭐ **播放结束的统一收尾**（用户 2026-12-04 定）。
   *
   * ⚠️⚠️ 必须**一次 setData** 同时清 `playingId` 与 `activeWord`：
   *    先 `stopKaraoke()`（把 activeWord 清成 -1）再清 playingId 的话，
   *    中间会渲染出一帧「还在播 + 没有任何词读过」⇒ 全部词闪一下 50%，
   *    下一帧才整体变 100%（用户反复报的那个"播完闪一下"）。
   * ⚠️ 计时器到结尾时也走这里：它比音频的 onEnded 早几十毫秒，
   *    如果在那里单独清高亮，就会在 playingId 还在时闪一帧 50%。
   */
  finishPlayback(articleId: string) {
    this.stopKaraoke(true)
    if (this.data.playingId !== articleId) return
    this.setData({ playingId: '', paused: false, activeWord: -1, activeWordId: '' })
  },

  /**
   * ⭐ 停掉逐词高亮。
   * ⚠️ 2026-12-04 起**没有定时器**了（改由播放器的 onTimeUpdate 驱动）——
   *    这里只清「这一句的落点表」和（可选）高亮状态。
   * ⚠️ `keepWord = true`：暂停时**保留**当前词的高亮（那是"停在哪"的唯一视觉线索）。
   */
  stopKaraoke(keepWord = false) {
    this.scratch.hl = null
    this.stopHighlightWatchdog()
    /** ⭐ 没有"这一句"了 ⇒ 视图清空，词块回到 100% */
    if (this.data.npDims.length > 0) this.setData({ npDims: [] })
    if (!keepWord && (this.data.activeWord !== -1 || this.data.activeWordId !== '')) {
      this.setData({ activeWord: -1, activeWordId: '' })
    }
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
    /** 浮层要出来了 ⇒ 先停声音 */
    this.stopAllSound()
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
    try {
      const detail = await fetchArticleContent(slide.articleId)
      const w = detail.words?.[wi]
      if (w) {
        /**
         * ⭐⭐ **释义一律查词典**（用户 2026-12-05 定）。
         *
         * ⚠️ 不再用词表里那份 `meaning`：那是生成内容时烘进去的"这句里的意思"，
         *    对虚词经常是空的（that / you / are / always），而且它回答的是
         *    "在这句里什么意思"，不是用户点开词卡想要的"这个词是什么意思"。
         * ⇒ 词卡统一显示**词典义**（有道 suggest，见 lib/api/dict）。
         */
        this.setData({
          wordSheet: {
            visible: true,
            text: clean,
            ipa: w.ipa || '',
            meaning: '查询中…',
            tip: w.tip || '',
            wi,
            dict: { usphone: '', ukphone: '', senses: [], sents: [], loaded: false },
          },
        })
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
            'wordSheet.ipa': w.ipa || (entry.usphone ? '/' + entry.usphone + '/' : ''),
            'wordSheet.dict': {
              usphone: entry.usphone,
              ukphone: entry.ukphone,
              senses: entry.senses,
              sents: entry.sents,
              loaded: true,
            },
          })
        })
      } else {
        this.setData({
        wordSheet: {
          visible: true,
          text: clean,
          ipa: '',
          meaning: '词库里没有这个词',
          tip: '',
          wi,
          dict: { usphone: '', ukphone: '', senses: [], sents: [], loaded: false },
        },
      })
      }
    } catch {
      this.setData({
        wordSheet: {
          visible: true,
          text: clean,
          ipa: '',
          meaning: '没连上服务器，再点一次',
          tip: '',
          wi,
          dict: { usphone: '', ukphone: '', senses: [], sents: [], loaded: false },
        },
      })
    }
  },

  onWordClose() {
    this.setData({ 'wordSheet.visible': false })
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
    const slide = this.activeSlide()
    if (!word) return
    this.stopAllSound()

    /** ① 标准音切片 */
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

    /** ② 词典发音 */
    const dictUrl = dictAudioUrl(word, 1)
    if (dictUrl) {
      try {
        await playAudioUrl(dictUrl, '词典发音', () => {})
        markDictWordKnown(word)
        return
      } catch {
        /* 生僻词 / 白名单没配 ⇒ 下一步 */
      }
    }

    /**
     * ③ 插件兜底。
     *
     * ⚠️⚠️ **`speak()` 只负责"合成并返回可播路径"，它自己不出声！**
     *    原来这里写的是 `await speak(word)` 就结束 —— 合成成功了、地址也拿到了，
     *    然后**丢掉**：插件明明装了、配额也够，用户听到的却永远是静音。
     *    ⇒ 必须再走一次共用播放器。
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
    this.setData({ ['slides[' + index + '].fav']: want })
    try {
      await setFavorite(id, want)
    } catch (err) {
      this.scratch.fav[id] = !want
      this.setData({ ['slides[' + index + '].fav']: !want })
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
          if (idx >= 0) this.setData({ ['slides[' + idx + '].fav']: on })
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
    /** 浮层要出来了 ⇒ 先停声音 */
    this.stopAllSound()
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
     * ⭐ 面板一关就停掉自动播放的「我的录音」（用户 2026-12-01 定）：
     *    否则抽屉已经收起，声音还在响，用户找不到它在哪。
     */
    this.stopAllSound()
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

  /** ⭐ 点「排行榜」/名次 ⇒ 在当前页展开排行榜抽屉（不展示语音） */
  async onOpenBoard() {
    const slide = this.activeSlide()
    if (!slide) return
    this.stopAllSound()
    this.setData({ 'board.visible': true, 'board.loading': true, 'board.rows': [], 'board.summary': '', 'board.footer': '' })
    try {
      type Row = {
        rank: number
        participationId: string
        userId: number
        nickname: string
        avatarUrl?: string | null
        bestScore: number
        lastAt?: string
      }
      const r = await fetchArticleParticipations(slide.articleId, { sort: 'score', limit: 100 })
      const rows = (await attachAvatarSrc(r.items as never)) as unknown as Row[]
      const scores = rows.map((x) => Number(x.bestScore)).sort((a, b) => a - b)
      const n = scores.length
      const max = n > 0 ? scores[n - 1]! : 0
      const min = n > 0 ? scores[0]! : 0
      const median = n === 0 ? 0 : n % 2 === 1 ? scores[(n - 1) / 2]! : (scores[n / 2 - 1]! + scores[n / 2]!) / 2
      const meUser = me.getState().userInfo as { id?: number } | null
      const myId = meUser ? Number(meUser.id) : 0
      const myRow = rows.find((x) => Number(x.userId) === myId)
      const myIdx = myRow ? rows.indexOf(myRow) : -1
      const above = myIdx > 0 ? rows[myIdx - 1] : null
      this.setData({
        board: {
          visible: true,
          loading: false,
          summary:
            r.total +
            '人参与，最高分' +
            formatScore(Number(max)) +
            '，最低分' +
            formatScore(Number(min)) +
            '，中位分' +
            formatScore(Number(median)),
          rows: rows.map((x) => {
            const score = Number(x.bestScore)
            return {
              rank: x.rank,
              participationId: x.participationId,
              nickname: x.nickname,
              avatar: (x as unknown as { avatarSrc?: string }).avatarSrc || '/assets/avatar-placeholder.png',
              timeText: relTimeText(x.lastAt),
              scoreText: formatScore(score),
              scoreCls: score >= 90 ? 'bd-a' : score >= 80 ? 'bd-b' : score >= 60 ? 'bd-c' : 'bd-d',
              rankCls: x.rank === 1 ? 'bd-r1' : x.rank === 2 ? 'bd-r2' : x.rank === 3 ? 'bd-r3' : '',
              isMe: Number(x.userId) === myId,
            }
          }),
          footer: !myRow
            ? '还没有你的成绩，读一遍就能上榜'
            : myRow.rank === 1
              ? '你的最佳得分' + formatScore(Number(myRow.bestScore)) + '，目前位列第 1'
              : '你的最佳得分' +
                formatScore(Number(myRow.bestScore)) +
                '，位列第' +
                myRow.rank +
                '，提升' +
                formatScore(Math.max(0, Number(above?.bestScore ?? 0) - Number(myRow.bestScore))) +
                '分超越前者',
        },
      })
    } catch {
      this.setData({ 'board.loading': false })
      wx.showToast({ title: '榜单加载失败', icon: 'none' })
    }
  },
  onCloseBoard() {
    this.setData({ 'board.visible': false })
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
        const user = me.getState().userInfo as { energy?: number } | null
        const after = typeof user?.energy === 'number' ? user.energy : before
        this.syncNavState()
        this.animateEnergy(after)
      })
  },

  /** ⭐ 把 store 里的能量/连战同步到导航（动画期间不覆盖能量值） */
  syncNavState() {
    const user = me.getState().userInfo as { energy?: number; streak?: { streakDays?: number } } | null
    const pct = typeof user?.energy === 'number' ? Math.max(0, Math.min(100, Math.round(user.energy))) : 0
    const streak = Number(user?.streak?.streakDays ?? 0)
    this.setData({
      ...(this.scratch.animatingEnergy ? {} : { energyPct: pct }),
      streakText: streak > 0 ? streak + '🔥' : '',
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
  /** 骨架兜底：最多 2s，宁可先显示按钮也不一直骨架 */
  armDockSkeleton() {
    this.clearDockSkeletonTimer()
    this.scratch.dockSkeletonTimer = setTimeout(() => {
      this.scratch.dockSkeletonTimer = null
      this.setData({ dockLoading: false })
    }, 2000)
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
    const voice = this.selectComponent('#voice') as { onTap?: () => void } | null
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

  /** 子组件实例（participate-flow 的公开方法） */
  flow(): FlowHandle | null {
    const cmp = this.selectComponent('#flow')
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
