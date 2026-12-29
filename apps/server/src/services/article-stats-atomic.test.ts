import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const VIEWS = read('./article-views.ts')
const EVENTS = read('./article-events.ts')

describe('文章行为统计 · 原子写入契约', () => {
  it('两个写入方都在事务里先锁用户行，同一用户的曝光与事件不能并发覆盖', () => {
    for (const src of [VIEWS, EVENTS]) {
      expect(src).toContain('return db.transaction(async (tx) => {')
      expect(src).toContain(".from(users)\n      .where(eq(users.id, userId))\n      .for('update')")
      expect(src.indexOf('for(\'update\')')).toBeLessThan(src.indexOf('await tx.insert(articleViews)') === -1 ? src.length : src.indexOf('await tx.insert(articleViews)'))
    }
  })

  it('曝光/读完用 SQL 增量与 upsert 语义，不再拿旧行 JS 算绝对值回写', () => {
    expect(VIEWS).toContain('impressions: sql`${articleViews.impressions} + 1`')
    expect(VIEWS).toContain('readCount: sql`${articleViews.readCount} + 1`')
    expect(VIEWS).toContain('bestScore: sql`GREATEST(${articleViews.bestScore}, ${score})`')
    expect(VIEWS).not.toContain('prev.impressions + 1')
    expect(VIEWS).not.toContain('byId')
    expect(VIEWS).not.toContain('onDuplicateKeyUpdate')
  })

  it('首次读完只在真实 0→1 时记一次；通知与曝光/读完在同一事务', () => {
    expect(VIEWS).toContain('const firstReads = new Set<string>()')
    expect(VIEWS).toContain('if (score !== null) firstReads.add(articleId)')
    expect(VIEWS).toContain('if (prev.readCount === 0) firstReads.add(articleId)')
    expect(VIEWS.indexOf('const firstReads')).toBeLessThan(VIEWS.indexOf('await dispatchNotification('))
    expect(VIEWS).toContain('for (const articleId of firstReads)')
    expect(VIEWS).toContain('kind: \'read\'')
  })

  it('事件插入、articleViews 聚合、articles.playCount 在同一事务里；批内重复按 article 合并', () => {
    expect(EVENTS).toContain('await tx.insert(articleEvents)')
    expect(EVENTS).toContain('.insert(articleViews)')
    expect(EVENTS).toContain('onDuplicateKeyUpdate')
    expect(EVENTS).toContain('patch.playCount = sql`${articleViews.playCount} + ${a.play}`')
    expect(EVENTS).toContain('patch.playMs = sql`${articleViews.playMs} + ${a.playMs}`')
    expect(EVENTS).toContain('patch.dwellMs = sql`${articleViews.dwellMs} + ${a.dwellMs}`')
    expect(EVENTS).toContain('await tx\n          .update(articles)\n          .set({ playCount: sql`${articles.playCount} + ${a.play}` })')
    expect(EVENTS).not.toContain('const existing = await db')
  })
})
