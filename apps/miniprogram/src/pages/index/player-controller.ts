/**
 * ⭐⭐ **首页的播放控制器** —— `<player>` v2 的"数据加载"那一半（B126，用户 2026-12-06 定）。
 *
 * ## 它为什么存在
 *
 * v1 的 `<player>` 一边渲染一边自己拉数据（播放列表 / 单句五份 / 音频 / 参与 / 统计 /
 * 收藏 / 提交检测）。v2 把组件变成**受控功能件**：组件只有两个属性
 * （`playItemInfo` / `state`）与四个方法（`play` / `pause` / `stop` / `setRecord`），
 * 其余一切**数据**都在这里。
 *
 * ## 它负责什么（一行一句，全部是 v1 组件里搬出来的）
 *
 * · **播放列表**：首屏 / 翻页（cursor）/ 锁定某一句 / 分类过滤 / 下一批预取与落盘；
 * · **单句五份数据**：`loadPlayItemInfo`（详情 + 音频下载 + 参与 + 统计 + 时间戳缓存）；
 * · **音频预取**与相邻句预加载；
 * · **参与 / 统计 / 头像 / 收藏写入**（乐观更新 + 失败回滚）；
 * · **提交检测 / 确认战绩 / 能量与连胜刷新**（原来是 participate-flow 的编排）；
 * · **把结果拼成 `PlayItemInfo`** 喂给 `<player>`（`setData({playItemInfo, state})`）。
 *
 * ## 它**不**负责什么
 *
 * 渲染 / 手势 / 音频输出 / 录音采集 / 逐词高亮 —— 那些是组件（交互本体）的事。
 * 本文件里没有一行 WXML、没有一次 `setData` 指向渲染数据（只通过 `host.setData` 喂属性）。
 *
 * ## 数据流（一次下滑）
 *
 * ```
 * 组件 → sweeped {direction, articleId, prev, next}
 *   → 控制器：确认目标下标（不够就翻页）→ state='loading'（外加上一句的 playItemInfo）
 *   → loadPlayItemInfo（关键数据失败 ⇒ toast + 自动下一句，最多 3 次）
 *   → setData({ playItemInfo: 新句, state: 'browsing' }) → 组件揭开（loading → 主题）
 *   → 控制器调 player.play(0)（界面先展示完再出声）
 * ```
 */
import { playerState as playbackState, stopAudio, stop as stopStandardAudio } from '../../lib/playback'
import {
  ENERGY_PER_CHALLENGE,
  alignWordScores,
  formatScore,
  formatScore5,
  isEnergyPassActive,
  plainWordsOf,
  resolveTheme,
  themeFromHash,
} from '@jushuo/shared'
import type {
  ArticleCard,
  ArticleDetail,
  ClaimCookiesResponse,
  ParticipationRecord,
  ScoreParts,
  SubmissionStatusResponse,
  SubmitResponse,
} from '@jushuo/shared'

import { BRAND } from '@jushuo/shared'
import { ensureMicPermission } from '../../lib/mic'

import {
  ApiError,
  confirmSubmission,
  fetchArticleParticipations,
  fetchFavorited,
  fetchPlaylist,
  fetchSubmissionStatus,
  fetchTags,
  reportArticleViews,
  setFavorite,
  submitReading,
} from '../../lib/api/client'
import { newAttemptId, uploadAudio } from '../../lib/api/upload'
import { ensureLocalAudio } from '../../lib/audio/standard'
import { attachAvatarSrc } from '../../lib/avatar'
import { hashAvatarUrl } from '../../lib/hash-avatar'
import { fetchArticleContent } from '../../lib/content'
import { flushSeen, markArticleSeen, seenArticleIds } from '../../lib/feed-seen'
import { invalidateParticipation } from '../../lib/item-cache'
import { clearNextBatch, saveNextBatch } from '../../lib/next-batch'
import { loadPlayItemInfo } from '../../lib/play-item'
import { newSeed } from '../../lib/playlist-queue'
import { refreshParticipation } from '../../lib/participation'
import { ROUTES, go } from '../../lib/route'
import { ensureStats } from '../../lib/stats'
import { flushBehaviors, trackPause, trackSkip } from '../../lib/behaviors'
import { AUTH_RETRY_HINT, ensureAuthed, refreshMe } from '../../lib/auth'
import { openEnergyPage } from '../../lib/challenges'
import { clearParticipate, loadParticipate, saveParticipate, type ParticipateCache } from '../../lib/participate-cache'
import { renderParts } from '../../lib/score-parts'
import * as me from '../../lib/store'
import { renderWordColors } from '../../lib/word-colors'
import { knownTagsOf } from '@jushuo/shared'
import { buildPlayItemInfo } from '../../components/player/play-item-info'
import type { PlayItemInfo, PlayerState } from '../../components/player/play-item-info'

/** 服务端判「这次不算朗读」的三个错误码（与 engines/types.ts 的 checkValidity 对齐） */
const INVALID_CODES = ['VOICE_NOT_DETECTED', 'AUDIO_QUALITY_LOW', 'CONTENT_MISMATCH']

/** 一次拉多少句 */
const PAGE_SIZE = 10

/**
 * ⭐⭐ **单句加载的超时上限**（用户 2026-12-08）：
 *    loading 期间滑屏是**锁住**的（loading 不许上下滑），所以加载必须有终点 ——
 *    超过这个时间就按失败处理：这一屏换成「加载失败 + 重试」的**普通内容**，并放开滑屏，
 *    用户可以滑走。否则界面会永远停在 loading、滑动也被锁死。
 */
const SENTENCE_LOAD_TIMEOUT_MS = 15000

/** 给一个 Promise 加超时：超时抛一句人话（调用方的失败分支会把它渲染成错误态） */
function withLoadTimeout<T>(task: Promise<T>, ms: number = SENTENCE_LOAD_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('加载超时，点重试')), ms)
    task.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (err) => {
        clearTimeout(timer)
        reject(err as Error)
      },
    )
  })
}
/** 提交之后多久问一次状态 */
const POLL_MS = 1500
/** 最多问这么多次（之后不再自动问；用户可以手动重试） */
const POLL_MAX = 80
/** 录音短于这个时长直接判"没读"（绝对下限） */
const MIN_RECORD_MS = 1500
/** 一句只加载失败自动跳过的上限（防止屏幕狂滑） */
const MAX_SKIP_FAILS = 3

/** 加载这一句时外部收到的 payload（组件 `statechange` 的 checking 分支） */
export interface CheckingPayload {
  tempFilePath?: string
  durationMs?: number
  wordScores?: { word?: string; score: number; dp?: string }[]
  startMs?: number
  endMs?: number
  voicedMs?: number
  peakRms?: number
  levelPeak?: number
}

/**
 * ⭐ 口语测评结果页要的全部数据（页面只负责摆）。
 * ⚠️ 它是「首页 → 结果页」通道的 payload；`busy` 也会作为局部 patch 再推一次。
 */
export interface CheckSheetData {
  visible: boolean
  scoreText: string
  /** 测试用：总分 5 位小数 */
  scorePrecise: string
  prevText: string
  durText: string
  dims: { key: string; label: string; value: string; precise: string; pct: number }[]
  wordViews: { i: number; text: string; cls: string }[]
  /** ⭐ 逐词**明细**（音节 / 音素全量）—— 结果页点词展开；灌的是引擎的原始字段 */
  words: CheckWord[]
  /** ⭐ 引擎**原始返回**（讯飞 XML / 有道 JSON）—— 结果页尾部的「全量反馈」 */
  engineRaw: string
  /** ⭐ 这一把实际调用的引擎（xfyun / youdao / mock） */
  engine: 'xfyun' | 'youdao' | 'mock' | null
  btnText: string
  hint: string
  busy: boolean
  submissionId: string
  articleId: string
}

/**
 * 结果页点词要展示的一行（与 `WordScore` 同源，只挑页面用得上的）。
 * ⚠️ `sylls` / `phones` 缺失都是**正常的**（mock 引擎、老数据），
 *    页面必须能只画到 `badPhones` 那一层，而不是当场白屏。
 */
export interface CheckWord {
  text: string
  score: number
  ipa: string
  dp: string
  startMs: number
  endMs: number
  badPhones: string[]
  sylls: { text: string; score: number; accent: number; err: number }[]
  phones: {
    text: string
    gwpp?: number
    dp: number
    score?: number
    judge?: boolean
    calibration?: string
    prominence?: number
    stressRef?: boolean
    stressDetect?: boolean
    startMs?: number
    endMs?: number
  }[]
}

/** pb 态点词抽屉要的数据（逐词分数 + 词表音标） */
export interface PlayerPbWord {
  word: string
  ipa: string
  stress: string
  score: number
  dp: string
  startMs: number
  endMs: number
  badPhones: string[]
}

/** pb 态页面侧要的附加数据（词抽屉 / 听我这一遍） */
export interface PlayerPbView {
  articleId: string
  text: string
  submissionId: string
  words: PlayerPbWord[]
}

/** `<player>` 的公开方法（页面通过 selectComponent 调；只允许这四个 + 内部用到的生命周期） */
export interface PlayerHandle {
  play?: (fromMs?: number) => void
  pause?: () => void
  stop?: () => void
  setRecord?: (recording: boolean) => void
  /**
   * ⭐ **重开一次 feed**（可选能力）：把句子容器清回单屏占位。
   *    用于"带 ID 打开某一句" —— 与冷启动打开链接是同一条语义（见 locate）。
   */
  resetFeed?: () => void
  /**
   * ⭐ **麦克风授权检查中**（可选能力）：true ⇒ 所有"开始录音"入口 disabled。
   *    控制器在 `ensureMicPermission()` 前后调它（见 onStateChange 的 recording 分支）。
   */
  setMicChecking?: (v: boolean) => void
}

/** 控制器对页面的要求（页面实现；控制器不直接碰 WXML） */
export interface PlayerControllerHost {
  /** 喂给页面的 data（`playItemInfo` / `playerState` / 弹窗数据 / 错误态） */
  setData(patch: Record<string, unknown>): void
  /** 取 `<player>` 实例（只调公开方法） */
  player(): PlayerHandle | null
  /** 一句提示（页面统一弹 toast） */
  toast(text: string): void
  /** 一句的账刷新完了（能量 / 连胜 / 火焰颜色）—— 连战提示不在这里，由页面的连战对齐负责 */
  checked(articleId: string): void
  /**
   * 打开 / 更新「口语测评结果页」。
   * ⚠️ 真正跳页与 EventChannel 在页面（`host` 的实现方）—— 控制器只管"要展示什么"。
   */
  showCheckSheet(data: CheckSheetData): void
  /** 结果页还开着时，把变化（主要是 `busy`）通过通道推过去 */
  updateCheckSheet(patch: Partial<CheckSheetData>): void
  /** 清空最后一份结果数据（语义不变；页面已经返回时它只是缓存） */
  hideCheckSheet(): void
  /**
   * 确认结束：结果页据此解除 loading（`ok=false` 允许重试，`ok=true` 自己返回）。
   * ⚠️ 必须在**所有**出口都调一次（成功 / 失败 / 没有可确认的成绩）——
   *    否则结果页会永远停在「正在更新战绩…」。
   */
  checkDone(ok: boolean, toast?: string): void
  /**
   * ⭐ 打开「句子详情」二级页（`kind === 'detail'` 的落点）。
   * ⚠️ 跳页归页面：控制器只转达「用户要看哪一句」，不碰 `wx.navigateTo`
   *    （路由常量与页面栈都在页面那一侧）。
   * ⚠️ 可选：不是每个宿主都有这一页（例如将来的复用方）—— 没有就静默不跳。
   */
  openSentenceDetail?: (articleId: string) => void
}

/** 控制器对外的方法 */
export interface PlayerController {
  onLoad(options?: Record<string, string | undefined>): void
  onShow(): void
  onHide(): void
  onUnload(): void
  /** 组件报了换句（`sweeped`） */
  onSweeped(detail: { direction?: string; articleId?: string; prev?: string | null; next?: string | null }): void
  /** 组件报了跟手位移（`touchmove`）—— 只用来预取 */
  onTouchMove(detail: { offset?: number; articleId?: string; direction?: string }): void
  /** 组件的统一事件入口（`statechange`） */
  onStateChange(detail: Record<string, unknown>): void
  /** 播放器暂停（页面收到 audiopause 时转过来，用于行为埋点） */
  onAudioPause(detail: { articleId?: string; positionMs?: number }): void
  /** 首屏 / 错误态的重试 */
  retryFeed(): void
  /** 锁定某一句失败后的出口：「回到推荐」 */
  goRecommended(): void
  /** 分类过滤（页面分类浮层 / 收尾屏标签都走它） */
  setCategory(tag: string): void
  /**
   * ⭐ **定位到某一句**（标签浏览页点选 / 外部链接进来）—— 只定位。
   *    后续列表永远是**通用的动态 playlist**，与"从哪个标签点进来"无关
   *    （用户 2026-12-07：「一种是带句子 id 的列表流，一种是不带的」）。
   */
  locate(articleId: string): void
  /** 双击顶栏「回到最新」 */
  backToLatest(): void
  /** 分享当前这一句 */
  shareInfo(): { title: string; path: string }
  /** 待确认面板：确认 / 关闭 */
  confirmCheck(): void
  closeCheck(): void
  /** pb 态点词：取这一词的逐词结果（没有就返回 null） */
  wordAt(index: number): PlayerPbWord | null
  /** 当前这一句的 pb 附加数据（页面词抽屉 / 听我这一遍用） */
  pbView(): PlayerPbView | null
  /** 当前状态（页面判「点词弹哪张卡」等） */
  currentState(): PlayerState
  /** 当前这一句的 id */
  currentArticleId(): string
  /** 当前是否处于"锁定某一句"的 feed */
  isLocked(): boolean
}

function mmss(ms: number): string {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const mm = Math.floor(total / 60)
  const ss = total % 60
  return (mm < 10 ? '0' : '') + mm + ':' + (ss < 10 ? '0' : '') + ss
}

/** 建一个播放控制器（每个页面实例一份；页面卸载时 `onUnload` 收尾） */
export function createPlayerController(host: PlayerControllerHost): PlayerController {
  // ── 播放列表 ────────────────────────────────────────────────
  let cards: ArticleCard[] = []
  let cursor = ''
  /** null = 服务端说没有下一批了；'' = 还不知道（本地缓存起手） */
  let nextCursor: string | null = ''
  let poolTotal = 0
  let index = 0
  let seed = ''
  let tag = ''
  let lockedId = ''
  let latestId = ''
  /**
   * ⭐ **这一轮列表的第 1 条**（用户 2026-12-08：双击顶栏要回到"本次刷屏开始的那一句"）。
   * ⚠️ 不是 `latestId`（那是"最近上线的句子"）—— 两者在翻页/换列表后会完全不同。
   */
  let feedFirstId = ''
  let cardsLoaded = false

  // ── 当前这一句 ──────────────────────────────────────────────
  let current: PlayItemInfo | null = null
  let currentDetail: ArticleDetail | null = null
  let playerState: PlayerState = 'loading'
  /** 正在加载 / 已经作废的加载序号（换句很快时作废旧的那一路） */
  let loadSeq = 0
  let loading = false
  /**
   * ⭐ **首屏加载完要不要自动播**（带 participation 的分享链接 ⇒ 页面传 false）。
   * 只影响**第一屏**；用户随后滑动 / 点「取消」都按显式请求走。
   */
  let firstAutoplay = true
  /**
   * ⭐⭐ **换句是串行的**（用户 2026-12-06：偶尔卡在 loading / 刷屏又出现句子 1）。
   *
   * 连滑时会有多次 `sweeped` 进来，而 `feed()` 是异步的：两次交错执行就会出现
   *   · 先发起的那次把状态设成 loading，后完成的那次又因为 `seq` 过期提前 return
   *     ⇒ **没人把 state 收回 browsing** ⇒ 卡在 loading；
   *   · 两次都按各自算的 index 去 feed ⇒ **同一句被喂两次**（刷屏又见句子 1）。
   * ⇒ 用一把锁：一次只跑一个 feed；期间来的手势只记"最新方向"，跑完再补一次。
   */
  let feeding = false
  let pendingSweep: 'up' | 'down' | null = null
  let skipFails = 0
  /** ⭐ 数据加载失败的那一句在 cards 里的下标（-1 = 没有；重试按钮用） */
  let failedAt = -1

  let destroyed = false

  // ── 次要数据的本页缓存（收藏状态 / 头像；参与与统计走全局 store） ──
  const favCache: Record<string, boolean> = {}
  const avatarsCache: Record<string, { at: number; list: string[] }> = {}

  // ── 提交 / 确认 ─────────────────────────────────────────────
  let checkSheet: CheckSheetData | null = null
  let checkBusy = false
  let submitting = false
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let pollCount = 0
  let pendingSubmissionId = ''
  let pendingResult: SubmitResponse | null = null
  let lastGapToPrev = 0
  let pbView: PlayerPbView | null = null

  // ── 行为 / 列表预取 ─────────────────────────────────────────
  let slideAt = 0
  let slideAtId = ''
  let seen = seenArticleIds()
  let pendingViews: string[] = []
  let viewTimer: ReturnType<typeof setTimeout> | null = null
  let prefetchingNext = false
  let win: WechatMiniprogram.WindowInfo | WechatMiniprogram.SystemInfo | undefined

  // ── 小工具 ──────────────────────────────────────────────────
  function titleOf(): string {
    return tag || BRAND.name
  }

  function setState(next: PlayerState): void {
    playerState = next
    host.setData({ playerState: next })
  }

  function setProps(patch: Record<string, unknown>): void {
    host.setData(patch)
  }

  /** 按正文字符数分四档字号（与 v1 一致：1px = 2rpx） */
  function fontRpxFor(text: string): number {
    try {
      win = win ?? (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync())
    } catch {
      return 62
    }
    const targetH = win.windowHeight * 0.38
    const textW = Math.max(120, win.windowWidth - 70)
    const len = Math.max(8, text.length)
    const px = Math.sqrt((targetH * textW) / (len * 0.5 * 1.35))
    const rpx = Math.round(px * (750 / win.windowWidth))
    return Math.max(40, Math.min(64, rpx))
  }

  /** 从 store / 本页缓存里把"活数据"（参与 / 统计 / 头像 / 收藏）拼进一句 */
  function withLiveData(info: PlayItemInfo): PlayItemInfo {
    const id = info.articleId
    const record = me.participationOf(id).record
    const stats = me.getArticleStats(id)
    const favCount = me.getFavoriteCount(id)
    const participants = record ? record.participantCount : (stats?.participantCount ?? null)
    return {
      ...info,
      mine: {
        joined: !!record && !!record.bestSubmissionId,
        bestScore: record ? Number(record.bestScore) : null,
        rank: record ? Number(record.rank) : null,
        pending:
          record?.pendingSubmissionId && typeof record.pendingScore === 'number'
            ? { score: record.pendingScore }
            : null,
      },
      stats: { participants, favorites: favCount },
      avatars: (avatarsCache[id]?.list ?? info.avatars).slice(0, 4),
      fav: favCache[id] === true ? true : favCache[id] === false ? false : info.fav,
      title: titleOf(),
    }
  }

  /** 当前这一句的可见数据变了（收藏 / 头像 / 参与晚到）⇒ 就地刷新（不重播 loading 过渡） */
  function patchCurrent(id: string): void {
    if (!current || current.articleId !== id) return
    const next = withLiveData(current)
    current = next
    setProps({ playItemInfo: next })
  }

  /** 一句的完整数据 → `<player>` 的契约对象 */
  function buildInfo(card: ArticleCard, detail: ArticleDetail, audioSrc: string | null, coverSrc: string): PlayItemInfo {
    const id = detail.id || card.articleId
    const t = detail.audio?.timing ?? null
    /**
     * ⭐ 逐词时间戳与响度包络**可以只有一块**（服务端把包络当音频的属性算，
     *    对齐数据来自 TTS、可能缺席）：
     *    · 只有 items ⇒ 逐词跟着走，光退回呼吸；
     *    · 只有 levels ⇒ 光跟着声音明暗走，逐词退回等分估算。
     *    ⚠️ 以前这里要求 `items.length > 0`，于是"只有包络"的句子连包络也一起丢了。
     */
    const starts = Array.isArray(t?.items) ? t.items.map((it) => it.startMs) : []
    const levels = Array.isArray(t?.levels) ? t.levels : []
    const frameMs = Number(t?.frameMs) || 0
    const timing =
      t && (starts.length > 0 || (levels.length > 0 && frameMs > 0))
        ? { starts, frameMs, levels }
        : null
    const info = buildPlayItemInfo({
      articleId: id,
      text: detail.text,
      words: plainWordsOf(detail.text),
      translation: detail.translation,
      cover: detail.cover && coverSrc
        ? {
            url: coverSrc,
            credit: '',
            color: detail.cover.color,
          }
        : null,
      theme: (() => {
        const t = resolveTheme(detail.theme ?? card.theme, id)
        return { bg: t.background, fg: t.foreground }
      })(),
      audio: audioSrc
        ? {
            src: audioSrc,
            durationMs: Number(detail.audio?.durationMs) || 0,
            kind: 'us',
          }
        : null,
      timing,
      fav: favCache[id] === true,
      fontRpx: fontRpxFor(detail.text),
      title: titleOf(),
      challenge: detail.challenge,
      wordIpas: (detail.words ?? []).map((w) => String(w.ipa ?? '')),
      wordSyllables: (detail.words ?? []).map((w) =>
        Array.isArray(w.syllables) ? w.syllables.map((x) => String(x ?? '')) : [String(w.text ?? '')],
      ),
      links: (detail.links ?? []).map((x) => String(x ?? '')),
      recording: null,
    })
    return withLiveData(info)
  }

  /** 这一句的详情（pb 词抽屉要词表音标/重音；加载时顺手留一份） */
  function rememberDetail(detail: ArticleDetail): void {
    currentDetail = detail
  }

  // ── 播放列表：首屏 / 翻页 / 锁定 / 分类 ─────────────────────
  function resetFeed(): void {
    cards = []
    cursor = ''
    nextCursor = ''
    poolTotal = 0
    latestId = ''
    feedFirstId = ''
    index = 0
    cardsLoaded = false
    skipFails = 0
    loadSeq++
    loading = false
  }

  /** 追加卡片（队列内去重；`force` 只绕过"本机刷过"那份记录，排队内永远去重） */
  function appendCards(list: ArticleCard[], opts: { force?: boolean } = {}): { added: number; firstId: string } {
    let added = 0
    let firstId = ''
    const inQueue = new Set(cards.map((c) => c.articleId))
    for (const c of list) {
      if (!c?.articleId || inQueue.has(c.articleId)) continue
      if (!opts.force && seen[c.articleId]) continue
      if (!firstId) firstId = c.articleId
      seen[c.articleId] = true
      cards.push(c)
      inQueue.add(c.articleId)
      added++
    }
    return { added, firstId }
  }

  /** 首屏：本地"下一批"优先，然后从服务端拉第一批 */
  async function loadFirst(): Promise<void> {
    resetFeed()
    setProps({ feedError: '', feedDetail: '' })
    setState('loading')
    /**
     * ⚠️ 不再用「下一批」缓存起手：它可能只有半页（旧缓存），接上首屏后
     *    正好少掉一截（实测 34 条只长出 21 屏）。首屏直接拉完整列表。
     */
    clearNextBatch()
    if (!seed) seed = newSeed()
    await fetchFirstPage()
  }

  /** 第一次真正拉播放列表（用当前 seed） */
  async function fetchFirstPage(): Promise<void> {
    try {
      const first = await fetchPlaylist({
        seed,
        limit: PAGE_SIZE,
        ...(tag ? { tag } : {}),
        ...(lockedId ? { lockId: lockedId } : {}),
      })
      cursor = first.cursor
      nextCursor = first.nextCursor
      poolTotal = first.total
      cardsLoaded = true
      appendCards(first.items, { force: true })

      /**
       * ⭐ 首屏就把**所有页**拉完，不依赖"滑到底再翻页"：
       *    之前那条路只要有一次失败/时序错过，组件就永远只有已喂过的 N 屏。
       */
      let rounds = 0
      while (!destroyed && nextCursor !== null && cards.length < poolTotal && rounds++ < 20) {
        const before = cards.length
        const page = await fetchPlaylist({
          seed,
          cursor,
          limit: PAGE_SIZE,
          ...(tag ? { tag } : {}),
          ...(lockedId ? { lockId: lockedId } : {}),
        })
        cursor = page.cursor
        nextCursor = page.nextCursor
        poolTotal = page.total
        appendCards(page.items, { force: true })
        if (cards.length === before) break
      }
      console.info('[diag] first all cards=' + cards.length + ' total=' + poolTotal + ' next=' + String(nextCursor) + ' tag=' + JSON.stringify(tag))

      if (cards.length === 0) {
        setProps({ feedError: '句库里还没有句子', feedDetail: '' })
        return
      }
      const auto = firstAutoplay
      firstAutoplay = true
      void feed(index, { autoplay: auto })
    } catch (err) {
      setProps({
        feedError: '句库加载失败',
        feedDetail: (err as Error).message || '没连上服务器',
      })
    }
  }

  /** 用缓存起手时，后台拉一次新鲜批次追加在后面（不打断当前这一句） */
  async function refreshFirstPage(): Promise<void> {
    const oldSeed = seed
    seed = newSeed()
    try {
      const page = await fetchPlaylist({ seed, limit: PAGE_SIZE, ...(tag ? { tag } : {}) })
      /** ⚠️ 拉回来时用户可能已经换分类 / 重载了：seed 变了就丢掉这次结果 */
      if (seed !== oldSeed && destroyed) return
      const batch = appendCards(page.items)
      if (batch.added > 0) latestId = batch.firstId
      cursor = page.cursor
      nextCursor = page.nextCursor
      poolTotal = page.total
      cardsLoaded = true
    } catch {
      /* 后台追加失败无所谓：当前缓存那批还能正常滑 */
    }
    void fillQueue()
  }

  let fillingQueue = false
  /**
   * ⭐ 首屏之后把**剩下的页全部补进 cards**（后台、不等用户滑到底）。
   *
   * ⚠️ 原来只在"用户滑到最后一张"时才 loadMore；一旦那次翻页失败/时序错过，
   *    组件里就只有已喂过的 N 屏（实测 34 条只长出 21 屏）。
   *    这里主动把 nextCursor 走完，卡片先齐，滑屏只负责喂数据。
   */
  async function fillQueue(): Promise<void> {
    if (fillingQueue || destroyed) return
    fillingQueue = true
    console.info('[diag] fill-start cards=' + cards.length + ' next=' + String(nextCursor) + ' tag=' + JSON.stringify(tag))
    try {
      let rounds = 0
      while (!destroyed && nextCursor !== null && rounds++ < 12) {
        const before = cards.length
        await loadMore()
        console.info('[diag] fill cards=' + cards.length + ' next=' + String(nextCursor))
        if (cards.length === before && nextCursor !== null) break
      }
    } catch {
      /* 后台补货失败：用户滑到底时仍会再试 */
    } finally {
      fillingQueue = false
    }
  }

  /** 翻页：补到"下一屏够用"为止（最多 4 轮，同 v1） */
  async function loadMore(): Promise<void> {
    if (nextCursor === null) return
    let addedTotal = 0
    let rounds = 0
    let latestNewId = ''
    while (rounds < 4) {
      rounds++
      try {
        const page = await fetchPlaylist({
          seed,
          cursor,
          limit: PAGE_SIZE,
          ...(tag ? { tag } : {}),
          ...(lockedId ? { lockId: lockedId } : {}),
        })
        cursor = page.cursor
        nextCursor = page.nextCursor
        poolTotal = page.total
        const batch = appendCards(page.items, { force: true })
        addedTotal += batch.added
        if (batch.added > 0 && !latestNewId) latestNewId = batch.firstId
        cardsLoaded = true
        if (page.nextCursor === null || addedTotal >= 6) break
      } catch {
        /** 失败只重试一次（网络抖一下很常见；反复失败等用户再滑） */
        await new Promise<void>((r) => setTimeout(r, 600))
        try {
          const page = await fetchPlaylist({
            seed,
            cursor,
            limit: PAGE_SIZE,
            ...(tag ? { tag } : {}),
            ...(lockedId ? { lockId: lockedId } : {}),
          })
          cursor = page.cursor
          nextCursor = page.nextCursor
          poolTotal = page.total
          const batch = appendCards(page.items, { force: true })
          addedTotal += batch.added
          if (batch.added > 0 && !latestNewId) latestNewId = batch.firstId
          cardsLoaded = true
          if (page.nextCursor === null || addedTotal >= 6) break
        } catch {
          break
        }
      }
    }
    if (latestNewId) latestId = latestNewId
  }

  /**
   * ⭐⭐ **刷完了 ⇒ 弹回最后一句 + toast**（用户 2026-12-07：去掉"分类展示"收尾屏）。
   *
   * 旧做法是压一屏"收尾 / 分类展示"的虚拟屏，既难看又容易卡在 loading。
   * 现在：不新增屏，**退回最后一句**（视觉上像被弹回来），并提示"已刷完全部 N 条"。
   * ⚠️ 句库为空（一条都没有）不是"刷完了"，那是错误态 —— 走 `feedError`。
   */
  async function bounceEnd(opts: { exhausted?: boolean; notify?: boolean } = {}): Promise<void> {
    const total = poolTotal || cards.length
    if (cards.length === 0) {
      loading = false
      setProps({
        feedError: '句库里还没有句子',
        feedDetail: '等运营上几句，或者先去句库看看',
      })
      return
    }
    /**
     * ⚠️⚠️ **只有"确实没有下一页"才说刷完了**（用户 2026-12-07：34 句刷到 27 就提示刷完）。
     *    翻页失败（网络/接口报错）也会走到这里 —— 那种情况不能宣称"全部刷完"，
     *    否则用户以为只有 27 条。判据是 `nextCursor === null`（服务端说没有下一页了）。
     */
    /**
     * ⚠️ "刷完"的提示**不在这里**（用户 2026-12-07：最后一条的下翻由组件本地劫持，
     *    toast 由 `kind === 'end'` 弹）。这里只在"还有下一页但这次没拿到"时提示失败。
     */
    const exhausted = opts.exhausted === true
    if (opts.notify && !exhausted) host.toast('加载失败，请稍后重试')
    /**
     * ⚠️ 组件那边会用一个占位屏接"往下滑"，这里让它**退回上一屏**：
     *    给最后一句打 `bounce` 标记，组件据此把 `cur` 退一格再填内容，
     *    并把占位屏撤掉（不再往后长）。
     */
    const last = cards.length - 1
    const before = cards.length
    if (nextCursor !== null && before === cards.length) {
      try {
        await loadMore()
      } catch {
        /* 拉不到就算了：照样弹回最后一句 */
      }
    }
    await feed(last, { autoplay: false, bounce: true })
  }

  // ── 单句加载 ────────────────────────────────────────────────
  /**
   * ⭐ 加载第 `at` 句并喂给组件。
   * @param at       播放列表下标
   * @param autoplay 数据齐了要不要自动播（换句 / 首屏都播；回退刷新不播）
   */
  async function feed(at: number, opts: { autoplay?: boolean; bounce?: boolean } = {}): Promise<void> {
    if (destroyed) return
    const card = cards[at]
    if (!card) {
      /**
       * ⚠️ **不能无条件递归**：`nextCursor` 非 null 时若这次翻页失败，卡片数不会增加，
       *    直接 `return feed(...)` 就是死循环（界面永远转圈 + 请求风暴）。
       *    ⇒ 只有"真的补进了卡片"才重试一次，否则直接落到收尾屏。
       */
      const before = cards.length
      if (nextCursor !== null) {
        try {
          await loadMore()
        } catch {
          /* 翻页失败：下面按"还有下一页"处理，不宣称刷完 */
        }
      }
      if (cards.length > before) return feed(at, opts)
      /**
       * ⭐⭐ **还有下一页但这次没拿到 ⇒ 停在"加载失败"页**（用户 2026-12-07：
       *    34 条只刷到 20 几条 —— 因为这里原来直接 toast + 弹回，用户就再也过不去了）。
       *    · 不清列表、不换句：把失败写进这一屏的 `loadError`，组件画「加载失败 + 重试」；
       *    · 重试走 `failedAt` ⇒ `feed()` 会再次 `loadMore()`（翻页），而不是"重新从头拉"。
       */
      if (nextCursor !== null) {
        loading = false
        failedAt = at
        const errItem = current ? { ...current, loadError: '加载失败' } : null
        if (errItem) {
          current = errItem
          setProps({ playItemInfo: errItem, playerState: 'loading', feedError: '', feedDetail: '' })
          playerState = 'loading'
        } else {
          setProps({ feedError: '加载失败', feedDetail: '网络不太好，点重试再拉一次' })
        }
        return
      }
      /** ⚠️ 真的没有下一页了 ⇒ 弹回最后一条 */
      await bounceEnd({ exhausted: true })
      return
    }
    index = at
    loading = true
    const seq = ++loadSeq
    /**
     * ⭐ 先只喂「这一句的 id + 主题」：组件据此画**带主题色的 loading 屏**，
     *    同时对外的 `loading` 事件就带上目标 id（外部开始拉数据时就有）。
     */
    const partial = buildPlayItemInfo({
      articleId: card.articleId,
      text: '',
      words: [],
      theme: (() => {
        const t = resolveTheme(card.theme, card.articleId)
        return { bg: t.background, fg: t.foreground }
      })(),
      title: titleOf(),
    })
    current = partial
    setProps({ playItemInfo: partial, playerState: 'loading', feedError: '', feedDetail: '' })
    playerState = 'loading'

    let loaded: Awaited<ReturnType<typeof loadPlayItemInfo>>
    try {
      loaded = await withLoadTimeout(loadPlayItemInfo(card.articleId))
    } catch (err) {
      if (destroyed || seq !== loadSeq) return
      loading = false
      /**
       * ⭐⭐ **这一句加载失败 ⇒ 停在原地，中间"加载失败 + 重试"**（用户 2026-12-07）。
       *
       * 旧行为是 toast + 自动滑到下一句 —— 用户会莫名其妙跳屏，而且滑屏还开着会叠出更多竞态。
       * 现在：把失败原因写进这一屏的 `playItemInfo.loadError`（组件据此画错误态并**放开滑屏**），
       * 记下 `failedAt` 供重试；**不自动跳句**。
       */
      failedAt = at
      /**
       * ⚠️ 失败 / 超时：这一屏变成**普通内容**（「加载失败 + 重试」），并放开滑屏
       *    —— `loadError` 让组件同时解锁 swiper（见 applyLoading）。
       */
      const why = (err as Error)?.message === '加载超时，点重试' ? '加载超时，点重试' : '这一句加载失败'
      current = { ...partial, loadError: why }
      setProps({ playItemInfo: current, feedError: '', feedDetail: '' })
      playerState = 'loading'
      host.toast('句子加载失败')
      return
    }
    if (destroyed || seq !== loadSeq) return
    skipFails = 0
    failedAt = -1
    rememberDetail(loaded.detail)
    const info = buildInfo(card, loaded.detail, loaded.audioSrc, loaded.coverSrc)
    /**
     * ⭐ **首屏可以不自动出声**（带 participation 的分享链接，prd §7.11a）。
     * 组件只在 `reveal && autoPlay !== false` 时起播；用户点「取消」后
     * 页面会显式 `player.play(0)`，那是另一条路。
     */
    if (opts.autoplay === false) info.autoPlay = false
    /**
     * ⭐ **"刷完弹回"标记要在第一次喂 browsing 时就带上**（用户 2026-12-07：
     *    最后一句会被复制多份）。
     *    ⚠️ 如果等 feed 返回后再补标记，组件会先按普通换句**往后补一个占位屏**，
     *       再被第二轮截断 —— 短暂的"多一屏"会残留成重复的最后一句。
     */
    if (opts.bounce) (info as unknown as { bounce?: boolean }).bounce = true
    /**
     * ⭐ **这一句就是最后一条**（服务端说没有下一页了）⇒ 让组件在"继续下滑"的手势阶段
     *    就抛 `end` 事件，toast 才能弹在"劫持那一刻"。
     */
    if (at === cards.length - 1 && nextCursor === null) (info as unknown as { noMore?: boolean }).noMore = true
    current = info
    loading = false
    setProps({ playItemInfo: info, playerState: 'browsing', feedError: '', feedDetail: '' })
    playerState = 'browsing'
    /** 进入这一屏的时刻（停留时长 / 停留上报） */
    slideAt = Date.now()
    slideAtId = card.articleId
    trackSeen(card.articleId)
    void refreshSecondary(card.articleId)
    prefetchNeighbors()
    if (opts.autoplay !== false) {
      /**
       * ⚠️ **界面先展示完，再开声**：组件在 state='browsing' 时做 260ms 的
       *    loading → 主题过渡，立刻出声会"声音抢在界面之前"。
       */
      /**
       * ⭐ **不在这里调 play()**（用户 2026-12-06 定的模型）：
       *    组件检测到新的 `playItemInfo` 会自己回到 browsing 并自动播放本地音频。
       *    外部再调一次就是"播 0.1 秒又从 0 重播"的来源。
       */
      void seq
    }
  }

  /** 当前这一屏的"刷到"记录（节流由 lib/feed-seen 自己做） */
  function trackSeen(articleId: string): void {
    if (viewTimer !== null) clearTimeout(viewTimer)
    viewTimer = setTimeout(() => {
      viewTimer = null
      if (destroyed || !articleId) return
      markArticleSeen(articleId)
      pendingViews.push(articleId)
      if (pendingViews.length >= 8) void flushViews()
    }, 700)
  }

  async function flushViews(): Promise<void> {
    const ids = pendingViews.splice(0, pendingViews.length)
    if (ids.length === 0) return
    try {
      await reportArticleViews(ids.map((articleId) => ({ articleId })))
    } catch {
      /* 上报是优化：失败静默 */
    }
  }

  /**
   * 次要数据（收藏 / 头像 / 统计）后台补齐；到哪一份就刷哪一份。
   * ⚠️ 它们**绝不参与"这一句能不能展示"**—— 只有失败时才保持"未知"。
   */
  async function refreshSecondary(articleId: string): Promise<void> {
    if (favCache[articleId] === undefined) {
      void fetchFavorited(articleId)
        .then((on) => {
          favCache[articleId] = on
          patchCurrent(articleId)
        })
        .catch(() => {})
    }
    const cached = avatarsCache[articleId]
    if (!cached || Date.now() - cached.at > 60_000) {
      void fetchArticleParticipations(articleId, { sort: 'time', limit: 5 })
        .then((r) => attachAvatarSrc(r.items))
        .then((rows) => {
          const list = rows.map((it) => it.avatarSrc || hashAvatarUrl(it.userId)).slice(0, 5)
          avatarsCache[articleId] = { at: Date.now(), list }
          patchCurrent(articleId)
        })
        .catch(() => {})
    }
    try {
      await ensureStats([articleId])
    } catch {
      /* 统计失败保持未知（不写 0） */
    }
    if (destroyed) return
    patchCurrent(articleId)
  }

  /** 预取相邻两句（详情 + 音频；参与/统计也一起备好） */
  function prefetchNeighbors(): void {
    for (const at of [index + 1, index - 1]) {
      const card = cards[at]
      if (!card?.articleId) continue
      void loadPlayItemInfo(card.articleId, { preload: true }).catch(() => {
        /* 预取失败不影响当前播放 */
      })
    }
  }

  /** 离开页面时把"下一批"备好并落盘（下次打开先用它秒开） */
  async function prefetchNextBatch(): Promise<void> {
    if (nextCursor === null || !nextCursor || prefetchingNext) return
    prefetchingNext = true
    try {
      const page = await fetchPlaylist({
        seed,
        cursor: nextCursor,
        limit: PAGE_SIZE,
        ...(tag ? { tag } : {}),
        ...(lockedId ? { lockId: lockedId } : {}),
      })
      if (page.items.length > 0) {
        saveNextBatch({ cards: page.items, seed, cursor: page.cursor })
      }
    } catch {
      /* 预取失败无所谓：下次打开时再拉 */
    } finally {
      prefetchingNext = false
    }
  }

  // ── 换句（组件 → 外部） ─────────────────────────────────────
  function onSweeped(detail: {
    direction?: string
    articleId?: string
    /** ⭐ 组件落到的那一屏的句子 id（占位屏为空串） */
    current?: string
    prev?: string | null
    next?: string | null
  }): void {
    if (destroyed) return
    /** ⚠️ 换句进行中：只记最新方向，等这一轮跑完再处理（见 feeding 的说明） */
    /** [diag] 临时：每次滑屏上来都打一行（方向 / 落到的屏 / 目标） */
    console.info('[diag] sweep dir=' + String(detail?.direction || '') + ' index=' + index + ' cards=' + cards.length)
    if (feeding) {
      pendingSweep = String(detail?.direction || 'up') === 'down' ? 'down' : 'up'
      return
    }
    /** 停留时长（刷到但没听也照样有时间）；只在真的换了屏时结算 */
    if (slideAt > 0 && slideAtId) {
      trackSkip(slideAtId, Date.now() - slideAt)
      slideAt = 0
    }
    const direction = String(detail?.direction || 'up')
    /**
     * ⭐⭐ **目标句以组件报的相邻 id 为准**（用户 2026-12-06：回刷时声音在放、词块不变色）。
     *
     * ⚠️⚠️ 原来用 `index ± 1` 推算：一旦连滑 / 回刷的时序和组件的 `cur` 差 1，
     *    控制器喂进去的就是**另一句**的数据 —— 界面上文字可能是对的（组件自己画的），
     *    但 `playItemInfo.articleId` 与组件当前屏的 articleId 不一致，
     *    于是 `playingId === item.articleId` 永远不成立 ⇒ **声音在放、词块一个字都不变色**。
     * ⇒ 用组件给的 `next` / `prev`（它就是"组件此刻手里的相邻 id"）去定位，
     *    找不到再退回 `index ± 1`（组件报 null 的情况：占位屏）。
     */
    /**
     * ⚠️⚠️ **下标优先，id 只做兜底**（用户 2026-12-06：滑到下一句又出现句子 1）。
     *
     * 组件报的 `next/prev` 是它**自己窗口里**的相邻 id —— 那个窗口里可能还压着
     * 占位屏 / 更早的句子。拿它去反查下标，连滑时会把"下一句"解析成"更早的那句"
     * （于是又出现句子 1）。
     * ⇒ 顺序的真相是**控制器的 cards 下标**：默认 `index ± 1`；
     *    只有当那个位置不存在时才用 id 兜底（它至少能给出一个已加载过的句子）。
     */
    /**
     * ⭐⭐ **以组件"落到的那一句"为准**（用户 2026-12-06：1→2→1→2 来回刷）。
     *
     * 组件在 `sweeped` 里报 `current`（这一屏的 articleId）。它**就是**用户看到的那一屏，
     * 拿它去 cards 里定位下标，两边不可能再漂 —— 这一步同时修掉"刷屏回同一句"。
     * ⚠️ `current` 为空 = 落到了占位屏（还没数据）⇒ 退回 `index ± 1`。
     */
    const currentId = String(detail?.current || '')
    const byCurrent = currentId ? cards.findIndex((c) => c.articleId === currentId) : -1
    const byStep = direction === 'up' ? index + 1 : index - 1
    const target = byCurrent >= 0 ? byCurrent : byStep
    if (target < 0) return
    if (target >= cards.length) {
      void runFeed(async () => {
        if (nextCursor !== null) {
          try {
            await loadMore()
          } catch {
            /* 翻页失败：下面按"还有下一页"处理 */
          }
        }
        if (destroyed || target >= cards.length) {
          if (destroyed) return
          /**
           * ⭐ 这里是**被劫持的那次下滑手势**（用户已经在最后一条上又往下滑）
           *    ⇒ 只有这里通知"已经刷完"/"加载失败"。
           */
          if (direction === 'up') await bounceEnd({ exhausted: nextCursor === null, notify: true })
          return
        }
        await feed(target, { autoplay: true })
      })
      return
    }
    void runFeed(() => feed(target, { autoplay: true }))
  }

  /**
   * ⭐ **串行执行一次换句**：跑完再补这一轮里积压的手势。
   * ⚠️ 无论成功失败都要把锁放开、并且**不让状态留在 loading**：
   *    `feed()` 的每条出口要么落到 browsing / ending / 错误态，要么被这里兜一次。
   */
  async function runFeed(task: () => Promise<void>): Promise<void> {
    if (feeding) return
    feeding = true
    try {
      await task()
    } catch {
      /* feed 自己会处理失败；这里只保证锁能放开 */
    } finally {
      feeding = false
      const next = pendingSweep
      pendingSweep = null
      if (next && !destroyed) onSweeped({ direction: next })
    }
  }

  /** 手势跟手：只做预取（组件自己负责位移动画 / 顶栏淡出） */
  function onTouchMove(detail: { offset?: number; articleId?: string; direction?: string }): void {
    if (destroyed || loading) return
    const at = String(detail?.direction || 'up') === 'up' ? index + 1 : index - 1
    const card = cards[at]
    if (!card?.articleId) return
    void loadPlayItemInfo(card.articleId, { preload: true }).catch(() => {})
  }

  // ── 组件的统一事件（statechange） ───────────────────────────
  function onStateChange(detail: Record<string, unknown>): void {
    if (destroyed) return
    const kind = String(detail?.kind || '')
    if (kind === 'state') {
      const state = String(detail.state || '') as PlayerState
      if (state === 'recording') {
        /**
         * ⭐⭐ **先在 browsing 态把麦克风权限问清楚，再切录音态**（用户 2026-12-07）。
         *
         * 之前是先 `setState('recording')`（面板已经开了），再去开麦，
         * 权限被拒时才弹提示 ⇒ 用户已经"进入录音"又被打回来。
         * ⇒ 这里先 `ensureMicPermission()`：
         *    · 已授权 / 刚同意 ⇒ 正常切 `recording`；
         *    · 拒绝 ⇒ **留在 browsing**（授权框 / 去设置引导都弹在浏览页上）。
         */
        void (async () => {
          if (destroyed) return
          /**
           * ⭐ **检查期间把"开始录音"入口全部 disabled**（用户 2026-12-07），
           *    检查结束（无论同意 / 拒绝 / 取消）立刻恢复 —— 取消授权也不能把按钮卡死。
           */
          host.player()?.setMicChecking?.(true)
          let ok = false
          try {
            ok = await ensureMicPermission()
          } finally {
            host.player()?.setMicChecking?.(false)
          }
          if (destroyed || !ok) return
          setState('recording')
        })()
        return
      }
      if (state === 'recorded') {
        onRecorded(detail)
        return
      }
      if (state === 'checking') {
        void onSubmitIntent(detail as { payload?: CheckingPayload })
        return
      }
      if (state === 'personalBest') {
        void openPb()
        return
      }
      if (state === 'browsing') {
        const payload = (detail.payload || {}) as { from?: string }
        /** ⚠️ 只有 pb 的「返回」需要重拉战绩 / 刷新连胜；丢弃录音后的回浏览态只需切状态 */
        if (payload.from === 'pb') void backToBrowsing()
        else setState('browsing')
        return
      }
      return
    }
    if (kind === 'favorite') {
      void toggleFav(String(detail.articleId || ''), detail.fav === true)
      return
    }
    /**
     * ⭐⭐ **用户在最后一条上继续下滑**（组件在**手势阶段**就报了，用户 2026-12-07）：
     *    这里立刻弹提示，随后组件那边照常弹回最后一句（不再由 `bounceEnd` 弹）。
     *    ⚠️ 节流 1.2s：一次手势可能触发多帧 transition。
     */
    /**
     * ⭐⭐ **最后一条继续下翻**（组件本地劫持手势后只报这一件事）：
     *    每次都弹「没有更多了」；**不触发任何 load / 状态切换**（那些根本不会发生）。
     */
    if (kind === 'end') {
      host.toast('没有更多了')
      return
    }
    if (kind === 'retry') {
      const stage = String(detail.stage || '')
      if (stage === 'audio') void retryAudio(String(detail.articleId || ''))
      /** ⭐ 句子数据加载失败的重试：重新 `feed()` 同一句（重新进 loading，锁滑屏） */
      if (stage === 'sentence' && failedAt >= 0) void runFeed(() => feed(failedAt, { autoplay: true }))
      return
    }
    if (kind === 'error') {
      const stage = String(detail.stage || '')
      if (stage === 'audio') {
        /**
         * ⚠️ **原声失败不弹 toast**（用户 2026-12-07）。
         *    换源瞬间的引擎 `onError` 本来就会被音频层自动重试（见 lib/audio/play），
         *    偶发一次就弹一个"原声加载失败"会吓到用户，而浏览与重试入口都在。
         *    ⇒ 失败只体现在句子面板里的「原声加载失败 · 重试」那一行（组件自己画）。
         */
      } else if (stage === 'record') {
        host.toast(String(detail.message || '') || '录音失败，请重试')
        /** ⚠️ 麦克风失败 ⇒ 必须回到浏览态（否则会永远停在"录音中"且没有录音面板） */
        setState('browsing')
      }
      return
    }
    if (kind === 'recordCancel') {
      void cancelRecording(String(detail.articleId || ''))
      return
    }
    if (kind === 'pending') {
      void openPending(String(detail.articleId || ''))
      return
    }
    if (kind === 'category') {
      setCategory(String(detail.tag || ''))
      return
    }
    if (kind === 'board') {
      const articleId = String(detail.articleId || '')
      if (!articleId) return
      host.player()?.pause?.()
      void go(ROUTES.leaderboard.url + '?articleId=' + encodeURIComponent(articleId))
      return
    }
    /**
     * ⭐⭐ 浏览态动作排「查看句子详情」：组件已经先停了声音，这里只做一件事 ——
     *    把「要看哪一句」转交给页面（跳哪个路由、怎么跳都归页面 / `lib/route`）。
     */
    if (kind === 'detail') {
      const articleId = String(detail.articleId || '')
      if (!articleId) return
      host.openSentenceDetail?.(articleId)
      return
    }
  }

  // ── 录音：录完先落进端侧缓存（提交是后面的事） ───────────────
  function onRecorded(detail: Record<string, unknown>): void {
    const payload = (detail.payload || {}) as { tempFilePath?: string; durationMs?: number }
    const articleId = String(detail.articleId || '') || current?.articleId || ''
    if (!articleId || !payload.tempFilePath) {
      setState('recorded')
      return
    }
    /** ⚠️ 幂等键在**这一刻**诞生，之后重试一直复用（换了 key 就等于"又提交了一次"） */
    const cache: ParticipateCache = {
      audioPath: payload.tempFilePath,
      durationMs: Number(payload.durationMs) || 0,
      attemptId: newAttemptId(),
      submissionId: '',
      confirmed: false,
    }
    saveParticipate(articleId, cache)
    setState('recorded')
  }

  /** 丢掉这一段没提交的录音（× 按钮 / 面板取消） */
  async function cancelRecording(articleId: string): Promise<void> {
    stopPoll()
    if (articleId) clearParticipate(articleId)
    pbView = null
    setState('browsing')
  }

  // ── 提交检测（原来是 participate-flow 的编排） ───────────────
  /**
   * ⭐ 点 ✓ **只报意图**（本机路径 + 质量）；门禁 / 粗筛 / 能量 / 上传 / 轮询都在这里。
   * ⚠️ 唯一拦截点是**提交**（录音是免费的本地动作，不该拦）。
   */
  async function onSubmitIntent(detail: { payload?: CheckingPayload }): Promise<void> {
    /** ⚠️ 防重入：门禁 / 能量 / 上传都是异步的，连点 ✓ 不能发两份 */
    if (submitting) return
    submitting = true
    try {
      await onSubmitIntentInner(detail)
    } finally {
      submitting = false
    }
  }

  async function onSubmitIntentInner(detail: { payload?: CheckingPayload }): Promise<void> {
    const info = current
    if (!info || !info.articleId) return
    const articleId = info.articleId
    const payload = detail?.payload || {}
    const tempFilePath = String(payload.tempFilePath || '')
    const durationMs = Number(payload.durationMs) || 0
    if (!tempFilePath) {
      setState('recorded')
      return
    }
    /** 缓存里可能已经有这一把（recorded 事件写过）；没有就补一份 */
    const cache: ParticipateCache = loadParticipate(articleId) ?? {
      audioPath: tempFilePath,
      durationMs,
      attemptId: newAttemptId(),
      submissionId: '',
      confirmed: false,
    }
    if (cache.invalidCode) {
      promptInvalid(cache.invalidMessage || '这条录音没通过检测')
      setState('recorded')
      return
    }
    /** ① 本地粗筛（省能量 / 省一次注定的失败） */
    if (!precheck(durationMs, Number(payload.voicedMs) || 0, Number(payload.peakRms) || 0, info.audio?.durationMs ?? 0)) {
      setState('recorded')
      return
    }
    /** ② 门禁：未加入 ⇒ 送去加入页，什么都不发 */
    const auth = await ensureAuthed()
    if (auth !== 'joined') {
      if (auth === 'unknown') host.toast(AUTH_RETRY_HINT)
      setState('recorded')
      return
    }
    /** ③ 能量预检（用最新余额；无限能量期不看余额） */
    try {
      await refreshMe()
    } catch {
      /* 问不到就沿用 store 里的值 */
    }
    const user = me.getState().userInfo
    if (
      !isEnergyPassActive(user?.energyInfiniteUntil) &&
      typeof user?.energy === 'number' &&
      user.energy < ENERGY_PER_CHALLENGE
    ) {
      promptEnergy()
      setState('recorded')
      return
    }
    /** ④ 通过 ⇒ 进 checking 并提交 */
    setState('checking')
    await submit(articleId, cache)
  }

  function precheck(recordedMs: number, voicedMs: number, peakRms: number, stdMs: number): boolean {
    const fail = (reason: string): false => {
      promptInvalid(reason)
      return false
    }
    if (recordedMs < MIN_RECORD_MS) {
      return fail('这次只录到 ' + Math.round(recordedMs / 1000) + ' 秒，太短了 —— 请完整读一遍')
    }
    if (stdMs > 2000 && recordedMs < stdMs * 0.6) {
      return fail('好像没读完，建议重新读一遍')
    }
    if (voicedMs > 0 && recordedMs > 2000 && voicedMs < recordedMs * 0.25) {
      return fail('这段录音大部分是静音 —— 请靠近麦克风，完整读一遍')
    }
    if (peakRms > 0 && peakRms < 0.005) {
      return fail('几乎没有收到声音 —— 检查麦克风后重新读一遍')
    }
    return true
  }

  /** 录音不合法 ⇒ 系统弹窗（取消 = 留着录音 / 抹除 = 清掉回浏览态） */
  function promptInvalid(reason: string): void {
    wx.showModal({
      title: '录音不合法，无法检测',
      content: reason,
      cancelText: '取消',
      confirmText: '抹除录音',
      success: (r) => {
        if (r.confirm) {
          const info = current
          host.player()?.pause?.()
          if (info) void cancelRecording(info.articleId)
        }
      },
    })
  }

  /** 能量不足 ⇒ 弹窗「取消 | 补充能量」 */
  function promptEnergy(): void {
    host.player()?.pause?.()
    wx.showModal({
      title: '能量不足',
      content: '每次检测需要 20% 能量。去补充能量后再提交。',
      confirmText: '补充能量',
      cancelText: '取消',
      success: (r) => {
        if (r.confirm) openEnergyPage()
      },
    })
  }

  /** 上传 + 提交（本地粗筛通过之后） */
  async function submit(articleId: string, cache: ParticipateCache): Promise<void> {
    try {
      const up = await uploadAudio(cache.audioPath, { articleId, attemptId: cache.attemptId })
      const res = await submitReading(articleId, up.audioKey, up.audioUrl, cache.attemptId)
      /**
       * ⭐ 参与状态跟着写入失效：提交之后这一句就变成「待确认测评」了，
       *    任何缓存里的旧结论都作废。
       */
      invalidateParticipation(articleId)
      const next: ParticipateCache = { ...cache, submissionId: res.submissionId, confirmed: res.confirmed }
      saveParticipate(articleId, next)
      pendingSubmissionId = res.submissionId
      if (res.result) applyResult(res.result, res.submissionId, true)
      if (res.status !== 'scored') startPoll(articleId, res.submissionId)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ENERGY_EXHAUSTED') {
        setState('recorded')
        promptEnergy()
        return
      }
      if (err instanceof ApiError && INVALID_CODES.includes(err.code ?? '')) {
        /**
         * ⭐ 服务端判"这次不算朗读"：保留录音、打上"判非法"标记、回已录态 ——
         *    同一条不许再提交（不再烧一次引擎的钱），但用户还能听 / 重录。
         */
        const next: ParticipateCache = {
          ...cache,
          submissionId: '',
          invalidCode: err.code,
          invalidMessage: err.message,
        }
        saveParticipate(articleId, next)
        setState('recorded')
        host.toast(err.message || '这条录音没通过检测')
        return
      }
      setState('recorded')
      host.toast('提交失败，请重试')
    }
  }

  function startPoll(articleId: string, submissionId: string): void {
    stopPoll()
    pollCount = 0
    pollTimer = setInterval(() => {
      void pollOnce(articleId, submissionId)
    }, POLL_MS)
  }

  function stopPoll(): void {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  async function pollOnce(articleId: string, submissionId: string): Promise<void> {
    pollCount += 1
    if (pollCount > POLL_MAX) {
      stopPoll()
      return
    }
    try {
      const r = await fetchSubmissionStatus(submissionId)
      if (r.status === 'scoring') return
      if (current?.articleId && articleId !== current.articleId) {
        stopPoll()
        return
      }
      if (r.status === 'failed') {
        stopPoll()
        if (r.failKind === 'invalid') {
          await cancelRecording(articleId)
          host.toast(r.error || '句子检测不合法')
          return
        }
        /** infra（我们这边的问题）⇒ 退回已录，让用户重试一次 */
        const cache = loadParticipate(articleId)
        if (cache) saveParticipate(articleId, { ...cache, submissionId: '' })
        pendingSubmissionId = ''
        setState('recorded')
        host.toast('检测失败，重试一次')
        return
      }
      if (r.result) {
        applyResult(r.result, r.submissionId, true)
        stopPoll()
      }
    } catch {
      /* 一次问不到不算失败：下一次接着问 */
    }
  }

  // ── 出分 / 待确认 / 确认 ───────────────────────────────────
  /** 服务端出分（本会话刚提交的、或补问到的） ⇒ 打开「口语测评结果页」 */
  function applyResult(r: SubmitResponse, submissionId: string, fresh: boolean): void {
    const resultArticle = String(r.articleId || current?.articleId || '')
    /**
     * ⚠️ 轮询回来时用户可能已经滑到别的句子：**绝不**在新句子上弹旧成绩面板 /
     *    把新句子切进 checking。那一把仍在服务端待确认，用户滑回来时底部会有
     *    「待确认测评」胶囊（参与记录里带着它）。
     */
    if (resultArticle && current?.articleId && resultArticle !== current.articleId) {
      stopPoll()
      pendingSubmissionId = submissionId
      pendingResult = r
      return
    }
    pendingResult = r
    pendingSubmissionId = submissionId
    lastGapToPrev = Number(r.gapToPrev ?? 0) || 0
    const text = String(r.text || '') || current?.text || ''
    checkSheet = buildCheckSheet(r, submissionId)
    host.showCheckSheet(checkSheet)
    /** 结果页开着时**留在 checking**（确认后才切 pb，用户 2026-12-03 定） */
    if (fresh && playerState !== 'checking') setState('checking')
  }

  function buildCheckSheet(r: SubmitResponse, submissionId: string): CheckSheetData {
    const text = String(r.text || '') || current?.text || ''
    const dims = renderParts(r.parts as ScoreParts | undefined).map((d) => ({
      key: d.key,
      label: d.label,
      value: d.value,
      precise: d.precise,
      pct: Math.round(d.pct),
    }))
    const wordViews = renderWordColors(text, (r.words ?? []) as never).map((w) => ({ i: w.i, text: w.text, cls: w.cls }))
    const prevRaw = r.previousBest
    const hasPrev = typeof prevRaw === 'number' && prevRaw >= 0
    const prev = hasPrev ? (prevRaw as number) : -1
    const willUpdate = !hasPrev || r.score > prev
    const btnText = willUpdate
      ? '更新战绩：' + (hasPrev ? formatScore(prev) + ' → ' : '') + formatScore(r.score)
      : '保留战绩：' + formatScore(hasPrev ? prev : r.score)
    const hint = willUpdate ? '' : '本次朗读未突破前高' + formatScore(prev)
    return {
      visible: true,
      scoreText: formatScore(r.score),
      scorePrecise: formatScore5(r.score),
      prevText: hasPrev ? formatScore(prev) : '',
      durText: mmss(Number(r.durationMs ?? 0)),
      dims,
      wordViews,
      /**
       * ⭐ 逐词明细 + 引擎原始返回：结果页的「点词看反馈」「尾部全量反馈」都靠这两份。
       * ⚠️ 一律给空数组 / 空串，不留 undefined —— 结果页的 data 是整份 setData 的，
       *    undefined 会让 wx:for 直接报错，而不是"优雅地什么都不显示"。
       */
      words: (r.words ?? []).map((w) => ({
        text: String(w.word ?? ''),
        score: Number(w.score ?? 0),
        ipa: String(w.ipa ?? ''),
        dp: String(w.dp ?? ''),
        startMs: Number(w.startMs ?? 0),
        endMs: Number(w.endMs ?? 0),
        badPhones: Array.isArray(w.badPhones) ? w.badPhones : [],
        sylls: Array.isArray(w.sylls) ? w.sylls : [],
        phones: Array.isArray(w.phones) ? w.phones : [],
      })),
      engineRaw: String(r.engineRaw ?? ''),
      engine: (r.engine as CheckSheetData['engine']) ?? null,
      btnText,
      hint,
      busy: false,
      submissionId,
      articleId: String(r.articleId || current?.articleId || ''),
    }
  }

  /** pb 态的数据：参与记录是唯一数据源 */
  function pbOf(articleId: string, rec: ParticipationRecord | null): PlayItemInfo['pb'] {
    if (!rec) return null
    const text = current?.text ?? ''
    const dims = renderParts(rec.scoreParts).map((d) => ({
      key: d.key,
      label: d.label,
      value: d.value,
      precise: d.precise,
      pct: Math.round(d.pct),
    }))
    const classes = renderWordColors(text, (rec.wordScores ?? []) as never).map((w) => w.cls)
    const rank = rec.participantCount > 0 ? '位列第 ' + rec.rank + '/' + rec.participantCount : ''
    return {
      bestScore: Number(rec.bestScore),
      scoreText: formatScore(Number(rec.bestScore)),
      dims,
      wordClasses: classes,
      durationMs: Number(rec.bestDurationMs) || 0,
      audioSrc: rec.audio?.url ?? '',
      /** ⭐ 带上 submission id：组件播放时用它向服务端要"当前可播地址"（落库地址可能过期） */
      submissionId: rec.bestSubmissionId ?? '',
      rankText: rank,
      gapToPrev: lastGapToPrev,
    }
  }

  /** 拼 pb 词抽屉的数据（逐词对齐 + 词表音标 / 重音） */
  function buildPbView(articleId: string, rec: ParticipationRecord | null, text: string): PlayerPbView | null {
    if (!rec) return null
    const plain = plainWordsOf(text)
    const scored = (rec.wordScores ?? []) as { word?: string; score: number; dp?: string; startMs?: number; endMs?: number; badPhones?: string[] }[]
    const align = alignWordScores(text, scored.map((w) => w.word ?? ''))
    const words: PlayerPbWord[] = plain.map((w, i) => {
      const at = align[i]
      const hit = at === null || at === undefined ? null : scored[at]
      const dw = currentDetail?.words?.[i]
      return {
        word: w,
        ipa: String(dw?.ipa ?? ''),
        stress: dw?.stress === 1 ? '重读' : dw?.stress === -1 ? '弱读' : dw ? '普通' : '',
        score: hit ? Math.round(hit.score) : -1,
        dp: hit?.dp ?? '',
        startMs: Number(hit?.startMs ?? 0),
        endMs: Number(hit?.endMs ?? 0),
        badPhones: Array.isArray(hit?.badPhones) ? hit!.badPhones! : [],
      }
    })
    return { articleId, text, submissionId: rec.bestSubmissionId ?? '', words }
  }

  /** 点「最佳战绩」胶囊 ⇒ 拉参与记录、拼 pb、让组件切 personalBest */
  async function openPb(): Promise<void> {
    const info = current
    if (!info || !info.articleId) return
    const articleId = info.articleId
    host.player()?.pause?.()
    let rec = me.participationOf(articleId).record
    if (!rec) {
      try {
        await refreshParticipation(articleId)
        rec = me.participationOf(articleId).record
      } catch {
        /* 下面统一提示 */
      }
    }
    if (!rec) {
      host.toast('这一句还没有战绩')
      return
    }
    const next = withLiveData(info)
    next.pb = pbOf(articleId, rec)
    pbView = buildPbView(articleId, rec, next.text)
    current = next
    setProps({ playItemInfo: next, playerState: 'personalBest', playerPb: pbView })
    playerState = 'personalBest'
  }

  /** pb 态「返回」⇒ 回浏览态（并刷新参与，连胜可能刚变） */
  async function backToBrowsing(): Promise<void> {
    const info = current
    if (!info) return
    const next = { ...info, pb: null }
    current = next
    pbView = null
    /**
     * ⚠️⚠️ **离开 pb 态前先停掉"用户自己的声音"**（用户 2026-12-07：pb → browsing 时
     *    用户录音与句子原声**同时播放**）。
     *    用户录音 / 词典发音走的是另一条播放通道（InnerAudioContext），
     *    它不归标准音播放器管 —— 只 `stopPlayer()` 停不掉它。
     * ⇒ 先 `stopAudio()`（旁路通道）+ `stopPlayer()`（标准音），再重新起播这一句。
     */
    host.player()?.stop?.()
    stopAudio()
    setProps({ playItemInfo: next, playerState: 'browsing', playerPb: null })
    playerState = 'browsing'
    try {
      await refreshParticipation(info.articleId)
    } catch {
      /* 拿不到就保持旧值 */
    }
    patchCurrent(info.articleId)
    host.checked(info.articleId)
  }

  /**
   * 点「待确认测评」胶囊 ⇒ 主动拉那一次的状态并**再打开结果页**。
   * ⚠️ 数据来源不变：这一把的结果仍从 `fetchSubmissionStatus`（= 服务端那一次提交）来，
   *    不新增任何端侧缓存层。
   */
  async function openPending(articleId: string): Promise<void> {
    const rec = me.participationOf(articleId).record
    const sid = rec?.pendingSubmissionId ?? ''
    if (!sid) {
      host.toast('没有待确认的成绩')
      return
    }
    wx.showLoading({ title: '加载中', mask: true })
    try {
      const st: SubmissionStatusResponse = await fetchSubmissionStatus(sid)
      const r = st.result
      if (!r) {
        host.toast('还在检测中，请稍候')
        return
      }
      pendingResult = r
      pendingSubmissionId = sid
      lastGapToPrev = Number(r.gapToPrev ?? 0) || 0
      checkSheet = buildCheckSheet(r, sid)
      host.showCheckSheet(checkSheet)
    } catch (err) {
      host.toast((err as Error).message || '加载失败')
    } finally {
      wx.hideLoading()
    }
  }

  /**
   * 待确认结果页：确认（唯一真正的结算）。
   * ⚠️ 成功 / 失败都通过 `host.checkDone` 答复结果页 —— 那是它解除 loading 的唯一信号。
   */
  async function confirmCheck(): Promise<void> {
    if (checkBusy) return
    const sid = checkSheet?.submissionId || pendingSubmissionId
    const articleId = checkSheet?.articleId || current?.articleId || ''
    if (!sid) {
      host.toast('没有可确认的成绩')
      host.checkDone(false)
      return
    }
    checkBusy = true
    host.updateCheckSheet({ busy: true })
    let res: ClaimCookiesResponse
    try {
      res = await confirmSubmission(sid)
    } catch {
      checkBusy = false
      host.updateCheckSheet({ busy: false })
      host.toast('更新战绩失败')
      host.checkDone(false)
      return
    }
    checkBusy = false
    /** ⚠️ 顺序：先确认、再清本地缓存（反过来万一确认失败，那一把就从端侧消失了） */
    clearParticipate(articleId)
    invalidateParticipation(articleId)
    pendingSubmissionId = ''
    host.hideCheckSheet()
    checkSheet = null
    /** 重拉参与 ⇒ 拼 pb ⇒ 切 personalBest（留在最佳战绩页） */
    try {
      await refreshParticipation(articleId)
    } catch {
      /* 拿不到就沿用旧的 */
    }
    const rec = me.participationOf(articleId).record
    const info = current
    if (info && info.articleId === articleId) {
      const next = withLiveData(info)
      next.pb = pbOf(articleId, rec)
      next.mine.pending = null
      pbView = buildPbView(articleId, rec, next.text)
      current = next
      setProps({ playItemInfo: next, playerState: 'personalBest', playerPb: pbView })
      playerState = 'personalBest'
    }
    lastGapToPrev = 0
    /**
     * ⭐ **饼干提示交给结果页**：它在 `wx.navigateBack` 的 complete 回调里弹 ——
     *    那一刻首页已经回到前台，toast 不会被页面切换吞掉（用户 2026-12-07 的口径）。
     */
    const cookieToast = Number(res.claimed) > 0 ? '+' + res.claimed + '🍪' : ''
    host.checked(articleId)
    /**
     * ⭐ 结算完成 ⇒ 切进 `personalBest` **并停在这里**（不自动回 browsing）。
     *    结果页收到 `ok:true` 才 navigateBack；它比这里晚一帧，所以一定能看到 pb 态。
     */
    host.checkDone(true, cookieToast)
  }

  /** 关掉结果页（忽略 / 直接返回）⇒ 回浏览态，底部留「待确认测评」胶囊 —— 不提交任何东西 */
  async function closeCheck(): Promise<void> {
    if (checkBusy) return
    host.hideCheckSheet()
    checkSheet = null
    const articleId = current?.articleId ?? ''
    if (playerState === 'checking') setState('browsing')
    if (!articleId) return
    try {
      await refreshParticipation(articleId)
    } catch {
      /* 拿不到就保持旧值 */
    }
    patchCurrent(articleId)
  }

  // ── 收藏 / 原声重试 ─────────────────────────────────────────
  async function toggleFav(articleId: string, want: boolean): Promise<void> {
    if (!articleId) return
    const prev = favCache[articleId] === true
    favCache[articleId] = want
    if (current && current.articleId === articleId) patchCurrent(articleId)
    try {
      await setFavorite(articleId, want)
      /** ⭐ 收藏 / 取消收藏成功都给一句反馈（用户 2026-12-08：双击或点按钮都要 toast） */
      host.toast(want ? '已收藏' : '已取消收藏')
      /** 收藏人数会变：让统计重新拉一次（晚到就晚到，不阻塞） */
      void ensureStats([articleId]).then(() => patchCurrent(articleId))
    } catch (err) {
      favCache[articleId] = prev
      if (current && current.articleId === articleId) patchCurrent(articleId)
      host.toast((err as Error).message || '收藏没成功')
    }
  }

  /** 原声加载失败 ⇒ 重新下载这一句的音频，再让组件播 */
  async function retryAudio(articleId: string): Promise<void> {
    if (!articleId) return
    try {
      const full = currentDetail?.audio?.full
      if (!full) {
        host.toast('这一句没有标准音')
        return
      }
      const src = await ensureLocalAudio(full, currentDetail!.audio!.kind)
      if (!src) throw new Error('标准音取不到')
      if (current && current.articleId === articleId) {
        const next = { ...current, audio: { src, durationMs: Number(currentDetail?.audio?.durationMs) || 0, kind: 'us' as const } }
        current = next
        setProps({ playItemInfo: next })
        if (playerState === 'browsing') {
          setTimeout(() => host.player()?.play?.(0), 30)
        }
      }
    } catch (err) {
      host.toast((err as Error).message || '原声还是取不到')
    }
  }

  // ── 分类 / 锁定 / 回最新 / 分享 ────────────────────────────
  function setCategory(nextTag: string): void {
    const next = String(nextTag || '')
    if (next === tag && !lockedId) return
    tag = next
    lockedId = ''
    seed = newSeed()
    resetFeed()
    setProps({ feedError: '', feedDetail: '', playerPb: null })
    setState('loading')
    void fetchFirstPage()
  }

  async function loadLocked(id: string): Promise<void> {
    lockedId = id
    seed = newSeed()
    resetFeed()
    /**
     * ⚠️⚠️ **先把播放器与句子容器彻底重开**（用户 2026-12-08：分享自己那张卡再进来，下刷不动）。
     *
     * 冲突场景：上一次就停在句子 A（播放器里 `articleId === A`），这次又从分享卡片打开 A
     * ⇒ 组件 `applyBrowsing()` 把新数据当成"**同一句的就地刷新**"（reveal=false），
     *    于是**不补新的占位屏** ⇒ 组件里只剩一屏 ⇒ 滑不动。
     * ⇒ 这里先 `resetFeed()`（句子容器清回单屏占位）+ `stop()`（播放器曲目清零，
     *    让它不再"已经在播 A"），后面再喂 A 时就是**全新的一屏**，会正常补占位屏。
     */
    host.player()?.resetFeed?.()
    stopStandardAudio()
    /** ⚠️ 用户自己的录音 / 试听走另一条通道，`stop()` 停不掉它 */
    stopAudio()
    setState('loading')
    /**
     * 占位主题（用户 2026-12-07）：
     *   · 首页已有上一句（从二级页选句回来 / 站内跳转）⇒ **沿用它的主题**；
     *   · 冷启动（外部链接直接打开，没有任何主题残留）⇒ 用**统一默认主题**。
     * ⚠️ 不要用"这句 id 算出来的主题"：B 的信息还没加载，凭什么先换主题。
     */
    const prevTheme = current?.theme
    const theme = prevTheme
      ? { background: prevTheme.bg, foreground: prevTheme.fg }
      : { background: 'var(--tk-page)', foreground: 'var(--tk-page-on, #131311)' }
    const placeholder = buildPlayItemInfo({
      articleId: id,
      text: '',
      words: [],
      theme: { bg: theme.background, fg: theme.foreground },
      title: titleOf(),
    })
    current = placeholder
    setProps({ playItemInfo: placeholder, playerState: 'loading' })
    let detail: ArticleDetail | null = null
    let audioSrc: string | null = null
    let coverSrc = ''
    try {
      const loaded = await withLoadTimeout(loadPlayItemInfo(id))
      detail = loaded.detail
      audioSrc = loaded.audioSrc
      coverSrc = loaded.coverSrc
    } catch (err) {
      setProps({
        feedError: '这一句打不开',
        feedDetail: (err as Error).message || '没连上服务器',
              })
      return
    }
    if (destroyed) return
    rememberDetail(detail)
    /**
     * ⭐⭐ **外部链接进来 = 抖音式体验**（用户 2026-12-07）：
     *    第一屏停在这一句，但它后面接的是**重新生成的普通播放列表**（不是"锁死在这一句"）。
     *
     * ⚠️ 之前这里用 `lockId` 去拉列表，`lockedId` 又一直不清 ——
     *    于是后续翻页也带着 lock 语义，列表就"滑不动"。
     * ⇒ 现在：先用这句的详情铺第一屏，然后**清掉锁标记**、按普通 feed 拉第一页接在后面。
     */
    lockedId = ''
    let page: Awaited<ReturnType<typeof fetchPlaylist>> | null = null
    try {
      page = await fetchPlaylist({
        seed,
        limit: PAGE_SIZE,
        ...(tag ? { tag } : {}),
      })
    } catch (err) {
      /**
       * ⚠️ **偶发失败要自己重试一次再放弃**（用户 2026-12-07：带 ID 进来偶发不能下刷）。
       *    冷启动时云通道可能还没就绪 / 网络刚恢复，单次失败是常见的。
       */
      console.info('[diag] playlist-fail ' + String((err as Error)?.message || err))
      try {
        await new Promise<void>((r) => setTimeout(r, 400))
        page = await fetchPlaylist({
          seed,
          limit: PAGE_SIZE,
          ...(tag ? { tag } : {}),
        })
      } catch (err2) {
        console.info('[diag] playlist-fail2 ' + String((err2 as Error)?.message || err2))
        page = null
      }
    }
    if (destroyed) return
    if (page) console.info('[diag] playlist-ok items=' + page.items.length + ' next=' + String(page.nextCursor))
    const lockedCard: ArticleCard = {
      articleId: id,
      text: detail.text,
      translation: detail.translation,
      lang: detail.lang ?? 'en',
      difficulty: detail.difficulty,
      tags: knownTagsOf(detail.tags),
      audio: detail.audio ? { full: detail.audio.full, kind: detail.audio.kind, durationMs: detail.audio.durationMs } : null,
      theme: detail.theme,
    }
    cards = [lockedCard]
    if (page) {
      for (const c of page.items) if (c.articleId !== id) cards.push(c)
      cursor = page.cursor
      nextCursor = page.nextCursor
      poolTotal = page.total
      cardsLoaded = true
    } else {
      /**
       * ⚠️⚠️ **拉列表失败 ≠ 已到底**（用户 2026-12-07：外部链接进来偶发"下刷不动"）。
       *    原来这里把 `nextCursor` 设成 `null`（"没有下一页了"）⇒ 后续滑屏走 `bounceEnd()`
       *    直接弹回，用户就永远刷不出去。
       * ⇒ 失败时保持"还有下一页"（`nextCursor = ''`），让下一次滑屏去 `loadMore()` 重试；
       *    只有服务端真的说 `null` 才当到底。
       */
      nextCursor = ''
      if (!poolTotal) poolTotal = cards.length
      /**
       * ⭐ **后台再补一次货**：这次失败不该让用户"永远只有一句"。
       *    800ms 后若仍然只有锁定那一句，就主动 `loadMore()`（它内部还有重试）。
       */
      setTimeout(() => {
        if (destroyed || cards.length > 1) return
        void loadMore().catch(() => {})
      }, 800)
    }
    latestId = id
    feedFirstId = id
    /** [diag] 临时：外部链接进来后，列表到底有几条、还能不能翻页（定位完删） */
    console.info('[diag] locked cards=' + cards.length + ' nextCursor=' + String(nextCursor) + ' page=' + (page ? 'ok' : 'null'))
    const info = buildInfo(lockedCard, detail, audioSrc, coverSrc)
    current = info
    index = 0
    loading = false
    setProps({ playItemInfo: info, playerState: 'browsing', feedError: '', feedDetail: '' })
    playerState = 'browsing'
    slideAt = Date.now()
    slideAtId = id
    trackSeen(id)
    void refreshSecondary(id)
    prefetchNeighbors()
    /** ⭐ 从「读过的 / 收藏的」点进来 ⇒ 自动播这一句的原声 */
    setTimeout(() => {
      if (!destroyed) host.player()?.play?.(0)
    }, 40)
  }

  /**
   * ⭐ 定位到某一句的**对外入口**（页面的分类选择回调调它）。
   * ⚠️ 真正的加载仍只有 `loadLocked` 一条路 —— 别在这里再补一套。
   */
  /**
   * ⭐ **定位到某一句**（外部链接 / 从任何列表点进来）—— 用户 2026-12-07 定的口径：
   *    首页的播放列表**永远是通用的动态 playlist**，这里只负责"首屏停在这一句"，
   *    之后往下滑就是正常生成的列表，**不锁定任何分类**。
   */
  function locate(articleId: string): void {
    if (!articleId) return
    /**
     * ⭐⭐ **等价于"打开一个带 ID 的句子链接"**（用户 2026-12-07）：
     *    重跑列表初始化（新 seed + 清空队列）+ 加载第一条。
     * ⚠️ 必须**先把句子容器清回单屏占位**：否则组件里还挂着上一批旧屏，
     *    返回首页看到的是旧句子（而不是新句子的 loading）。
     */
    /** ⚠️ 不传主题：loading 期保留"上一句"的主题（与刷屏 1→2 同一条规则） */
    host.player()?.resetFeed?.()
    void loadLocked(articleId)
  }

  function goRecommended(): void {
    lockedId = ''
    seed = newSeed()
    resetFeed()
    setState('loading')
    setProps({ feedError: '', feedDetail: '' })
    void fetchFirstPage()
  }

  /**
   * ⭐⭐ **双击顶栏 = 回到"本次刷屏的第 1 条"**（用户 2026-12-08）。
   *
   * ⚠️⚠️ 只喂 `feed(at)` 是不够的：组件里 current 仍停在第 N 屏，
   *    `applyInfoToCurrent` 会把第 1 条的内容写进**第 N 屏** ——
   *    看起来就是"第 1 条被复制到了后面"，而不是回到开头。
   * ⇒ 必须先把句子容器**回卷**（`resetFeed()`：清成单屏占位、cur 归零），
   *    再走正常的 loading → browsing 去显示第 1 条；之后往下滑就是同一条列表的第 2、3…条。
   */
  function backToLatest(): void {
    const target = feedFirstId || latestId || cards[0]?.articleId || ''
    if (!target) return
    const at = cards.findIndex((c) => c.articleId === target)
    if (at < 0) return
    /** 先停声，再把容器回卷到单屏（保留当前主题做 loading 底色） */
    host.player()?.resetFeed?.()
    stopStandardAudio()
    stopAudio()
    void runFeed(() => feed(at, { autoplay: true }))
  }

  function shareInfo(): { title: string; path: string } {
    const info = current
    if (info?.articleId) {
      /**
       * ⭐ **分享卡标题 = 句库里的"挑战宣言"**（用户 2026-12-07）。
       *    设计口径（见 `ArticleDetail.challenge` 的注释）：客户端拼成「朗读挑战：」+ challenge；
       *    老句子没有 challenge ⇒ 退回正文，不能分享出空标题。
       */
      /**
       * ⚠️ 两道来源：优先用喂给组件的合同对象；它万一没有（老的调用路径），
       *    退回控制器自己留的那份详情（`currentDetail`）。
       */
      const challenge = String(info.challenge || currentDetail?.challenge || '').trim()
      return {
        title: challenge ? '朗读挑战：' + challenge : info.text,
        path: '/pages/index/index?articleId=' + info.articleId,
      }
    }
    return { title: BRAND.name + ' · 每天读一句，AI 给你打分', path: '/pages/index/index' }
  }

  // ── 页面生命周期 ────────────────────────────────────────────
  function onLoad(options?: Record<string, string | undefined>): void {
    destroyed = false
    /** ⭐ 分享链接的“首屏不自动播”：页面在带 participation 时传 autoplay=false */
    firstAutoplay = String(options?.autoplay ?? '') !== 'false'
    const id = typeof options?.articleId === 'string' ? options.articleId : ''
    setState('loading')
    if (id) {
      void loadLocked(id)
      return
    }
    void loadFirst()
  }

  function onShow(): void {
    if (destroyed) return
    /** 回到本页：只恢复界面数据（不自动续播 —— 恢复只能点句子空白处） */
    if (current?.articleId) {
      void refreshParticipation(current.articleId)
        .then(() => patchCurrent(current!.articleId))
        .catch(() => {})
    }
  }

  function onHide(): void {
    flushSeen()
    void flushViews()
    void flushBehaviors()
    void prefetchNextBatch()
    host.player()?.pause?.()
  }

  function onUnload(): void {
    destroyed = true
    stopPoll()
    if (viewTimer !== null) clearTimeout(viewTimer)
    viewTimer = null
    flushSeen()
    void flushViews()
    void flushBehaviors()
    /** 页面卸载：丢掉没提交的录音（缓存里没有 submissionId 的那一份） */
    if (playerState === 'recording' || playerState === 'recorded') {
      const id = current?.articleId ?? ''
      if (id) clearParticipate(id)
    }
  }

  function onAudioPause(detail: { articleId?: string; positionMs?: number }): void {
    const articleId = String(detail?.articleId || '')
    const positionMs = Number(detail?.positionMs) || 0
    if (articleId && positionMs > 0) trackPause(articleId, positionMs)
  }

  // ── 对外接口 ────────────────────────────────────────────────
  return {
    onLoad,
    onShow,
    onHide,
    onUnload,
    onSweeped,
    onTouchMove,
    onStateChange,
    onAudioPause,
    retryFeed(): void {
      setState('loading')
      setProps({ feedError: '', feedDetail: '' })
      if (lockedId) void loadLocked(lockedId)
      else void loadFirst()
    },
    goRecommended,
    setCategory,
    locate,
    backToLatest,
    shareInfo,
    confirmCheck: () => void confirmCheck(),
    closeCheck: () => void closeCheck(),
    wordAt(i: number): PlayerPbWord | null {
      return pbView?.words[i] ?? null
    },
    pbView(): PlayerPbView | null {
      return pbView
    },
    currentState(): PlayerState {
      return playerState
    },
    currentArticleId(): string {
      return current?.articleId ?? ''
    },
    isLocked(): boolean {
      return !!lockedId
    },
  }
}
