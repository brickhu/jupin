import { ensureAuthed } from './auth'
import { COPY } from '../copy/zh-CN'

/**
 * ⭐⭐⭐ **全站唯一的跳页入口**（用户 2026-09 定）。
 *
 * 为什么要有这一层：每条 `wx.navigateTo({ url: ... })` 都是一次"我要用某个页面"的
 * 声明，而**有些页面离了账号根本用不了**（详见下面 PROTECTED）。把守卫写在各页面里，
 * 必然出现"这页拦了、那页忘了"，而忘了的表现不是报错 —— 是用户读了一分钟、
 * 提交时才发现成绩没有主人（uid=0 时那条 `users` 行压根还没建）。
 *
 * 所以这里把两件事收成一处：
 *   ① **所有**带页面的跳转都写成 `go('/pages/…')` / `replace('/pages/…')`；
 *   ② 受保护页由 `ensureAuthed()` 统一拦，三种结局（见 lib/auth）：
 *        已加入 → 放行；**未加入（服务端明确说认不出）→ 跳加入页**；
 *        没问到（断网 / 后端没起来）→ 不放行、**也不跳加入页**（提示重试）。
 *
 * ⚠️ 不受保护的页（**故意**列在这里，别顺手加进去）：
 *   · `/pages/join/join`      —— 它就是"没账号"时的去处，`ensureAuthed` 不拦它（会死循环）；
 *                                已加入的人打开时由 `lib/profile-entry` 的入口守卫替换到修改资料页；
 *   · `/pages/index/index`    —— 首页公开（服务端那侧也刻意不加鉴权，见 index.ts 的说明）；
 *   · `/pages/profile/profile`     —— 别人（以及我自己）的成绩墙，公开。
 *   这几者里凡是**真的要写数据**的动作（收藏、提交、改资料），在动作那一处单独要身份 ——
 *   门禁画在"动作"上，而不是画在"页面"上，这样匿名浏览永远打得开。
 */

/** 受保护页的 route 前缀（带斜杠的 url 形式）—— 判据只有这一处 */
const PROTECTED = [
  /**
   * ⚠️ 「朗读页」曾经在这个清单里 —— 那一页已**整体废弃**（2026-10）：
   *    参与改成"首页 / 详情页**原地**弹录音面板"（见 pages/index/player-controller.ts）。
   *    ⇒ 门禁画在**动作**上：录音随便录（纯本地），**提交**那一下过 ensureAuthed。
   */
  '/pages/me/',
  '/pages/me/edit-user/edit-user',
  '/pages/personal-best/',
]

/**
 * ⭐ **路径常量与 route 名都在这里**（用户 2026-09 定：路由只该有一处）。
 *    url   = 带斜杠，给 wx.navigateTo 用；
 *    route = 不带斜杠，用来比对 getCurrentPages()（判"是不是已经在这一页"）。
 * ⚠️ 新增页面时**只改这一张表** —— 别在页面里另写一个字面量（改路径时必漏一个）。
 */
export const ROUTES = {
  home: { url: '/pages/index/index', route: 'pages/index/index' },
  /**
   * ⭐ 标签浏览（二级页，开 Skyline）：首页分类面板点一个标签进来。
   * ⚠️ 打开它**不用 go()**：选中的句子要经 EventChannel 回传首页（pick），
   *    go() 没有这条入口；路径仍取这里的常量。
   */
  tag: { url: '/pages/tag/tag', route: 'pages/tag/tag' },
  /**
   * ⭐ 句子搜索（二级页）：首页分类面板的搜索按钮进来。
   * ⚠️ 入口不能用 go()：打开成功后要在 navigateTo 的 success 回调里收起分类面板；
   *    路径仍取这里的常量。
   */
  search: { url: '/pages/search/index', route: 'pages/search/index' },
  join: { url: '/pages/join/join', route: 'pages/join/join' },
  profileEdit: { url: '/pages/me/edit-user/edit-user', route: 'pages/me/edit-user/edit-user' },
  profileHome: { url: '/pages/profile/profile', route: 'pages/profile/profile' },
  /** ⭐ 排行榜（独立页；首页点「N 人朗读」/名次进来） */
  leaderboard: { url: '/pages/leaderboard/leaderboard', route: 'pages/leaderboard/leaderboard' },
  /** ⭐ 最新参与（排行榜底部入口；本句的最新参与者动态，带 articleId） */
  leaderboardNewest: { url: '/pages/leaderboard/newest', route: 'pages/leaderboard/newest' },
  /** ⭐ 全站排行榜 = 用户积分榜（分类面板「排行榜」入口；周榜 / 月榜 / 总榜可切换） */
  topPlayers: { url: '/pages/topplayer/index', route: 'pages/topplayer/index' },
  /**
   * ⭐ 句子详情（二级页，**只读**）：首页浏览态动作排的「查看句子详情」进来。
   * ⚠️ 它**不在** PROTECTED 里：内容本来就是公开的（游客也能看句库），
   *    这一页不写任何数据，因此不需要先过身份门禁。
   */
  sentence: { url: '/pages/sentence/index', route: 'pages/sentence/index' },
  /**
   * ⭐ **最佳战绩**（二级页；点已参与句子的「最佳战绩」胶囊 / confirm 确认成功后跳）。
   * ⚠️ 它**在 PROTECTED 里**：读的是我自己的参与记录，未加入时没有战绩可看。
   * ⚠️ 打开它**不用 go()**：确认成功那一路要在 `navigateTo` 的 complete 里弹饼干 toast
   *    （先弹再跳会被页面切换吞掉），见首页的 openBestPage。路径仍取这里的常量。
   */
  personalBest: { url: '/pages/personal-best/index', route: 'pages/personal-best/index' },
  participations: {
    url: '/pages/me/participations/participations',
    route: 'pages/me/participations/participations',
  },
  collection: { url: '/pages/me/collection/collection', route: 'pages/me/collection/collection' },
  /** ⭐ 生词本（二级页；用户面板菜单进来） */
  vocab: { url: '/pages/me/vocab/vocab', route: 'pages/me/vocab/vocab' },
  /** ⭐ 生词列表（二级页；生词本首页底部「已添加 N 个生词」进来） */
  vocabList: { url: '/pages/me/vocab-list/vocab-list', route: 'pages/me/vocab-list/vocab-list' },
  /** ⭐ 生词复习卡（二级页；生词本页的「复习生词」进来） */
  vocabReview: {
    url: '/pages/me/vocab-review/vocab-review',
    route: 'pages/me/vocab-review/vocab-review',
  },
  streak: { url: '/pages/me/streak/streak', route: 'pages/me/streak/streak' },
  /** ⭐ 补签页（录音前检测到断档，确认后进入） */
  makeup: { url: '/pages/me/makeup/makeup', route: 'pages/me/makeup/makeup' },
  /** ⭐ 整段修复结算页（连战日历 → 快速修复 / 点漏读日） */
  streakRepair: { url: '/pages/me/repair/repair', route: 'pages/me/repair/repair' },
  energy: { url: '/pages/me/energy/energy', route: 'pages/me/energy/energy' },
  /** ⭐ 能量流水（独立页；能量页底部入口进来，用户 2026-12-18） */
  energyLedger: { url: '/pages/me/energy/ledger', route: 'pages/me/energy/ledger' },
  /** ⭐ 积分详情（独立页；用户面板统计卡第一格「积分」进来） */
  points: { url: '/pages/me/points/points', route: 'pages/me/points/points' },
  /** ⭐ 单词统计（独立页；用户面板菜单「单词统计」进来，prd §7.15） */
  wordStats: { url: '/pages/me/word-stats/word-stats', route: 'pages/me/word-stats/word-stats' },
  /** ⭐ 通知中心（独立页；首页浏览态底部「N 条未读」入口进来，prd §7.13） */
  notifications: {
    url: '/pages/me/notifications/notifications',
    route: 'pages/me/notifications/notifications',
  },
} as const

/** 加入页 —— 认不出身份时统一落到这里（用户 2026-09 定的去处） */
export const JOIN_URL = ROUTES.join.url
/** 首页 */
export const HOME_URL = ROUTES.home.url

function isProtected(url: string): boolean {
  const path = url.split('?')[0] ?? ''
  return PROTECTED.some((p) => path === p || path.startsWith(p))
}

/**
 * ⭐ 跳到一个页面（`wx.navigateTo` 的唯一替代）。
 *
 * @returns 真跳走了 → true；被 auth 拦下（已经改跳加入页）→ false
 *
 * ⚠️ 守卫失败时**不再跳原页面**：`ensureAuthed()` 已经把用户送到加入页了，
 *    这时候再跳一次原页会把他从加入页弹走（那正是我们最不想要的）。
 */
export async function go(url: string): Promise<boolean> {
  if (isProtected(url)) {
    const auth = await ensureAuthed()
    // ⚠️ 'not-joined'：auth 已经把人送到加入页了（别再跳原页，会把他从加入页弹走）； 
    //    'unknown'：没问到 —— 也**不跳**（否则等于放一个没有归属的录音进去读）
    if (auth !== 'joined') return false
  }
  wx.navigateTo({ url, fail: () => wx.reLaunch({ url }) })
  return true
}

/** ⭐ 替换当前页（`wx.redirectTo` 的唯一替代）—— 守卫口径与 go() 完全一致 */
export async function replace(url: string): Promise<boolean> {
  if (isProtected(url)) {
    const auth = await ensureAuthed()
    if (auth !== 'joined') return false
  }
  wx.redirectTo({ url, fail: () => wx.reLaunch({ url }) })
  return true
}

/**
 * ⭐⭐ **回到首页，并把首页锁到某一句**（「我读过的 / 我收藏的」点一条走这里）。
 *
 * ## 做法：一条**带参数的 URL**
 *
 *   `/pages/index/index?articleId=<id>`
 *
 * ⚠️⚠️ 这里**不用**"内存投递 + 返回时消费"那套（曾经用过，见 git 历史）：
 *    · `navigateBack` **没法给上一页传参**，于是只能搞个一次性投递箱；
 *    · 而首页不在栈里时会 `reLaunch` ⇒ 新实例 `onLoad` 与 `onShow` 抢着加载，
 *      投递被 `loadFirst` 的 `resetFeed()` 冲掉 —— "点了收藏里的句子却停在推荐流第一句"。
 * ⇒ 锁定就是**重新打开首页并带上 articleId**：`onLoad` 读参数、直接 `loadLocked`，
 *    一条链路，没有并发，也不需要任何跨页面状态。
 *
 * ⚠️ 用 `reLaunch` 而不是 `navigateBack`：既然要重建这一屏，就把栈也整理干净
 *    （用户点的是"回首页看这一句"，不是"退回去再滑"）。
 */
export function backToHome(articleId?: string | null): void {
  const url = articleId
    ? HOME_URL + '?articleId=' + encodeURIComponent(articleId)
    : HOME_URL
  wx.reLaunch({ url })
}

/**
 * ⭐ 打开句子搜索二级页（分类面板的搜索按钮进来）。
 *
 * ⚠️ `onOpened` **只在 navigateTo 的 success 回调里**调用 —— 首页在那里收起分类面板
 *    （用户 2026-12-14 定：打开成功才隐藏；失败时面板留在原地）。
 * ⚠️ 不走 `go()`：go 没有 success 回调，而这里的时序是需求的一部分。
 */
export function openSearchPage(onOpened: () => void): void {
  wx.navigateTo({
    url: ROUTES.search.url,
    success: () => onOpened(),
    fail: () => wx.showToast({ title: COPY.messages.lib.route.failTitle, icon: 'none' }),
  })
}

/**
 * ⭐ 去一个**公开**页（首页 / 加入页 / 竞技场 / 挑战详情 / 成绩墙）——
 * 名字不同是为了让"这一跳不需要身份"在代码里看得见（读的人不用去查表）。
 *
 * ⚠️ `once` 传 true 时**已经在那一页就不再压一层**（否则返回要按好几次）。
 *    加入页 / 修改资料页用得到它 —— 它们可能被反复触发（auth 每次拦下都会跳加入页）。
 */
export function goPublic(url: string, once = false): void {
  if (once && currentRoute() === url.split('?')[0]?.slice(1)) return
  wx.navigateTo({ url, fail: () => wx.reLaunch({ url }) })
}

/**
 * ⭐ 开某个**功能页**，并顺手做"别叠两层同样的页"这件事。
 * ⚠️ 页面栈里已经在那一页时**什么都不做**（否则返回要按好几次，见 join.ts 的历史注释）。
 */
export async function goOnce(url: string, route: string): Promise<boolean> {
  if (currentRoute() === route) return false
  return go(url)
}

/**
 * ⭐ 我此刻在哪一页（route 形式，无斜杠）—— 判"已经在那一页了"只走这一处。
 * ⚠️ 小程序里没有别的可靠来源：读页面栈是唯一办法。
 */
export function currentRoute(): string {
  const stack = getCurrentPages()
  const current = stack[stack.length - 1] as { route?: string } | undefined
  return current?.route ?? ''
}

/** 回上一页；栈空了就回首页（别让用户卡在没有出口的页面上） */
export function back(): void {
  wx.navigateBack({ delta: 1, fail: () => wx.reLaunch({ url: HOME_URL }) })
}
