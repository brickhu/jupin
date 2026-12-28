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
})
