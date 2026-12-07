import { themeFromHash } from '@jushuo/shared'
import { describe, expect, it } from 'vitest'

import {
  appendRowsUnique,
  hasMorePages,
  rowsFromArticles,
  rowsFromFavorites,
  toSentenceRow,
} from './sentence-list'
import type { SentenceRow } from './sentence-list'

/**
 * ⭐ 句子列表的归一化 / 分页纯函数。
 *
 * ⚠️ 为什么钉它：卡片颜色是 `bg/fg` 两个字段，而它们的**唯一来源**是
 *    `resolveTheme(theme, articleId)`。一旦这里改成"没有 theme 就给品牌色"，
 *    同一句话在标签页与收藏页就会是两个颜色 —— 而且没有任何报错。
 */

const THEME = { image: null, background: '#ff0000', foreground: '#000000' }

describe('toSentenceRow —— 接口数据 → 展示行', () => {
  it('有 theme 就用它（背景 / 前景直接落到 bg/fg）', () => {
    const row = toSentenceRow({ articleId: 'a1', text: 'Hi', translation: '嗨', theme: THEME })
    expect(row).toEqual({ articleId: 'a1', text: 'Hi', translation: '嗨', bg: '#ff0000', fg: '#000000' })
  })

  it('theme 缺失 ⇒ 按 articleId 复算（同一 id 与首页/后台同一颜色，绝不是品牌色兜底）', () => {
    const row = toSentenceRow({ articleId: 'e258e487277a99cd', text: 'Hi', translation: null, theme: null })
    const expected = themeFromHash('e258e487277a99cd')
    expect(row.bg).toBe(expected.background)
    expect(row.fg).toBe(expected.foreground)
  })

  it('translation 为 null ⇒ 空串（WXML 里按空串判空，不判 null）', () => {
    expect(toSentenceRow({ articleId: 'a', text: 'Hi', translation: null, theme: THEME }).translation).toBe('')
  })

  it('两种列表（句库 / 收藏）走同一个归一化 —— 同一句在两边逐字段相等', () => {
    const card = { articleId: 'a1', text: 'Hi', translation: '嗨', theme: THEME, tags: [], difficulty: null, audio: null }
    const fav = {
      articleId: 'a1',
      text: 'Hi',
      translation: '嗨',
      theme: THEME,
      tags: [],
      difficulty: null,
      favoritedAt: '2026-12-01T00:00:00.000Z',
      bestScore: null,
      attempts: 0,
    }
    expect(rowsFromArticles([card as never])).toEqual(rowsFromFavorites([fav as never]))
  })
})

describe('appendRowsUnique —— 无限滚动追加页的去重', () => {
  const row = (id: string): SentenceRow => ({
    articleId: id,
    text: id,
    translation: '',
    bg: '#ffffff',
    fg: '#000000',
  })

  it('跨页重复的 articleId 只保留先到的那一条（顺序不变）', () => {
    const first = [row('a'), row('b')]
    const second = [row('b'), row('c')]
    expect(appendRowsUnique(first, second).map((r) => r.articleId)).toEqual(['a', 'b', 'c'])
  })

  it('一页之内重复也去重', () => {
    expect(appendRowsUnique([], [row('a'), row('a')]).map((r) => r.articleId)).toEqual(['a'])
  })

  it('不改入参（页面可能还拿着上一份快照做回滚）', () => {
    const first = [row('a')]
    appendRowsUnique(first, [row('b')])
    expect(first.map((r) => r.articleId)).toEqual(['a'])
  })

  it('空 articleId 直接丢弃（坏数据不该在列表里占一行）', () => {
    expect(appendRowsUnique([], [row('')]).length).toBe(0)
  })
})

describe('hasMorePages —— 用服务端 total 判下一页', () => {
  it('loaded < total 才有下一页', () => {
    expect(hasMorePages(30, 2)).toBe(true)
    expect(hasMorePages(2, 2)).toBe(false)
    expect(hasMorePages(2, 3)).toBe(false)
    expect(hasMorePages(0, 0)).toBe(false)
  })
})
