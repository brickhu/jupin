import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const strip = (p: string) =>
  readFileSync(new URL(p, import.meta.url), 'utf-8')
    .split('\n')
    .filter((l) => {
      const t = l.trim()
      return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
    })
    .join('\n')

const SOURCE = strip('./cookies.ts')

function loadBody(): string {
  const i = SOURCE.indexOf('async load()')
  expect(i).toBeGreaterThan(-1)
  const end = SOURCE.indexOf('\n  /** 翻更早的流水', i)
  return SOURCE.slice(i, end === -1 ? undefined : end)
}

describe('饼干页加载 —— 余额流水与商品配置并行', () => {
  it('商品请求在 await 余额/流水之前发起，随后复用同一个任务', () => {
    const body = loadBody()
    const shopAt = body.indexOf('const shopTask = fetchShopGoods().catch(() => null)')
    const cookiesAt = body.indexOf('const res = await fetchCookies()')
    expect(shopAt).toBeGreaterThan(-1)
    expect(cookiesAt).toBeGreaterThan(shopAt)
    expect(body).toContain('const shop = await shopTask')
    expect(body.match(/fetchShopGoods\(/g)?.length).toBe(1)
  })

  it('商品失败为 null 时不阻断余额/流水，成功才设置充值区', () => {
    const body = loadBody()
    expect(body).toContain('if (shop) {')
    expect(body).toContain('this.setRecharge(unit, normalizeCookieRechargeQuantity(prev))')
  })
})
