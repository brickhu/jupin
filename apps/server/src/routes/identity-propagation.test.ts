import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * ⭐⭐ **身份要传到该到的地方** —— 由机器守（2026-09 定）。
 *
 * 这一类缺陷很难在测试里跑出来（都要并发/多用户/公开链接才能看见），
 * 但它们在源码里各有**一个必须成立的形状**。三条都是真实发生过的：
 *
 *   ① （已下线）公开分享页 `/api/challenge/{sid}` 已删除；其中"按谁算名次 / 谁是观众"
 *      必须分开的那条教训，仍由 ③ 的 labelUserId 判据守着。
 *   ② （已下线）成长榜挂在公开前缀上，却读 `c.get('userId')` ⇒ 拿到的一直是 undefined。
 *      成长榜已随三维成长值下线；这条留在这里是因为它**教过一次**：
 *      "挂错中间件"这种错不会崩、只会静默地让功能半死。
 *   ③ 榜单里 `nickname`（谁是「你」）与 `isMe`（哪一行加粗）必须同源 ——
 *      一个用焦点用户、一个用观众的话，会出现"名字是别人、那一行却加粗"。
 */

const SRV = new URL('../', import.meta.url).pathname
const read = (p: string) => fs.readFileSync(path.join(SRV, p), 'utf8')

describe('身份的传递', () => {
  it('① 榜心与标签是两个参数（否则分享页必然错标「你」）', () => {
    const src = read('services/leaderboard.ts')
    expect(src, 'getLeaderboardAround 必须有 labelUserId 参数').toContain('labelUserId: number = userId')
  })

  it('③ 榜单的「你」与 isMe 必须同源', () => {
    const src = read('services/leaderboard.ts')
    const label = /nickname: row\.userId === (\w+) \? '你'/.exec(src)
    const isMe = /isMe: row\.userId === (\w+)/.exec(src)
    expect(label?.[1], '读不到 nickname 的判据').toBeTruthy()
    expect(isMe?.[1], '读不到 isMe 的判据').toBeTruthy()
    expect(
      label?.[1],
      `nickname 用的是 ${label?.[1]}、isMe 用的是 ${isMe?.[1]} —— 两者必须同一个变量，` +
        '否则会出现"名字显示别人、那一行却被加粗"',
    ).toBe(isMe?.[1])
  })

  /**
   * ⚠️ 这里原来还有一条 ②「成长榜挂可选身份」—— 成长榜已随三维成长值整体下线
   *    （prd §7.6），它盯的那个 `app.use('/api/leaderboards/*')` 不再存在。
   *
   * ⚠️⚠️ 但它**后半段**盯的是另一件事，与成长榜无关、仍然成立，所以搬到了 ③ 里：
   *    「认身份的规则必须只有一处（`resolveUser`）」—— 那是安全边界，不是某个路由的事。
   */

  it('③ 401 必须带 code（否则客户端"明确认不出我"那条分支是死代码）', () => {
    /**
     * ⚠️ 这条与 401 是同一类事：**认身份的规则只能有一处**。
     *    （从已下线的「成长榜可选身份」那条搬过来的 —— 它盯的不是某个路由，是安全边界。）
     */
    const mw0 = read('middleware/auth.ts')
    const occurrences = (mw0.match(/await resolveUser\(c\)/g) ?? []).length
    expect(occurrences, 'resolveUser 的调用点变多了？认身份的规则必须只有一处').toBe(2)

    const mw = read('middleware/auth.ts')
    expect(mw, '401 响应里必须有 code 字段').toMatch(/return c\.json\(\s*\{[\s\S]{0,200}code:/)
    const client = read('../../miniprogram/src/lib/api/client.ts')
    expect(client, 'AuthExpiredError 必须带 code 字段').toMatch(/class AuthExpiredError[\s\S]{0,400}code = 'AUTH_EXPIRED'/)
  })
})
