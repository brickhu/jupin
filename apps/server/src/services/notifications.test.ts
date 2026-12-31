import { describe, expect, it } from 'vitest'

import type { Executor } from '../db'
import { dispatchNotification } from './notifications'

/**
 * 统一写入口的行为单测（不连库）—— 用假的 executor 接住 insert 的行。
 * 覆盖反超通知的 `{rank}` 快照、自定义去重 key 与通用过滤。
 */
function captureRows(): {
  tx: Executor
  rows: Array<Record<string, unknown>>
} {
  const rows: Array<Record<string, unknown>> = []
  const tx = {
    insert: () => ({
      ignore: () => ({
        values: async (batch: Array<Record<string, unknown>>) => {
          rows.push(...batch)
        },
      }),
    }),
  } as unknown as Executor
  return { tx, rows }
}

describe('dispatchNotification · overtake（反超通知）', () => {
  it('写入名次快照与导致反超的提交 key；去重收件人并剔除自己 / 无效 id', async () => {
    const { tx, rows } = captureRows()
    const attempted = await dispatchNotification({
      kind: 'overtake',
      actorId: 2,
      recipientIds: [1, 2, 1, 0, -3],
      articleId: 'article-a',
      targetKey: 'submission-1',
      rank: 3,
      tx,
    })
    expect(attempted).toBe(1)
    expect(rows).toEqual([
      {
        recipientId: 1,
        actorId: 2,
        kind: 'overtake',
        targetKey: 'submission-1',
        articleId: 'article-a',
        participationId: null,
        rankSnapshot: 3,
      },
    ])
  })

  it('不同提交（新的反超事件）有不同 targetKey，各写一行', async () => {
    const { tx, rows } = captureRows()
    for (const targetKey of ['submission-1', 'submission-2']) {
      await dispatchNotification({
        kind: 'overtake',
        actorId: 2,
        recipientIds: [1],
        articleId: 'article-a',
        targetKey,
        rank: 3,
        tx,
      })
    }
    expect(rows.map((r) => r.targetKey)).toEqual(['submission-1', 'submission-2'])
    expect(rows.every((r) => r.rankSnapshot === 3)).toBe(true)
  })

  it('缺 rank 或缺 targetKey 直接抛错（接线错误不静默丢通知）', async () => {
    const { tx } = captureRows()
    await expect(
      dispatchNotification({
        kind: 'overtake',
        actorId: 2,
        recipientIds: [1],
        articleId: 'article-a',
        targetKey: 'submission-1',
        tx,
      }),
    ).rejects.toThrow(/缺 rank/)
    await expect(
      dispatchNotification({
        kind: 'overtake',
        actorId: 2,
        recipientIds: [1],
        articleId: 'article-a',
        rank: 3,
        tx,
      }),
    ).rejects.toThrow(/缺 targetKey/)
  })

  it('不带 {rank} 的类型不落名次快照', async () => {
    const { tx, rows } = captureRows()
    await dispatchNotification({
      kind: 'like',
      actorId: 2,
      recipientIds: [1],
      articleId: 'article-a',
      participationId: 'participation-1',
      rank: 9,
      tx,
    })
    expect(rows[0]?.rankSnapshot).toBeNull()
    expect(rows[0]?.targetKey).toBe('participation-1')
  })
})
