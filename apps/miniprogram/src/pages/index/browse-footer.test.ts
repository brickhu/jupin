import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const strip = (p: string) =>
  read(p)
    .split('\n')
    .filter((l) => {
      const t = l.trim()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')
const CONTROLLER = strip('./player-controller.ts')

/**
 * ⭐ 未加入用户的首页浏览态底部（用户 2026-12-30 反馈）：
 *    冷启动身份解析与句子加载有先后，底部不能因此时隐时现；
 *    身份解析成「未加入」后要重新计算当前句的参与态。
 */
describe('首页浏览态底部 · 未加入用户的参与态', () => {
  it('未加入（session ready 且无 userInfo）直接视为这一句未参与，账号已加入标记同步写入', () => {
    expect(CONTROLLER).toContain('participationReadyOf({')
    expect(CONTROLLER).toContain('session: st.session')
    expect(CONTROLLER).toContain('accountJoined,')
  })

  it('身份解析结果（session / uid）变化时重算当前句，并在卸载时退订', () => {
    expect(CONTROLLER).toContain('me.subscribe(')
    expect(CONTROLLER).toContain('identityKey = identityKeyOf()')
    expect(CONTROLLER).toContain('ensureParticipation([id])')
    expect(CONTROLLER).toContain('patchCurrent(id)')
    expect(CONTROLLER).toContain('unsubMe?.()')
  })

  it('⭐ 从二级页返回只恢复界面，不无条件重拉参与 / 统计，避免底部条先消失再恢复', () => {
    const start = CONTROLLER.indexOf('  function onShow(): void {')
    const end = CONTROLLER.indexOf('  function onHide(): void {', start)
    const onShow = CONTROLLER.slice(start, end)
    expect(onShow).toContain('resetMicPermissionCache()')
    expect(onShow).not.toContain('refreshParticipationAuthoritative')
    expect(onShow).not.toContain('refreshSecondary')
    expect(onShow).not.toContain('patchCurrent')
  })
})
