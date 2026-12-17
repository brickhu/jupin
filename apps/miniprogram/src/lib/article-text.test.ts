import { describe, expect, it } from 'vitest'
import { translationWithAuthor } from './article-text'

describe('译文尾部 · 作者署名', () => {
  it('有译文 + 有 author ⇒ 尾部追加 ` — name`', () => {
    expect(translationWithAuthor('这句是译文。', 'Rumi')).toBe('这句是译文。 — Rumi')
  })

  it('没有 author / author 为空 ⇒ 译文原样，不补破折号', () => {
    expect(translationWithAuthor('这句是译文。', null)).toBe('这句是译文。')
    expect(translationWithAuthor('这句是译文。', '   ')).toBe('这句是译文。')
    expect(translationWithAuthor('这句是译文。', undefined)).toBe('这句是译文。')
  })

  it('没有译文 ⇒ 不显示只有署名的尾巴', () => {
    expect(translationWithAuthor('', 'Rumi')).toBe('')
    expect(translationWithAuthor(null, 'Rumi')).toBe('')
  })

  it('两端 trim 掉多余空白（接口偶发带空格也不多出空格）', () => {
    expect(translationWithAuthor('  译文。 ', '  Rumi  ')).toBe('译文。 — Rumi')
  })
})
