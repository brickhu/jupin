import { describe, expect, it } from 'vitest'
import type { WordScore } from '@jushuo/shared'

import { toWordStatsResponse, wordStatDeltasOf } from './word-stats'

function score(word: string, value: number, dp: WordScore['dp'] = 'normal'): WordScore {
  return { word, score: value, dp, startMs: 0, endMs: 0 }
}

describe('wordStatDeltasOf —— 单份成绩单的单词增量', () => {
  it('按原句词位对齐，小写并去掉全部标点后累计词形与分数（词内撇号也去掉）', () => {
    const deltas = wordStatDeltasOf('The cat’s hat.', [
      score('the', 90),
      score("cat's", 80),
      score('hat', 70),
    ])
    expect(deltas).toEqual([
      { word: 'the', count: 1, scoreSum: 90 },
      { word: 'cats', count: 1, scoreSum: 80 },
      { word: 'hat', count: 1, scoreSum: 70 },
    ])
  })

  it('同一句重复出现的词按词位各计一次', () => {
    const deltas = wordStatDeltasOf('the cat the hat', [
      score('the', 90),
      score('cat', 50),
      score('the', 60),
      score('hat', 80),
    ])
    expect(deltas).toEqual([
      { word: 'the', count: 2, scoreSum: 150 },
      { word: 'cat', count: 1, scoreSum: 50 },
      { word: 'hat', count: 1, scoreSum: 80 },
    ])
  })

  it('漏读不算读过；引擎多出来的插入词忽略、不影响后面词的对齐', () => {
    const deltas = wordStatDeltasOf('the cat sat', [
      score('the', 90),
      score('uh', 50, 'insertion'),
      score('cat', 0, 'omission'),
      score('sat', 80),
    ])
    expect(deltas).toEqual([
      { word: 'the', count: 1, scoreSum: 90 },
      { word: 'sat', count: 1, scoreSum: 80 },
    ])
  })

  it('纯标点 / 无字母 token 不算单词；读错但真读了仍计', () => {
    const deltas = wordStatDeltasOf('2024 — I’m here.', [
      score('2024', 100),
      score("i'm", 40, 'mispronunciation'),
      score('here', 82),
    ])
    expect(deltas).toEqual([
      { word: 'im', count: 1, scoreSum: 40 },
      { word: 'here', count: 1, scoreSum: 82 },
    ])
  })

  it('it’s / its 这类同形词在统计口径合并（对齐仍按各自原词匹配）', () => {
    const deltas = wordStatDeltasOf('it’s its', [
      score("it's", 90),
      score('its', 70),
    ])
    expect(deltas).toEqual([{ word: 'its', count: 2, scoreSum: 160 }])
  })

  it('没有逐词分 / 空数组 / 非有限分数都不计入', () => {
    expect(wordStatDeltasOf('the cat', null)).toEqual([])
    expect(wordStatDeltasOf('the cat', [])).toEqual([])
    expect(wordStatDeltasOf('the cat', [score('the', Number.NaN), score('cat', 90)])).toEqual([
      { word: 'cat', count: 1, scoreSum: 90 },
    ])
  })
})

describe('toWordStatsResponse —— 聚合响应排序与平均分', () => {
  it('平均分从低到高；并列次数多在前；再按词形升序', () => {
    const res = toWordStatsResponse([
      { word: 'b', count: 2, scoreSum: 160 },
      { word: 'a', count: 1, scoreSum: 90 },
      { word: 'c', count: 3, scoreSum: 240 },
      { word: 'd', count: 4, scoreSum: 341 },
    ])
    expect(res.items.map((i) => i.word)).toEqual(['c', 'b', 'd', 'a'])
    expect(res.items[2]).toEqual({ word: 'd', count: 4, averageScore: 85.3 })
    expect(res.totalWords).toBe(4)
    expect(res.totalReads).toBe(10)
  })

  it('空表返回 0 / 空列表', () => {
    expect(toWordStatsResponse([])).toEqual({ totalWords: 0, totalReads: 0, items: [] })
  })
})
