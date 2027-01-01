import { HOME_URL, JOIN_URL, ROUTES, goOnce, goPublic } from './route'

/** 「加入句拼」页（带斜杠）—— 常量住在 lib/route 的 ROUTES 表里 */
export const JOIN_PAGE = JOIN_URL
/** 「修改资料」页 —— 已经加入过的人改资料走这一页（昵称/头像/性别/年龄/简介） */
export const PROFILE_PAGE = ROUTES.profileEdit.url
/** 兜底回首页 */
export const HOME_PAGE = HOME_URL

/**
 * ⭐ 加入成功后的去向：页面栈有上一页 ⇒ `back` 返回来源页；没有上一页才 `home` 兜底。
 *
 * ⚠️ 不能非首页就 reLaunch：从首页录完音被拦去加入页要保留未提交录音与现场；
 *    从句子详情 / 个人主页 / 排行榜等二级页加入的，也要回到刚才那一页继续操作。
 *    reLaunch 会卸载整个页面栈，只有在没有上一页（或 navigateBack 失败）时才用。
 */
export function joinSuccessReturnMode(
  pages: ReadonlyArray<{ route?: string }>,
): 'back' | 'home' {
  return pages.length >= 2 ? 'back' : 'home'
}

/**
 * ⭐ 身份检查的**唯一实现**现在住在 `lib/auth.ts`，跳页的唯一入口住在 `lib/route.ts`。
 *    这里把几个入口转出去 —— 老调用点（user-sheet / join 页 / profile-form）不用改
 *    import 路径，但**实现只有一份**（用户 2026-09 定的：不许再叠重复的函数）。
 *
 * ⚠️ `refreshMe` 也一并转出去：它现在回答的是「我加入了没有」（三态），
 *    实现就在 auth.ts（见那里的 `MeFetchResult`）。
 */
export { isAuthed, ensureAuthed, requireIdentity, refreshMe } from './auth'
export { go, replace, goPublic, goOnce, back, JOIN_URL, HOME_URL } from './route'

/**
 * ⭐ 跳到「加入句拼」页 —— **注册的发生地**。
 *
 * ⚠️⚠️ 它才是这个产品里"注册"的入口（用户 2026-09 定：注册不能自动）。
 *    账号（openid）是静默拿到的，但 `users` 那一行**只有用户在这一页按下
 *    「确认加入」才会建出来**（见 components/profile-form 的 register 模式）。
 *    ⇒ 不加入 = 只能只读浏览：挑战、能量、参与记录、收藏都用不了。
 * ⚠️ 它是**公开页**：auth 拦下之后统一落到这里，所以这里绝不能走带守卫的 go()。
 * ⚠️ 已加入的人打开加入页时，页面自己的入口守卫会把它 replace 成修改资料页。
 */
export function openJoinPage(): void {
  // ⚠️ once=true：已经是那一页就不再压一层
  goPublic(JOIN_URL, true)
}

/**
 * ⭐ 跳到「修改资料」页 —— 用户面板里那个「修改」。
 *
 * ⚠️⚠️ 它**不能**复用 openJoinPage：已经加入的人再去"加入"一次，
 *    看到的是「加入句拼 / 确认加入」—— 那一瞬间他会以为自己的账号没了。
 *    两个页面的表单是同一个组件，但**说法**必须不同（见 pages/me/edit-user/edit-user.wxml）。
 */
export function openProfilePage(): void {
  void goOnce(PROFILE_PAGE, ROUTES.profileEdit.route)
}
