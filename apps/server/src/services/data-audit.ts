import { and, asc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm'
import { normalizeLexicalWord } from '@jushuo/shared'

import { db, type Executor } from '../db'
import { cookieLedger, participations, submissions, userWordStats, users } from '../db/schema'
import { claimCookies, reconcileCookieBalance } from './cookies'
import { confirmSubmission } from './confirm'
import { countedAsRecord } from './record-rule'
import { repairConfirmedSubmission } from './sweep'
import { expectedWordStatsForUser, rebuildWordStatsForUser } from './word-stats'

/**
 * ⭐ B503：存量数据一致性审计与**定向**修复。
 *
 * - 审计函数只读，默认报告全部用户，也可限定一个 userId / submissionId。
 * - 修复函数只处理指定用户或指定提交，复用确认 / 结算 / 领饼干 / 单词统计重建
 *   这些幂等业务入口；不提供清库、整表覆盖或跨用户修复入口。
 * - `confirmed_at` 是“已确认”的唯一判据；`participations.status` 已在 B501 删除。
 */

export const DATA_AUDIT_KINDS = [
  'confirmed_unsettled',
  'confirmed_cookie_unclaimed',
  'stale_pending_pointer',
  'word_stats_mismatch',
  'cookie_balance_mismatch',
] as const

export type DataAuditKind = (typeof DATA_AUDIT_KINDS)[number]

export interface DataAuditIssue {
  kind: DataAuditKind
  userId: number
  submissionId?: string
  articleId?: string
  detail: string
}

export interface DataAuditReport {
  ok: boolean
  scope: { userId?: number; submissionId?: string }
  counts: Record<DataAuditKind, number>
  totalIssues: number
  affectedUsers: number[]
  issues: DataAuditIssue[]
}

export interface DataRepairAction {
  kind: DataAuditKind
  userId: number
  submissionId?: string
  detail: string
}

export interface DataRepairResult {
  scope: { userId?: number; submissionId?: string }
  before: DataAuditReport
  actions: DataRepairAction[]
  after: DataAuditReport
}

function emptyCounts(): Record<DataAuditKind, number> {
  return {
    confirmed_unsettled: 0,
    confirmed_cookie_unclaimed: 0,
    stale_pending_pointer: 0,
    word_stats_mismatch: 0,
    cookie_balance_mismatch: 0,
  }
}

export interface WordStatsComparison {
  missing: string[]
  extra: string[]
  mismatched: string[]
  malformed: string[]
  duplicateNormalized: string[]
}

export function compareWordStats(
  expectedRows: Array<{ word: string; count: number; scoreSum: number }>,
  storedRows: Array<{ word: string; readCount: number; scoreSum: number }>,
): WordStatsComparison {
  const expected = new Map(expectedRows.map((r) => [r.word, r]))
  const stored = new Map(
    storedRows.map((r) => [r.word, { count: Number(r.readCount), scoreSum: Number(r.scoreSum) }]),
  )
  const missing: string[] = []
  const extra: string[] = []
  const mismatched: string[] = []
  const malformed: string[] = []
  const normalized = new Map<string, number>()

  for (const row of storedRows) {
    const word = String(row.word ?? '')
    const norm = normalizeLexicalWord(word)
    normalized.set(norm, (normalized.get(norm) ?? 0) + 1)
    const got = stored.get(word)!
    const exp = expected.get(word)
    if (!Number.isFinite(got.count) || !Number.isFinite(got.scoreSum) || got.count <= 0 || got.scoreSum < 0) {
      malformed.push(word)
    }
    if (!exp) {
      extra.push(word)
    } else if (got.count !== exp.count || Math.abs(got.scoreSum - exp.scoreSum) > 1e-6) {
      mismatched.push(word)
    }
  }
  for (const row of expectedRows) {
    if (!stored.has(row.word)) missing.push(row.word)
  }
  const duplicateNormalized = [...normalized.entries()]
    .filter(([, count]) => count > 1)
    .map(([word, count]) => word + '×' + count)

  return { missing, extra, mismatched, malformed, duplicateNormalized }
}

function formatList(items: string[]): string {
  if (items.length === 0) return '0'
  return items.length + '(' + items.slice(0, 3).join(',') + (items.length > 3 ? ',…' : '') + ')'
}

export async function auditDataConsistency(
  opts: { userId?: number; submissionId?: string } = {},
): Promise<DataAuditReport> {
  const counts = emptyCounts()
  const issues: DataAuditIssue[] = []
  const push = (issue: DataAuditIssue): void => {
    counts[issue.kind] += 1
    issues.push(issue)
  }

  const subConds = [eq(submissions.status, 'scored'), countedAsRecord()]
  if (opts.userId !== undefined) subConds.push(eq(submissions.userId, opts.userId))
  if (opts.submissionId !== undefined) subConds.push(eq(submissions.id, opts.submissionId))

  const unsettled = await db
    .select({
      id: submissions.id,
      userId: submissions.userId,
      articleId: submissions.articleId,
      pointsEarned: submissions.pointsEarned,
    })
    .from(submissions)
    .where(and(...subConds, isNull(submissions.cookiesEarned)))
    .orderBy(asc(submissions.userId), asc(submissions.id))
  for (const row of unsettled) {
    push({
      kind: 'confirmed_unsettled',
      userId: row.userId,
      submissionId: row.id,
      articleId: row.articleId,
      detail: '已确认但 cookies_earned 为空（尚未结算）',
    })
  }

  const missingCredit = await db
    .select({
      id: submissions.id,
      userId: submissions.userId,
      articleId: submissions.articleId,
      earned: submissions.cookiesEarned,
    })
    .from(submissions)
    .leftJoin(
      cookieLedger,
      and(
        eq(cookieLedger.reason, 'conquer'),
        eq(cookieLedger.refType, 'submission'),
        eq(cookieLedger.refId, submissions.id),
        eq(cookieLedger.userId, submissions.userId),
      ),
    )
    .where(and(...subConds, gt(submissions.cookiesEarned, 0), isNull(cookieLedger.id)))
    .orderBy(asc(submissions.userId), asc(submissions.id))
  for (const row of missingCredit) {
    push({
      kind: 'confirmed_cookie_unclaimed',
      userId: row.userId,
      submissionId: row.id,
      articleId: row.articleId,
      detail: '已确认且 cookies_earned=' + row.earned + '，但 cookie_ledger 无对应 conquer 流水',
    })
  }

  const pConds = [
    isNotNull(participations.pendingSubmissionId),
    countedAsRecord(),
    eq(submissions.userId, participations.userId),
  ]
  if (opts.userId !== undefined) pConds.push(eq(participations.userId, opts.userId))
  if (opts.submissionId !== undefined) pConds.push(eq(participations.pendingSubmissionId, opts.submissionId))
  const stalePending = await db
    .select({
      userId: participations.userId,
      articleId: participations.articleId,
      pendingSubmissionId: participations.pendingSubmissionId,
    })
    .from(participations)
    .innerJoin(submissions, eq(submissions.id, participations.pendingSubmissionId))
    .where(and(...pConds))
    .orderBy(asc(participations.userId), asc(participations.articleId))
  for (const row of stalePending) {
    if (!row.pendingSubmissionId) continue
    push({
      kind: 'stale_pending_pointer',
      userId: row.userId,
      submissionId: row.pendingSubmissionId,
      articleId: row.articleId,
      detail: 'participations.pending_submission_id 指向已确认提交',
    })
  }

  /** 精确提交审计只看提交级问题；用户级派生统计由 --user / 全量审计负责。 */
  if (opts.submissionId === undefined) {
    const candidateIds = new Set<number>()
    if (opts.userId !== undefined) {
      candidateIds.add(opts.userId)
    } else {
      const [confirmedUsers, storedUsers] = await Promise.all([
        db
          .selectDistinct({ userId: submissions.userId })
          .from(submissions)
          .where(countedAsRecord()),
        db.selectDistinct({ userId: userWordStats.userId }).from(userWordStats),
      ])
      for (const row of confirmedUsers) candidateIds.add(row.userId)
      for (const row of storedUsers) candidateIds.add(row.userId)
    }

    for (const userId of [...candidateIds].sort((a, b) => a - b)) {
      const expected = await expectedWordStatsForUser(userId)
      const stored = await db
        .select({
          word: userWordStats.word,
          readCount: userWordStats.readCount,
          scoreSum: userWordStats.scoreSum,
        })
        .from(userWordStats)
        .where(eq(userWordStats.userId, userId))
        .orderBy(asc(userWordStats.word))
      const diff = compareWordStats(expected.rows, stored)
      if (
        diff.missing.length === 0 &&
        diff.extra.length === 0 &&
        diff.mismatched.length === 0 &&
        diff.malformed.length === 0 &&
        diff.duplicateNormalized.length === 0
      ) {
        continue
      }
      push({
        kind: 'word_stats_mismatch',
        userId,
        detail:
          '期望=' + expected.rows.length + ' 词 / 实测=' + stored.length + ' 词；' +
          '缺=' + formatList(diff.missing) +
          ' 多=' + formatList(diff.extra) +
          ' 值不符=' + formatList(diff.mismatched) +
          ' 非法=' + formatList(diff.malformed) +
          ' 重复归一=' + formatList(diff.duplicateNormalized),
      })
    }

    const cookieUserFilter = opts.userId !== undefined ? eq(users.id, opts.userId) : undefined
    const cookieRows = await db
      .select({
        userId: users.id,
        cookies: users.cookies,
        ledger: sql<string | null>`COALESCE(SUM(${cookieLedger.delta}), 0)`,
      })
      .from(users)
      .leftJoin(cookieLedger, eq(cookieLedger.userId, users.id))
      .where(cookieUserFilter)
      .groupBy(users.id, users.cookies)
      .orderBy(asc(users.id))
    for (const row of cookieRows) {
      const stored = Number(row.cookies)
      const ledger = Number(row.ledger ?? 0)
      if (stored === ledger) continue
      push({
        kind: 'cookie_balance_mismatch',
        userId: row.userId,
        detail: 'users.cookies=' + stored + '，流水合计=' + ledger + '，差=' + (stored - ledger),
      })
    }
  }

  const affectedUsers = [...new Set(issues.map((i) => i.userId))].sort((a, b) => a - b)
  return {
    ok: issues.length === 0,
    scope: {
      ...(opts.userId !== undefined ? { userId: opts.userId } : {}),
      ...(opts.submissionId !== undefined ? { submissionId: opts.submissionId } : {}),
    },
    counts,
    totalIssues: issues.length,
    affectedUsers,
    issues,
  }
}

async function repairOneSubmissionIssue(issue: DataAuditIssue, actions: DataRepairAction[]): Promise<void> {
  const submissionId = issue.submissionId
  if (!submissionId) return
  if (issue.kind === 'stale_pending_pointer') {
    const res = await confirmSubmission(issue.userId, submissionId)
    actions.push({
      kind: issue.kind,
      userId: issue.userId,
      submissionId,
      detail: 'confirmSubmission → ' + (res ? 'confirmed=' + res.confirmed : 'null'),
    })
    return
  }
  if (issue.kind === 'confirmed_unsettled') {
    const res = await repairConfirmedSubmission(issue.userId, submissionId)
    actions.push({
      kind: issue.kind,
      userId: issue.userId,
      submissionId,
      detail: 'repairConfirmedSubmission → ' + (res ? JSON.stringify(res) : 'null'),
    })
    return
  }
  if (issue.kind === 'confirmed_cookie_unclaimed') {
    const res = await claimCookies(issue.userId, submissionId)
    actions.push({
      kind: issue.kind,
      userId: issue.userId,
      submissionId,
      detail: 'claimCookies → ' + (res ? 'claimed=' + res.claimed : 'null'),
    })
  }
}

/** 只修复一个用户；按问题类型复用幂等业务入口，修完立即重审。 */
export async function repairDataForUser(userId: number): Promise<DataRepairResult> {
  const before = await auditDataConsistency({ userId })
  const actions: DataRepairAction[] = []
  if (before.totalIssues === 0) {
    return { scope: { userId }, before, actions, after: before }
  }

  for (const issue of before.issues) {
    await repairOneSubmissionIssue(issue, actions)
  }

  let mid = await auditDataConsistency({ userId })
  if (mid.issues.some((i) => i.kind === 'word_stats_mismatch')) {
    await db.transaction((tx) => rebuildWordStatsForUser(userId, tx))
    actions.push({
      kind: 'word_stats_mismatch',
      userId,
      detail: '重建该用户 user_word_stats',
    })
    mid = await auditDataConsistency({ userId })
  }
  if (mid.issues.some((i) => i.kind === 'cookie_balance_mismatch')) {
    const res = await reconcileCookieBalance(userId)
    if (res) {
      actions.push({
        kind: 'cookie_balance_mismatch',
        userId,
        detail: '按流水合计校正 users.cookies：' + res.before + ' → ' + res.after,
      })
      mid = await auditDataConsistency({ userId })
    }
  }

  return { scope: { userId }, before, actions, after: mid }
}

/** 只修复一个精确 submissionId（用于已确认未结算 / 未领饼干 / 它造成的 pending 残留）。 */
export async function repairDataForSubmission(submissionId: string): Promise<DataRepairResult> {
  const before = await auditDataConsistency({ submissionId })
  const actions: DataRepairAction[] = []
  if (before.totalIssues === 0) {
    return { scope: { submissionId }, before, actions, after: before }
  }
  for (const issue of before.issues) {
    await repairOneSubmissionIssue(issue, actions)
  }
  const after = await auditDataConsistency({ submissionId })
  return { scope: { submissionId }, before, actions, after }
}
