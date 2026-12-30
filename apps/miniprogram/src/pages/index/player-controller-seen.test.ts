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

const SOURCE = strip('./player-controller.ts')

function fnBody(name: string): string {
  const i = SOURCE.indexOf('function ' + name + '(')
  expect(i, '找不到函数 ' + name).toBeGreaterThan(-1)
  const end = SOURCE.indexOf('\n  }\n', i)
  return SOURCE.slice(i, end === -1 ? undefined : end)
}

describe('首页曝光上报 —— 不再等攒够一批或页面隐藏才发', () => {
  it('⭐ 停留 700ms 记完本地 seen 后立刻 flushViews', () => {
    const body = fnBody('trackSeen')
    expect(body).toContain('markArticleSeen(articleId)')
    expect(body).toContain('pendingViews.push(articleId)')
    expect(body).toContain('void flushViews()')
    expect(body).not.toContain('pendingViews.length >= 8')
    expect(body).toContain('}, 700)')
  })
})
