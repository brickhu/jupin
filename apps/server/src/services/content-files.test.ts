import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ARTICLE_ID_LENGTH, MAX_ARTICLE_TAGS, MAX_ARTICLE_TAG_CHARS, normalizeLevel, normalizeTags } from '@jushuo/shared'
import { resolveStaticRoot } from './content'

/**
 * 正文静态 JSON 的内容校验（仓库里没有 `content/articles/` 时整组跳过）。
 *
 * ⚠️ 这些 JSON 不是代码，tsc 看不见它们：难度写错、标签重复/带空格，构建不会吭声。
 * ⚠️ 难度现在只校验"是不是合法标签"（A1..C2）—— 不再有 scores 可验算。
 */
const dir = resolveStaticRoot() ? join(resolveStaticRoot()!, 'content/articles') : ''
const hasContent = Boolean(dir) && existsSync(dir)

async function loadAll(): Promise<Array<[string, Record<string, unknown>]>> {
  const files = (await readdir(dir)).filter((n) => n.endsWith('.json')).sort()
  const out: Array<[string, Record<string, unknown>]> = []
  for (const f of files) {
    out.push([f, JSON.parse(await readFile(join(dir, f), 'utf8')) as Record<string, unknown>])
  }
  return out
}

describe.skipIf(!hasContent)('content/articles/*.json', () => {
  it('难度必须能收成 CEFR 标签（老数字也认，认不出 = null）', async () => {
    for (const [file, raw] of await loadAll()) {
      expect(normalizeLevel(raw.difficulty), file + ' 的 difficulty').not.toBeNull()
    }
  })

  it('标签规范（去空 / 去重 / 限个数），且 id 长度对', async () => {
    for (const [file, raw] of await loadAll()) {
      const id = String(raw.id ?? '')
      if (id) expect(id.length, file + ' 的 id 长度').toBe(ARTICLE_ID_LENGTH)
      const tags = normalizeTags(raw.tags)
      expect(tags.length, file + ' 的 tags 超过上限').toBeLessThanOrEqual(MAX_ARTICLE_TAGS)
      for (const t of tags) expect(t.length, file + ' 的标签太长：' + t).toBeLessThanOrEqual(MAX_ARTICLE_TAG_CHARS)
    }
  })
})
