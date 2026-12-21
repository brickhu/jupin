import {
  fetchCookieLeaderboard,
  fetchParticipationLeaderboard,
  fetchStreakLeaderboard,
} from '../../lib/api/client'
import { attachAvatarSrc } from '../../lib/avatar'
import { navPadTop, notifyNavScroll } from '../../lib/nav'
import { ROUTES, go } from '../../lib/route'
import {
  SITE_LEADERBOARD_TABS,
  cookieLeaderboardRows,
  participationLeaderboardRows,
  streakLeaderboardRows,
  type SiteLeaderboardKind,
  type SiteLeaderboardRowView,
} from '../../lib/site-leaderboard-view'

/**
 * ⭐ **全站排行榜**（Figma `1569:6459`，`pages/topplayer/index`）—— 公开页。
 *
 * 入口：首页分类面板「其它」里的「排行榜」。
 * 顶部三个榜单互相切换，各自取对应公开接口：
 *   · 🔥 连战最久  → `GET /api/leaderboards/streak`
 *   · 📖 参与最多  → `GET /api/leaderboards/participation`
 *   · 🍪 饼干最多  → `GET /api/leaderboards/cookies`
 *
 * ⚠️ 每一榜的结果在页面会话内缓存：切回已看过的榜立刻显示，不重复打接口；
 *    切榜时用 generation 作废还在飞的旧请求，避免慢响应覆盖当前榜。
 * ⚠️ 昵称 / 头像 / 指标值全部来自服务端；端侧只做展示映射（lib/site-leaderboard-view.ts）。
 * ⚠️ 页面公开、不要求身份；点一行进该用户主页（个人主页本身也是公开页）。
 */

/** 一次取前 100 名（接口上限 100） */
const PAGE_LIMIT = 100
const DEFAULT_KIND: SiteLeaderboardKind = 'streak'

interface BoardCache {
  rows: SiteLeaderboardRowView[]
  total: number
}

function isKind(v: unknown): v is SiteLeaderboardKind {
  return v === 'streak' || v === 'participation' || v === 'cookies'
}

function emptyTextOf(kind: SiteLeaderboardKind): string {
  return SITE_LEADERBOARD_TABS.find((t) => t.key === kind)?.emptyText ?? '榜上还没有人'
}

async function fetchBoard(
  kind: SiteLeaderboardKind,
): Promise<{ rows: SiteLeaderboardRowView[]; total: number }> {
  if (kind === 'participation') {
    const res = await fetchParticipationLeaderboard(PAGE_LIMIT)
    const withAvatars = await attachAvatarSrc(res.items)
    return { rows: participationLeaderboardRows(withAvatars), total: res.total }
  }
  if (kind === 'cookies') {
    const res = await fetchCookieLeaderboard(PAGE_LIMIT)
    const withAvatars = await attachAvatarSrc(res.items)
    return { rows: cookieLeaderboardRows(withAvatars), total: res.total }
  }
  const res = await fetchStreakLeaderboard(PAGE_LIMIT)
  const withAvatars = await attachAvatarSrc(res.items)
  return { rows: streakLeaderboardRows(withAvatars), total: res.total }
}

Page({
  data: {
    navTop: 0,
    tabs: SITE_LEADERBOARD_TABS,
    active: DEFAULT_KIND as SiteLeaderboardKind,
    loading: true,
    error: '',
    rows: [] as SiteLeaderboardRowView[],
    total: 0,
    emptyText: emptyTextOf(DEFAULT_KIND),
  },

  /** 每张榜的会话缓存（key 是榜单 kind） */
  boards: {} as Partial<Record<SiteLeaderboardKind, BoardCache>>,
  /** 请求代数：切榜 / 重试后，旧响应作废 */
  generation: 0,

  onLoad(query: Record<string, string | undefined>) {
    this.setData({ navTop: navPadTop() })
    const initial: SiteLeaderboardKind = isKind(query?.kind) ? query.kind : DEFAULT_KIND
    void this.loadBoard(initial)
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  /** 顶部榜单切换：有缓存立刻切；没缓存就拉对应的接口 */
  onTabTap(e: WechatMiniprogram.CustomEvent) {
    const kind = (e.currentTarget as { dataset?: { kind?: string } } | undefined)?.dataset?.kind
    if (!isKind(kind)) return
    if (kind === this.data.active && !this.data.error) return
    this.setData({ active: kind, emptyText: emptyTextOf(kind), error: '' })
    const cached = this.boards[kind]
    if (cached) {
      this.generation += 1
      this.setData({ loading: false, rows: cached.rows, total: cached.total })
      return
    }
    void this.loadBoard(kind)
  },

  async loadBoard(kind: SiteLeaderboardKind) {
    const generation = ++this.generation
    this.setData({
      active: kind,
      loading: true,
      error: '',
      rows: [],
      total: 0,
      emptyText: emptyTextOf(kind),
    })
    try {
      const board = await fetchBoard(kind)
      if (generation !== this.generation) return
      this.boards[kind] = board
      this.setData({ loading: false, error: '', rows: board.rows, total: board.total })
    } catch (err) {
      if (generation !== this.generation) return
      this.setData({ loading: false, error: (err as Error).message || '排行榜加载失败' })
    }
  },

  onRetry() {
    const kind = this.data.active
    delete this.boards[kind]
    void this.loadBoard(kind)
  },

  /** 点一行 → 那个用户的主页（公开页） */
  onRowTap(e: WechatMiniprogram.CustomEvent) {
    const userId = Number(
      (e.currentTarget as { dataset?: { userId?: number | string } } | undefined)?.dataset?.userId,
    )
    if (!Number.isFinite(userId) || userId <= 0) return
    void go(ROUTES.profileHome.url + '?u=' + userId)
  },
})
