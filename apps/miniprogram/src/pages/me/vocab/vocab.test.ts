import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const WXML = read(DIR + 'vocab.wxml')
const TS = read(DIR + 'vocab.ts')

describe('生词本首页（设计稿 pages/me/words/index）', () => {
  it('中间是待复习数量 + 复习按钮；底部是已添加数量 → 生词列表', () => {
    expect(WXML).toContain('个待复习生词')
    expect(WXML).toContain('复习生词')
    expect(WXML).toContain("dueCount === 0 ? '随机练习' : '复习生词'")
    expect(WXML).toContain('mt-[15vh]')
    expect(WXML).toContain('已添加 {{total}} 个生词')
    expect(WXML).toContain('个掌握，{{total - masteredCount}}个待掌握')
    expect(TS).toContain('ROUTES.vocabList.url')
    expect(TS).toContain('onOpenList')
    expect(TS).toContain('ROUTES.vocabReview.url')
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
    expect(hero).toContain('{{dueCount}}')
    expect(hero).toContain('复习生词')
    expect(hero).toContain('mt-[15vh]')
    expect(hero).toContain('relative z-10 w-full flex flex-col items-center pt-[12vh]')
  })
})
