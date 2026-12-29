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

const SOURCE = strip('./user-sheet/user-sheet.ts')

describe('用户面板加载 —— 用户资料与三个附属计数并行', () => {
  it('/me 不先 await 再发收藏/生词/单词统计，四路同时启动', () => {
    expect(SOURCE).toContain('const profileTask = fetchMe()')
    expect(SOURCE).not.toContain('me.applyProfile(await fetchMe())')
    const profileAt = SOURCE.indexOf('const profileTask = fetchMe()')
    const allAt = SOURCE.indexOf('await Promise.allSettled([')
    expect(profileAt).toBeGreaterThan(-1)
    expect(allAt).toBeGreaterThan(profileAt)
    expect(SOURCE).toContain('await profileTask')
  })

  it('资料刷新失败仍吞掉并沿用 store；三个附属请求仍按 settled 独立处理', () => {
    expect(SOURCE).toContain("console.warn('[user-sheet] 刷新用户资料失败：'")
    expect(SOURCE).toContain('Promise.allSettled([')
    expect(SOURCE).toContain("fav.status === 'fulfilled'")
    expect(SOURCE).toContain("vocab.status === 'fulfilled'")
    expect(SOURCE).toContain("words.status === 'fulfilled'")
  })
})
