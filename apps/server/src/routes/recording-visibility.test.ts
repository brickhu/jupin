import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf-8')
const USER = read('./user.ts')
const PARTICIPATION = read('./participation.ts')
const SERVICE = read('../services/participations.ts')
const LIST = read('../services/article-participations.ts')
const SCHEMA = read('../db/schema.ts')
const MIGRATION = read('../../drizzle/0111_move_show_recording_to_participations.sql')
const ME_VIEW = read('../services/me-view.ts')

describe('单条录音的榜单收听开关 · 服务端', () => {
  it('开关在 participations（不是 users），默认 true；迁移按参与行加列并删掉全局列', () => {
    expect(SCHEMA.match(/showRecording:/g)?.length).toBe(1)
    expect(SCHEMA).toContain("showRecording: boolean('show_recording').notNull().default(true)")
    expect(MIGRATION).toContain('ALTER TABLE `participations` ADD `show_recording` boolean DEFAULT true NOT NULL')
    expect(MIGRATION).toContain('ALTER TABLE `users` DROP COLUMN `show_recording`')
    expect(ME_VIEW).not.toContain('showRecording')
  })

  it('设置接口按 articleId 定位当前用户的参与记录，只走服务层写 participations', () => {
    expect(USER).not.toContain("path: '/recording-visibility'")
    expect(USER).toContain("path: '/participation/{articleId}/recording-visibility'")
    expect(USER).toContain('setParticipationRecordingVisibility(')
    expect(USER).toContain('c.req.param(\'articleId\')')
    expect(USER).not.toContain('users.showRecording')
    expect(SERVICE).toContain('export async function setParticipationRecordingVisibility(')
    expect(SERVICE).toContain('.set({ showRecording })')
    expect(SERVICE).toContain('eq(participations.articleId, articleId)')
  })

  it('重算 / 重建参与行不覆盖用户设置的 showRecording', () => {
    const upsert = SERVICE.slice(SERVICE.indexOf('async function upsertOne'), SERVICE.indexOf('export async function syncParticipation'))
    expect(upsert.length).toBeGreaterThan(0)
    expect(upsert).not.toContain('showRecording')
  })

  it('全站读取按参与记录：公开详情、本人详情、榜单行都取 participations.showRecording', () => {
    expect(SERVICE).toContain('showRecording: participations.showRecording')
    expect(LIST).toContain('showRecording: participations.showRecording')
    expect(LIST).toContain('showRecording: r.showRecording !== false')
    expect(SERVICE).toContain('showRecording: row.showRecording !== false')
  })

  it('仅榜单点听被拦；分享回流 audio=true 与带语音小程序码保持原样', () => {
    expect(PARTICIPATION).toContain('record.showRecording === false')
    expect(PARTICIPATION).toContain('participationRecordById(id, { withAudio: true })')
    expect(SERVICE).not.toContain('record.showRecording === false')
    expect(PARTICIPATION).not.toContain("=== 'true' && record.showRecording")
    expect(SERVICE).not.toContain('users.showRecording')
  })
})
