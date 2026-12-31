import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const WXML = readFileSync(new URL('../../components/category-sheet/category-sheet.wxml', import.meta.url), 'utf-8')
const PAGE = readFileSync(new URL('./index.ts', import.meta.url), 'utf-8')
const CONTROLLER = readFileSync(new URL('./player-controller.ts', import.meta.url), 'utf-8')

describe('分类浏览 · 3 列网格', () => {
  it('⭐ flex 三列，不靠手算固定宽度', () => {
    expect(WXML).toContain('flex flex-wrap gap-3')
    expect(WXML).toContain('flex:1 1 28%')
    expect(WXML).not.toContain('grid grid-cols-3')
  })

  it('⭐⭐ 顶部搜索框是「长得像搜索框的按钮」，不是输入框', () => {
    /** 点它只负责进搜索二级页；真正的输入框在二级页（打开即聚焦、键盘弹起） */
    expect(WXML).not.toContain('<input')
    expect(WXML).toMatch(/<view[^>]*bindtap="onSearch"/)
    expect(WXML).toContain('{{copy.searchQuotes}}')
  })

  it('⭐ 分类格子与搜索框底色都是 page-2', () => {
    expect(WXML).toMatch(/class="[^"]*\bbg-page-2\b[^"]*"[^>]*data-tag=/)
    expect(WXML).toMatch(/class="[^"]*bg-page-2[^"]*"[^>]*bindtap="onSearch"/)
  })

  it('⭐⭐ 点分类直接在首页刷新该分类推荐，不再跳标签浏览二级页', () => {
    expect(PAGE).not.toContain('ROUTES.tag')
    expect(PAGE).not.toContain('onTagPick')
    expect(PAGE).toContain('this.setData({ categorySheetVisible: false })')
    expect(PAGE).toContain('this.data.scratch.controller?.setCategory(tag)')
  })

  it('⭐⭐ 切换分类先按 tag 拉列表，非空才重置队列并提交；空列表 toast 保留旧列表', () => {
    const body = CONTROLLER.slice(
      CONTROLLER.indexOf('function setCategory('),
      CONTROLLER.indexOf('async function loadLocked('),
    )
    expect(body).toContain('wx.showLoading')
    expect(body).toContain('wx.hideLoading')
    expect(body).toContain('fetchPlaylist(')
    expect(body).toContain('tag = next')
    expect(body).toContain('resetFeed()')
    expect(body).toContain('applyFirstPage(page)')
    expect(body).toContain('setProps({ category: next, navTitle: titleOf()')
    expect(body).toContain('host.toast(next + COPY.messages.pages.indexPlayerController.emptyCategorySuffix)')
    expect(body).not.toContain('setCategory(\'\')')
    expect(CONTROLLER).toContain('...(tag ? { tag } : {})')
  })
})
