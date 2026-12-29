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

const SOURCE = strip('./index.ts')

describe('句子详情页 —— 数据并行与晚到统计回填', () => {
  it('不拉不使用的关注者点名，播放统计在详情加载前就发起', () => {
    expect(SOURCE).toContain('withFolloweeNames: false')
    const playAt = SOURCE.indexOf('const playTask = fetchPlayStats([articleId])')
    const loadAt = SOURCE.indexOf('await loadPlayItemInfo(articleId')
    expect(playAt).toBeGreaterThan(-1)
    expect(loadAt).toBeGreaterThan(playAt)
  })

  it('首次不 await 统计；拿到后只回填两项人数，并用加载序号防旧回包覆盖', () => {
    expect(SOURCE).toContain('statsFreshnessOf(articleId)')
    expect(SOURCE).toContain('if (!fresh.participation || !fresh.favorite)')
    expect(SOURCE).toContain('void ensureStats([articleId]).then(() => {')
    expect(SOURCE).toContain('if (seq !== this.loadSeq) return')
    expect(SOURCE).toContain('participantsText: counts.participantsText')
    expect(SOURCE).toContain('favoritesText: counts.favoritesText')
    expect(SOURCE).toContain('loadSeq: 0')
  })
})
