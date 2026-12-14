import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const WXML = read(DIR + 'vocab-list.wxml')
const TS = read(DIR + 'vocab-list.ts')
const JSON_SRC = JSON.parse(read(DIR + 'vocab-list.json')) as {
  usingComponents: Record<string, string>
}

describe('生词列表（设计稿 pages/me/words/list）', () => {
  it('行：发音 / 单词 / 未掌握已掌握 / X；点行弹词典', () => {
    expect(WXML).toContain('local:sound')
    expect(WXML).toContain('未掌握')
    expect(WXML).toContain('已掌握')
    expect(WXML).toContain('local:close')
    expect(WXML).toContain('bindtap="onOpenWord"')
    expect(WXML).toContain('catchtap="onSpeak"')
    expect(WXML).toContain('catchtap="onRemove"')
    expect(TS).toContain('wordSheet')
  })

  it('复用词典查看组件（word-sheet）', () => {
    expect(JSON_SRC.usingComponents['word-sheet']).toBe('/components/word-sheet/word-sheet')
    expect(WXML).toContain('<word-sheet')
    expect(WXML).toContain('article-id=""')
  })
})
