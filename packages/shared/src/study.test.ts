import { describe, expect, it } from 'vitest'

import {
  STUDY_SCHEMA_VERSION,
  isArticleStudy,
  readingPlainText,
  readingWordMarks,
  validateArticleStudy,
  validateReading,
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
  })
})

describe('ArticleStudy v2 校验', () => {
  const ok = (): ArticleStudy => ({
    schemaVersion: STUDY_SCHEMA_VERSION,
    reading: READING,
    pronunciation: '',
    grammar: [
      {
        text: '主句',
        pattern: 'SVO',
        quote: "Don't judge someone's past",
        note: '祈使句，省略了 you。',
      },
    ],
    lexis: [{ kind: 'word', text: 'judge', quote: 'judge', note: '评判。' }],
  })

  it('合法 study 通过；空 pronunciation / grammar / lexis 也合法', () => {
    expect(validateArticleStudy(ok(), TEXT)).toEqual([])
    expect(validateArticleStudy({ ...ok(), pronunciation: '', grammar: [], lexis: [] }, TEXT)).toEqual([])
    expect(isArticleStudy(ok())).toBe(true)
  })

  it('句型只允许五大句型；quote 必须是原句逐字片段；kind 只允许 word / phrase', () => {
    const bad = ok()
    ;(bad.grammar[0] as { pattern: string }).pattern = 'SOV'
    expect(validateArticleStudy(bad, TEXT).join()).toContain('五大句型')

    const q = ok()
    q.grammar[0]!.quote = 'not in sentence'
    expect(validateArticleStudy(q, TEXT).join()).toContain('逐字片段')

    const k = ok()
    ;(k.lexis[0] as { kind: string }).kind = 'idiom'
    expect(validateArticleStudy(k, TEXT).join()).toContain('word / phrase')
  })

  it('reading 不合法（不是原文）整份 study 不过', () => {
    const bad = ok()
    bad.reading = '**Don’t** judge'
    expect(validateArticleStudy(bad, TEXT).join()).toContain('reading')
  })
})
