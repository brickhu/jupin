import { describe, expect, it, vi } from 'vitest'

import {
  SHARE_CARD_H,
  SHARE_CARD_W,
  drawQuoteCard,
  type ShareCanvasContext,
} from './share-card-canvas'
import type { QuoteCardModel } from './share-quote'

/** 与战绩卡测试同一套假 ctx：只记"画了什么"，不碰真画布 */
function fakeCtx() {
  const texts: { text: string; x: number; y: number; alpha: number; font: string }[] = []
  const draws: { x: number; y: number; w: number; h: number }[] = []
  const dots: { x: number; y: number }[] = []
  let lastArc: { x: number; y: number } | null = null
  const ctx = {
    font: '',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    strokeRect: vi.fn(),
    arc: vi.fn((x: number, y: number) => {
      lastArc = { x, y }
    }),
    clip: vi.fn(),
    fill: vi.fn(() => {
      if (lastArc) dots.push({ ...lastArc })
    }),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    fillText: vi.fn((text: string, x: number, y: number) => {
      texts.push({ text, x, y, alpha: ctx.globalAlpha, font: ctx.font })
    }),
    measureText: vi.fn((text: string) => ({ width: String(text).length * 16 })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    drawImage: vi.fn((_img: unknown, ...args: number[]) => {
      if (args.length >= 8) return
      draws.push({ x: args[0] ?? 0, y: args[1] ?? 0, w: args[2] ?? 0, h: args[3] ?? 0 })
    }),
  }
  return { ctx: ctx as unknown as ShareCanvasContext, texts, draws, dots }
}

const MODEL: QuoteCardModel = {
  timeText: '2026年12月14日 18:02',
  text: 'A pessimist sees difficulty in every opportunity.',
  translation: '悲观的人在每一个机会里看到困难。',
  bg: '#F1F1F1',
  fg: '#111111',
  coverUrl: '',
  footer: ['句拼 JUPIN', '英文金句，跟读上榜'],
  articleId: '0123456789abcdef',
}

const QR = { width: 430, height: 430, src: 'qr.png', onload: null, onerror: null }
const MIC = { width: 128, height: 128, src: 'mic.png', onload: null, onerror: null }

describe('drawQuoteCard', () => {
  it('⭐ 原文逐词画出来（折行），译文与两行底注都在', () => {
    const { ctx, texts } = fakeCtx()
    drawQuoteCard(ctx, MODEL, { qr: QR as never, cover: null, mic: MIC as never })
    const all = texts.map((t) => t.text)
    for (const word of ['A', 'pessimist', 'sees', 'difficulty', 'in', 'every', 'opportunity.']) {
      expect(all).toContain(word)
    }
    expect(all).toContain('悲观的人在每一个机会里看到困难。')
    for (const line of MODEL.footer) expect(all).toContain(line)
    expect(all).toContain('2026年12月14日 18:02')
  })

  it('⭐ 底部两行：品牌行 26px / 定位行 20px，两行间隔 12px', () => {
    const { ctx, texts } = fakeCtx()
    drawQuoteCard(ctx, MODEL, { qr: QR as never, cover: null, mic: MIC as never })
    const brand = texts.find((t) => t.text === '句拼 JUPIN')
    const tagline = texts.find((t) => t.text === '英文金句，跟读上榜')
    expect(brand?.font).toContain('26px')
    expect(tagline?.font).toContain('20px')
    /** 两行文本框之间的间距固定 12px（品牌行行高 = 26 × 1.3 = 34） */
    expect((tagline?.y ?? 0) - (brand?.y ?? 0) - Math.round(26 * 1.3)).toBe(12)
  })

  it('⭐ 不画逐词点状下划线（那是评分的语言，金句卡没有分）', () => {
    const { ctx, dots } = fakeCtx()
    drawQuoteCard(ctx, MODEL, { qr: QR as never, cover: null, mic: MIC as never })
    expect(dots).toEqual([])
  })

  it('⭐ 右上角是麦克风图标，右下角是小程序码（与战绩卡同一个码位）', () => {
    const { ctx, draws } = fakeCtx()
    drawQuoteCard(ctx, MODEL, { qr: QR as never, cover: null, mic: MIC as never })
    expect(draws).toHaveLength(2)
    const [mic, qr] = draws
    expect(mic?.w).toBe(36)
    expect(mic?.x).toBe(SHARE_CARD_W - 56 - 36)
    expect(qr?.x).toBe(SHARE_CARD_W - 56 - 128)
    expect(qr?.y).toBe(SHARE_CARD_H - 56 - 128)
  })

  it('译文为空 ⇒ 不画那一行', () => {
    const { ctx, texts } = fakeCtx()
    drawQuoteCard(ctx, { ...MODEL, translation: '' }, { qr: QR as never, cover: null, mic: MIC as never })
    expect(texts.some((t) => t.text.includes('悲观'))).toBe(false)
  })
})
