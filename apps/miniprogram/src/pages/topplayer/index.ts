import { fetchPointsLeaderboard } from '../../lib/api/client'
import { attachAvatarSrc } from '../../lib/avatar'
import { navPadTop, notifyNavScroll } from '../../lib/nav'
import { ROUTES, go } from '../../lib/route'
import {
  SITE_LEADERBOARD_TABS,
  pointsLeaderboardRows,
  type SiteLeaderboardPeriod,
  type SiteLeaderboardRowView,
} from './lib/site-leaderboard-view'
import { COPY } from '../../copy/zh-CN'

/**
 * ⭐ **经验排行榜 = 用户积分榜**（`pages/topplayer/index`）—— 公开页。
 *
 * 入口 / 导航标题：经验排行榜（首页分类面板「其它」里进入）。
 * 顶部四个榜单互相切换，都走同一个公开接口 `GET /api/leaderboards/points?period=`：
 *   · 日榜 → 北京时间今天 00:00 起获得的积分
 *   · 周榜 → 北京时间本周（周一 00:00 起）获得的积分
 *   · 月榜 → 北京时间本月（1 日 00:00 起）获得的积分
 *   · 总榜 → 全部时间累计积分
 * ⚠️ 排序 / 时间窗 / 积分归属时刻全在服务端（services/site-rankings.ts）；
 *    端侧只做展示映射（pages/topplayer/lib/site-leaderboard-view.ts）。
 * ⚠️ 句子内的金句榜（pages/leaderboard）按该句最佳成绩排，与这个全站用户榜无关。
 * ⚠️ 每一榜的结果在页面会话内缓存：切回已看过的榜立刻显示，不重复打接口；
 *    切榜时用 generation 作废还在飞的旧请求，避免慢响应覆盖当前榜。
 * ⚠️ 昵称 / 头像 / 积分值全部来自服务端；页面公开、不要求身份；点一行进该用户主页。
 */

/** 一次取前 100 名（接口上限 100） */
const PAGE_LIMIT = 100
const DEFAULT_PERIOD: SiteLeaderboardPeriod = 'day'

interface BoardCache {
  rows: SiteLeaderboardRowView[]
  total: number
}

function isPeriod(v: unknown): v is SiteLeaderboardPeriod {
  return v === 'day' || v === 'week' || v === 'month' || v === 'total'
}

function emptyTextOf(period: SiteLeaderboardPeriod): string {
  return SITE_LEADERBOARD_TABS.find((t) => t.key === period)?.emptyText ?? COPY.messages.common.noPointsYet
}

function hintTextOf(period: SiteLeaderboardPeriod): string {
  return SITE_LEADERBOARD_TABS.find((t) => t.key === period)?.hintText ?? ''
}

async function fetchBoard(
  period: SiteLeaderboardPeriod,
): Promise<{ rows: SiteLeaderboardRowView[]; total: number }> {
  const res = await fetchPointsLeaderboard(period, PAGE_LIMIT)
  const withAvatars = await attachAvatarSrc(res.items)
  return { rows: pointsLeaderboardRows(withAvatars), total: res.total }
}

Page({
  data: {
    copy: COPY.pages.topplayerIndex,
    navTop: 0,
    tabs: SITE_LEADERBOARD_TABS,
    active: DEFAULT_PERIOD as SiteLeaderboardPeriod,
    hintText: hintTextOf(DEFAULT_PERIOD),
    loading: true,
    error: '',
    rows: [] as SiteLeaderboardRowView[],
    total: 0,
    emptyText: emptyTextOf(DEFAULT_PERIOD),
  },

  /** 每张榜的会话缓存（key 是榜单 period） */
  boards: {} as Partial<Record<SiteLeaderboardPeriod, BoardCache>>,
  /** 请求代数：切榜 / 重试后，旧响应作废 */
  generation: 0,

  onLoad(query: Record<string, string | undefined>) {
    this.setData({ navTop: navPadTop() })
    const initial: SiteLeaderboardPeriod = isPeriod(query?.period) ? query.period : DEFAULT_PERIOD
    void this.loadBoard(initial)
  },

  onPageScroll(e: WechatMiniprogram.Page.IPageScrollOption) {
    notifyNavScroll(this, e.scrollTop)
  },

  /** 顶部榜单切换：有缓存立刻切；没缓存就拉对应的接口 */
  onTabTap(e: WechatMiniprogram.CustomEvent) {
    const period = (e.currentTarget as { dataset?: { period?: string } } | undefined)?.dataset?.period
    if (!isPeriod(period)) return
    if (period === this.data.active && !this.data.error) return
    this.setData({
      active: period,
      hintText: hintTextOf(period),
      emptyText: emptyTextOf(period),
      error: '',
    })
    const cached = this.boards[period]
    if (cached) {
      this.generation += 1
      this.setData({ loading: false, rows: cached.rows, total: cached.total })
      return
    }
    void this.loadBoard(period)
  },

  async loadBoard(period: SiteLeaderboardPeriod) {
    const generation = ++this.generation
    this.setData({
      active: period,
      hintText: hintTextOf(period),
      loading: true,
      error: '',
      rows: [],
      total: 0,
      emptyText: emptyTextOf(period),
    })
    try {
      const board = await fetchBoard(period)
      if (generation !== this.generation) return
      this.boards[period] = board
      this.setData({ loading: false, error: '', rows: board.rows, total: board.total })
    } catch (err) {
      if (generation !== this.generation) return
      this.setData({ loading: false, error: (err as Error).message || COPY.messages.pages.topplayerIndex.loadBoard })
    }
  },

  onRetry() {
    const period = this.data.active
    delete this.boards[period]
    void this.loadBoard(period)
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
