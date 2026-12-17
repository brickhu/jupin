import * as me from './store'
import type { SessionState } from './store'
import { ROUTES, replace } from './route'

/**
 * ⭐ 加入页 / 修改资料页的入口互斥：
 *    · 已加入的用户打开加入页 → 直接替换为修改资料页；
 *    · 未加入的用户打开修改资料页 → 直接替换为加入页。
 *
 * ⚠️ 只有 `session === 'ready'`（服务端给过明确答复）才下结论：
 *    pending 时等 store 广播；unknown（没问到）时不动 —— 不能因为一次断网
 *    把老用户推去加入页（与 lib/auth 的三态口径一致）。
 * ⚠️ 第一次得到 ready 后就停止观察：加入成功会让 userInfo 变成非空，
 *    那之后不能把正在成功回首页的加入页又跳去修改资料页。
 * ⚠️ 跳转用 replace（redirectTo），不是 navigateTo —— 不在栈里留下错误入口，
 *    否则加入页返回会回到修改资料页，再被拦截成循环。
 */

export type ProfileEntryPage = 'join' | 'edit'

const TARGET_URL: Record<ProfileEntryPage, string> = {
  join: ROUTES.join.url,
  edit: ROUTES.profileEdit.url,
}

/** 纯决策：该页在服务端已明确身份后应该转到哪一页；留在原页返回 null */
export function profileEntryTarget(
  page: ProfileEntryPage,
  session: SessionState,
  joined: boolean,
): ProfileEntryPage | null {
  if (session !== 'ready') return null
  if (page === 'join') return joined ? 'edit' : null
  return joined ? null : 'join'
}

interface EntryGuard {
  unsub: (() => void) | null
  done: boolean
}

const guards = new WeakMap<object, EntryGuard>()

function settle(page: ProfileEntryPage, guard: EntryGuard): void {
  if (guard.done) return
  const st = me.getState()
  if (st.session !== 'ready') return

  // 第一次明确答复就定案；先退订，之后本次加入成功不再触发入口跳转
  guard.done = true
  guard.unsub?.()
  guard.unsub = null

  const target = profileEntryTarget(page, st.session, me.hasJoined())
  if (target) void replace(TARGET_URL[target])
}

/** 页面 onLoad / onShow 调用：当前已明确则立刻判断，否则等下次 session 转 ready */
export function syncProfileEntryGuard(host: object, page: ProfileEntryPage): void {
  let guard = guards.get(host)
  if (!guard) {
    guard = { unsub: null, done: false }
    guards.set(host, guard)
  }
  if (guard.done) return

  settle(page, guard)
  if (guard.done || guard.unsub) return
  guard.unsub = me.subscribe(() => settle(page, guard))
}

/** 页面 onUnload 调用：退订并丢掉这次页面实例的守卫 */
export function stopProfileEntryGuard(host: object): void {
  const guard = guards.get(host)
  if (!guard) return
  guard.unsub?.()
  guards.delete(host)
}
