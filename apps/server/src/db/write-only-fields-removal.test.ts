import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../..')
const SCHEMA = readFileSync(path.join(ROOT, 'apps/server/src/db/schema.ts'), 'utf8')
const MIGRATION = readFileSync(
  path.join(ROOT, 'apps/server/drizzle/0108_drop_write_only_fields.sql'),
  'utf8',
)
const JOURNAL = JSON.parse(
  readFileSync(path.join(ROOT, 'apps/server/drizzle/meta/_journal.json'), 'utf8'),
) as { entries: Array<{ tag: string }> }

describe('B501 只写不读字段已删除', () => {
  it('schema 不再定义这 11 个只写字段', () => {
    for (const definition of [
      "audioBytes: int('audio_bytes')",
      "pointsMeta: text('points_meta')",
      "energyState: varchar('energy_state'",
      "wordStats: json('word_stats')",
      "errorStats: json('error_stats')",
      "lastRankCount: int('last_rank_count')",
      "status: varchar('status', { length: 16 }).notNull().default('confirmed')",
      "audioKey: varchar('audio_key', { length: 512 })",
      "wasDue: boolean('was_due')",
      "reward: int('reward')",
    ]) {
      expect(SCHEMA, 'schema 仍有只写字段：' + definition).not.toContain(definition)
    }
  })

  it('cookie_ledger 不再有 participation_id 列 / 索引', () => {
    const start = SCHEMA.indexOf('export const cookieLedger')
    const end = SCHEMA.indexOf('export const pointLedger', start)
    expect(start).toBeGreaterThan(-1)
    const block = SCHEMA.slice(start, end)
    expect(block).not.toContain('participationId')
    expect(block).not.toContain('cookie_ledger_participation_idx')
  })

  it('迁移只删列/索引，不删行、不删表', () => {
    expect(MIGRATION).toContain('DROP INDEX `cookie_ledger_participation_idx`')
    expect((MIGRATION.match(/DROP COLUMN/g) ?? []).length).toBe(11)
    for (const column of [
      'participation_id',
      'audio_key',
      'word_stats',
      'error_stats',
      'last_rank_count',
      'status',
      'audio_bytes',
      'points_meta',
      'energy_state',
      'was_due',
      'reward',
    ]) {
      expect(MIGRATION).toContain('DROP COLUMN `' + column + '`;')
    }
    expect(MIGRATION).not.toMatch(/\b(DELETE|TRUNCATE|DROP TABLE)\b/i)
    expect(JOURNAL.entries.some((e) => e.tag === '0108_drop_write_only_fields')).toBe(true)
  })

  it('保留的 lastRank 仍有真实读取出口（做题队列名次变化）', () => {
    const playlist = readFileSync(
      path.join(ROOT, 'apps/server/src/services/playlist.ts'),
      'utf8',
    )
    expect(playlist).toContain('lastRank: participations.lastRank')
    expect(playlist).toContain('wasOvertaken(p.lastRank')
  })
})
