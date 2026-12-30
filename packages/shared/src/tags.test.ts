import { describe, expect, it } from 'vitest'
import {
  MAX_ARTICLE_TAGS,
  MAX_RESONANCE_TAGS,
  filterKnownTags,
  normalizeTags,
  tagsPromptSection,
} from './tags'

describe('标签', () => {
  it('去空 + 去重 + 保序', () => {
    expect(normalizeTags([' 名言 ', '名言', '', '   ', '绕口令', 3, null])).toEqual(['名言', '绕口令'])
  })

  it('不是数组就是空数组', () => {
    for (const v of [undefined, null, '名言', 3, {}]) expect(normalizeTags(v)).toEqual([])
  })

  it('最多留 MAX_ARTICLE_TAGS 个', () => {
    const many = Array.from({ length: MAX_ARTICLE_TAGS + 5 }, (_, i) => 'T' + i)
    expect(normalizeTags(many)).toHaveLength(MAX_ARTICLE_TAGS)
  })

  it('共鸣标签支持多选（最多 3 个），保序、去重、丢掉词表外标签', () => {
    expect(MAX_RESONANCE_TAGS).toBe(3)
    expect(filterKnownTags(['成长', '不存在', '燃', '成长', '通透', '爱'])).toEqual(['成长', '燃', '通透'])
    expect(filterKnownTags([])).toEqual([])
    expect(tagsPromptSection()).toContain('最多 ' + MAX_RESONANCE_TAGS + ' 个')
  })
})
