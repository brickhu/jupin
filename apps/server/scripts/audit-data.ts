import { env } from '../src/env'
import { db } from '../src/db'
import {
  auditDataConsistency,
  DATA_AUDIT_KINDS,
  repairDataForSubmission,
  repairDataForUser,
  type DataAuditReport,
} from '../src/services/data-audit'

/**
 * ⭐ B503：存量数据一致性审计 / 定向修复（默认只读）。
 *
 *   pnpm db:audit                                   全部用户只读报告
 *   pnpm db:audit --user 12                         只审计一个用户（仍只读）
 *   pnpm db:audit --submission <sid>                只审计一条提交（仍只读）
 *   pnpm db:audit --user 12 --apply                 只修复这个用户
 *   pnpm db:audit --submission <sid> --apply        只修复这一条提交
 *
 * ⚠️ 禁止 `--apply` 无范围执行；不支持清库 / 整表覆盖。
 * ⚠️ 修复复用 confirmSubmission / repairConfirmedSubmission / claimCookies /
 *    rebuildWordStatsForUser / reconcileCookieBalance 等幂等业务入口，重复执行无新变化。
 */

function argValue(flag: string): string | undefined {
  if (process.argv.includes(flag)) {
    const i = process.argv.indexOf(flag)
    return process.argv[i + 1]
  }
  const prefix = flag + '='
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length)
}

const apply = process.argv.includes('--apply')
const json = process.argv.includes('--json')
const rawUser = argValue('--user')
const rawSubmission = argValue('--submission')

if (rawUser !== undefined && rawSubmission !== undefined) {
  console.error('❌ --user 与 --submission 只能选一个')
  process.exit(2)
}
let userId: number | undefined
if (rawUser !== undefined) {
  userId = Number(rawUser)
  if (!Number.isInteger(userId) || userId <= 0) {
    console.error('❌ --user 需要正整数 userId')
    process.exit(2)
  }
}
const submissionId = rawSubmission?.trim() || undefined
if (rawSubmission !== undefined && !submissionId) {
  console.error('❌ --submission 不能为空')
  process.exit(2)
}
if (apply && userId === undefined && submissionId === undefined) {
  console.error('❌ --apply 必须同时指定 --user <id> 或 --submission <sid>；禁止无范围修复')
  process.exit(2)
}

function scopeLabel(scope: { userId?: number; submissionId?: string }): string {
  if (scope.userId !== undefined) return 'user=' + scope.userId
  if (scope.submissionId !== undefined) return 'submission=' + scope.submissionId
  return '全部用户'
}

function printReport(report: DataAuditReport): void {
  const mode = process.env.APP_ENV ?? 'local'
  const host = /@([^/?]+)/.exec(env.DATABASE_URL)?.[1] ?? '(unknown)'
  console.log('数据一致性审计（只读） · 环境=' + mode + ' · DB=' + host + ' · 范围=' + scopeLabel(report.scope))
  for (const kind of DATA_AUDIT_KINDS) {
    console.log('  ' + kind.padEnd(28) + report.counts[kind])
  }
  console.log('合计：' + report.totalIssues + ' 处，涉及 ' + report.affectedUsers.length + ' 个用户')
  if (report.issues.length > 0) {
    console.log('')
    for (const issue of report.issues.slice(0, 100)) {
      console.log(
        '  [' + issue.kind + '] user=' + issue.userId +
          (issue.submissionId ? ' submission=' + issue.submissionId : '') +
          (issue.articleId ? ' article=' + issue.articleId : '') +
          ' — ' + issue.detail,
      )
    }
    if (report.issues.length > 100) console.log('  …还有 ' + (report.issues.length - 100) + ' 处')
  }
}

async function main(): Promise<void> {
  const scope = {
    ...(userId !== undefined ? { userId } : {}),
    ...(submissionId !== undefined ? { submissionId } : {}),
  }

  if (!apply) {
    const report = await auditDataConsistency(scope)
    if (json) console.log(JSON.stringify(report, null, 2))
    else printReport(report)
    process.exitCode = report.ok ? 0 : 1
    return
  }

  const result =
    userId !== undefined
      ? await repairDataForUser(userId)
      : await repairDataForSubmission(submissionId!)
  if (json) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    console.log('⚠️ APPLY：只修复范围 ' + scopeLabel(scope) + '（不会触碰其它用户 / 全表覆盖）')
    printReport(result.before)
    console.log('')
    console.log('已执行定向修复 ' + result.actions.length + ' 项：')
    for (const action of result.actions) {
      console.log(
        '  [' + action.kind + '] user=' + action.userId +
          (action.submissionId ? ' submission=' + action.submissionId : '') +
          ' — ' + action.detail,
      )
    }
    console.log('')
    console.log('修复后复核：')
    printReport(result.after)
  }
  process.exitCode = result.after.ok ? 0 : 1
}

await main()
const client = (db as unknown as { $client?: { end?: () => Promise<void> } }).$client
await client?.end?.()
