/**
 * ⭐ **路由常量与无身份门禁的公开跳转**。
 *
 * ⚠️ 本文件**绝不能 import `lib/auth` 或 `lib/route`**：
 *    `auth.ts` 要跳加入页（`goPublic` / `JOIN_URL`），而 `route.ts` 又要
 *    `ensureAuthed` —— 两边直接互相 import 会形成循环依赖。
 *    小程序产物是 CommonJS：若 route 先加载，auth 拿到的 route 导出还是
 *    被替换前的旧空对象，运行时表现为 `(0, f.goPublic) is not a function`
 *    （用户 2026-12-30 点顶栏「加入」时踩到）。
 *    ⇒ 双向共用的部分留在本文件，auth / route 各自只依赖它，依赖图保持有向无环。
 *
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
  /** ⭐ 审核账号密码登录（仅配置了 REVIEW_LOGIN_* 的 prod 可用） */
  reviewLogin: { url: '/pages/join/login', route: 'pages/join/login' },
  /** ⭐ 录音采集协议（公开二级页；加入页的协议标题打开它） */
  voiceAgreement: { url: '/pages/legal/voice', route: 'pages/legal/voice' },
  profileEdit: { url: '/pages/me/edit-user/edit-user', route: 'pages/me/edit-user/edit-user' },
  profileHome: { url: '/pages/profile/profile', route: 'pages/profile/profile' },
  /** ⭐ 排行榜（独立页；首页点「N 人朗读」/名次进来） */
  leaderboard: { url: '/pages/leaderboard/leaderboard', route: 'pages/leaderboard/leaderboard' },
  /** ⭐ 最新参与（排行榜底部入口；本句的最新参与者动态，带 articleId） */
  leaderboardNewest: { url: '/pages/leaderboard/newest', route: 'pages/leaderboard/newest' },
  /** ⭐ 经验排行榜 = 用户积分榜（分类面板「经验排行榜」入口；日榜 / 周榜 / 月榜 / 总榜可切换） */
  topPlayers: { url: '/pages/topplayer/index', route: 'pages/topplayer/index' },
  /**
   * ⭐ 句子详情（二级页，**只读**）：首页浏览态动作排的「查看句子详情」进来。
   * ⚠️ 它**不在**受保护清单里：内容本来就是公开的（游客也能看句库），
   *    这一页不写任何数据，因此不需要先过身份门禁。
   */
  sentence: { url: '/pages/sentence/index', route: 'pages/sentence/index' },
  /**
   * ⭐ **最佳战绩**（二级页；点已参与句子的「最佳战绩」胶囊 / confirm 确认成功后跳）。
   * ⚠️ 它**在受保护清单里**：读的是我自己的参与记录，未加入时没有战绩可看。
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
  /** ⭐ 生词列表（生词本首页底部「已添加 N 个生词」进来） */
  vocabList: { url: '/pages/me/vocab-list/vocab-list', route: 'pages/me/vocab-list/vocab-list' },
  /** ⭐ 生词复习卡（生词本页的「复习生词」进来） */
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
  /** ⭐ 订单中心（微信审核要求的主 path，不带参数） */
  orders: { url: '/pages/me/orders/orders', route: 'pages/me/orders/orders' },
} as const

/** 加入页 —— 认不出身份时统一落到这里（用户 2026-09 定的去处） */
export const JOIN_URL = ROUTES.join.url
/** 首页 */
export const HOME_URL = ROUTES.home.url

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
 * ⭐ 我此刻在哪一页（route 形式，无斜杠）—— 判"已经在那一页了"只走这一处。
 * ⚠️ 小程序里没有别的可靠来源：读页面栈是唯一办法。
 */
export function currentRoute(): string {
  const stack = getCurrentPages()
  const current = stack[stack.length - 1] as { route?: string } | undefined
  return current?.route ?? ''
}
