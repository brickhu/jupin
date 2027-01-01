import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf-8')
const ADMIN = read('./admin.ts')
const ENV = read('../env.ts')
const DEPLOY = read('../../../../tools/deploy-cloud.mjs')
const TOOL = read('../../../../tools/push-wx-search.mjs')
const PRD = read('../../../../prd.md')
const DOC = read('../../../../docs/ops/wx-search.md')

describe('微信搜一搜内容接入 · 运维链路', () => {
  it('管理端有批量同步接口，默认 dry-run，显式 apply 才推', () => {
    expect(ADMIN).toContain("path: '/wx-search/sync'")
    expect(ADMIN).toContain('syncWxSearchArticles({')
    expect(ADMIN).toContain('apply: body.apply === true')
    expect(ADMIN).toContain("body.mode === 'live' ? 'live' : 'test'")
    expect(ADMIN).toContain('108003')
    expect(ADMIN).toContain('502')
  })

  it('发布 / 下架 / 删除时按 WX_SEARCH_PUSH_MODE 自动增量同步，失败不阻断写入', () => {
    expect(ADMIN).toContain('const wxSearchMode = wxSearchAutoMode()')
    expect(ADMIN).toContain('pushWxSearchArticle(row, wxSearchMode, row.isActive ? 1 : 3)')
    expect(ADMIN).toContain('pushWxSearchArticle(row, wxSearchMode, 3)')
    expect(ADMIN).toContain('搜一搜同步失败')
    expect(ADMIN).toContain('搜一搜删除同步失败')
    expect(ADMIN.indexOf('搜一搜同步失败')).toBeGreaterThan(-1)
    expect(ADMIN.indexOf('return c.json({ ok: true, data: { id, created } }, 200)')).toBeGreaterThan(
      ADMIN.indexOf('搜一搜同步失败'),
    )
  })

  it('自动模式默认 off；部署工具把变量带进云托管', () => {
    expect(ENV).toContain("WX_SEARCH_PUSH_MODE: z.enum(['off', 'test', 'live']).default('off')")
    expect(ENV).toContain("WX_SEARCH_PUSH_MODE: 'off'")
    expect(DEPLOY).toContain("'WX_SEARCH_PUSH_MODE'")
  })

  it('工具默认只报告、支持 test/live 与 apply；PRD / 运维文档写清外部前置', () => {
    expect(TOOL).toContain("const mode = argValue('--mode') || 'test'")
    expect(TOOL).toContain("const apply = argv.includes('--apply')")
    expect(TOOL).toContain("--mode test")
    expect(TOOL).toContain('108003')
    expect(TOOL).toContain('300')
    expect(PRD).toContain('search.submitPages')
    expect(PRD).toContain('WX_SEARCH_PUSH_MODE=off|test|live')
    expect(DOC).toContain('内容接入')
    expect(DOC).toContain('300 条测试数据')
    expect(DOC).toContain('108003')
  })
})
