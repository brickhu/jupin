import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

const USER = read('./user.ts')
const SCHEMAS = read('../openapi/schemas.ts')
const CLIENT = read('../../../miniprogram/src/lib/api/client.ts')
const SHARED = read('../../../../packages/shared/src/types/api.ts')

describe('我的跟读列表分页（GET /api/user/participations）', () => {
  it('接受 limit / offset，默认每页 20、单次上限 50', () => {
    expect(USER).toContain('const PARTICIPATIONS_PAGE_SIZE = 20')
    expect(USER).toContain('const PARTICIPATIONS_MAX_LIMIT = 50')
    expect(USER).toContain('limit: z.string().optional()')
    expect(USER).toContain('offset: z.string().optional()')
    expect(USER).toContain('clampLimit(q.limit, PARTICIPATIONS_PAGE_SIZE, PARTICIPATIONS_MAX_LIMIT)')
    expect(USER).toContain('clampOffset(q.offset)')
  })

  it('SQL 带稳定排序 + limit/offset，并返回分页前 total', () => {
    expect(USER).toContain('.orderBy(desc(participations.lastAt), desc(participations.id))')
    expect(USER).toContain('.limit(limit)')
    expect(USER).toContain('.offset(offset)')
    expect(USER).toContain('const [countRow] = await db')
    expect(USER).toContain('data: { items, total }')
  })

  it('契约响应带 total，客户端按 limit/offset 发请求', () => {
    expect(SHARED).toContain('export interface ParticipationsResponse')
    expect(SHARED).toContain('total: number')
    expect(SCHEMAS).toContain('total: z.number().int().min(0)')
    expect(CLIENT).toContain("params.push('limit=' + q.limit)")
    expect(CLIENT).toContain("params.push('offset=' + q.offset)")
  })
})
