import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf-8')
const USER = read('./user.ts')
const PARTICIPATION = read('./participation.ts')
const SERVICE = read('../services/participations.ts')
const LIST = read('../services/article-participations.ts')
const SCHEMA = read('../db/schema.ts')
const MIGRATION = read('../../drizzle/0110_add_show_recording.sql')
const ME_VIEW = read('../services/me-view.ts')
const OPENAPI = read('../openapi/schemas.ts')

describe('录音展示开关 · 服务端', () => {
  it('users.show_recording 默认 true，迁移添加 NOT NULL DEFAULT true', () => {
    expect(SCHEMA).toContain("showRecording: boolean('show_recording').notNull().default(true)")
    expect(MIGRATION).toContain('ALTER TABLE `users` ADD `show_recording` boolean DEFAULT true NOT NULL')
  })

  it('设置接口在鉴权 /api/user/* 下，只收布尔值并写回 users', () => {
    expect(USER).toContain("path: '/recording-visibility'")
    expect(USER).toContain("method: 'post'")
    expect(USER).toContain('security: [{ userToken: [] }]')
    expect(USER).toContain('showRecording: z.boolean()')
    expect(USER).toContain('typeof body?.showRecording !== \'boolean\'')
    expect(USER).toContain('.set({ showRecording: body.showRecording })')
    expect(USER).toContain('RecordingVisibilityResponseSchema')
  })

  it('MeResponse 带出开关；客户端能读当前值', () => {
    expect(ME_VIEW).toContain('showRecording: user.showRecording !== false')
    expect(OPENAPI).toContain('showRecording: z.boolean().openapi(')
  })

  it('关闭展示后，公开详情 / 公开音频 / 榜单行全部按用户设置收住', () => {
    expect(SERVICE).toContain('showRecording: users.showRecording')
    expect(SERVICE).toContain('record.showRecording === false')
    expect(SERVICE).toContain('showRecording: row.showRecording !== false')
    expect(LIST).toContain('showRecording: users.showRecording')
    expect(LIST).toContain('showRecording: r.showRecording !== false')
    expect(PARTICIPATION).toContain('record.showRecording !== false')
  })

  it('关闭展示后，带语音小程序码退化为普通码；本人接口不受影响', () => {
    expect(PARTICIPATION).toContain("const withAudio = c.req.query('audio') === 'true' && record.showRecording !== false")
    expect(SERVICE).toContain('const [row] = await db')
    expect(SERVICE).toContain('participationRecordOf(')
  })
})
