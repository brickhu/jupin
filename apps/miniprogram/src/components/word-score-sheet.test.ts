import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./word-score-sheet/', import.meta.url))
const read = (f: string) => readFileSync(DIR + f, 'utf-8')
const WXML = read('word-score-sheet.wxml')
const TS = read('word-score-sheet.ts')
const JSON_SRC = JSON.parse(read('word-score-sheet.json')) as {
  usingComponents: Record<string, string>
}

const PAGES = fileURLToPath(new URL('../pages/', import.meta.url))
const readPage = (p: string) => readFileSync(PAGES + p, 'utf-8')
const INDEX_WXML = readPage('index/index.wxml')
const INDEX_TS = readPage('index/index.ts')
const INDEX_JSON = JSON.parse(readPage('index/index.json')) as { usingComponents: Record<string, string> }
const BEST_WXML = readPage('personal-best/index.wxml')
const BEST_TS = readPage('personal-best/index.ts')
const BEST_JSON = JSON.parse(readPage('personal-best/index.json')) as { usingComponents: Record<string, string> }
const PLAYER_WXML = readFileSync(new URL('./player/player.wxml', import.meta.url), 'utf-8')
const PLAYER_TS = readFileSync(new URL('./player/player.ts', import.meta.url), 'utf-8')

/**
 * ⭐ 词级评分抽屉（word-score-sheet）的守门：
 *   · 外壳必须是全站共用的 half-screen-dialog（不自己写遮罩 / 抓手）；
 *   · 确认页与最佳战绩页**用同一个组件**打开同一份明细；
 *   · 点词的事件链（sentence → player → index）不能被改丢。
 */
describe('词级评分抽屉组件', () => {
  it('用 half-screen-dialog 外壳（large + height=78vh 两段式 + grabber），词头 titlebar 槽 / 正文 content 自带 scroll-view', () => {
    expect(JSON_SRC.usingComponents['half-screen-dialog']).toBe('/components/half-screen-dialog/half-screen-dialog')
    expect(JSON_SRC.usingComponents['bottom-sheet']).toBeUndefined()
    expect(WXML).toContain('<half-screen-dialog show="{{show}}" mode="large" height="78vh" grabber="{{true}}" bind:close="onClose">')
    expect(WXML).toContain('slot="titlebar"')
    expect(WXML).toContain('slot="content"')
    expect(WXML).not.toContain('<scroll-view')
    expect(WXML).not.toContain('drag-from-grab')
    expect(TS).toContain("triggerEvent('close')")
  })

  it('显示分数 + 错法 + 读不准的音 + 音节 / 音素明细 + 释义 + 试听', () => {
    for (const field of ['view.scoreText', 'view.scoreClass', 'view.dpLabel', 'view.stress', 'view.badPhones', 'view.sylls', 'view.phones', 'view.phoneMode', 'meaning']) {
      expect(WXML).toContain(field)
    }
    expect(WXML).toContain('onPlayMine')
    expect(WXML).toContain('onPlayStd')
    expect(TS).toContain('onPlayMine')
    expect(TS).toContain('onPlayStd')
    expect(TS).toContain('fetchSubmissionAudio')
    expect(TS).toContain('playAudioUrl')
    expect(TS).toContain('lookupWord')
    expect(TS).toContain('wordScoreViewOf')
    expect(TS).toContain('submissionId')
    expect(TS).toContain('recordingAccessOf(')
    expect(TS).toContain('showRecordingBlockedToast(access)')
    expect(TS).toContain('ensureCanListen')
    expect(TS).toContain('requireAuth')
    expect(TS).not.toContain("triggerEvent('recordinghidden')")
    expect(TS).not.toContain("triggerEvent('listendenied')")
    expect(TS).toContain('this.data.audioSrc')
    expect(TS).toContain('if (!src) {')
    expect(TS).toContain('stopVoiceAndWordAudio()')
  })
})

describe('确认页 / 最佳战绩页统一使用新抽屉', () => {
  it('⭐ 确认页：旧的 inline scoreSheet 已删，改用 word-score-sheet', () => {
    expect(INDEX_JSON.usingComponents['word-score-sheet']).toBe('/components/word-score-sheet/word-score-sheet')
    expect(INDEX_WXML).toContain('<word-score-sheet')
    expect(INDEX_WXML).toContain('show="{{wordScore.visible}}"')
    expect(INDEX_WXML).toContain('bind:close="onWordScoreClose"')
    expect(INDEX_WXML).toContain('audio-src="{{wordScore.audioSrc}}"')
    expect(INDEX_WXML).toContain('require-auth="{{wordScore.requireAuth}}"')
    expect(INDEX_TS).toContain('requireAuth: false')
    expect(INDEX_WXML).not.toContain('scoreSheet')
    expect(INDEX_WXML).not.toContain('onScorePlayMine')
    expect(INDEX_TS).not.toContain('openScoreSheet')
    expect(INDEX_TS).not.toContain('blankScoreSheet')
    expect(INDEX_TS).not.toContain('onScorePlayMine')
    expect(INDEX_TS).toContain('wordAt(wi)')
    expect(INDEX_TS).toContain('checkSubmissionId()')
  })

  it('⭐ 最佳战绩页：词块绑定 itemtap，打开同一个 word-score-sheet', () => {
    expect(BEST_JSON.usingComponents['word-score-sheet']).toBe('/components/word-score-sheet/word-score-sheet')
    expect(BEST_WXML).toContain('<word-score-sheet')
    expect(BEST_WXML).toContain('bind:itemtap="onWordTap"')
    expect(BEST_WXML).toContain('show="{{wordScore.visible}}"')
    expect(BEST_WXML).toContain('bind:close="onWordScoreClose"')
    expect(BEST_TS).toContain('wordScoreDetailsOf')
    expect(BEST_TS).toContain('this.wordDetails[i]')
  })

  it('⭐⭐ 点词事件链没有被改丢：sentence itemtap → player wordtap → 首页 confirm 抽屉', () => {
    expect(PLAYER_WXML).toContain('bind:itemtap="onWordTap"')
    expect(PLAYER_TS).toContain("triggerEvent('wordtap'")
    expect(INDEX_WXML).toContain('bind:wordtap="onWordTap"')
    expect(INDEX_TS).toContain("playerState === 'confirm'")
  })
})
