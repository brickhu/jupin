import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'

import { env } from '../src/env'

/**
 * ⭐ B500：删除零引用旧表 / 旧列**之前**的只读归档导出。
 *
 *   pnpm db:archive-legacy
 *     只读盘点：打印每张旧表 / 每列非空值的行数与保留决定，不写文件。
 *
 *   APP_ENV=local pnpm db:archive-legacy --apply
 *     在仓库根的 `.db-archives/` 写一份 JSON（文件权限 0600，目录 0700）。
 *     `.db-archives/` 在 `.gitignore` 里；里面是用户历史数据，绝不能提交。
 *
 *   APP_ENV=prod pnpm db:archive-legacy --apply --out=/secure/path/legacy.json
 *     dev / prod 必须先把文件落到受控位置，再执行迁移。
 *
 * ⚠️ 本脚本只执行 SELECT，不改任何库表；`--apply` 只表示“写归档文件”，不是写库。
 * ⚠️ 迁移会删 `subscriptions` / `reviews` / `vocab_exams` 以及
 *    `users.unionid` / `users.member_until`；迁移后本脚本再跑会报告表/列已不存在。
 */

const SOURCES = [
  {
    key: 'subscriptions',
    table: 'subscriptions',
    retention: '旧会员订阅模型整体废弃：整表导出留档后删除',
  },
  {
    key: 'reviews',
    table: 'reviews',
    retention: '旧 AI 点评异步任务表，业务已不再读写：整表导出留档后删除',
  },
  {
    key: 'vocab_exams',
    table: 'vocab_exams',
    retention: '旧生词小考完成记录；2026-12-29 起不再写入：整表导出留档后删除',
  },
] as const

const USERS_ARCHIVE = {
  key: 'users_legacy_columns',
  table: 'users',
  columns: ['id', 'unionid', 'member_until'] as const,
  retention:
    'users.unionid（历史微信凭据，仅受控归档，不供业务使用）与 users.member_until（旧会员到期缓存）导出非空行后删除列',
} as const

const apply = process.argv.includes('--apply')
const outArg = process.argv.find((arg) => arg.startsWith('--out='))?.slice('--out='.length)
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const outPath =
  outArg ||
  fileURLToPath(
    new URL('../../../.db-archives/legacy-before-b500-' + stamp + '.json', import.meta.url),
  )

async function tableExists(conn: mysql.Connection, table: string): Promise<boolean> {
  const [rows] = await conn.query(
    'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
    [table],
  )
  return Number((rows as { n: number }[])[0]?.n ?? 0) > 0
}

async function columnExists(conn: mysql.Connection, table: string, column: string): Promise<boolean> {
  const [rows] = await conn.query(
    'SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
    [table, column],
  )
  return Number((rows as { n: number }[])[0]?.n ?? 0) > 0
}

async function main(): Promise<void> {
  const conn = await mysql.createConnection({
    uri: env.DATABASE_URL,
    timezone: 'Z',
    /** 保留数据库里的原始日期字符串，避免驱动本地时区把归档时间挪走 */
    dateStrings: true,
  })
  try {
    const counts: Record<string, unknown> = {}
    const data: Record<string, unknown[]> = {}

    console.log(appEnvLabel())
    console.log(apply ? '模式：归档导出（只读 SELECT + 写本地文件）' : '模式：只读盘点（不写文件）')
    console.log('')

    for (const source of SOURCES) {
      const present = await tableExists(conn, source.table)
      if (!present) {
        counts[source.key] = { present: false, rows: 0 }
        data[source.key] = []
        console.log(source.table + '：不存在（迁移已执行？）')
        continue
      }
      const [rows] = await conn.query('SELECT * FROM ?? ORDER BY id', [source.table])
      const list = rows as Record<string, unknown>[]
      counts[source.key] = { present: true, rows: list.length }
      data[source.key] = list
      console.log(source.table + '：' + list.length + ' 行 · ' + source.retention)
    }

    const usersTable = await tableExists(conn, 'users')
    const hasUnionid = usersTable && (await columnExists(conn, 'users', 'unionid'))
    const hasMemberUntil = usersTable && (await columnExists(conn, 'users', 'member_until'))
    let userRows: Record<string, unknown>[] = []
    let unionidCount: number | null = null
    let memberUntilCount: number | null = null
    if (hasUnionid || hasMemberUntil) {
      const selectCols = ['id', hasUnionid ? 'unionid' : null, hasMemberUntil ? 'member_until' : null]
        .filter((c): c is string => Boolean(c))
        .map((c) => '`' + c + '`')
        .join(', ')
      const predicates = [
        hasUnionid ? '`unionid` IS NOT NULL' : null,
        hasMemberUntil ? '`member_until` IS NOT NULL' : null,
      ].filter((c): c is string => Boolean(c))
      const [rows] = await conn.query(
        'SELECT ' + selectCols + ' FROM `users` WHERE ' + predicates.join(' OR ') + ' ORDER BY id',
      )
      userRows = rows as Record<string, unknown>[]
      if (hasUnionid) {
        const [r] = await conn.query('SELECT COUNT(*) AS n FROM `users` WHERE `unionid` IS NOT NULL')
        unionidCount = Number((r as { n: number }[])[0]?.n ?? 0)
      }
      if (hasMemberUntil) {
        const [r] = await conn.query(
          'SELECT COUNT(*) AS n FROM `users` WHERE `member_until` IS NOT NULL',
        )
        memberUntilCount = Number((r as { n: number }[])[0]?.n ?? 0)
      }
    }
    counts[USERS_ARCHIVE.key] = {
      present: usersTable,
      columnsPresent: { unionid: hasUnionid, member_until: hasMemberUntil },
      unionidNonNull: unionidCount,
      memberUntilNonNull: memberUntilCount,
      rows: userRows.length,
    }
    data[USERS_ARCHIVE.key] = userRows
    console.log(
      'users 旧列：unionid 非空 ' +
        String(unionidCount ?? '列不存在') +
        ' 行 / member_until 非空 ' +
        String(memberUntilCount ?? '列不存在') +
        ' 行 · ' +
        USERS_ARCHIVE.retention,
    )

    const report = {
      schemaVersion: 1,
      task: 'B500',
      exportedAt: new Date().toISOString(),
      appEnv: process.env.APP_ENV ?? 'local',
      decisions: {
        subscriptions: SOURCES[0].retention,
        reviews: SOURCES[1].retention,
        vocab_exams: SOURCES[2].retention,
        users_legacy_columns: USERS_ARCHIVE.retention,
      },
      counts,
      data,
    }

    if (!apply) {
      console.log('')
      console.log('（只看不写；加 --apply 才会把上面的数据写成受控 JSON 归档文件）')
      return
    }

    if (existsSync(outPath)) {
      throw new Error('归档文件已存在，拒绝覆盖：' + outPath)
    }
    mkdirSync(dirname(outPath), { recursive: true, mode: 0o700 })
    writeFileSync(
      outPath,
      JSON.stringify(
        report,
        (_key, value: unknown) => {
          if (value instanceof Date) return value.toISOString()
          if (typeof value === 'bigint') return value.toString()
          return value
        },
        2,
      ),
      { flag: 'wx', mode: 0o600 },
    )
    chmodSync(outPath, 0o600)
    console.log('')
    console.log('✅ 已写入归档文件（0600，切勿提交）：' + outPath)
  } finally {
    await conn.end()
  }
}

function appEnvLabel(): string {
  const mode = process.env.APP_ENV ?? 'local'
  const db = env.DATABASE_URL
  const match = /@([^/?]+)/.exec(db)
  return '环境：' + mode + ' · DB host：' + (match?.[1] ?? '(unknown)')
}

await main()
