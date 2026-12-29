import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../..')
const SCHEMA = readFileSync(path.join(ROOT, 'apps/server/src/db/schema.ts'), 'utf8')
const MIGRATION = readFileSync(
  path.join(ROOT, 'apps/server/drizzle/0107_drop_legacy_tables.sql'),
  'utf8',
)
const JOURNAL = JSON.parse(
  readFileSync(path.join(ROOT, 'apps/server/drizzle/meta/_journal.json'), 'utf8'),
) as { entries: Array<{ tag: string }> }

describe('B500 旧表 / 旧列已归档后删除', () => {
  it('schema 不再定义旧会员 / 点评 / 小考表与 users 的两个旧列', () => {
    for (const legacy of [
      "mysqlTable('subscriptions'",
      "mysqlTable('reviews'",
      "mysqlTable('vocab_exams'",
      "varchar('unionid'",
      "datetime('member_until'",
    ]) {
      expect(SCHEMA, 'schema 仍有旧定义：' + legacy).not.toContain(legacy)
    }
  })

  it('正式迁移只删除这 3 张旧表和 2 个旧列，并已进入迁移日志', () => {
    for (const table of ['reviews', 'subscriptions', 'vocab_exams']) {
      expect(MIGRATION).toContain('DROP TABLE `' + table + '`;')
    }
    expect((MIGRATION.match(/DROP TABLE/g) ?? []).length).toBe(3)
    expect((MIGRATION.match(/DROP COLUMN/g) ?? []).length).toBe(2)
    expect(MIGRATION).toContain('DROP COLUMN `unionid`')
    expect(MIGRATION).toContain('DROP COLUMN `member_until`')
    expect(JOURNAL.entries.some((e) => e.tag === '0107_drop_legacy_tables')).toBe(true)
  })

  it('归档脚本存在，本地产物目录被 git 忽略', () => {
    expect(existsSync(path.join(ROOT, 'apps/server/scripts/archive-legacy-data.ts'))).toBe(true)
    const ignore = readFileSync(path.join(ROOT, '.gitignore'), 'utf8')
    expect(ignore).toContain('.db-archives/')
  })
})
