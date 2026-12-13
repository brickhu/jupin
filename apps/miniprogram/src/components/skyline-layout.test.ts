import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

describe('Skyline 全屏层', () => {
  it('⭐ 不用 inset:0 简写，改四边 longhand', () => {
    for (const p of ['sentence-cover/sentence-cover.wxml', 'flow-modal/flow-modal.wxml']) {
      const code = read(p)
      expect(code, p).not.toContain('inset-0')
      expect(code, p).toContain('top-0 right-0 bottom-0 left-0')
    }
  })
})
