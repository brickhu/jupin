/**
 * ⭐⭐ **首页的播放控制器** —— `<player>` v2 的"数据加载"那一半（B126，用户 2026-12-06 定）。
 *
 * ## 它为什么存在
 *
 * v1 的 `<player>` 一边渲染一边自己拉数据（播放列表 / 单句五份 / 音频 / 参与 / 统计 /
 * 收藏 / 提交检测）。v2 把组件变成**受控功能件**：组件只有三个属性
 * （`playItemInfo` / `state` / `unreadCount`）与四个方法（`play` / `pause` / `stop` / `setRecord`），
 * 其余一切**数据**都在这里。
 *
 * ## 它负责什么（一行一句，全部是 v1 组件里搬出来的）
 *
 * · **播放列表**：首屏 / 翻页（cursor）/ 锁定某一句 / 分类过滤 / 下一批预取与落盘；
 * · **单句五份数据**：`loadPlayItemInfo`（详情 + 音频下载 + 参与 + 统计 + 时间戳缓存）；
 * · **音频预取**与相邻句预加载；
 * · **参与 / 统计 / 头像 / 收藏写入**（乐观更新 + 失败回滚）；
 * · **提交检测 / 确认战绩 / 能量与连胜刷新**；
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
  endsWithPausePunctuation,
  formatScore,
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
  PlaylistResponse,
  ScoreParts,
  SubmissionStatusResponse,
  SubmitResponse,
} from '@jushuo/shared'

import { BRAND } from '@jushuo/shared'
import { ensureMicPermission, resetMicPermissionCache } from '../../lib/mic'

import {
  ApiError,
  confirmSubmission,
  fetchArticleParticipations,
  fetchFavorited,
  fetchParticipation,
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
import { flushSeen, markArticleSeen, recentSeenArticleIds, seenArticleIds } from '../../lib/feed-seen'
import { invalidateParticipation } from '../../lib/item-cache'
import { saveNextBatch } from '../../lib/next-batch'
import { loadPlayItemInfo } from '../../lib/play-item'
import { newSeed } from '../../lib/playlist-queue'
import {
  ensureParticipation,
  participationReadyOf,
  refreshParticipation,
  refreshParticipationAuthoritative,
} from '../../lib/participation'
import { ROUTES, go } from '../../lib/route'
import { ensureFavoriteCounts, ensureFolloweeNames, ensureStats, statsFreshnessOf } from '../../lib/stats'
import { flushBehaviors, trackPause, trackSkip } from '../../lib/behaviors'
import { AUTH_RETRY_HINT, ensureAuthed, refreshMe } from '../../lib/auth'
import { openEnergyPage } from '../../lib/challenges'
import { clearParticipate, loadParticipate, saveParticipate, type ParticipateCache } from '../../lib/participate-cache'
import { checkInfoRowsOf, compareViewOf } from '../../lib/check-view'
import { checkTipOf } from '../../lib/check-tip'
import { voiceFeedbackOf } from '../../lib/voice-feedback'
import { scoreSoundSrcOf } from '../../lib/score-sound'
import { renderParts } from '../../lib/score-parts'
import { articleFontRpx } from '../../lib/article-font'
import { navPadTop } from '../../lib/nav'
import * as me from '../../lib/store'
import { renderWordColors } from '../../lib/word-colors'
import { wordScoreDetailsOf, type WordScoreDetail } from '../../lib/word-score-detail'
import { knownTagsOf } from '@jushuo/shared'
import { buildPlayItemInfo } from '../../components/player/play-item-info'
import type { PlayItemCheck, PlayItemInfo, PlayerState } from '../../components/player/play-item-info'
import { COPY } from '../../copy/zh-CN'

/** 服务端判「这次不算朗读」的错误码（与 engines/types.ts / checkValidity 对齐） */
const INVALID_CODES = [
  'VOICE_NOT_DETECTED',
  'AUDIO_QUALITY_LOW',
  'CONTENT_MISMATCH',
  'INCOMPLETE_READING',
  'PRONUNCIATION_ERROR',
  'READING_MISMATCH',
]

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
    const timer = setTimeout(() => reject(new Error(COPY.messages.common.loadTimeoutRetry)), ms)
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
 * ⭐⭐ **confirm 态点词抽屉要的数据**（逐词分数 + 词表音标 / 重音 / 音节 / 音素明细）。
 *
 * ⚠️ 来源是**这一把的提交结果**（`SubmitResponse.words`）—— 不是参与记录里的"最好那份"：
 *    confirm 展示的就是这一把，点词也只能看这一把的逐词分。
 * ⚠️ 对齐 / 文案取值 / 分值色统一在 `lib/word-score-detail.ts`（文案表在 `copy/zh-CN.ts`）：确认页与最佳战绩页共用。
 */
export interface PlayerCheckView {
  articleId: string
  text: string
  submissionId: string
  words: WordScoreDetail[]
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
  /**
   * ⭐ **确认请求在飞**（可选能力）：true ⇒ confirm 大按钮转圈 / 连点被忽略。
   *    控制器在 `confirmCheck()` 前后调它。
   */
  setCheckBusy?: (v: boolean) => void
}

/** 控制器对页面的要求（页面实现；控制器不直接碰 WXML） */
export interface PlayerControllerHost {
  /** 喂给页面的 data（`playItemInfo` / `playerState` / 弹窗数据 / 错误态） */
  setData(patch: Record<string, unknown>, done?: () => void): void
  /** 取 `<player>` 实例（只调公开方法） */
  player(): PlayerHandle | null
  /** 一句提示（页面统一弹 toast） */
  toast(text: string): void
  /** 确认流程开始/结束：页面据此抑制 browsing 的自动连战 toast */
  setConfirmFlow?: (v: boolean) => void
  /**
   * ⭐ 展示确认结果（1-N 个全屏步骤）。返回的 Promise 在用户点完最后一步后 resolve；
   *    ⚠️ 控制器不等它 resolve 才切 browsing：先 setData browsing，再启动 flash。
   */
  showConfirmFlow?: (res: ClaimCookiesResponse, articleId: string) => Promise<void>
  /**
   * ⭐ browsing 的 setData 发出后、flash 出现前，把响应里的饼干 / 连战等数据落下去。
   */
  applyConfirmResult?: (res: ClaimCookiesResponse, articleId: string) => void
  /**
   * ⭐ 打开「最佳战绩」二级页（点 browsing 底部的已参与胶囊）。
   * ⚠️ 跳页归页面：控制器只转达「看哪一句」+ 可选的 toast 文案；
   *    toast 必须等页面跳完再弹（否则会被页面切换吞掉）。
   * ⚠️ 可选：不是每个宿主都有这一页。
   */
  openBestPage?: (articleId: string, toast?: string) => void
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
  /** confirm 态：确认战绩（唯一真正的结算） */
  confirmCheck(): void
  /** confirm 态点词：取这一词的逐词结果（没有就返回 null） */
  wordAt(index: number): WordScoreDetail | null
  /**
   * ⭐ confirm 这一把的 submission id（「听我这一遍」按它取录音）。
   * 空串 = 当前不在 confirm 态 / 还没有结果。
   */
  checkSubmissionId(): string
  /** 当前状态（页面判「点词弹哪张卡」等） */
  currentState(): PlayerState
  /** 当前这一句的 id */
  currentArticleId(): string
  /** 当前是否处于"锁定某一句"的 feed */
  isLocked(): boolean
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
  /** 首屏请求序号：切分类 / 重试时，只认最后一次请求的回包 */
  let firstPageSeq = 0
  /** 翻页请求序号：resetFeed 后旧分类的翻页回包一律丢弃 */
  let loadMoreToken = 0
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
   * 只影响**第一屏**：这一屏显示但不出声；用户随后滑动 / 点空白都按显式请求走。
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
  /**
   * 换句进行中又来了手势：**保留完整明细**（尤其 current），
   * 不要只留方向 —— 只留方向会在下一轮按 index ± 1 猜目标，连滑时直接跳错句。
   */
  let pendingSweep: {
    direction?: string
    articleId?: string
    current?: string
    prev?: string | null
    next?: string | null
  } | null = null
  let skipFails = 0
  /** ⭐ 数据加载失败的那一句在 cards 里的下标（-1 = 没有；重试按钮用） */
  let failedAt = -1

  let destroyed = false
  /** ⭐ 全局 store 订阅：只在身份解析结果（session / uid）变化时补算当前句的参与态 */
  let unsubMe: (() => void) | null = null
  let identityKey = ''

  // ── 次要数据的本页缓存（收藏状态 / 头像；参与与统计走全局 store） ──
  const favCache: Record<string, boolean> = {}
  const avatarsCache: Record<string, { at: number; list: string[] }> = {}
  /** 这一句的参与者/统计是否已经在本页刷新过（防止来回刷屏重复请求） */
  const secondaryAt: Record<string, number> = {}

  // ── 提交 / 确认 ─────────────────────────────────────────────
  /** confirm 态点词抽屉的数据（这一把的逐词分 + 词表音标） */
  let checkView: PlayerCheckView | null = null
  let checkBusy = false
  let submitting = false
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let pollCount = 0
  let pendingSubmissionId = ''

  // ── 行为 / 列表预取 ─────────────────────────────────────────
  let slideAt = 0
  let slideAtId = ''
  let seen = seenArticleIds()
  let pendingViews: string[] = []
  let prefetchingNext = false
  let win: WechatMiniprogram.WindowInfo | WechatMiniprogram.SystemInfo | undefined

  // ── 小工具 ──────────────────────────────────────────────────
  function titleOf(): string {
    return tag || BRAND.name
  }

  function identityKeyOf(): string {
    const st = me.getState()
    return st.session + ':' + (st.userInfo?.id ?? 0)
  }

  function setState(next: PlayerState): void {
    playerState = next
    host.setData({ playerState: next })
  }

  function setProps(patch: Record<string, unknown>): void {
    host.setData(patch)
  }

  /**
   * 句子屏字号（rpx）—— 按正文长度分档，并把译文（含署名）与底部动作行的高度先扣掉，
   * 词块区不能把译文 / 署名挤到按钮容器里（纯算法与常量在 lib/article-font.ts）。
   */
  function fontRpxFor(text: string, translation: string, author: string | null | undefined): number {
    try {
      win = win ?? (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync())
    } catch {
      return 62
    }
    return articleFontRpx({
      text,
      translation,
      author,
      windowWidth: win.windowWidth,
      windowHeight: win.windowHeight,
      navTopPx: navPadTop(),
    })
  }

  /** 从 store / 本页缓存里把"活数据"（参与 / 统计 / 头像 / 收藏）拼进一句 */
  function withLiveData(info: PlayItemInfo): PlayItemInfo {
    const id = info.articleId
    const st = me.getState()
    const accountJoined = st.userInfo !== null
    const participation = me.participationOf(id)
    const record = participation.record
    const stats = me.getArticleStats(id)
    const favCount = me.getFavoriteCount(id)
    /**
     * 人数可能来自两份：我的参与记录 / 公开统计。
     * 取已知的较大值：刚确认时记录可能先到，别人新参与时统计先到。
     */
    const knownCounts = [record?.participantCount, stats?.participantCount].filter(
      (n): n is number => typeof n === 'number' && Number.isFinite(n),
    )
    const participants = knownCounts.length > 0 ? Math.max(...knownCounts) : null
    return {
      ...info,
      /**
       * true = 有结论（参与 / 明确没参与）；false = 还不知道 ⇒ applyDock 画骨架。
       * ⚠️ 未加入句拼（session ready 且无 userInfo）在库里没有行，逐句参与必然是
       *    「未参与」—— 不要等逐句接口，否则冷启动身份解析与句子加载的先后会让底部闪没。
       */
      participationReady: participationReadyOf({
        loaded: participation.loaded,
        session: st.session,
        accountJoined,
      }),
      /** 未加入用户的底部显示操作提示，不给通知入口（见 player.wxml / prd §7.13） */
      accountJoined,
      mine: {
        joined: !!record && !!record.bestSubmissionId,
        bestScore: record ? Number(record.bestScore) : null,
        rank: record ? Number(record.rank) : null,
        pending:
          record?.pendingSubmissionId && typeof record.pendingScore === 'number'
            ? { score: record.pendingScore }
            : null,
      },
      stats: { participants, favorites: favCount, followeeNames: me.getFolloweeNames(id) },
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
    /**
     * ⭐ 标成"就地刷新"：组件据此**不揭开这一屏、不重播原声**。
     *    ⚠️ 头像 / 人数 / 收藏晚到时只应改数据，不能因为 playItemInfo 变了
     *       就走 applyBrowsing 的 reveal 分支重新起播。
     */
    ;(next as unknown as { livePatch?: boolean }).livePatch = true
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
      author: detail.author ?? card.author ?? null,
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
      fontRpx: fontRpxFor(detail.text, detail.translation, detail.author),
      title: titleOf(),
      challenge: detail.challenge,
      wordIpas: (detail.words ?? []).map((w) => String(w.ipa ?? '')),
      wordSyllables: (detail.words ?? []).map((w) =>
        Array.isArray(w.syllables) ? w.syllables.map((x) => String(x ?? '')) : [String(w.text ?? '')],
      ),
      links: (detail.links ?? []).map((x) => String(x ?? '')),
      wordStress: (detail.words ?? []).map((w) => Number(w.stress) || 0),
      // ⚠️ 已经有标点（, . ; : ! ? …）的词界，标点本身就是停顿：不再把 pauseAfter 喂给朗读态（旧数据也挡）
      wordPauseAfter: (detail.words ?? []).map((w) =>
        w.pauseAfter && !endsWithPausePunctuation(String(w.text ?? '')) ? String(w.pauseAfter) : '',
      ),
      wordAfter: (detail.words ?? []).map((w) => String(w.after?.type ?? '')),
      recording: null,
    })
    return withLiveData(info)
  }

  /** 这一句的详情（confirm 词抽屉要词表音标/重音；加载时顺手留一份） */
  function rememberDetail(detail: ArticleDetail): void {
    currentDetail = detail
  }

  // ── 播放列表：首屏 / 翻页 / 锁定 / 分类 ─────────────────────
  function resetFeed(): void {
    loadMoreToken++
    loadingMore = false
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
    firstPageSeq++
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
    if (!seed) seed = newSeed()
    await fetchFirstPage()
  }

  /** 把首屏列表结果落到当前 feed（调用方已保证它属于当前分类 / 当前 feed） */
  function applyFirstPage(page: PlaylistResponse): void {
    cursor = page.cursor
    nextCursor = page.nextCursor
    poolTotal = page.total
    cardsLoaded = true
    const batch = appendCards(page.items, { force: true })
    if (!latestId) latestId = batch.firstId || cards[0]?.articleId || ''
    if (cards.length === 0) {
      /**
       * ⚠️ 分类切换的空结果由 `setCategory` 在提交前拦截（保留旧列表）；
       *    走到这里说明当前 feed 已被清空（首次加载 / 重试 / 回推荐），
       *    只能按无句报错，不再自动改回「全部」再发一次请求。
       */
      const empty = tag
        ? tag + COPY.messages.pages.indexPlayerController.emptyCategorySuffix
        : COPY.messages.common.noSentencesYet
      if (tag) host.toast(empty)
      setProps({ feedError: empty, feedDetail: '' })
      return
    }
    const auto = firstAutoplay
    firstAutoplay = true
    void feed(index, { autoplay: auto })
    /** ⭐ 首屏后先补一页，让用户第一次往下滑时下一屏已经就绪 */
    prefetchFirst()
  }

  /** 第一次真正拉播放列表（用当前 seed） */
  async function fetchFirstPage(): Promise<void> {
    const seq = ++firstPageSeq
    try {
      const page = await fetchPlaylist({
        seed,
        limit: PAGE_SIZE,
        ...(tag ? { tag } : {}),
        ...(lockedId ? { lockId: lockedId } : {}),
        seenIds: recentSeenArticleIds().join(','),
      })
      if (destroyed || seq !== firstPageSeq) return
      applyFirstPage(page)
    } catch (err) {
      if (destroyed || seq !== firstPageSeq) return
      setProps({
        feedError: COPY.messages.pages.indexPlayerController.fetchFirstPageFeedError,
        feedDetail: (err as Error).message || COPY.messages.common.serverDisconnected,
      })
    }
  }

  let loadingMore = false
  /**
   * ⭐ 懒加载：**只提前补一页**，不等滑到最后一张。
   *    · 用户在倒数第 3 屏时后台拉下一页；
   *    · 单次只拉一页（PAGE_SIZE），失败了由下一次滑屏/onSweeped 再试。
   *    ⚠️ 不要首屏全量拉：句库变大后那是几十个请求。
   */
  async function loadMore(): Promise<void> {
    if (nextCursor === null || loadingMore) return
    const token = ++loadMoreToken
    loadingMore = true
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (destroyed || token !== loadMoreToken) return
        try {
          const page = await fetchPlaylist({
            seed,
            cursor,
            limit: PAGE_SIZE,
            ...(tag ? { tag } : {}),
            ...(lockedId ? { lockId: lockedId } : {}),
            seenIds: recentSeenArticleIds().join(','),
          })
          if (destroyed || token !== loadMoreToken) return
          cursor = page.cursor
          nextCursor = page.nextCursor
          poolTotal = page.total
          const batch = appendCards(page.items, { force: true })
          cardsLoaded = true
          if (batch.added > 0) latestId = batch.firstId
          return
        } catch {
          if (destroyed || token !== loadMoreToken) return
          /** 网络抖一下：等 400ms 再试一次；仍失败就等用户继续滑 */
          await new Promise<void>((r) => setTimeout(r, 400))
        }
      }
    } finally {
      if (token === loadMoreToken) loadingMore = false
    }
  }

  /** 快滑到尾部了 ⇒ 后台补下一页（不阻塞当前这一句） */
  function prefetchAhead(at: number): void {
    if (nextCursor !== null && at >= cards.length - 3) void loadMore()
  }

  /** 提前补一页（首屏后调用） */
  function prefetchFirst(): void {
    if (nextCursor !== null) void loadMore()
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
        feedError: COPY.messages.common.noSentencesYet,
        feedDetail: COPY.messages.pages.indexPlayerController.bounceEndFeedDetail,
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
    if (opts.notify && !exhausted) host.toast(COPY.messages.pages.indexPlayerController.bounceEnd)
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
        const errItem = current ? { ...current, loadError: COPY.messages.common.loadFailed } : null
        if (errItem) {
          current = errItem
          setProps({ playItemInfo: errItem, playerState: 'loading', feedError: '', feedDetail: '' })
          playerState = 'loading'
        } else {
          setProps({ feedError: COPY.messages.common.loadFailed, feedDetail: COPY.messages.pages.indexPlayerController.feedFeedDetail })
        }
        return
      }
      /** ⚠️ 真的没有下一页了 ⇒ 弹回最后一条 */
      await bounceEnd({ exhausted: true })
      return
    }
    index = at
    loading = true
    prefetchAhead(at)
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
      const why = (err as Error)?.message === COPY.messages.common.loadTimeoutRetry ? COPY.messages.common.loadTimeoutRetry : COPY.messages.pages.indexPlayerController.feed
      current = { ...partial, loadError: why }
      setProps({ playItemInfo: current, feedError: '', feedDetail: '' })
      playerState = 'loading'
      host.toast(COPY.messages.pages.indexPlayerController.feed2)
      return
    }
    if (destroyed || seq !== loadSeq) return
    skipFails = 0
    failedAt = -1
    rememberDetail(loaded.detail)
    const info = buildInfo(card, loaded.detail, loaded.audioSrc, loaded.coverSrc)
    /**
     * ⭐ **首屏可以不自动出声**（带 participation 的分享链接，prd §7.11a）。
     * 组件只在 `reveal && autoPlay !== false` 时起播；这种屏不等音频就揭开，
     * 所以关闭邀请半屏后首页仍然显示默认推荐流（只是不播放）。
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

  /**
   * 当前这一屏的「刷到」记录：**打开即回收**（用户 2026-12-30 定）。
   * 不做停留计时，不攒批；参与或划走时它已经在上报 / 已记录里。
   */
  function trackSeen(articleId: string): void {
    if (!articleId) return
    markArticleSeen(articleId)
    pendingViews.push(articleId)
    void flushViews()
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
   * ⭐ 我的收藏态（`/api/user/favorited`）要身份：未加入 / 身份未定时不发请求，
   *    收藏按钮按未收藏显示；身份确认已加入后再补拉（见 onLoad 的 store 订阅）。
   */
  function refreshFavoriteOf(articleId: string): void {
    if (!articleId || !me.hasJoined() || favCache[articleId] !== undefined) return
    void fetchFavorited(articleId)
      .then((on) => {
        favCache[articleId] = on
        patchCurrent(articleId)
      })
      .catch(() => {})
  }

  /**
   * 次要数据（收藏 / 头像 / 统计）后台补齐；到哪一份就刷哪一份。
   * ⚠️ 它们**绝不参与"这一句能不能展示"**—— 只有失败时才保持"未知"。
   */
  async function refreshSecondary(articleId: string, force = false): Promise<void> {
    /** 来回刷屏 / 同句回包不重复拉；只有确认成绩、回到页面等显式动作才 force */
    if (!force && secondaryAt[articleId]) return
    secondaryAt[articleId] = Date.now()
    /** ⚠️ 未加入时 `/api/user/favorited` 必回 403：不在请求入口发它 */
    refreshFavoriteOf(articleId)
    /**
     * ⚠️ 参与记录在 loadPlayItemInfo 里已经等过；如果那次没问到（超时/断网）或
     *    同句的预取请求还在飞，这里兜底等它、拿到后统一 patchCurrent。
     *    ⚠️ 不能只等 stats / avatars：它们可能先回来，而 bottom 的 joined 仍是未知。
     */
    const participationTask = me.participationOf(articleId).loaded
      ? Promise.resolve()
      : ensureParticipation([articleId]).catch(() => {})
    const cached = avatarsCache[articleId]
    let avatarTask: Promise<void> = Promise.resolve()
    if (force || !cached || Date.now() - cached.at > 60_000) {
      avatarTask = fetchArticleParticipations(articleId, { sort: 'time', limit: 5 })
        .then((r) => attachAvatarSrc(r.items))
        .then((rows) => {
          const list = rows.map((it) => it.avatarSrc || hashAvatarUrl(it.userId)).slice(0, 5)
          avatarsCache[articleId] = { at: Date.now(), list }
          patchCurrent(articleId)
        })
        .catch(() => {})
    }
    const fresh = statsFreshnessOf(articleId)
    const needPublic = force || !fresh.participation || !fresh.favorite
    const needFollowee = force || (me.hasJoined() && !fresh.followeeNames)
    try {
      if (needPublic) {
        await ensureStats([articleId], { withFolloweeNames: needFollowee })
      } else if (needFollowee) {
        await ensureFolloweeNames([articleId])
      }
    } catch {
      /* 统计失败保持未知（不写 0） */
    }
    await Promise.all([avatarTask, participationTask])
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
        seenIds: recentSeenArticleIds().join(','),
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
    if (feeding) {
      pendingSweep = detail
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
    /** 已经在这一句上：重复的 sweeped（回弹/重复 change）不再重新 feed */
    /** loading 时 current 只是控制器旧值，必须重新 feed */
    if (currentId && current?.articleId === currentId && playerState !== 'loading') return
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
   *    `feed()` 的每条出口要么落到 browsing / 错误态，要么被这里兜一次。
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
      if (next && !destroyed) onSweeped(next)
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

  /** 读全局状态里的补签快照（服务端 /me 下发；端侧不自己算断档） */
  function makeupSnapshotOf(): { ok: boolean; gapDays: number } | null {
    const user = me.getState().userInfo as
      | { streak?: { makeup?: { ok?: boolean; gapDays?: number } } }
      | null
    const mk = user?.streak?.makeup
    if (!mk || typeof mk.ok !== 'boolean') return null
    return { ok: mk.ok, gapDays: Number(mk.gapDays || 0) }
  }

  /** 麦克风授权 → 切录音态（原录音前流程） */
  function beginRecording(clickAt: number): void {
    void (async () => {
      if (destroyed) return
      /**
       * ⭐⭐ **先在 browsing 态把麦克风权限问清楚，再切录音态**（用户 2026-12-07）。
       *
       * 之前是先 `setState('recording')`（面板已经开了），再去开麦，
       * 权限被拒时才弹提示 ⇒ 用户已经"进入录音"又被打回来。
       * ⇒ 这里先 `ensureMicPermission()`：
       *    · 已授权 / 刚同意 ⇒ 正常切 `recording`；
       *    · 拒绝 ⇒ **留在 browsing**（授权框 / 去设置引导都弹在浏览页上）。
       */
      /**
       * ⭐ **检查期间把"开始录音"入口全部 disabled**（用户 2026-12-07）；
       *    点下时组件已同步上锁。拒绝 / 取消在这里恢复，同意时等 recording 相位
       *    真正生效后由 applyPhase 恢复 —— 取消授权也不能把按钮卡死。
       */
      host.player()?.setMicChecking?.(true)
      let ok = false
      const permStartAt = Date.now()
      try {
        ok = await ensureMicPermission()
      } finally {
        console.info(
          '[mic-perf] permission ' + (Date.now() - permStartAt) + 'ms · click→permission ' + (Date.now() - clickAt) + 'ms · ok=' + ok,
        )
        /** 成功时不在这里解锁：等组件 state 真的切到 recording，由 applyPhase 解锁 */
        if (!ok) host.player()?.setMicChecking?.(false)
      }
      if (destroyed || !ok) return
      setState('recording')
      console.info('[mic-perf] click→setState ' + (Date.now() - clickAt) + 'ms')
    })()
  }

  /**
   * ⭐ 录音前检测当前断档（prd §7.8）：有 1–3 天缺口且今天未读 ⇒ 微信原生补签提醒。
   *   · 取消 ⇒ 继续正常录音（不补签）；
   *   · 补签 ⇒ 跳到独立补签页。
   * ⚠️ 先刷新 /me 以拿到服务端最新 `makeup`（跨天/跨设备）；最多等 1.2s，
   *    超时就用本地缓存，不因为网络慢把录音按钮卡住。
   */
  async function requestRecording(clickAt: number): Promise<void> {
    if (destroyed) return
    /** 未加入（无身份快照）没有连战可救：不额外等 /me，直接走原录音流程 */
    if (!me.getState().userInfo) {
      beginRecording(clickAt)
      return
    }
    await Promise.race([
      refreshMe().catch(() => null),
      new Promise<void>((resolve) => setTimeout(resolve, 1200)),
    ])
    if (destroyed) return
    const makeup = makeupSnapshotOf()
    if (!makeup?.ok || makeup.gapDays <= 0) {
      beginRecording(clickAt)
      return
    }
    wx.showModal({
      title: COPY.messages.pages.indexPlayerController.requestRecordingTitle,
      content: COPY.messages.pages.indexPlayerController.requestRecording + makeup.gapDays + COPY.messages.pages.indexPlayerController.requestRecording2,
      cancelText: COPY.messages.common.cancel,
      confirmText: COPY.messages.common.makeup,
      success: (res) => {
        if (destroyed) return
        if (res.confirm) {
          /**
           * 跳走前解锁：组件点下时已同步上锁；不进入 recording 相位，
           * 不回写 false 的话从补签页回来按钮会一直是 disabled。
           */
          host.player()?.setMicChecking?.(false)
          void go(ROUTES.makeup.url)
        } else {
          // 取消补签：继续正常录音
          beginRecording(clickAt)
        }
      },
      fail: () => {
        if (!destroyed) beginRecording(clickAt)
      },
    })
  }

  // ── 组件的统一事件（statechange） ───────────────────────────
  function onStateChange(detail: Record<string, unknown>): void {
    if (destroyed) return
    const kind = String(detail?.kind || '')
    if (kind === 'state') {
      const state = String(detail.state || '') as PlayerState
      if (state === 'recording') {
        /** 「点一下」的时刻由组件带过来，用来给权限等待 / 切态分段计时 */
        const clickAt = Number((detail.payload as { startedAt?: number } | undefined)?.startedAt) || Date.now()
        void requestRecording(clickAt)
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
      if (state === 'browsing') {
        setState('browsing')
        return
      }
      return
    }
    /**
     * ⭐ 「最佳战绩」胶囊 ⇒ 交给宿主跳二级页（prd §7.2）。
     * ⚠️ 控制器不自己碰页面栈：路径常量与导航都在页面那一侧（与 detail 同一条规矩）。
     */
    if (kind === 'best') {
      openBest(String(detail.articleId || ''))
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
     *    每次都弹「最后一条啦」；**不触发任何 load / 状态切换**（那些根本不会发生）。
     */
    if (kind === 'first') {
      host.toast(COPY.messages.pages.indexPlayerController.onStateChange)
      return
    }
    if (kind === 'end') {
      host.toast(COPY.messages.pages.indexPlayerController.onStateChange2)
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
        host.toast(String(detail.message || '') || COPY.messages.common.recordingFailed)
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
    checkView = null
    setState('browsing')
  }

  // ── 提交检测 ─────────────────────────────────────────────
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
      promptInvalid(cache.invalidMessage || COPY.messages.common.recordingNotPassed, cache.invalidCode)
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
      return fail(COPY.messages.pages.indexPlayerController.precheck + Math.round(recordedMs / 1000) + COPY.messages.pages.indexPlayerController.precheck2)
    }
    if (stdMs > 2000 && recordedMs < stdMs * 0.6) {
      return fail(COPY.messages.pages.indexPlayerController.precheck3)
    }
    if (voicedMs > 0 && recordedMs > 2000 && voicedMs < recordedMs * 0.25) {
      return fail(COPY.messages.pages.indexPlayerController.precheck4)
    }
    if (peakRms > 0 && peakRms < 0.005) {
      return fail(COPY.messages.pages.indexPlayerController.precheck5)
    }
    return true
  }

  /** 录音不合法 ⇒ 系统弹窗（取消 = 留着录音 / 抹除 = 清掉回浏览态） */
  function promptInvalid(reason: string, code?: string): void {
    wx.showModal({
      title: code === 'READING_MISMATCH' ? COPY.messages.pages.indexPlayerController.promptInvalid : COPY.messages.pages.indexPlayerController.promptInvalid2,
      content: reason,
      cancelText: COPY.messages.common.cancel,
      confirmText: COPY.messages.pages.indexPlayerController.promptInvalidConfirmText,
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
      title: COPY.messages.pages.indexPlayerController.promptEnergyTitle,
      content: COPY.messages.pages.indexPlayerController.promptEnergyContent,
      confirmText: COPY.messages.common.replenishEnergy,
      cancelText: COPY.messages.common.cancel,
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
       * ⭐ 参与状态跟着写入失效：提交之后这一句就变成「待确认战绩」了，
       *    任何缓存里的旧结论都作废。
       */
      invalidateParticipation(articleId)
      /**
       * ⭐ 幂等命中之前已判无效（服务端留了 failed 回执）：200 直接带回原文案，
       *    立刻弹同一个窗，不再轮询、不再提交/付费。
       */
      if (res.status === 'failed' && res.failKind === 'invalid') {
        const invalid: ParticipateCache = {
          ...cache,
          submissionId: '',
          ...(res.code ? { invalidCode: res.code } : {}),
          invalidMessage: res.error || COPY.messages.common.recordingNotPassed,
        }
        saveParticipate(articleId, invalid)
        setState('recorded')
        promptInvalid(invalid.invalidMessage || COPY.messages.common.recordingNotPassed, res.code)
        return
      }
      const next: ParticipateCache = { ...cache, submissionId: res.submissionId, confirmed: res.confirmed }
      saveParticipate(articleId, next)
      pendingSubmissionId = res.submissionId
      if (res.result) applyResult(res.result, res.submissionId)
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
        /** 所有无效都走同一个弹窗；content 是服务端给的**具体原因**（违例词/音节/完整度） */
        promptInvalid(err.message || COPY.messages.common.recordingNotPassed, err.code)
        return
      }
      setState('recorded')
      host.toast(COPY.messages.pages.indexPlayerController.submit)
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
          const message = r.error || COPY.messages.pages.indexPlayerController.pollOnce
          /** 异步判无效也走同一弹窗；录音留着可听，确认「抹除」才清 */
          const cache = loadParticipate(articleId)
          if (cache) {
            saveParticipate(articleId, {
              ...cache,
              submissionId: '',
              ...(r.code ? { invalidCode: r.code } : {}),
              invalidMessage: message,
            })
            setState('recorded')
          } else {
            setState('browsing')
          }
          promptInvalid(message, r.code)
          return
        }
        /** infra（我们这边的问题）⇒ 退回已录，让用户重试一次 */
        const cache = loadParticipate(articleId)
        if (cache) saveParticipate(articleId, { ...cache, submissionId: '' })
        pendingSubmissionId = ''
        setState('recorded')
        host.toast(COPY.messages.pages.indexPlayerController.pollOnce2)
        return
      }
      if (r.result) {
        applyResult(r.result, r.submissionId)
        stopPoll()
      }
    } catch {
      /* 一次问不到不算失败：下一次接着问 */
    }
  }

  // ── 出分 / 待确认 / 确认 ───────────────────────────────────
  /**
   * 出分（本会话刚提交的、或补问到的）⇒ **原地切进 confirm 态**（用户 2026-12-11）。
   *
   * ⚠️ 不再压一层结果页：confirm 就是结果页（`pages/check-result` 已删），
   *    所以这里**没有** EventChannel / 页面栈 —— 数据直接进 `playItemInfo.check`。
   * ⚠️ 出分那一刻用户可能已经滑到别的句子：**绝不**在新句子上弹旧成绩 ——
   *    那一把仍在服务端待确认，用户滑回来时底部是「待确认战绩」胶囊。
   */
  function applyResult(r: SubmitResponse, submissionId: string): void {
    const resultArticle = String(r.articleId || current?.articleId || '')
    if (resultArticle && current?.articleId && resultArticle !== current.articleId) {
      stopPoll()
      pendingSubmissionId = submissionId
      return
    }
    const info = current
    if (!info) return
    pendingSubmissionId = submissionId
    const articleId = resultArticle || info.articleId
    const next = withLiveData(info)
    next.check = checkOf(articleId, r, submissionId)
    checkView = checkWordViewOf(articleId, String(r.text || info.text), r, submissionId)
    current = next
    setProps({ playItemInfo: next, playerState: 'confirm' })
    playerState = 'confirm'
  }

  /**
   * 这一把 → confirm 的界面数据（分数 + 分项环 / 对比行与按钮 / 👍 点评 / 提交信息）。
   * ⚠️ 所有"怎么说这句话"的口径都在 lib（`check-view` / `check-tip`），这里只做拼装。
   */
  function checkOf(articleId: string, r: SubmitResponse, submissionId: string): PlayItemCheck {
    const text = String(r.text || '') || current?.text || ''
    const cmp = compareViewOf(Number(r.score) || 0, r.previousBest)
    const cache = loadParticipate(articleId)
    /** 三维分 → 顶部中文点评（6 类，只决定文案）；缺分时为 null */
    const feedback = voiceFeedbackOf(r.parts as ScoreParts | undefined)
    /** 总分 → 出分音效（10 档，按界面显示的一位小数取档）；缺分为空串（不播） */
    const scoreSoundSrc = scoreSoundSrcOf(r.score)
    return {
      scoreText: formatScore(Number(r.score) || 0),
      dims: renderParts(r.parts as ScoreParts | undefined).map((d) => ({
        key: d.key,
        label: d.label,
        value: d.value,
        pct: Math.round(d.pct),
      })),
      wordClasses: renderWordColors(text, (r.words ?? []) as never).map((w) => w.variant),
      durationMs: Number(r.durationMs) || 0,
      /**
       * 本机还留着这一把的录音就直接播它（省一次取址）；没有就让 user-voice
       * 按 submissionId 向服务端要当前可播地址。
       */
      audioSrc: cache?.submissionId === submissionId ? cache.audioPath : '',
      submissionId,
      prevText: cmp.prevText,
      isUpdate: cmp.isUpdate,
      firstEver: cmp.firstEver,
      btnText: cmp.btnText,
      attemptNo: typeof r.attempts === 'number' ? r.attempts : 0,
      /**
       * ⭐ 声音只跟总分走（用户 2026-12-23 定）；不再按三维分选英文人声。
       * 从 checking 出分和从「待确认战绩」胶囊进 confirm 都带 —— 两处都要播。
       */
      scoreSoundSrc,
      /** 替换 confirm 顶部「👍 第N次挑战」的中文点评（空 = 缺维分，WXML 回退旧文案） */
      praiseEmoji: feedback?.emoji ?? '',
      praiseText: feedback?.text ?? '',
      tipText: checkTipOf({ rank: r.rank, participantCount: r.participantCount, words: r.words }),
      infoRows: checkInfoRowsOf({
        createdAt: r.createdAt,
        engine: r.engine,
        attempts: r.attempts,
        durationMs: r.durationMs,
      }),
    }
  }

  /** confirm 点词抽屉：这一把的逐词分 + 词表音标 / 重音 / 音节 / 音素（对不齐就整词保留、不猜） */
  function checkWordViewOf(
    articleId: string,
    text: string,
    r: SubmitResponse,
    submissionId: string,
  ): PlayerCheckView | null {
    const words = wordScoreDetailsOf(text, r.words ?? [], currentDetail?.words ?? null)
    return { articleId, text, submissionId, words }
  }

  /**
   * 点「最佳战绩」胶囊 ⇒ **跳二级页**（数据由那一页自己拉）。
   * ⚠️ 这里不再拼 pb：组件里没有"最佳战绩"这一态了（用户 2026-12-11）。
   */
  function openBest(articleId: string): void {
    if (!articleId) return
    /** 跳页前先停声：二级页有自己的播放器，两路声音叠在一起最扎耳 */
    host.player()?.pause?.()
    host.openBestPage?.(articleId)
  }

  /**
   * 点「待确认战绩」胶囊 ⇒ 主动拉那一次的状态并**原地进 confirm**（不再打开任何页面）。
   * ⚠️ 数据来源不变：这一把的结果仍从 `fetchSubmissionStatus`（= 服务端那一次提交）来，
   *    不新增任何端侧缓存层。
   */
  async function openPending(articleId: string): Promise<void> {
    const rec = me.participationOf(articleId).record
    const sid = rec?.pendingSubmissionId ?? ''
    if (!sid) {
      host.toast(COPY.messages.pages.indexPlayerController.openPending)
      return
    }
    wx.showLoading({ title: COPY.messages.common.loadingPlain, mask: true })
    try {
      const st: SubmissionStatusResponse = await fetchSubmissionStatus(sid)
      const r = st.result
      if (!r) {
        host.toast(COPY.messages.pages.indexPlayerController.openPending2)
        return
      }
      const info = current
      if (!info || info.articleId !== articleId) return
      pendingSubmissionId = sid
      const next = withLiveData(info)
      next.check = checkOf(articleId, r, sid)
      checkView = checkWordViewOf(articleId, String(r.text || info.text), r, sid)
      current = next
      setProps({ playItemInfo: next, playerState: 'confirm' })
      playerState = 'confirm'
    } catch (err) {
      host.toast((err as Error).message || COPY.messages.common.loadFailed)
    } finally {
      wx.hideLoading()
    }
  }

  /**
   * confirm 态：确认（唯一真正的结算）。
   *
   * ⚠️ 成功之后的新顺序（用户 2026-12-16 定）：
   *    ① 先切 browsing（player 页面在 flash 入场时已经是浏览态）；
   *    ② 启动全屏 flash，并立即 applyConfirmResult 落 cookies / streak / 能量；
   *    ③ 用户点完 flash 后收 confirmFlow 标记，后台重拉参与 / 头像 / 人数。
   * ⚠️ **不跳「最佳战绩」页**（用户 2026-12-12 定）。
   * ⚠️ 失败**不离开 confirm**：解除 busy 让用户重试（原因 toast）。
   */
  async function confirmCheck(): Promise<void> {
    if (checkBusy) return
    const sid = pendingSubmissionId || checkView?.submissionId || ''
    const articleId = checkView?.articleId || current?.articleId || ''
    if (!sid) {
      host.toast(COPY.messages.pages.indexPlayerController.confirmCheck)
      return
    }
    checkBusy = true
    host.player()?.setCheckBusy?.(true)
    let res: ClaimCookiesResponse
    try {
      res = await confirmSubmission(sid)
    } catch {
      checkBusy = false
      host.player()?.setCheckBusy?.(false)
      host.toast(COPY.messages.pages.indexPlayerController.confirmCheck2)
      return
    }
    /** ⚠️ 顺序：先确认、再清本地缓存（反过来万一确认失败，那一把就从端侧消失了） */
    clearParticipate(articleId)
    invalidateParticipation(articleId)
    pendingSubmissionId = ''
    checkView = null
    /**
     * ⭐ 排名实时值：确认成功后重新拉 /api/user/participation/{articleId}（用户最佳战绩的当前名次）。
     *    名次不是固定的（别的参与者会变），不能只拿提交时的快照；这份记录同时写 store，
     *    让回到 browsing 后页面上的名次也立即更新。
     */
    let flowRes = res
    try {
      const live = await fetchParticipation(articleId)
      if (live) {
        me.applyParticipation(articleId, live)
        flowRes = { ...res, rank: live.rank, participantCount: live.participantCount }
      }
    } catch {
      /* 实时排名拿不到：沿用 confirm 响应里的 rank / participantCount，不阻塞确认流程 */
    }
    /**
     * ⭐⭐ 新顺序（用户 2026-12-16 定）：flash 弹出的同时，后面的 player 页面已经切到 browsing。
     *    · 先置 confirmFlow=true（抑制 browsing 触发的 syncStreakState，确认结果由 applyConfirmResult 接管）
     *    · 把当前成绩单从 confirm 状态收成 browsing（check=null / pending=null），setData 先发出去
     *    · 启动 showConfirmFlow（它同步建立 flash 状态；真正 show 要等分包组件就绪）
     *    · 立刻 applyConfirmResult 落账（cookie/streak/store），再 await 整个 flash
     *    · flash 离场 done 后只负责收 confirmFlow 标记 + 后台刷新
     *    ⚠️ 不能 await showConfirmFlow 之后才切 browsing，否则 flash 入场时后面还是 confirm 态。
     */
    host.setConfirmFlow?.(true)
    const info = current
    if (info && info.articleId === articleId) {
      const next = { ...withLiveData(info), check: null }
      next.mine = { ...next.mine, pending: null }
      current = next
      host.setData({ playItemInfo: next, playerState: 'browsing' })
    }
    playerState = 'browsing'
    checkBusy = false
    host.player()?.setCheckBusy?.(false)

    let flowPromise: Promise<void> | undefined
    try {
      flowPromise = host.showConfirmFlow?.(flowRes, articleId)
    } catch (err) {
      console.warn('[confirm] showConfirmFlow failed', err)
    }
    /** showConfirmFlow 同步段已设好 pendingConfirm/flowResolve；此刻落账，flash 入场时背景数据已更新 */
    host.applyConfirmResult?.(res, articleId)

    /**
     * 后台刷新（页面自己会再拉一遍，这里是为了返回首页时数据已经对）。
     */
    const refreshAfterConfirm = () =>
      void (async () => {
        try {
          await refreshParticipationAuthoritative(articleId)
        } catch {
          /* 拿不到就沿用旧的 */
        }
        delete avatarsCache[articleId]
        try {
          await refreshSecondary(articleId, true)
        } catch {
          /* 拉不到就保持旧值 */
        }
        patchCurrent(articleId)
      })()

    if (flowPromise) {
      try {
        await flowPromise
      } catch (err) {
        /**
         * ⚠️ 页面流程抛错不能把 confirm 卡死：继续收尾；
         *    页面 applyConfirmResult 已经提前落账。
         */
        console.warn('[confirm] showConfirmFlow failed', err)
      }
    }
    host.setConfirmFlow?.(false)
    refreshAfterConfirm()
  }

  // ── 收藏 / 原声重试 ─────────────────────────────────────────
  async function toggleFav(articleId: string, want: boolean): Promise<void> {
    if (!articleId) return
    /**
     * 门禁与提交检测 / 点赞同一入口：未加入 ⇒ 弹统一「请加入后继续」；
     * 取消 ⇒ 停在原界面，收藏态不变（不能先乐观改心形再失败回滚）。
     */
    const auth = await ensureAuthed()
    if (auth !== 'joined') {
      if (auth === 'unknown') host.toast(AUTH_RETRY_HINT)
      return
    }
    const prev = favCache[articleId] === true
    favCache[articleId] = want
    if (current && current.articleId === articleId) patchCurrent(articleId)
    try {
      await setFavorite(articleId, want)
      /** ⭐ 收藏 / 取消收藏成功都给一句反馈（用户 2026-12-08：双击或点按钮都要 toast） */
      host.toast(want ? COPY.messages.pages.indexPlayerController.toggleFav : COPY.messages.common.unfavorited)
      /** 收藏人数会变：只重拉收藏总数，不为一个星把参与统计也重拉一遍 */
      void ensureFavoriteCounts([articleId]).then(() => patchCurrent(articleId))
    } catch (err) {
      favCache[articleId] = prev
      if (current && current.articleId === articleId) patchCurrent(articleId)
      host.toast((err as Error).message || COPY.messages.pages.indexPlayerController.toggleFav2)
    }
  }

  /** 原声加载失败 ⇒ 重新下载这一句的音频，再让组件播 */
  async function retryAudio(articleId: string): Promise<void> {
    if (!articleId) return
    try {
      const full = currentDetail?.audio?.full
      if (!full) {
        host.toast(COPY.messages.common.noStandardAudio)
        return
      }
      const src = await ensureLocalAudio(full, currentDetail!.audio!.kind)
      if (!src) throw new Error(COPY.messages.common.standardAudioUnavailable)
      if (current && current.articleId === articleId) {
        const next = { ...current, audio: { src, durationMs: Number(currentDetail?.audio?.durationMs) || 0, kind: 'us' as const } }
        current = next
        setProps({ playItemInfo: next })
        if (playerState === 'browsing') {
          setTimeout(() => host.player()?.play?.(0), 30)
        }
      }
    } catch (err) {
      host.toast((err as Error).message || COPY.messages.pages.indexPlayerController.retryAudio)
    }
  }

  // ── 分类 / 锁定 / 回最新 / 分享 ────────────────────────────
  /**
   * ⭐⭐ 切换分类分两段反馈（用户 2026-12-31 定）：
   *   ① 拉目标分类首屏列表：`wx.showLoading` 盖住旧句，旧 feed 先不清（0 条时原样保留）；
   *   ② 列表非空才提交切换：更新分类 / 标题，把句子容器回卷到 loading，直到首句数据加载完。
   *
   * 列表为 0 条 ⇒ toast「<分类>这个类别没有句子」并保留旧列表，不回退「全部」、不再发第二次请求；
   * 列表请求失败同样保留旧列表并 toast。
   */
  function setCategory(nextTag: string): void {
    const next = String(nextTag || '')
    const seq = ++firstPageSeq
    const nextSeed = newSeed()
    wx.showLoading({ title: COPY.messages.common.loadingPlain, mask: true })
    void (async () => {
      let page: PlaylistResponse
      try {
        page = await fetchPlaylist({
          seed: nextSeed,
          limit: PAGE_SIZE,
          ...(next ? { tag: next } : {}),
          seenIds: recentSeenArticleIds().join(','),
        })
      } catch (err) {
        if (seq !== firstPageSeq) return
        wx.hideLoading()
        if (destroyed) return
        host.toast((err as Error).message || COPY.messages.common.serverDisconnected)
        return
      }
      if (seq !== firstPageSeq) return
      if (destroyed) {
        wx.hideLoading()
        return
      }
      if ((page.items ?? []).length === 0) {
        wx.hideLoading()
        host.toast(next + COPY.messages.pages.indexPlayerController.emptyCategorySuffix)
        return
      }

      /** 列表非空 ⇒ 从这一刻起替换旧列表，句子容器先锁定 loading */
      tag = next
      lockedId = ''
      seed = nextSeed
      resetFeed()
      setProps({ category: next, navTitle: titleOf(), feedError: '', feedDetail: '' })
      host.player()?.resetFeed?.()
      stopStandardAudio()
      stopAudio()
      const prevTheme = current?.theme
      const theme = prevTheme
        ? { background: prevTheme.bg, foreground: prevTheme.fg }
        : { background: 'var(--colors-page-1)', foreground: 'var(--colors-page-on, #111111)' }
      const placeholder = buildPlayItemInfo({
        articleId: '',
        text: '',
        words: [],
        theme: { bg: theme.background, fg: theme.foreground },
        title: titleOf(),
      })
      current = placeholder
      currentDetail = null
      setState('loading')
      setProps({ playItemInfo: placeholder })
      wx.hideLoading()
      applyFirstPage(page)
    })()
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
      : { background: 'var(--colors-page-1)', foreground: 'var(--colors-page-on, #111111)' }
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
        feedError: COPY.messages.pages.indexPlayerController.loadLockedFeedError,
        feedDetail: (err as Error).message || COPY.messages.common.serverDisconnected,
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
        seenIds: recentSeenArticleIds().join(','),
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
          seenIds: recentSeenArticleIds().join(','),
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
      author: detail.author ?? null,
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
       * ⭐ 首页浏览态分享标题 = 「听读挑战: <译文>」（用户 2026-12-11）。
       *    译文缺失才退回挑战宣言 / 英文原文，不能分享出空标题。
       * ⚠️ 两道来源：优先喂给组件的合同对象；它万一没有（老调用路径），
       *    退回控制器自己留的那份详情（`currentDetail`）。
       */
      const translation = String(info.translation || currentDetail?.translation || '').trim()
      const challenge = String(info.challenge || currentDetail?.challenge || '').trim()
      const subject = translation || challenge || String(info.text ?? '').trim()
      return {
        title: subject ? '🎧' + subject : '🎧',
        path: '/pages/index/index?articleId=' + info.articleId,
      }
    }
    return { title: BRAND.name + COPY.messages.common.dailySlogan, path: '/pages/index/index' }
  }

  // ── 页面生命周期 ────────────────────────────────────────────
  function onLoad(options?: Record<string, string | undefined>): void {
    destroyed = false
    unsubMe?.()
    identityKey = identityKeyOf()
    /**
     * ⭐ 身份从 pending/unknown 变成 ready（或换号）时才补算当前句：
     *    · 未加入 ⇒ ensureParticipation 直接落「未参与」，patchCurrent 让底部立刻就绪；
     *    · 已加入 ⇒ 补拉这一句的参与记录后再 patchCurrent。
     * ⚠️ 只在身份变化这个离散事件上动作，不跟每一次 store 广播（见 store.subscribe 注释）。
     */
    unsubMe = me.subscribe(() => {
      if (destroyed) return
      const nextKey = identityKeyOf()
      if (nextKey === identityKey) return
      identityKey = nextKey
      const st = me.getState()
      if (st.session !== 'ready' && !st.userInfo) return
      /** 换号 / 变成未加入：清掉上一位的私有收藏态，避免把上一个人的心画给下一个人 */
      for (const key of Object.keys(favCache)) delete favCache[key]
      const id = current?.articleId ?? ''
      if (!id) return
      /** 身份确认已加入：补拉之前因身份未定而跳过的收藏态（未加入不发 /favorited） */
      if (st.userInfo) refreshFavoriteOf(id)
      void ensureParticipation([id])
        .then(() => {
          if (!destroyed && current?.articleId === id) patchCurrent(id)
        })
        .catch(() => {})
    })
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
    /** 从系统设置 / 后台回来可能改过权限：不要拿上次的 granted 缓存下结论 */
    resetMicPermissionCache()
    /**
     * ⚠️ 返回本页只恢复界面，不无条件重拉参与 / 人数 / 头像：
     *    之前这里每次返回都调 refreshParticipationAuthoritative（会先清掉 store 里的参与记录
     *    ⇒ 底部 dockReady=false ⇒ 底部条先隐藏、接口回来再显示；生产慢网肉眼可见）。
     *    真实变更入口（确认成绩 / 身份变化 / 滑动到新句 / 定位新句）各自按需刷新。
     */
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
    unsubMe?.()
    unsubMe = null
    stopPoll()
    flushSeen()
    void flushViews()
    void flushBehaviors()
    /**
     * 页面卸载：丢掉没提交的录音（缓存里没有 submissionId 的那一份）。
     * ⚠️ 去加入页不算卸载：加入成功走 navigateBack 保留本页与已录态；只有真正离开
     *    本页（reLaunch / 返回退出）才清，所以加入页成功路径不能用 reLaunch。
     */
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
    wordAt(i: number): WordScoreDetail | null {
      return checkView?.words[i] ?? null
    },
    checkSubmissionId(): string {
      return checkView?.submissionId ?? pendingSubmissionId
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
