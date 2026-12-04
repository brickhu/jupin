import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * ⚠️⚠️ **读源码前先剥注释**：守门查的都是"源码文本里有没有某个写法"，
 *    而解释这条规则的注释里**正好会提到那些关键字** —— 不剥的话，
 *    indexOf 会命中注释、再往后 400 字里当然找不到实现（真实踩过：
 *    `is_rejected` 第一次出现在 audioFrames 上面那段注释里，于是这条守门
 *    一直在报"判无效抛了普通 Error"，而实现其实是好的）。
 */
const strip = (src: string) =>
  src
    .split('\n')
    .filter((l) => {
      const t = l.trim()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')

const SCORING = strip(readFileSync(new URL('./scoring.ts', import.meta.url), 'utf-8'))
const XFYUN = strip(readFileSync(new URL('../engines/xfyun.ts', import.meta.url), 'utf-8'))

/**
 * ⭐⭐ 守的是「**成功调用即计费**」这条分界（用户 2026-10-15 定）。
 *
 * ## 规矩
 *
 * | 引擎那边发生了什么 | kind | 能量 |
 * |---|---|---|
 * | **答了**，但判这段音频无效（`is_rejected`） | `invalid` | **扣**（我们真的调了、也真的付了钱） |
 * | **没触达到**（音频读不出来 / 网络 / 解析异常） | `infra` | **退回**（这一把等于没发生） |
 *
 * ## ⚠️ 为什么必须用**类型**而不是匹配 reason 文案
 *
 * 判"扣"还是"退"挂钩在**同一个 catch** 里的两种异常上 ——
 * 按文案匹配的话，改一个字（比如去掉"请"）规则就**静默失效**，
 * 而且没有任何测试会发现（这条纪律在 `fail()` 的防刷计数上已经写过一次）。
 *
 * ⚠️ 这是**静态**检查（读源码文本），不连库。
 */
describe('能量计费分界 —— 引擎答了扣、没触达退', () => {
  it('讯飞判无效抛的是 EngineRejectedError（不是普通 Error）', () => {
    const at = XFYUN.indexOf('is_rejected')
    expect(at, '找不到 is_rejected 的判据').toBeGreaterThan(-1)
    const near = XFYUN.slice(at, at + 400)
    expect(
      near.includes('EngineRejectedError'),
      '判无效抛了普通 Error ⇒ 它与"网络失败"在 catch 里分不开 ⇒ 计费分界失效',
    ).toBe(true)
  })

  it('scoring 用 instanceof 分流，且只退 infra', () => {
    // ① catch 里必须按类型分流
    expect(
      SCORING.includes("err instanceof EngineRejectedError ? 'invalid' : 'infra'"),
      '引擎那个 catch 没有按 EngineRejectedError 分流',
    ).toBe(true)

    // ② 退能量的判据必须是 kind === 'infra'
    const relAt = SCORING.indexOf('releaseChallengeEnergy(failed.userId')
    expect(relAt, '找不到退回能量那一句').toBeGreaterThan(-1)
    const before = SCORING.slice(Math.max(0, relAt - 900), relAt)
    expect(
      before.includes("if (kind === 'infra')"),
      "退回能量的判据不是 kind === 'infra' ⇒ invalid 也会被退（与'调用成功即计费'相反）",
    ).toBe(true)

    // ③ 另一条路上必须把 energyState 记成 charged
    expect(
      SCORING.includes("energyState: 'charged'"),
      'invalid 那一支没有记 energyState=charged ⇒ 事后读不出这一把的能量怎么了',
    ).toBe(true)
  })

  /**
   * ⭐⭐ 受理链路的**新口径**（用户 2026-12-04 定）：
   *
   *     本地/服务端预检 → 调讯飞 → **拿到结果（有效 or 无效）→ 扣能量**
   *                                └─ 调用本身失败 ⇒ **不扣**，让用户重试
   *
   * ⇒ 无效也扣（我们确实调了、也拿到了结果），infra 不扣。
   */
  it('⭐⭐ 受理：能量在**拿到引擎结果之后**才扣', () => {
    const ROUTE = readFileSync(new URL('../routes/submissions.ts', import.meta.url), 'utf-8')
    const computeAt = ROUTE.indexOf('await computeSubmission(')
    const holdAt = ROUTE.indexOf('await holdChallengeEnergy(')
    expect(computeAt, '找不到 computeSubmission 调用').toBeGreaterThan(-1)
    expect(holdAt, '找不到 holdChallengeEnergy 调用').toBeGreaterThan(-1)
    expect(holdAt, '能量在调引擎之前就扣了 ⇒ 没拿到结果也扣，与口径相反').toBeGreaterThan(computeAt)
  })

  it('⭐⭐ 调用本身失败（infra）⇒ 不扣能量', () => {
    const ROUTE = readFileSync(new URL('../routes/submissions.ts', import.meta.url), 'utf-8')
    const at = ROUTE.indexOf("error: '提交失败，请重试' }, 500)")
    expect(at, 'infra 分支不见了').toBeGreaterThan(-1)
    const branch = ROUTE.slice(Math.max(0, at - 600), at)
    expect(branch.includes('holdChallengeEnergy('), 'infra 分支里出现了扣能量 ⇒ 没拿到结果却扣了').toBe(false)
  })

  it('⭐ 能量不再和落行绑在一个事务里（那套"锁能量+落行原子"已作废）', () => {
    const ROUTE = readFileSync(new URL('../routes/submissions.ts', import.meta.url), 'utf-8')
    expect(
      ROUTE.includes('holdChallengeEnergyIn(tx'),
      '落行事务里还在锁能量 ⇒ 顺序又退回"先扣后调"',
    ).toBe(false)
  })
})
