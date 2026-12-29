import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../..')
const SCHEMA = readFileSync(path.join(ROOT, 'apps/server/src/db/schema.ts'), 'utf8')
const SETTLE = readFileSync(path.join(ROOT, 'apps/server/src/services/settle.ts'), 'utf8')
const SHARED_CONSTANTS = readFileSync(
  path.join(ROOT, 'packages/shared/src/constants/index.ts'),
  'utf8',
)
const MIGRATION = readFileSync(
  path.join(ROOT, 'apps/server/drizzle/0109_drop_reward_system.sql'),
  'utf8',
)
const JOURNAL = JSON.parse(
  readFileSync(path.join(ROOT, 'apps/server/drizzle/meta/_journal.json'), 'utf8'),
) as { entries: Array<{ tag: string }> }

describe('B502 休眠奖励系统已删除', () => {
  it('schema、结算与共享常量不再引用奖励规则/发放', () => {
    expect(SCHEMA).not.toContain("mysqlTable('reward_rules'")
    expect(SCHEMA).not.toContain("mysqlTable('reward_grants'")
    expect(SETTLE).not.toContain('evaluateRewards')
    expect(SETTLE).not.toContain('rewards:')
    expect(SHARED_CONSTANTS).not.toContain('TOP_RECORD_FLOOR')
  })

  it('迁移只删除两张废弃奖励表并进入迁移日志', () => {
    expect(MIGRATION).toContain('DROP TABLE `reward_grants`;')
    expect(MIGRATION).toContain('DROP TABLE `reward_rules`;')
    expect((MIGRATION.match(/DROP TABLE/g) ?? []).length).toBe(2)
    expect(MIGRATION).not.toMatch(/\b(DELETE|TRUNCATE|UPDATE|INSERT)\b/i)
    expect(JOURNAL.entries.some((e) => e.tag === '0109_drop_reward_system')).toBe(true)
  })
})
