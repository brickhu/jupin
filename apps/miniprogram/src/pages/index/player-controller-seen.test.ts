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

describe('首页曝光上报 —— 打开即记已刷到并立即上报，不做停留延时 / 攒批', () => {
  it('⭐ 句子显示时同步 markArticleSeen + push + flushViews', () => {
    const body = fnBody('trackSeen')
    expect(body).toContain('markArticleSeen(articleId)')
    expect(body).toContain('pendingViews.push(articleId)')
    expect(body).toContain('void flushViews()')
    expect(body).not.toContain('setTimeout')
    expect(body).not.toContain('700')
    expect(body).not.toContain('pendingViews.length >= 8')
    expect(SOURCE).not.toContain('viewTimer')
  })

  it('播放列表请求带本地最近浏览 id（未注册时服务端用它降权）', () => {
    expect(SOURCE).toContain('recentSeenArticleIds')
    expect(SOURCE).toContain("seenIds: recentSeenArticleIds().join(',')")
    expect((SOURCE.match(/seenIds: recentSeenArticleIds\(\)\.join\(','\)/g) ?? []).length).toBeGreaterThanOrEqual(6)
  })
})
