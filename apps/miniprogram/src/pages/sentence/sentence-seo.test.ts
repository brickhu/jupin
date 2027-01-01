import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { wxSearchTitleOf, type ArticleCard } from '@jushuo/shared'

import { COPY } from '../../copy/zh-CN'
import {
  SENTENCE_LIBRARY_PAGE_SIZE,
  sentenceDetailUrl,
  sentenceDirectoryRowsOf,
  sentenceDocumentTitle,
  sentenceLibraryHasNext,
  sentenceLibraryOffset,
  sentenceLibraryPageOf,
  sentenceLibraryPageUrl,
  sentenceLibraryTitle,
} from './sentence-seo'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf-8')
const appJson = JSON.parse(read('../../app.json')) as Record<string, unknown>
const pageJson = JSON.parse(read('./index.json')) as { navigationBarTitleText?: string }

const card = (patch: Partial<ArticleCard> = {}): ArticleCard =>
  ({
    articleId: 'a1b2c3d4e5f60718',
    text: 'Hello, world.',
    translation: '你好，世界。',
    ...patch,
  }) as ArticleCard

describe('公开句页标题（微信搜一搜）', () => {
  it('标题同时包含搜索关键词、英文原句和中文译文，供导航栏与分享共用', () => {
    expect(sentenceDocumentTitle('  Hello, world.  ', ' 你好，世界。 ')).toBe(
      '英文跟读｜Hello, world.｜你好，世界。',
    )
  })

  it('缺译文 / 缺原句时不留空分隔符；两者都缺时用兜底标题', () => {
    expect(sentenceDocumentTitle('Hello', '')).toBe('英文跟读｜Hello')
    expect(sentenceDocumentTitle('', '你好')).toBe('英文跟读｜你好')
    expect(sentenceDocumentTitle('  ', '')).toBe(COPY.messages.pages.sentenceIndex.documentTitleFallback)
  })

  it('公开页标题与微信搜一搜推送载荷的标题保持同一格式', () => {
    for (const [text, translation] of [
      ['Hello, world.', '你好，世界。'],
      ['Hello', ''],
      ['', '你好'],
      ['  ', ''],
    ] as [string, string][]) {
      expect(sentenceDocumentTitle(text, translation)).toBe(wxSearchTitleOf(text, translation))
    }
  })

  it('页面只读导航与分享标题同源：分享标题 != 旧的挑战宣言', () => {
    const ts = read('./index.ts')
    expect(ts).toContain('sentenceDocumentTitle(view.text, view.translation)')
    expect(ts).toContain('wx.setNavigationBarTitle({ title: pageTitle })')
    expect(ts).toContain('return this.data.pageTitle ||')
    expect(ts).not.toContain('const challenge =')
    expect(ts).not.toContain('🎧')
  })
})

describe('公开句库目录口径', () => {
  it('页码非法回第 1 页；每页 50 句', () => {
    expect(SENTENCE_LIBRARY_PAGE_SIZE).toBe(50)
    expect(sentenceLibraryPageOf(undefined)).toBe(1)
    expect(sentenceLibraryPageOf('0')).toBe(1)
    expect(sentenceLibraryPageOf('abc')).toBe(1)
    expect(sentenceLibraryPageOf('2')).toBe(2)
    expect(sentenceLibraryPageOf(' 3 ')).toBe(3)
  })

  it('目录标题含英文跟读 / 英文口语 / 影子跟读关键词，第 2 页起带页码', () => {
    const start = COPY.messages.pages.sentenceIndex.libraryTitle
    expect(start).toContain('英文金句跟读')
    expect(start).toContain('英文口语')
    expect(start).toContain('影子跟读')
    expect(sentenceLibraryTitle(1)).toBe(start)
    expect(sentenceLibraryTitle(2)).toBe(start + '｜第2页')
    expect(sentenceLibraryTitle(0)).toBe(start)
  })

  it('offset 按页码计算；目录链接第 1 页不带 query', () => {
    expect(sentenceLibraryOffset(1)).toBe(0)
    expect(sentenceLibraryOffset(3)).toBe(2 * SENTENCE_LIBRARY_PAGE_SIZE)
    expect(sentenceLibraryPageUrl(1)).toBe('/pages/sentence/index')
    expect(sentenceLibraryPageUrl(2)).toBe('/pages/sentence/index?page=2')
  })

  it('句页链接用 articleId 查询参数并编码', () => {
    expect(sentenceDetailUrl('a b')).toBe('/pages/sentence/index?articleId=a%20b')
  })

  it('目录行只保留有 id / 正文的句子，并生成真实链接', () => {
    const rows = sentenceDirectoryRowsOf([
      card(),
      card({ articleId: '  ', text: 'blank id' }),
      card({ articleId: 'no-text', text: '  ' }),
      card({ articleId: 'x2', text: ' Second ', translation: '' }),
    ])
    expect(rows).toEqual([
      {
        articleId: 'a1b2c3d4e5f60718',
        text: 'Hello, world.',
        translation: '你好，世界。',
        url: '/pages/sentence/index?articleId=a1b2c3d4e5f60718',
      },
      {
        articleId: 'x2',
        text: 'Second',
        translation: '',
        url: '/pages/sentence/index?articleId=x2',
      },
    ])
  })

  it('有没有下一页看 total，不看 items.length 是否等于页大小', () => {
    expect(sentenceLibraryHasNext(51, 0, 50)).toBe(true)
    expect(sentenceLibraryHasNext(50, 0, 50)).toBe(false)
    expect(sentenceLibraryHasNext(100, 50, 50)).toBe(false)
    expect(sentenceLibraryHasNext(101, 50, 50)).toBe(true)
    expect(sentenceLibraryHasNext(50, 50, 0)).toBe(false)
  })
})

describe('公开页 WXML / 爬虫入口', () => {
  const wxml = read('./index.wxml')
  const ts = read('./index.ts')

  it('无 articleId 时渲染公开句库目录，条目 / 翻页 / 返回目录都用 navigator', () => {
    expect(wxml).toContain('wx:elif="{{isLibrary}}"')
    expect(wxml).toContain('wx:for="{{libraryRows}}"')
    expect(wxml).toContain('<navigator url="{{item.url}}"')
    expect(wxml).toContain('<navigator wx:if="{{libraryPrevUrl}}" url="{{libraryPrevUrl}}"')
    expect(wxml).toContain('<navigator wx:if="{{libraryNextUrl}}" url="{{libraryNextUrl}}"')
    expect(wxml).toContain('<navigator url="{{libraryUrl}}"')
    expect(ts).toContain('fetchArticleLibrary({')
    expect(ts).toContain('limit: SENTENCE_LIBRARY_PAGE_SIZE')
    expect(ts).toContain('offset,')
  })

  it('句页有可见的原句 / 译文标签、练习提示和「去跟读」搜索落地 CTA', () => {
    expect(wxml).toContain('{{copy.originalLabel}}')
    expect(wxml).toContain('{{copy.translationLabel}}')
    expect(wxml).toContain('{{copy.practiceHint}}')
    expect(wxml).toContain('{{copy.goRead}}')
    expect(wxml).toContain('bindtap="onGoRead"')
    expect(ts).toContain('backToHome(this.data.articleId)')
    expect(COPY.pages.sentenceIndex.practiceHint).toContain('影子跟读')
    expect(COPY.pages.sentenceIndex.practiceHint).toContain('英文口语')
    expect(COPY.pages.sentenceIndex.libraryIntro).toContain('影子跟读')
    expect(COPY.pages.sentenceIndex.libraryIntro).toContain('英文口语')
  })

  it('自定义导航栏、原生标题与底部目录链接都绑定公开页标题 / 目录', () => {
    expect(wxml).toContain('<nav-bar id="nav" title="{{pageTitle}}" />')
    expect(wxml).toContain('{{copy.libraryHeading}}')
    expect(wxml).toContain('{{copy.libraryIntro}}')
    expect(pageJson.navigationBarTitleText).toBe('英文跟读｜金句详情')
  })

  it('sitemap.json 已下线：app.json 不再引用，源码也不再保留', () => {
    expect(appJson.sitemapLocation).toBeUndefined()
    expect(existsSync(new URL('../../sitemap.json', import.meta.url))).toBe(false)
  })
})
