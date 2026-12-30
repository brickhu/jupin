import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../../', import.meta.url))
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf-8')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.wxml')) out.push(p)
  }
  return out
}

function walkTs(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walkTs(p, out)
    else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) out.push(p)
  }
  return out
}

/**
 * ⭐ 页面级数据加载统一为「页面居中一颗 spinner」：
 *    · 所有有首屏数据加载的二级页面必须用共享的 page-loading；
 *    · 不再保留骨架屏 / 文字占位；
 *    · 首页启动遮罩与句屏 loading 用同一颗 spinner 的同一尺寸，避免首屏出现两种样式。
 */
describe('页面级加载态统一', () => {
  const SECONDARY_PAGES = [
    'pages/sentence/index.wxml',
    'pages/leaderboard/leaderboard.wxml',
    'pages/leaderboard/newest.wxml',
    'pages/topplayer/index.wxml',
    'pages/personal-best/index.wxml',
    'pages/profile/profile.wxml',
    'pages/me/participations/participations.wxml',
    'pages/me/vocab/vocab.wxml',
    'pages/me/vocab-review/vocab-review.wxml',
    'pages/me/vocab-list/vocab-list.wxml',
    'pages/me/energy/energy.wxml',
    'pages/me/energy/ledger.wxml',
    'pages/me/cookies/cookies.wxml',
    'pages/me/points/points.wxml',
    'pages/me/streak/streak.wxml',
    'pages/me/makeup/makeup.wxml',
    'pages/me/repair/repair.wxml',
    'pages/me/notifications/notifications.wxml',
    'components/sentence-list/sentence-list.wxml',
  ]

  for (const rel of SECONDARY_PAGES) {
    it(`${rel} 使用共享的居中 spinner`, () => {
      expect(read(rel)).toContain('<page-loading')
    })
  }

  it('page-loading 只有居中 spinner：无文案，固定视口居中，pointer-events-none', () => {
    const wxml = read('components/page-loading/page-loading.wxml')
    expect(wxml).toContain('<spinner size="56rpx" />')
    expect(wxml).toContain('items-center justify-center')
    expect(wxml).toContain('fixed')
    expect(wxml).toContain('pointer-events-none')
    expect(wxml).not.toContain('加载中…')
    expect(read('components/page-loading/page-loading.json')).toContain('/components/spinner/spinner')
  })

  it('首页启动遮罩与句屏 loading 共用同一颗 spinner（同尺寸、无文案）', () => {
    const boot = read('components/boot-overlay/boot-overlay.wxml')
    const player = read('components/player/player.wxml')
    expect(boot).toContain('<page-loading />')
    expect(boot).not.toContain('正在进入句拼')
    expect(player).toContain('<spinner wx:else size="56rpx" />')
    expect(player).not.toContain('size="44rpx"')
  })

  it('不再使用骨架屏组件，也不再在页面里写旧加载文案', () => {
    const files = walk(SRC)
    for (const f of files) {
      const src = readFileSync(f, 'utf-8')
      expect(src, f).not.toContain('<skeleton')
      expect(src, f).not.toContain('components/skeleton/')
    }
    expect(read('app.json')).not.toContain('skeleton')
    const oldTexts = ['正在取句子详情', '正在取榜单', '正在取最新参与', '正在取排行榜', '正在取主页', '正在取参与记录', '正在取生词本', '正在准备复习卡', '正在取生词列表']
    for (const rel of SECONDARY_PAGES) {
      const src = read(rel)
      for (const text of oldTexts) expect(src, rel + ' 仍含旧文案：' + text).not.toContain(text)
    }
  })

  it('收藏 / 标签 / 搜索经 sentence-list 统一显示整页 spinner', () => {
    for (const rel of [
      'pages/me/collection/collection.wxml',
      'pages/tag/tag.wxml',
      'pages/search/index.wxml',
    ]) {
      expect(read(rel), rel).toContain('<sentence-list')
    }
    expect(read('components/sentence-list/sentence-list.wxml')).toContain(
      '<page-loading wx:if="{{loading && rows.length === 0}}" />',
    )
  })

  it('加入 / 修改资料的身份等待经 boot-overlay 使用同一颗 page-loading', () => {
    for (const rel of ['pages/join/join.wxml', 'pages/me/edit-user/edit-user.wxml']) {
      expect(read(rel), rel).toContain('<boot-overlay')
    }
    expect(read('components/boot-overlay/boot-overlay.wxml')).toContain('<page-loading />')
  })

  /**
   * 首屏没数据时页面主体必须不渲染：余额卡 / 流水标题 / 榜单 tab 不能露在 spinner 后面。
   * 断言 `<page-loading>` 紧接在 nav-bar 之后，且后面的业务内容都在 `<block wx:else>` 里。
   */
  it('有页头 / 余额卡 / tab 的二级页在首屏加载时只留导航栏 + 整页 spinner', () => {
    const HIDDEN_BODY: [string, string][] = [
      ['pages/me/cookies/cookies.wxml', 'loading && rows.length === 0'],
      ['pages/me/points/points.wxml', 'loading && rows.length === 0'],
      ['pages/me/energy/ledger.wxml', 'loading && rows.length === 0'],
      ['pages/me/notifications/notifications.wxml', 'loading && rows.length === 0'],
      ['pages/me/participations/participations.wxml', 'loading && rows.length === 0'],
      ['pages/topplayer/index.wxml', 'loading'],
    ]
    for (const [rel, cond] of HIDDEN_BODY) {
      const wxml = read(rel)
      const navAt = wxml.indexOf('<nav-bar')
      const navEnd = wxml.indexOf('/>', navAt) + 2
      const tag = `<page-loading wx:if="{{${cond}}}" />`
      const loadAt = wxml.indexOf(tag, navEnd)
      expect(navAt, rel).toBeGreaterThan(-1)
      expect(loadAt, rel).toBeGreaterThan(navEnd)
      /** nav-bar 与 spinner 之间只允许注释 / 空白，不能有业务节点 */
      const between = wxml.slice(navEnd, loadAt)
      expect(between.replace(/<!--[\s\S]*?-->/g, '').trim(), rel).toBe('')
      /** 页面主体必须从 spinner 的 wx:else 开始，加载期间不渲染 */
      expect(wxml.slice(loadAt + tag.length).trimStart().startsWith('<block wx:else>'), rel).toBe(true)
    }
  })

  it('二级页面数据加载不再调用 wx.showLoading toast；长按词明细用整页 spinner', () => {
    const files = walkTs(join(SRC, 'pages')).filter((f) => !f.includes(`${join('pages', 'index')}`))
    for (const f of files) {
      expect(readFileSync(f, 'utf-8'), f).not.toMatch(/wx\.showLoading\s*\(/)
    }
    expect(read('pages/leaderboard/leaderboard.wxml')).toContain(
      '<page-loading wx:if="{{wordDetailLoading}}" />',
    )
  })
})
