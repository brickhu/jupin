import { describe, expect, it } from 'vitest'

import { dotPlaceholders, splitReciteRuns, syllablePartsOf, syllablePartsOfWord } from './syllable-view'

describe('syllablePartsOf —— 录音面板的音节切分', () => {
  it('多音节：每个音节各取首字母（absolutely → a / s / l）', () => {
    const parts = syllablePartsOf('absolutely', ['ab', 'solute', 'ly'])
    expect(parts.map((p) => p.lead)).toEqual(['a', 's', 'l'])
    expect(parts.map((p) => p.pre + p.lead + p.rest).join('')).toBe('absolutely')
  })

  it('单音节：整词只有一个首字母（are → a + re）', () => {
    expect(syllablePartsOf('are', ['are'])).toEqual([{ pre: '', lead: 'a', rest: 're' }])
  })

  it('没有 syllables ⇒ 整词一块（首字母照样亮）', () => {
    expect(syllablePartsOf('word')).toEqual([{ pre: '', lead: 'w', rest: 'ord' }])
  })

  it('标点跟着音节：开头的引号不上色，词尾逗号留在 rest', () => {
    expect(syllablePartsOf('"you\'re', ['"you\'re'])).toEqual([{ pre: '"', lead: 'y', rest: "ou're" }])
    const parts = syllablePartsOf('disagree,', ['dis', 'agree,'])
    expect(parts[1]).toEqual({ pre: '', lead: 'a', rest: 'gree,' })
  })

  it('⚠️ 拼不回去（数据与正文不同源）⇒ 整词一块，绝不切歪', () => {
    expect(syllablePartsOf('hello', ['he', 'lo'])).toEqual([{ pre: '', lead: 'h', rest: 'ello' }])
  })

  it('纯标点 / 空词也不炸', () => {
    expect(syllablePartsOf(',', [','])).toEqual([{ pre: ',', lead: '', rest: '' }])
    expect(syllablePartsOf('')).toEqual([{ pre: '', lead: '', rest: '' }])
  })
})

describe('syllablePartsOfWord —— 播放器 token（词已与标点拆开）', () => {
  it('分块里的尾部标点要裁掉（disagree + [dis, agree,]）', () => {
    const parts = syllablePartsOfWord('disagree', ['dis', 'agree,'])
    expect(parts.map((p) => p.lead)).toEqual(['d', 'a'])
    expect(parts.map((p) => p.pre + p.lead + p.rest).join('')).toBe('disagree')
  })

  it('定位不到 / 拼不全 ⇒ 整词一块', () => {
    expect(syllablePartsOfWord('hello', ['he', 'lo'])).toEqual([{ pre: '', lead: 'h', rest: 'ello' }])
    expect(syllablePartsOfWord('word')).toEqual([{ pre: '', lead: 'w', rest: 'ord' }])
  })
})

describe('dotPlaceholders —— 隐藏段的圆点序号', () => {
  it('一个字符一颗：长度 = 字符数，序号从 0 起', () => {
    expect(dotPlaceholders('ab')).toEqual([0, 1])
    expect(dotPlaceholders('solute')).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('只给传入的隐藏文本计数（词内标点另成段，不进这里）；空串没有圆点', () => {
    expect(dotPlaceholders("don't")).toHaveLength(5)
    expect(dotPlaceholders('wellknown')).toHaveLength(9)
    expect(dotPlaceholders('')).toEqual([])
  })

  it('按码点计数，不把一个 emoji 拆成两颗', () => {
    expect(dotPlaceholders('a😀b')).toEqual([0, 1, 2])
  })
})

describe('splitReciteRuns —— 金句复述只隐藏字母数字，词内标点保持显示', () => {
  it("⭐ you're / it's：撇号单独成段、不隐藏、没有圆点；两侧字母隐藏并各有一颗粒点", () => {
    expect(splitReciteRuns("you're")).toEqual([
      { text: 'you', hide: true, dots: [0, 1, 2] },
      { text: "'", hide: false, dots: [] },
      { text: 're', hide: true, dots: [0, 1] },
    ])
    expect(splitReciteRuns("it's")).toEqual([
      { text: 'it', hide: true, dots: [0, 1] },
      { text: "'", hide: false, dots: [] },
      { text: 's', hide: true, dots: [0] },
    ])
  })

  it('弯撇号 / 连字符同样保留显示；don’t、well-known 都拆出标点段', () => {
    expect(splitReciteRuns('don’t')).toEqual([
      { text: 'don', hide: true, dots: [0, 1, 2] },
      { text: '’', hide: false, dots: [] },
      { text: 't', hide: true, dots: [0] },
    ])
    expect(splitReciteRuns('well-known')).toEqual([
      { text: 'well', hide: true, dots: [0, 1, 2, 3] },
      { text: '-', hide: false, dots: [] },
      { text: 'known', hide: true, dots: [0, 1, 2, 3, 4] },
    ])
  })

  it('⚠️ 分段拼回去必须逐字等于原文；每个字母 / 数字恰好一个圆点', () => {
    const samples = ["you're", "it's", 'don’t', 'well-known', "'tis", "dogs'", 'rock&roll', '24/7', 'café', 'naïve', '--', "'", '']
    for (const s of samples) {
      const runs = splitReciteRuns(s)
      expect(runs.map((r) => r.text).join('')).toBe(s)
      for (const r of runs) {
        if (r.hide) {
          expect(r.dots).toHaveLength(Array.from(r.text).length)
          expect(r.text).not.toMatch(/['’\-/&]/)
        } else {
          expect(r.dots).toEqual([])
          expect(r.text).not.toMatch(/[A-Za-z0-9]/)
        }
      }
    }
  })

  it('词首 / 词尾撇号也显示；数字与带变音符的字母按隐藏字符处理；纯标点只有可见段', () => {
    expect(splitReciteRuns("'tis")).toEqual([
      { text: "'", hide: false, dots: [] },
      { text: 'tis', hide: true, dots: [0, 1, 2] },
    ])
    expect(splitReciteRuns("dogs'")).toEqual([
      { text: 'dogs', hide: true, dots: [0, 1, 2, 3] },
      { text: "'", hide: false, dots: [] },
    ])
    expect(splitReciteRuns('24/7')).toEqual([
      { text: '24', hide: true, dots: [0, 1] },
      { text: '/', hide: false, dots: [] },
      { text: '7', hide: true, dots: [0] },
    ])
    expect(splitReciteRuns('café')).toEqual([{ text: 'café', hide: true, dots: [0, 1, 2, 3] }])
    expect(splitReciteRuns('--')).toEqual([{ text: '--', hide: false, dots: [] }])
    expect(splitReciteRuns('')).toEqual([])
  })
})
