import { describe, expect, it } from 'vitest'

import { MAX_ARTICLE_WORDS, articleIdOf, plainWordsOf, stripAttribution } from '@jushuo/shared'

import type { ArticleCandidate } from './article-meta'
import {
  candidateTable,
  cellText,
  parsePick,
  pendingProblems,
  prepareCandidates,
  type DraftCandidate,
  type PendingFields,
} from './jupin-core'

describe('parsePick —— 用户选的编号', () => {
  it('逗号 / 中文逗号 / 顿号 / 范围 / 去重升序', () => {
    expect(parsePick('1,3,5', 5)).toEqual([1, 3, 5])
    expect(parsePick('3，1、1', 5)).toEqual([1, 3])
    expect(parsePick('2-4', 5)).toEqual([2, 3, 4])
    expect(parsePick('1-2, 4', 5)).toEqual([1, 2, 4])
  })

  it('all / 全部 / 全选 = 全部候选', () => {
    for (const s of ['all', 'ALL', '*', '全部', '全选']) expect(parsePick(s, 3)).toEqual([1, 2, 3])
  })

  it('越界 / 空 / 写反 / 认不出的编号都报错（不静默丢）', () => {
    expect(() => parsePick('', 3)).toThrow(/还没有选/)
    expect(() => parsePick('0', 3)).toThrow(/不在 1–3/)
    expect(() => parsePick('4', 3)).toThrow(/不在 1–3/)
    expect(() => parsePick('3-1', 3)).toThrow(/范围写反/)
    expect(() => parsePick('x', 3)).toThrow(/认不出/)
  })
})

describe('候选表', () => {
  it('表格单元格转义竖线 / 压掉换行', () => {
    expect(cellText('A | B\nC   D')).toBe('A \\| B C D')
  })

  it('逐行给 # / 正文 / 译文 / 难度 / 标签 / 备注', () => {
    const row = (over: Partial<DraftCandidate>): DraftCandidate =>
      ({
        index: 1,
        text: 'Stay hungry.',
        translation: '保持求知',
        difficulty: 'B1',
        tags: ['成长'],
        rejected: false,
        rejectReason: '',
        tips: [],
        words: [],
        links: [],
        meanings: [],
        instruction: null,
        id: 'x',
        emphasis: [],
        ...over,
      }) as DraftCandidate
    const s = candidateTable([row({}), row({ index: 2, rejected: true, rejectReason: '没有共鸣点' })])
    expect(s).toContain('| 1 | — | Stay hungry. | — | 保持求知 | B1 | 成长 | — |')
    expect(s).toContain('| 2 | — | Stay hungry. | — | 保持求知 | B1 | 成长 | 不收：没有共鸣点 |')
    expect(candidateTable([row({ sourceText: '心之所向，素履以往。', author: 'Rumi' })])).toContain(
      '| 1 | 心之所向，素履以往。 | Stay hungry. | Rumi | 保持求知 | B1 | 成长 | — |',
    )
    expect(candidateTable([row({ condenseMode: 'excerpt' })])).toContain('| 已压缩：摘录 |')
    expect(candidateTable([row({ condenseMode: 'rewrite' })])).toContain('| 已压缩：改写 |')
  })
})

describe('prepareCandidates —— gradeArticles 之后的最后一道归一', () => {
  const raw = 'The best is yet to come. — Anonymous'
  const candidate = {
    text: raw,
    translation: '最好的尚未来临。',
    difficulty: 'B1',
    tips: [],
    rejected: false,
    rejectReason: '',
    words: [],
    links: [],
    meanings: [],
    sourceText: null,
    tags: ['成长'],
    instruction: 'Read it warmly.',
    emphasis: [],
  } as unknown as ArticleCandidate

  it('去署名后按最终正文重算词表 + 连读 + id，并沿用 emphasis 缺省', () => {
    const text = stripAttribution(raw)
    expect(text).toBe('The best is yet to come.')
    const [out] = prepareCandidates([candidate], new Set([articleIdOf(text)]))
    expect(out!.id).toBe(articleIdOf(text))
    expect(out!.text).toBe(text)
    expect(out!.id).not.toBe(articleIdOf(raw))
    expect(out!.author).toBe('Anonymous')
    expect(out!.words).toHaveLength(plainWordsOf(text).length)
    expect(out!.links).toHaveLength(plainWordsOf(text).length - 1)
    expect(out!.emphasis).toEqual([])
    expect(out!.alreadyPending).toBe(true)
    expect(out!.index).toBe(1)
    // 旧词表原本是空的 —— 说明确实按最终正文重算了
    expect(candidate.words).toHaveLength(0)
  })

  it('中文输入的原句作为源文保留到 draft 候选中', () => {
    const chinese = { ...candidate, sourceText: '心若有所向，何惧道阻且长。', text: 'Keep going toward what matters.' } as ArticleCandidate
    const [out] = prepareCandidates([chinese])
    expect(out!.sourceText).toBe('心若有所向，何惧道阻且长。')
    expect(out!.text).toBe('Keep going toward what matters.')
  })
})

describe('pendingProblems —— 生成前必须齐的字段', () => {
  const base = (): PendingFields => ({
    text: 'Hello world.',
    translation: '你好世界',
    difficulty: 'A1',
    tips: [],
    tags: ['治愈'],
    rejected: false,
    words: [{}, {}],
  })

  it('齐全 ⇒ 无问题', () => {
    expect(pendingProblems(base())).toEqual([])
  })

  it('缺字段逐项说人话，不猜不补', () => {
    const bad = { ...base(), translation: '', difficulty: null, tags: [], rejected: true, rejectReason: '标签越界' }
    const messages = pendingProblems(bad)
    expect(messages).toContain('不符合标准：标签越界')
    expect(messages).toContain('缺少译文')
    expect(messages).toContain('缺少难度档位（A1–C2）')
    expect(messages).toContain('没有共鸣标签')
  })

  it('词表条数与正文词数对不上也要拦', () => {
    expect(pendingProblems({ ...base(), words: [{}] })).toContain('词表条数 1 与正文词数 2 对不上')
  })

  it('正文超过 50 词会被拦下（build 前的硬门槛）', () => {
    const text = 'word '.repeat(MAX_ARTICLE_WORDS + 1).trim()
    const messages = pendingProblems({
      ...base(),
      text,
      words: Array.from({ length: plainWordsOf(text).length }, () => ({})),
    })
    expect(messages.join('；')).toContain('正文超过 50 词上限')
  })
})
