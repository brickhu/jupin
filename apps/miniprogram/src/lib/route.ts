import { ensureAuthed } from './auth'
import { HOME_URL, ROUTES, currentRoute } from './app-routes'
import { COPY } from '../copy/zh-CN'

export { HOME_URL, JOIN_URL, ROUTES, currentRoute, goPublic } from './app-routes'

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
 *
 * ⚠️ 路由表 / 公开跳转（`goPublic`、`currentRoute`）拆在 `lib/app-routes.ts`：
 *    本文件依赖 `auth`（`ensureAuthed`），而 `auth` 也需跳加入页；
 *    若 `auth` 反过来 import 本文件就形成循环依赖，CJS 产物里会拿到被替换前的
 *    空导出对象（用户 2026-12-30 点顶栏「加入」时报 `goPublic is not a function`）。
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
 * ⭐ 开某个**功能页**，并顺手做"别叠两层同样的页"这件事。
 * ⚠️ 页面栈里已经在那一页时**什么都不做**（否则返回要按好几次，见 join.ts 的历史注释）。
 */
export async function goOnce(url: string, route: string): Promise<boolean> {
  if (currentRoute() === route) return false
  return go(url)
}

/** 回上一页；栈空了就回首页（别让用户卡在没有出口的页面上） */
export function back(): void {
  wx.navigateBack({ delta: 1, fail: () => wx.reLaunch({ url: HOME_URL }) })
}
