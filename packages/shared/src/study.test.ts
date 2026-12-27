import { describe, expect, it } from 'vitest'

import {
  STUDY_SCHEMA_VERSION,
  isArticleStudy,
  endsWithPausePunctuation,
  readingPlainText,
  readingWordMarks,
  validateArticleStudy,
  validateReading,
  validateWordReading,
  type ArticleStudy,
} from './study'

const TEXT = "Don't judge someone's past, when you haven't walked their journey!"
const READING =
  "**Don't** **judge** someone's **past,** / when‿~~you~~ **haven't** **walked** ~~their~~ **journey!**"

describe('reading 行内标记', () => {
  it('** / ~~ / ‿ / (t) / / 都认；去掉标记逐字还原原句', () => {
    expect(validateReading(READING, TEXT)).toEqual([])
    expect(readingPlainText(READING)).toBe(TEXT)
    expect(validateReading("**Don'(t)** **judge**", "Don't judge")).toEqual([])
    expect(readingPlainText("**Don'(t)** **judge**")).toBe("Don't judge")
  })

  it('词序、拼写、标点改了一处就报错', () => {
    expect(validateReading('**Don’t** judge', "Don't judge").join()).toContain('逐字一致')
    expect(validateReading('**Dont** judge', "Don't judge").join()).toContain('逐字一致')
    expect(validateReading('**Don\'t,** judge', "Don't judge").join()).toContain('逐字一致')
  })

  it('没闭合 / 记号重叠 / 连读号前后有空格都拒绝', () => {
    expect(validateReading('**judge', 'judge').join()).toContain('没有闭合')
    expect(validateReading('~~judge', 'judge').join()).toContain('没有闭合')
    expect(validateReading('**~~judge~~**', 'judge').join()).toContain('不能重叠')
    expect(validateReading('when ‿you', 'when you').join()).toContain('不能有空格')
    expect(validateReading('past,/ when', 'past, when').join()).toContain('逐字一致')
  })

  it('逐词标记从 reading 派生：** → stress，~~ → weak', () => {
    const marks = readingWordMarks(READING)
    expect(marks.map((m) => m.text)).toEqual([
      "Don't",
      'judge',
      "someone's",
      'past,',
      'when',
      'you',
      "haven't",
      'walked',
      'their',
      'journey!',
    ])
    expect(marks.map((m) => (m.stress ? 1 : m.weak ? -1 : 0))).toEqual([
      1, 1, 0, 1, 0, -1, 1, 1, -1, 1,
    ])
    // 标点本身已经是停顿：past, 后面的 / 不再写成 pauseAfter
    expect(marks[3]!.pauseAfter).toBeUndefined()
    expect(marks[4]!.after).toBe('link')
    expect(marks[9]!.after).toBeUndefined()

    // 没有标点的词界才留 pauseAfter（“把长句拆开”的停顿）
    const split = readingWordMarks('The quick / brown fox.')
    expect(split[1]!.pauseAfter).toBe('short')
    expect(split[2]!.pauseAfter).toBeUndefined()
    expect(endsWithPausePunctuation('past,')).toBe(true)
    expect(endsWithPausePunctuation('journey!')).toBe(true)
    expect(endsWithPausePunctuation('“word.”')).toBe(true)
    expect(endsWithPausePunctuation('quick')).toBe(false)

    const unrel = readingWordMarks("**Don'(t)** **judge**")
    expect(unrel[0]!.after).toBe('unreleased')
    expect(unrel[1]!.after).toBeUndefined()
  })
})

describe('ArticleStudy v2 校验', () => {
  const ok = (): ArticleStudy => ({
    schemaVersion: STUDY_SCHEMA_VERSION,
    pronunciation: ['when you 连起来读，听起来像 “whenju”。'],
    grammar: ["这是祈使句，省略了 you，核心结构是 SVO。"],
    lexis: ["judge：评判、品评。"],
  })

  it('合法 study 通过；三块都是 string[]，空数组也合法', () => {
    expect(validateArticleStudy(ok(), TEXT)).toEqual([])
    expect(validateArticleStudy({ ...ok(), pronunciation: [], grammar: [], lexis: [] }, TEXT)).toEqual([])
    expect(isArticleStudy(ok())).toBe(true)
  })

  it('三个字段都必须是非空字符串数组', () => {
    const bad = ok()
    ;(bad.grammar as unknown[]).push('')
    expect(validateArticleStudy(bad, TEXT).join()).toContain('非空字符串')
    expect(validateArticleStudy({ ...ok(), lexis: '不是数组' }, TEXT).join()).toContain('形状不对')
  })

  it('读法并入词表后校验：stress / after / pauseAfter 合法时通过，越界或冲突则报错', () => {
    type WordForTest = {
      text: string
      stress: number
      pauseAfter?: unknown
      after?: unknown
      startMs?: unknown
      endMs?: unknown
    }
    const words: WordForTest[] = [
      { text: "Don't", stress: 1, after: { type: 'unreleased' }, startMs: 0, endMs: 300 },
      { text: 'judge', stress: 1, startMs: 320, endMs: 600 },
      { text: "someone's", stress: 0, startMs: 610, endMs: 900 },
      { text: 'past,', stress: 1, pauseAfter: 'short', startMs: 910, endMs: 1200 },
      { text: 'when', stress: 0, after: { type: 'link' }, startMs: 1300, endMs: 1450 },
      { text: 'you', stress: -1, startMs: 1460, endMs: 1600 },
      { text: "haven't", stress: 1, startMs: 1650, endMs: 1900 },
      { text: 'walked', stress: 1, startMs: 1910, endMs: 2150 },
      { text: 'their', stress: -1, startMs: 2160, endMs: 2300 },
      { text: 'journey!', stress: 1, startMs: 2310, endMs: 2700 },
    ]
    expect(validateWordReading(words, TEXT)).toEqual([])
    expect(validateWordReading([{ ...words[0]!, stress: 2 }, ...words.slice(1)], TEXT).join()).toContain('stress')
    expect(
      validateWordReading(
        [...words.slice(0, 9), { ...words[9]!, after: { type: 'link' } }],
        TEXT,
      ).join(),
    ).toContain('最后一个词')
    expect(
      validateWordReading(
        words.map((w, i) => (i === 3 ? { ...w, after: { type: 'link' } } : w)),
        TEXT,
      ).join(),
    ).toContain('不能同时')
    expect(
      validateWordReading(words.map((w, i) => (i === 0 ? { ...w, startMs: 500, endMs: 100 } : w)), TEXT).join(),
    ).toContain('不合法')
  })
})
