import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import type { ArticleDetail } from '@jushuo/shared'

import { UNKNOWN_TEXT, buildSentenceView, countText, stressLabelOf } from './sentence-view'

/**
 * ⚠️ 这组用例盯的是「**详情页不许编数据**」这条口径：
 *    · 统计没拉到（null）要显示 `—`，绝不能写成 0；
 *    · challenge / tips 为 null 时整块不显示（空串），不补默认文案；
 *    · 难度缺失（老正文）不补默认档位；
 *    · 页面统一用全局 page 主题，不再跟随句子 theme。
 */
function detailOf(patch: Partial<ArticleDetail> = {}): ArticleDetail {
  return {
    id: 'a1b2c3d4e5f60718',
    text: 'The quick brown fox jumps over the lazy dog.',
    translation: '敏捷的棕色狐狸跃过懒狗。',
    words: [
      { text: 'The', stress: -1, syllables: ['The'], ipa: '/ðə/', meaning: '这', tip: '' },
      { text: 'quick', stress: 1, syllables: ['quick'], ipa: '/kwɪk/', meaning: '快的', tip: '' },
      { text: 'fox,', stress: 0, syllables: ['fox,'], ipa: '', meaning: '狐狸', tip: '' },
    ],
    links: [],
    difficulty: 'B1',
    challenge: '这句是真硬，母语者都读不顺',
    tips: [{ kind: 'reading', text: '难点只在 quick 的 /kw/' }],
    tags: ['通透', '时间'],
    audio: null,
    theme: null,
    ...patch,
  } as ArticleDetail
}

const stats = (participants: number | null, favorites: number | null) => ({ participants, favorites })

describe('句子详情页 · 视图模型', () => {
  it('⭐ 主字段照搬：正文 / 译文 / 难度 / 标签 / 词表', () => {
    const v = buildSentenceView(detailOf(), stats(12, 3))
    expect(v.text).toBe('The quick brown fox jumps over the lazy dog.')
    expect(v.translation).toBe('敏捷的棕色狐狸跃过懒狗。')
    expect(v.difficultyLabel).toBe('B1')
    expect(v.tags).toEqual(['通透', '时间'])
    expect(v.tagsText).toBe('通透，时间')
    expect(v.words.map((w) => w.text)).toEqual(['The', 'quick', 'fox,'])
    expect(v.words.map((w) => w.ipa)).toEqual(['/ðə/', '/kwɪk/', ''])
    expect(v.stressSummary).toBe('1重读，1弱读')
    expect(v.participantsText).toBe('12')
    expect(v.favoritesText).toBe('3')
  })

  it('⭐⭐ 统计 null（还没拉到）⇒ `—`；0（确实是 0）⇒ 照实写 0', () => {
    expect(UNKNOWN_TEXT).toBe('—')
    const unknown = buildSentenceView(detailOf(), stats(null, null))
    expect(unknown.participantsText).toBe('—')
    expect(unknown.favoritesText).toBe('—')

    const known = buildSentenceView(detailOf(), stats(0, 0))
    expect(known.participantsText).toBe('0')
    expect(known.favoritesText).toBe('0')
  })

  it('⭐ 作者署名是独立字段（不拼进译文）：有 author 照搬，没有给空串', () => {
    const withAuthor = buildSentenceView(detailOf({ author: 'Rumi' }), stats(null, null))
    expect(withAuthor.translation).toBe('敏捷的棕色狐狸跃过懒狗。')
    expect(withAuthor.author).toBe('Rumi')
    expect(buildSentenceView(detailOf({ author: null }), stats(null, null)).author).toBe('')
  })

  it('⭐⭐ challenge / tips 为空 ⇒ 空串 / 空数组（整块不显示），不补默认文案', () => {
    const v = buildSentenceView(detailOf({ challenge: null, tips: [] }), stats(null, null))
    expect(v.challenge).toBe('')
    expect(v.readingTips).toEqual([])
    expect(v.grammarTips).toEqual([])
  })

  it('⭐⭐ 按 kind 分成两组、各自保序：朗读技巧 / 语法理解各多条，空文本丢掉', () => {
    const v = buildSentenceView(
      detailOf({
        tips: [
          { kind: 'reading', text: 'quick 的 /kw/ 别拆' },
          { kind: 'grammar', text: 'over 这里是介词短语作状语' },
          { kind: 'reading', text: '  ' },
          { kind: 'grammar', text: 'who 引导定语从句' },
          { kind: 'reading', text: 'and 弱读' },
        ],
      }),
      stats(null, null),
    )
    expect(v.readingTips).toEqual(['quick 的 /kw/ 别拆', 'and 弱读'])
    expect(v.grammarTips).toEqual(['over 这里是介词短语作状语', 'who 引导定语从句'])
  })

  it('⭐⭐ 只显示 12 个共鸣标签：老标签留在数据里也不出现', () => {
    const v = buildSentenceView(detailOf({ tags: ['职场', '口语', '旧标签', '智慧'] }), stats(null, null))
    expect(v.tags).toEqual(['智慧'])
  })

  it('⭐⭐ 难度缺失 ⇒ 空串（不补默认档位）', () => {
    expect(buildSentenceView(detailOf({ difficulty: null }), stats(null, null)).difficultyLabel).toBe('')
  })

  it('⭐⭐ 统一主题：不再跟随句子 theme，固定用全局 page 变量', () => {
    const a = buildSentenceView(detailOf(), stats(null, null))
    expect(a.bg).toBe('var(--colors-page-1)')
    expect(a.fg).toBe('var(--colors-page-on, #111111)')
    const b = buildSentenceView(
      detailOf({ theme: { image: null, background: '#123456', foreground: '#ffffff' } }),
      stats(null, null),
    )
    expect(b.bg).toBe('var(--colors-page-1)')
    expect(b.fg).toBe('var(--colors-page-on, #111111)')
  })

  it('句重音：只有重读 / 弱读标，普通不标', () => {
    expect(stressLabelOf(1)).toBe('重读')
    expect(stressLabelOf(-1)).toBe('弱读')
    expect(stressLabelOf(0)).toBe('')
  })

  it('空词 / 空标签被丢掉，不画空行', () => {
    const v = buildSentenceView(
      detailOf({ words: [{ text: '', stress: 0, syllables: [''], ipa: '', meaning: '', tip: '' }], tags: ['', ' '] }),
      stats(null, null),
    )
    expect(v.words).toEqual([])
    expect(v.tags).toEqual([])
  })

  it('计数字段：非有限数字一律当"还没拉到"', () => {
    expect(countText(NaN)).toBe('—')
    expect(countText(undefined)).toBe('—')
    expect(countText(0)).toBe('0')
  })

  it('⭐ 详情页不显示封面图（封面只做首页句子屏的全屏背景）', () => {
    const wxml = readFileSync(new URL('./index.wxml', import.meta.url), 'utf-8')
    expect(wxml).not.toContain('<image')
    expect(wxml).not.toContain('coverColor')
  })

  it('⭐ 朗读技巧 / 语法理解各自成组，编号 1. 2. 3. 展示', () => {
    const wxml = readFileSync(new URL('./index.wxml', import.meta.url), 'utf-8')
    expect(wxml).toContain('>{{copy.readingTips}}<')
    expect(wxml).toContain('>{{copy.grammarUnderstanding}}<')
    expect(wxml).toContain('{{index + 1}}. {{item}}')
  })

  it('词表默认收起，点击标题切换后才渲染词条', () => {
    const wxml = readFileSync(new URL('./index.wxml', import.meta.url), 'utf-8')
    const page = readFileSync(new URL('./index.ts', import.meta.url), 'utf-8')
    expect(page).toContain('wordsExpanded: false')
    expect(page).toContain('onToggleWords()')
    expect(wxml).toContain('bindtap="onToggleWords"')
    expect(wxml).toContain('wx:if="{{wordsExpanded}}"')
    expect(wxml).toContain("{{wordsExpanded ? 'rotate-180' : ''}}")
  })

  it('详情页采用 Figma 的句子资料布局与词汇表标题', () => {
    const wxml = readFileSync(new URL('./index.wxml', import.meta.url), 'utf-8')
    expect(wxml).toContain('>{{copy.vocabulary}}<')
    expect(wxml).toContain('{{copy.quoteSource}}')
    expect(wxml).toContain('{{copy.standardDemo}}')
    expect(wxml).toContain('{{stressSummary}}')
    expect(wxml).toContain('{{tagsText}}')
    expect(wxml).toContain('{{copy.readingTips}}')
    expect(wxml).toContain('{{copy.grammarUnderstanding}}')
    expect(wxml).toContain('{{copy.shareSentence}}')
  })

  it('⭐⭐ 新结构化 tips：三块视图各自成形，旧两组为空', () => {
    const v = buildSentenceView(
      detailOf({
        tips: {
          schemaVersion: 1,
          grammar: {
            clauses: [
              {
                text: 'I survived so much privately',
                pattern: 'SVO',
                connector: null,
                parts: [
                  { role: 'S', text: 'I', keyword: 'I', note: '主语' },
                  { role: 'V', text: 'survived', keyword: 'survived', note: '谓语' },
                  { role: 'O', text: 'so much', keyword: 'much', note: '宾语' },
                ],
                modifiers: [{ role: 'ADV', text: 'privately', modifies: 'survived', note: '状语' }],
              },
            ],
          },
          reading: {
            chunks: [
              {
                text: 'I survived so much privately',
                meaning: '主干：我一个人挺过了这么多事',
                stress: ['survived'],
                weak: [],
                sound: [{ type: 'unreleased', between: ['survived', 'so'], say: '只挡不爆破', note: '/d/ 遇 /s/' }],
              },
              {
                text: 'and I’m grateful.',
                meaning: '并列分句：我心里感激',
                stress: ['grateful'],
                weak: [{ text: 'and', say: '/ən/' }],
                sound: [],
              },
            ],
          },
          lexis: [
            { kind: 'word', text: 'privately', inSentence: 'privately', meaning: '独自地', usage: '修饰 survived', pattern: null },
          ],
        },
      }),
      stats(null, null),
    )
    expect(v.readingTips).toEqual([])
    expect(v.grammarTips).toEqual([])
    expect(v.grammarClauses[0]).toMatchObject({ label: '主谓宾（SVO）', connector: '' })
    expect(v.grammarClauses[0]!.parts.map((p) => p.roleLabel)).toEqual(['主语（S）', '谓语（V）', '宾语（O）'])
    expect(v.grammarClauses[0]!.modifiers.map((m) => m.roleLabel)).toEqual(['状语'])
    expect(v.readingChunks).toHaveLength(2)
    expect(v.readingChunks[0]).toMatchObject({ meaning: '主干：我一个人挺过了这么多事' })
    expect(v.readingChunks[0]!.notes).toEqual([
      '重读：survived',
      '失爆：survived‿so，只挡不爆破（/d/ 遇 /s/）',
      '读完停一拍',
    ])
    expect(v.readingChunks[1]!.notes).toEqual(['重读：grateful', '弱读：and /ən/', '句尾降调收住'])
    expect(v.lexis).toEqual([
      { kindLabel: '词汇', text: 'privately', meaning: '独自地', usage: '修饰 survived', pattern: '' },
    ])
  })

  it('⭐⭐ 新结构 WXML 具备固定顺序：句型 → 朗读 → 词汇与短语；块边界不靠自由文本', () => {
    const wxml = readFileSync(new URL('./index.wxml', import.meta.url), 'utf-8')
    expect(wxml).toContain('>{{copy.sentenceBreakdown}}<')
    expect(wxml).toContain('>{{copy.readingBreakdown}}<')
    expect(wxml).toContain('>{{copy.vocabAndPhrases}}<')
    expect(wxml.indexOf('>{{copy.sentenceBreakdown}}<')).toBeLessThan(
      wxml.indexOf('>{{copy.readingBreakdown}}<'),
    )
    expect(wxml.indexOf('>{{copy.readingBreakdown}}<')).toBeLessThan(
      wxml.indexOf('>{{copy.vocabAndPhrases}}<'),
    )
    expect(wxml).toContain('wx:if="{{grammarClauses.length}}"')
    expect(wxml).toContain('wx:if="{{readingChunks.length}}"')
    expect(wxml).toContain('wx:if="{{lexis.length}}"')
    expect(wxml).toContain('{{item.index}}. {{item.text}}')
    expect(wxml).toContain('{{item.meaning}}')
  })

  it('⭐⭐ 新学习建议：tips 就是一个字符串，整篇原样展示，不再有结构化条目', () => {
    const text = '句型骨架：主干是主谓宾。\n朗读意群：在 past 后面停一下。\n重点词汇：judge 在这里是动词。'
    const v = buildSentenceView(
      detailOf({
        tips: text,
      }),
      stats(null, null),
    )
    expect(v.adviceText).toBe(text)
    expect(v.grammarClauses).toEqual([])
    expect(v.readingChunks).toEqual([])
    expect(v.lexis).toEqual([])
    expect(v.readingTips).toEqual([])
    expect(v.grammarTips).toEqual([])
    const wxml = readFileSync(new URL('./index.wxml', import.meta.url), 'utf-8')
    expect(wxml).toContain('>{{copy.studyAdvice}}<')
    expect(wxml).toContain('{{adviceText}}')
  })

  it('⭐ study v2：读法来自 words（重读 / 弱读 / 停顿 / 词间音变），三块知识点都是 string[]', () => {
    const v = buildSentenceView(
      detailOf({
        words: [
          { text: 'The', stress: -1, pauseAfter: 'short', after: { type: 'link' } },
          { text: 'quick', stress: 1, after: { type: 'unreleased' } },
          { text: 'fox,', stress: 0 },
        ],
        tips: {
          schemaVersion: 2,
          pronunciation: ['连读 when you 读成 whenju。'],
          grammar: ['这句话是 SVO。'],
          lexis: ["walk someone's journey：设身处地体会别人的经历。"],
        },
      }),
      stats(null, null),
    )
    expect(v.isStudyV2).toBe(true)
    expect(v.readingWords).toEqual([
      { text: 'The', stress: -1, pauseAfter: 'short', afterLabel: '连读' },
      { text: 'quick', stress: 1, pauseAfter: '', afterLabel: '' },
      { text: 'fox,', stress: 0, pauseAfter: '', afterLabel: '' },
    ])
    expect(v.pronunciationPoints).toEqual(['连读 when you 读成 whenju。'])
    expect(v.grammarPoints).toEqual(['这句话是 SVO。'])
    expect(v.lexisPoints).toHaveLength(1)
    expect(v.grammarClauses).toEqual([])
    expect(v.readingChunks).toEqual([])
    expect(v.adviceText).toBe('')

    const wxml = readFileSync(new URL('./index.wxml', import.meta.url), 'utf-8')
    expect(wxml).toContain('>{{copy.howToRead}}<')
    expect(wxml).toContain('>{{copy.pronunciationTips}}<')
    expect(wxml).toContain('>{{copy.keyVocabAndPhrases}}<')
    expect(wxml).toContain('wx:if="{{readingWords.length}}"')
    expect(wxml).toContain('{{item.afterLabel}}')
    expect(wxml).toContain('{{item.pauseAfter}}')
    expect(wxml).toContain('wx:if="{{pronunciationPoints.length}}"')
    expect(wxml).toContain('wx:if="{{grammarPoints.length}}"')
    expect(wxml).toContain('wx:if="{{lexisPoints.length}}"')
  })

  it('⭐ 词本身已有标点（, . ; : ! ? …）时，显示层不再叠停顿标记', () => {
    const v = buildSentenceView(
      detailOf({
        words: [
          { text: 'past,', stress: 1, pauseAfter: 'short' },
          { text: 'when', stress: 0, pauseAfter: 'short' },
        ],
        tips: { schemaVersion: 2, pronunciation: [], grammar: [], lexis: [] },
      }),
      stats(null, null),
    )
    expect(v.readingWords.map((w) => w.pauseAfter)).toEqual(['', 'short'])
  })
})
