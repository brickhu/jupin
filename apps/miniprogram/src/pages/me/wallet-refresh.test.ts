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

const ENERGY = strip('./energy/energy.ts')
const COOKIES = strip('./cookies/cookies.ts')

describe('能量/饼干动作后的权威余额复用', () => {
  it('能量页用动作响应或页面拉到的权威值回写 store，不再额外 refreshMe', () => {
    expect(ENERGY).not.toContain('refreshMe')
    expect(ENERGY).toContain('applyEnergyState(energy.energy, energy.energyInfiniteUntil)')
    expect(ENERGY).toContain('applyEnergyState(r.energy)')
    expect(ENERGY).toContain('applyCookieWallet(r.cookies)')
    expect(ENERGY).toContain('applyEnergyState(res.energy)')
    expect(ENERGY).toContain('applyEnergyState(latestEnergy)')
  })

  it('饼干页用余额接口/充值到账轮询的权威值回写 store，充值后不再 refreshMe', () => {
    expect(COOKIES).not.toContain('refreshMe')
    expect(COOKIES.match(/applyCookieWallet\(res\.cookies\)/g)?.length).toBe(2)
  })
})

describe('能量/饼干页加载 —— 只让最新一次响应写页面', () => {
  it('能量页每次 load 递增序号，并在写 store/页面与报错前检查', () => {
    expect(ENERGY).toContain('loadSeq: 0')
    expect(ENERGY).toContain('const seq = ++this.loadSeq')
    expect(ENERGY).toContain('if (seq !== this.loadSeq) return')
    expect(ENERGY).toContain('this.loadSeq += 1')
  })

  it('饼干页 load 与商品回填同样由序号保护，卸载后晚到响应不写页面', () => {
    expect(COOKIES).toContain('loadSeq: 0')
    expect(COOKIES).toContain('const seq = ++this.loadSeq')
    expect(COOKIES).toContain('if (seq !== this.loadSeq) return')
    expect(COOKIES).toContain('this.loadSeq += 1')
  })
})
