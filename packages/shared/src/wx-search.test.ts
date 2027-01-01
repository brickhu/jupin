import { describe, expect, it } from 'vitest'

import {
  WX_SEARCH_ARTICLE_PATH,
  WX_SEARCH_BATCH_SIZE,
  wxSearchBatches,
  wxSearchPageOf,
  wxSearchPagesOf,
  wxSearchTitleOf,
} from './wx-search'

describe('微信搜一搜页面载荷', () => {
  const article = {
    id: '4dbc00b50fdefff2',
    text: "Your time is limited, so don't waste it living someone else's life.",
    translation: '时间有限，别浪费在活成别人期待的样子上。',
    publishedAt: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-11-01T00:00:00.000Z',
  }

  it('标题与公开句页一致：英文跟读｜原句｜译文；空值省略，全空用兜底', () => {
    expect(wxSearchTitleOf(article.text, article.translation)).toBe(
      '英文跟读｜' + article.text + '｜' + article.translation,
    )
    expect(wxSearchTitleOf('Hello', '')).toBe('英文跟读｜Hello')
    expect(wxSearchTitleOf('', '你好')).toBe('英文跟读｜你好')
    expect(wxSearchTitleOf('  ', '')).toBe('英文跟读｜金句')
  })

  it('构造公开句页的 path / query 与 data_list 必填字段', () => {
    const page = wxSearchPageOf(article, {
      mode: 'test',
      nowSec: 1798761600,
    })
    expect(page.path).toBe(WX_SEARCH_ARTICLE_PATH)
    expect(page.query).toBe('articleId=4dbc00b50fdefff2')
    expect(page.data_list).toEqual([
      {
        '@type': 'wxsearch_testcpdata',
        update: 1,
        content_id: '4dbc00b50fdefff2',
        page_type: 2,
        title: '英文跟读｜' + article.text + '｜' + article.translation,
        abstract: [article.text, article.translation],
        mainbody: article.text + '\n\n' + article.translation,
        time_publish: 1796083200,
        time_modify: 1798761600,
      },
    ])
  })

  it('live 使用正式数据 @type；删除用 update=3；标题 / 正文不含 HTML', () => {
    const page = wxSearchPageOf(article, { mode: 'live', update: 3, nowSec: 1798761600 })
    expect(page.data_list[0]?.['@type']).toBe('wxsearch_cpdata')
    expect(page.data_list[0]?.update).toBe(3)
    expect(page.data_list[0]?.mainbody).not.toMatch(/<[^>]+>/)
  })

  it('缺发布时间时退回 createdAt，再缺就用当前时间；缺正文的脏数据不推送', () => {
    const page = wxSearchPageOf(
      { id: 'a', text: 'Hi', translation: '', publishedAt: null, createdAt: '2026-11-01T00:00:00.000Z' },
      { mode: 'live', nowSec: 1798761600 },
    )
    expect(page.data_list[0]?.time_publish).toBe(1793491200)

    const pages = wxSearchPagesOf(
      [
        { id: 'a', text: 'Hi' },
        { id: 'b', text: '  ' },
        { id: '', text: 'No id' },
      ],
      { mode: 'live', nowSec: 1798761600 },
    )
    expect(pages.map((p) => p.data_list[0]?.content_id)).toEqual(['a'])
  })

  it('分批默认每批 100 个页面；空列表不产生批次', () => {
    expect(WX_SEARCH_BATCH_SIZE).toBe(100)
    expect(wxSearchBatches([])).toEqual([])
    expect(wxSearchBatches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })
})
