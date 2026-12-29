import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const WXML = read(DIR + 'vocab.wxml')
const TS = read(DIR + 'vocab.ts')

describe('生词本首页（prd §7.12，2026-12-29 改）', () => {
  it('单一复习入口：当前到期数 dueCount +「复习生词」按钮；无小考两态 / 倒计时 / 随机抽查', () => {
    expect(WXML).toContain('{{reviewCount}}')
    expect(WXML).toContain('copy.reviewableSuffix')
    expect(WXML).toContain('{{copy.reviewButton}}')
    expect(WXML).toContain('bindtap="onStart"')
    expect(WXML).not.toContain('examCount')
    expect(WXML).not.toContain('quizPendingSuffix')
    expect(WXML).not.toContain('quizDoneSuffix')
    expect(WXML).not.toContain('nextQuizPrefix')
    expect(WXML).not.toContain('countdownText')
    expect(WXML).not.toContain('onRandom')
    expect(WXML).not.toContain('randomCheck')
    expect(WXML).toContain('{{copy.added}} {{total}} {{copy.vocabCountSuffix}}')
    expect(WXML).toContain('{{copy.masteredMiddle}}')
    expect(WXML).toContain('{{copy.toMasterSuffix}}')
    expect(TS).toContain('ROUTES.vocabList.url')
    expect(TS).toContain('onOpenList')
    expect(TS).toContain('ROUTES.vocabReview.url)')
    expect(TS).toContain('onStart')
    expect(TS).toContain('reviewCount: list.dueCount')
    expect(TS).not.toContain('list.total - list.masteredCount')
    expect(TS).not.toContain('startCountdown')
    expect(TS).not.toContain('examPhase')
    expect(TS).not.toContain('onRandom')
  })

  it('装饰背景：100vw×40vh、top 10vh、循环横滚、径向遮罩、不挡点击', () => {
    expect(WXML).toContain('decoRows')
    expect(WXML).toContain('w-[100vw]')
    expect(WXML).toContain('h-[40vh]')
    expect(WXML).toContain('top-[10vh]')
    expect(WXML).toContain('vocab-deco-scroll')
    expect(WXML).toContain('-webkit-mask-image:radial-gradient(circle at 50% 50%, transparent 0%, black 80%)')
    expect(WXML).toContain('mask-image:radial-gradient(circle at 50% 50%, transparent 0%, black 80%)')
    expect(WXML).not.toContain('background:radial-gradient')
    expect(WXML).toContain('transform-origin:0 0')
    expect(WXML).toContain('width:{{item.width}}rpx;height:{{item.height}}rpx')
    expect(WXML).toContain('pointer-events-none')
    expect(TS).toContain('buildVocabDeco')
  })

  it('数量 + 按钮 + 滚动背景在同一个容器里（数字在前景 z-10）', () => {
    const hero = WXML.slice(
      WXML.indexOf('fixed left-0 top-[10vh]'),
      WXML.indexOf('已添加 {{total}} 个生词'),
    )
    expect(hero).toContain('vocab-deco-scroll')
    expect(hero).toContain('{{reviewCount}}')
    expect(hero).toContain('{{copy.reviewButton}}')
    expect(hero).toContain('onStart')
    expect(hero).toContain('mt-[15vh]')
    expect(hero).toContain('relative z-10 w-full flex flex-col items-center pt-[12vh]')
  })
})
