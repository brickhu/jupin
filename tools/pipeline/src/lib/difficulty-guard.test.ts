import { describe, expect, it } from 'vitest'

import {
  analyzeDifficulty,
  difficultyFactsText,
  difficultyInRange,
  parseDifficultyBasis,
  type WordLookup,
} from './difficulty-guard'

type StubEntry = { rank?: number; tag?: string; oxford?: boolean }

function stdLookup(ranks: Record<string, StubEntry>): WordLookup {
  return (word) => {
    const entry = ranks[word]
    if (!entry) return { query: word, found: false }
    return {
      query: word,
      word,
      phonetic: '',
      tag: entry.tag ?? '',
      collins: '',
      oxford: entry.oxford ? '1' : '0',
      bnc: String(entry.rank ?? 0),
      frq: String(entry.rank ?? 0),
    }
  }
}

describe('硬特征与允许区间', () => {
  it('短句只允许低档，不能被模型抬到 C1/C2', () => {
    const f = analyzeDifficulty(
      'I like coffee.',
      stdLookup({ like: { rank: 500 }, coffee: { rank: 1400, tag: 'zk gk' } }),
    )
    expect(f.minLabel).toBe('A1')
    expect(f.maxLabel).toBe('A2')
    expect(difficultyInRange('A1', f)).toBe(true)
    expect(difficultyInRange('C1', f)).toBe(false)
    expect(difficultyFactsText(f)).toContain('允许区间 A1–A2')
  })

  it('成串生僻词 + 多音节词把下界抬高（不能判成 A1/A2）', () => {
    const f = analyzeDifficulty(
      'Subconscious mechanisms fundamentally reshape our understanding of human behavior.',
      stdLookup({ our: { rank: 100 }, human: { rank: 600 } }),
    )
    expect(f.minLevel).toBeGreaterThanOrEqual(3)
    expect(f.hardWords.length).toBeGreaterThan(0)
    expect(difficultyInRange('A1', f)).toBe(false)
    expect(difficultyInRange('C1', f)).toBe(true)
  })

  it('句中大写专名不计入生僻词（不能靠人名把档位顶上去）', () => {
    const f = analyzeDifficulty(
      'I like coffee in Paris.',
      stdLookup({ like: { rank: 500 }, coffee: { rank: 1400, tag: 'zk gk' } }),
    )
    expect(f.notableWords.some((w) => w.token === 'paris')).toBe(false)
    expect(f.minLabel).toBe('A1')
  })

  it('功能词不算实词；词数/句长进入句法档', () => {
    const lookup = stdLookup({
      information: { rank: 2000 },
      consume: { rank: 2500 },
      soil: { rank: 3000 },
      future: { rank: 800 },
      thoughts: { rank: 1200 },
      grow: { rank: 1000 },
    })
    const f = analyzeDifficulty('The information you consume each day is the soil from which your future thoughts grow.', lookup)
    expect(f.contentWords).toBeGreaterThan(0)
    expect(f.words).toBe(15)
    expect(f.syntaxLevel).toBeGreaterThanOrEqual(2)
  })
})

describe('难度证据与硬区间校验', () => {
  const f = analyzeDifficulty(
    'I like coffee.',
    stdLookup({ like: { rank: 500 }, coffee: { rank: 1400, tag: 'zk gk' } }),
  )

  it('引用的词/短语必须逐字来自正文', () => {
    const text = 'The only thing we have to fear is fear itself.'
    const ok = parseDifficultyBasis({ words: ['fear', 'fear itself'], syntax: '简单句' }, text)
    expect(ok.ok).toBe(true)
    expect(ok.basis.words).toEqual(['fear', 'fear itself'])
    expect(ok.basis.syntax).toBe('简单句')

    const bad = parseDifficultyBasis({ words: ['assumption'], syntax: '' }, text)
    expect(bad.ok).toBe(false)
    expect(bad.problem).toContain('assumption')
    expect(parseDifficultyBasis({}, text).ok).toBe(false)
  })

  it('区间外标签判为不合规', () => {
    expect(difficultyInRange(f.minLabel, f)).toBe(true)
    expect(difficultyInRange(f.maxLabel, f)).toBe(true)
    expect(difficultyInRange('B1', f)).toBe(false)
    expect(difficultyInRange('not-a-level', f)).toBe(false)
  })
})
