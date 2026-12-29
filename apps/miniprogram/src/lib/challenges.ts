/**
 * ⭐ 「我」这一块的路由入口 —— 我的挑战 / 参与场次 / 挑战结果。
 *
 * ⚠️ 为什么单独一个模块：**路由常量**只该有一处 ——
 *    用户面板、列表页、朗读页好几处都要用，各写一个字面量，改路径时必漏一个。
 * ⚠️ 路由分层：属于「我」的页面放在 pages/me/ 下（我的挑战 / 参与场次）；
 *    （原竞技场页与竞技档案页已下线，相关内容现在都在首页的弹层里）
 *    它要能被分享、被陌生人打开，不属于任何一个人的私有地盘。
 *
 * ⚠️⚠️ 这里每个函数都**不再自己写 `wx.navigateTo`**，一律走 `lib/route` 的 `go` / `goOnce` ——
 *    受保护页（pages/me/*、朗读页）的身份守卫只在那一个地方（用户 2026-09 定）。
 *    「挑战结果页」是**公开**页（分享链接进来的人也要看得到），故走 `goPublic`。
 */

import { ROUTES, go, goOnce, goPublic } from './route'

/** 「我的挑战」列表页 */
/**
 * ⭐ **成绩单没有自己的展示页**（用户 2026-10-15 定：submission 不支持分享，
 *    "成绩单的展示页直接干掉"）—— 唯一对外的东西是**竞技档案**，
 *    而它就在这句子的竞技场页上。所以"看某一次挑战"= 去**那句子的竞技场**。
 */
/**
 * ⭐ 「用户主页」—— 只读的成绩墙。
 *
 * ⚠️⚠️ 它**刻意不在 pages/me/ 下**，和挑战结果页是同一个理由：
 *    这一页是**对外展示**的（以后要能被别人打开、能分享），
 *    不属于任何一个人的私有地盘。放在 me/ 下面会让人以为"只有我自己能看"。
 * ⚠️ 相应地，「修改资料」（表单、私有）让出了 profile 这个名字，
 *    单独放在 pages/me/edit-user —— 免得两个 profile 页面靠猜。
 */
const PROFILE_HOME_PAGE = '/pages/profile/profile'
/** 页面栈里那一页的 route 写法（无斜杠） */
const PROFILE_HOME_ROUTE = 'pages/profile/profile'

/** 打开「用户主页」—— 同一套去重逻辑（别压两层同样的页） */
export function openProfileHomePage(): void {
  void goOnce(PROFILE_HOME_PAGE, PROFILE_HOME_ROUTE)
}

/** 「连战记录」页（一个月一张日历） */
const STREAK_PAGE = '/pages/me/streak/streak'
const STREAK_ROUTE = 'pages/me/streak/streak'

/** 打开「连战记录」—— 同一套去重逻辑 */
export function openStreakPage(): void {
  void goOnce(STREAK_PAGE, STREAK_ROUTE)
}

/** 「能量」页（余额 + 充值 + 流水） */
const ENERGY_PAGE = '/pages/me/energy/energy'
const ENERGY_ROUTE = 'pages/me/energy/energy'

/**
 * 打开「能量」—— 同一套去重逻辑。
 *
 * ⚠️ 入口有三个，都指向这一页：用户面板名字下面那行「⚡ N」、
 *    朗读页能量不够时的引导、以及「我的主页」。
 */
export function openEnergyPage(): void {
  void goOnce(ENERGY_PAGE, ENERGY_ROUTE)
}

/** ⭐ 「我的饼干」页（余额 + 流水） */
const COOKIES_PAGE = '/pages/me/cookies/cookies'
const COOKIES_ROUTE = 'pages/me/cookies/cookies'

/**
 * 打开「我的饼干」—— 同一套去重逻辑。
 *
 * ⚠️ 入口有两个：用户面板名字下面那行「🍪 N」（与能量**并列**）、
 *    以及「我的主页」的饼干那两行。
 * ⚠️ 与能量页一样走 goOnce：那两处入口指向同一页，
 *    连点两下不该压出两层一样的页面（返回时要按两次）。
 */
export function openCookiesPage(): void {
  void goOnce(COOKIES_PAGE, COOKIES_ROUTE)
}

/** ⭐ 「积分」详情页（总数 + 只增流水）—— 入口在用户面板统计卡第一格（积分） */
const POINTS_PAGE = '/pages/me/points/points'
const POINTS_ROUTE = 'pages/me/points/points'

/** 打开「积分」详情页 —— 与能量 / 饼干同一套去重逻辑 */
export function openPointsPage(): void {
  void goOnce(POINTS_PAGE, POINTS_ROUTE)
}

/**
 * ⭐ 「单词统计」页（prd §7.15）—— 用户面板菜单入口。
 *    路径取 `ROUTES.wordStats`（统一路由表）；在 pages/me/ 下 ⇒ 自动过身份门禁。
 */
export function openWordStatsPage(): void {
  void goOnce(ROUTES.wordStats.url, ROUTES.wordStats.route)
}

/**
 * ⭐ 「通知中心」（prd §7.13）—— 首页浏览态底部的「N 条未读」入口进来。
 * ⚠️ 路径取 ROUTES.notifications（统一路由表）；在 pages/me/ 下 ⇒ 自动过身份门禁（goOnce）。
 */
export function openNotificationsPage(): void {
  void goOnce(ROUTES.notifications.url, ROUTES.notifications.route)
}

/** 「参与场次」列表页 */
const PARTICIPATIONS_PAGE = '/pages/me/participations/participations'
/** 页面栈里那一页的 route 写法（无斜杠） */
const PARTICIPATIONS_ROUTE = 'pages/me/participations/participations'

/** 打开「参与场次」—— 同一套去重逻辑（别压两层同样的页） */
export function openParticipationsPage(): void {
  void goOnce(PARTICIPATIONS_PAGE, PARTICIPATIONS_ROUTE)
}
/** 「我的收藏」列表页 */
const COLLECTION_PAGE = '/pages/me/collection/collection'
const COLLECTION_ROUTE = 'pages/me/collection/collection'

/** 打开「我的收藏」—— 与上面同一套去重逻辑（别压两层同样的页） */
export function openCollectionPage(): void {
  void goOnce(COLLECTION_PAGE, COLLECTION_ROUTE)
}

/**
 * ⭐ 「生词本」页（prd §7.12）。
 *
 * ⚠️ 路径取 `ROUTES.vocab`，不再另写一份字面量 —— 与复习页共用同一张路由表。
 * ⚠️ 它在 `pages/me/` 下 ⇒ 自动过 `goOnce` 的身份门禁。
 */
export function openVocabPage(): void {
  void goOnce(ROUTES.vocab.url, ROUTES.vocab.route)
}
