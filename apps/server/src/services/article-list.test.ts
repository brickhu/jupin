import { describe, expect, it } from 'vitest'

import {
  clampLimit,
  clampOffset,
  countTags,
  filterByTags,
  filterBySearch,
  onlineAtOf,
  parseLevels,
  parseList,
  pickLatestArticles,
  searchTermsOf,
  sortByParticipants,
} from './article-list'

/** 造一条候选：publishedAt 传 null 表示老数据（走 createdAt 兜底） */
function row(articleId: string, publishedAt: string | null, createdAt = '2026-01-01T00:00:00Z') {
  return {
    articleId,
    publishedAt: publishedAt ? new Date(publishedAt) : null,
    createdAt: new Date(createdAt),
  }
}

/**
 * ⚠️ 这些用例守的是首页「最新上线」那一段的规则（见 article-list.ts）。
 *    写错的后果都是静默的：多一张卡、少一张卡、或者顺序不对 ——
 *    页面照常渲染，只有人盯着看才发现。
 */
describe('最新上线的挑选（数据源：句库，按上线时间倒序）', () => {
  it('⭐ 剔除今日那一句（它就在上面那张卡里，再列一次是同一个榜单看两遍）', () => {
    const rows = [row('5', '2026-03-05'), row('4', '2026-03-04'), row('3', '2026-03-03')]
    expect(pickLatestArticles(rows, '4', 20).map((r) => r.articleId)).toEqual(['5', '3'])
  })

  it('⭐ 按 publishedAt 倒序（新上线的在前），与输入的先后无关', () => {
    const rows = [row('2', '2026-02-01'), row('9', '2026-09-01'), row('5', '2026-05-01')]
    expect(pickLatestArticles(rows, '999', 20).map((r) => r.articleId)).toEqual(['9', '5', '2'])
  })

  it('⭐ publishedAt 为 null 时用 createdAt 兜底（老数据不能掉队）', () => {
    const rows = [
      row('a', null, '2026-12-01T00:00:00Z'), // 老数据，但入库很晚 ⇒ 应排最前
      row('b', '2026-06-01T00:00:00Z'),
    ]
    expect(pickLatestArticles(rows, null, 20).map((r) => r.articleId)).toEqual(['a', 'b'])
  })

  it('上线时间相同时用 id 倒序兜底（顺序必须确定）', () => {
    const rows = [row('2', '2026-01-01T00:00:00Z'), row('9', '2026-01-01T00:00:00Z')]
    expect(pickLatestArticles(rows, null, 20).map((r) => r.articleId)).toEqual(['9', '2'])
  })

  it('超过上限就截断', () => {
    const rows = [row('1', '2026-01-01'), row('2', '2026-01-02'), row('3', '2026-01-03'), row('4', '2026-01-04')]
    expect(pickLatestArticles(rows, '999', 2)).toHaveLength(2)
  })

  it('今日那句为 null 时不剔除任何东西', () => {
    expect(pickLatestArticles([row('1', '2026-01-01')], null, 20)).toHaveLength(1)
  })

  it('空句库不炸', () => {
    expect(pickLatestArticles([], '1', 20)).toEqual([])
  })

  it('onlineAtOf 把 null 一律算成 createdAt', () => {
    const at = new Date('2026-07-01T00:00:00Z')
    expect(onlineAtOf({ publishedAt: null, createdAt: at })).toBe(at.getTime())
  })
})

/* ------------------------------------------------------------------ */
/*                    通用句库查询：参数解析 / 筛选 / 排序                  */
/* ------------------------------------------------------------------ */

describe('parseList —— 逗号分隔参数', () => {
  it('缺省与空串都是「没筛」（不是"找一个空标签"）', () => {
    expect(parseList(undefined)).toEqual([])
    expect(parseList('')).toEqual([])
    expect(parseList(' , , ')).toEqual([])
  })

  it('去空白、去重、保序', () => {
    expect(parseList(' 励志 , 旅行 ,,励志 ')).toEqual(['励志', '旅行'])
  })
})

describe('parseLevels —— 难度参数', () => {
  it('只认合法标签（A1..C2）；旧链接的数字也认；认不出的丢掉（不报错、也不筛错档）', () => {
    expect(parseLevels('A1,B1')).toEqual(['A1', 'B1'])
    expect(parseLevels('abc,A0,1.5,A2')).toEqual(['A2'])
    /** 旧链接传的 0..5 数字按标签映射（兼容滚动中的 URL） */
    expect(parseLevels('0,2')).toEqual(['A1', 'B1'])
    expect(parseLevels(undefined)).toEqual([])
  })

  it('去重', () => {
    expect(parseLevels('B2,B2,A1,A1')).toEqual(['B2', 'A1'])
  })
})

describe('clampLimit —— 数量收窄', () => {
  it('缺省 / 空 / 认不出 → 默认值（NaN 绝不能漏下去）', () => {
    expect(clampLimit(undefined, 50)).toBe(50)
    expect(clampLimit('', 50)).toBe(50)
    expect(clampLimit('abc', 50)).toBe(50)
  })

  it('clamp 到 [1, max]', () => {
    expect(clampLimit('0', 50)).toBe(1)
    expect(clampLimit('-3', 50)).toBe(1)
    expect(clampLimit('5', 50)).toBe(5)
    expect(clampLimit('3.9', 50)).toBe(3)
    expect(clampLimit('999', 50, 100)).toBe(100)
  })
})

describe('filterByTags —— 多个标签是「任一命中」', () => {
  const rows = [
    { tags: ['励志', '旅行'] },
    { tags: ['美食'] },
    { tags: [] },
    { tags: null },
  ]

  it('空 tags = 不筛（原样返回，而不是筛出空标签的）', () => {
    expect(filterByTags(rows, [])).toHaveLength(4)
  })

  it('任一命中（OR）：选 A、B 两个标签 = 两类都想看', () => {
    expect(filterByTags(rows, ['励志', '美食'])).toEqual([{ tags: ['励志', '旅行'] }, { tags: ['美食'] }])
  })

  it('精确匹配标签，不做子串匹配', () => {
    expect(filterByTags(rows, ['励'])).toEqual([])
  })
})

describe('filterBySearch —— 原文或译文包含关键词', () => {
  const rows = [
    { articleId: 'a', text: 'Hello, World', translation: '你好，世界' },
    { articleId: 'b', text: 'Stay curious', translation: '保持好奇' },
    { articleId: 'c', text: 'Another day', translation: '新的一天 hello' },
  ]

  it('原文命中（大小写不敏感）', () => {
    expect(filterBySearch(rows, 'hello').map((r) => r.articleId)).toEqual(['a', 'c'])
    expect(filterBySearch(rows, 'HELLO').map((r) => r.articleId)).toEqual(['a', 'c'])
  })

  it('⭐ 译文也命中（只搜原文会漏掉中文关键词）', () => {
    expect(filterBySearch(rows, '好奇').map((r) => r.articleId)).toEqual(['b'])
    expect(filterBySearch(rows, '世界').map((r) => r.articleId)).toEqual(['a'])
  })

  it('空关键词 / 只有空白 = 不筛', () => {
    expect(filterBySearch(rows, undefined)).toHaveLength(3)
    expect(filterBySearch(rows, '   ')).toHaveLength(3)
  })

  it('按空白分词、每个词都要命中（AND）', () => {
    expect(filterBySearch(rows, 'hello 世界').map((r) => r.articleId)).toEqual(['a'])
    expect(filterBySearch(rows, 'hello 好奇')).toEqual([])
  })

  it('全角 / 半角与多余空白归一化', () => {
    expect(searchTermsOf('  Ｈｅｌｌｏ   World  ')).toEqual(['hello', 'world'])
    expect(filterBySearch(rows, 'Ｈｅｌｌｏ').map((r) => r.articleId)).toEqual(['a', 'c'])
  })

  it('text / translation 为 null 也不炸', () => {
    expect(filterBySearch([{ text: null, translation: null }], 'x')).toEqual([])
    expect(filterBySearch([{ text: null, translation: null }], '')).toHaveLength(1)
  })
})

describe('sortByParticipants —— 参与人数倒序', () => {
  const rows = [
    { articleId: 'a', publishedAt: new Date('2026-01-01'), createdAt: new Date('2026-01-01') },
    { articleId: 'b', publishedAt: new Date('2026-02-01'), createdAt: new Date('2026-02-01') },
    { articleId: 'c', publishedAt: new Date('2026-03-01'), createdAt: new Date('2026-03-01') },
  ]

  it('人数多的在前', () => {
    const counts = new Map([['a', 1], ['b', 9], ['c', 5]])
    expect(sortByParticipants(rows, counts).map((r) => r.articleId)).toEqual(['b', 'c', 'a'])
  })

  it('人数相同用上线时间兜底（顺序必须确定，不能随查询计划跳）', () => {
    const counts = new Map([['a', 3], ['b', 3], ['c', 3]])
    expect(sortByParticipants(rows, counts).map((r) => r.articleId)).toEqual(['c', 'b', 'a'])
  })

  it('缺人数（没参与过）当 0，不是 undefined 排在中间', () => {
    expect(sortByParticipants(rows, new Map([['b', 2]])).map((r) => r.articleId)).toEqual(['b', 'c', 'a'])
  })
})

describe('clampOffset —— 翻页起点', () => {
  it('坏值一律退回 0（列表接口被随手拼参数很正常，不该给 400）', () => {
    expect(clampOffset(undefined)).toBe(0)
    expect(clampOffset('')).toBe(0)
    expect(clampOffset('abc')).toBe(0)
    expect(clampOffset('-5')).toBe(0)
  })

  it('正常值取整；上限封顶', () => {
    expect(clampOffset('50')).toBe(50)
    expect(clampOffset('50.7')).toBe(50)
    expect(clampOffset('999999999', 1000)).toBe(1000)
  })
})

describe('countTags —— 标签上那个"几篇"', () => {
  it('按标签数文章；同一篇里重复出现的标签只算一次', () => {
    const rows = [
      { tags: ['励志', '旅行'] },
      { tags: ['励志', '励志'] },
      { tags: [] },
      { tags: null },
    ]
    expect(countTags(rows)).toEqual([
      { tag: '励志', count: 2 },
      { tag: '旅行', count: 1 },
    ])
  })

  it('⭐ 排序是两键全序：数量降序 → 标签升序（少了第二键，刷新一下顺序就变）', () => {
    const rows = [{ tags: ['b', 'a'] }, { tags: ['c'] }]
    // a / b / c 各 1 篇 ⇒ 只能靠标签升序决定
    expect(countTags(rows).map((t) => t.tag)).toEqual(['a', 'b', 'c'])
  })

  it('空标签 / 只有空白的标签不进名录（它不是标签，是脏数据）', () => {
    expect(countTags([{ tags: ['', '  ', '真标签'] }])).toEqual([{ tag: '真标签', count: 1 }])
  })
})
