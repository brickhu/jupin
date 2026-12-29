import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const WXML = read(DIR + 'word-stats.wxml')
const TS = read(DIR + 'word-stats.ts')
const JSON_SRC = JSON.parse(read(DIR + 'word-stats.json')) as {
  enablePullDownRefresh?: boolean
  usingComponents: Record<string, string>
}
const APP = JSON.parse(read(DIR + '../../../app.json')) as {
  subpackages: { root: string; pages: string[] }[]
}
const SHEET_TS = read(DIR + '../../../components/user-sheet/user-sheet.ts')
const CHALLENGES = read(DIR + '../../../lib/challenges.ts')
const COPY_SRC = read(DIR + '../../../copy/zh-CN.ts')
const ICON_NAMES = read(DIR + '../../../lib/icon-names.ts')

describe('单词统计（prd §7.15）', () => {
  it('列表：单词 / 次数 / 平均分；空态 / 重试 / 下拉刷新齐全', () => {
    expect(WXML).toContain('{{item.word}}')
    expect(WXML).toContain('{{item.count}}{{copy.countSuffix}}')
    expect(WXML).toContain('{{item.averageText}}')
    expect(WXML).toContain('{{copy.emptyTitle}}')
    expect(WXML).toContain('{{copy.emptyHint}}')
    expect(WXML).toContain('bindtap="onRetry"')
    expect(WXML).toContain('{{totalWords}}')
    expect(WXML).toContain('{{totalReads}}')
    expect(JSON_SRC.enablePullDownRefresh).toBe(true)
    expect(TS).toContain('fetchWordStats()')
    expect(TS).toContain('formatScore(item.averageScore)')
  })

  it('页面上滚时顶部导航条切统一底色（与其他二级页同一套 notifyNavScroll）', () => {
    expect(TS).toContain('onPageScroll(')
    expect(TS).toContain('notifyNavScroll(this, e.scrollTop)')
    expect(WXML).toContain('<nav-bar id="nav"')
  })

  it('点词打开词典词卡（复用 word-sheet）', () => {
    expect(JSON_SRC.usingComponents['word-sheet']).toBe('/components/word-sheet/word-sheet')
    expect(WXML).toContain('<word-sheet')
    expect(WXML).toContain('article-id=""')
    expect(WXML).toContain('bindtap="onOpenWord"')
    expect(TS).toContain('wordSheet')
  })

  it('每行单词后有加号：点击加入生词本，已加入的显示勾（不触发整行词典）', () => {
    expect(JSON_SRC.usingComponents['ui-icon']).toBe('/components/ui-icon/ui-icon')
    expect(WXML).toContain('catchtap="onAddVocab"')
    expect(WXML).toContain("'local:plus'")
    expect(WXML).toContain("'local:checked'")
    expect(TS).toContain('listVocab()')
    expect(TS).toContain('addVocabWord(word)')
    expect(TS).toContain('wordStatKeyOf(item.word)')
    expect(TS).toContain('added: addedKeys.has(item.word)')
    expect(TS).toContain('rows: this.data.rows.map((r) => (r.word === word ? { ...r, added: true } : r))')
    expect(TS).toContain('if (!row || row.added || this.addingWords.has(word)) return')
    /** 按钮在行尾：平均分之后、单词/次数不在其后 */
    expect(WXML.indexOf('{{item.averageText}}')).toBeLessThan(WXML.indexOf('catchtap="onAddVocab"'))
    expect(WXML.indexOf('{{item.word}}')).toBeLessThan(WXML.indexOf('{{item.count}}'))
  })

  it('用户面板入口：原「学习统计」占位换成可点的「单词统计」', () => {
    const me = APP.subpackages.find((p) => p.root === 'pages/me')
    expect(me?.pages).toContain('word-stats/word-stats')
    expect(SHEET_TS).toContain("key: 'wordStats'")
    expect(SHEET_TS).toContain("icon: 'keyline-icons:whole-word-sharp'")
    expect(ICON_NAMES).toContain("'keyline-icons:whole-word-sharp'")
    expect(COPY_SRC).toContain("menuText4: '读过的单词'")
    expect(SHEET_TS).toContain('openWordStatsPage()')
    expect(SHEET_TS).not.toContain("key: 'report'")
    expect(SHEET_TS).not.toContain('openReportPage')
    expect(CHALLENGES).toContain('export function openWordStatsPage')
    expect(CHALLENGES).toContain('ROUTES.wordStats.url, ROUTES.wordStats.route')
  })

  it('用户面板「读过的单词」右侧显示读过单词总量', () => {
    expect(SHEET_TS).toContain('fetchWordStats()')
    expect(SHEET_TS).toContain('wordCount: words.value.totalWords')
    expect(SHEET_TS).toContain('wordStats: this.data.wordCount')
  })
})
