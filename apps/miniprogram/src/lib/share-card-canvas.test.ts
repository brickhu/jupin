import { describe, expect, it, vi } from 'vitest'

import { SHARE_CARD_H, SHARE_CARD_W, drawShareCard, type ShareCanvasContext } from './share-card-canvas'
import type { ShareCardModel } from './share-card'

function fakeCtx() {
  const stops: string[] = []
  const texts: { text: string; color: string }[] = []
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
    arcTo: vi.fn(),
    strokeRect: vi.fn(),
    arc: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    fillText: vi.fn((text: string) => {
      texts.push({ text, color: String(ctx.fillStyle) })
    }),
    measureText: vi.fn((text: string) => ({ width: String(text).length * 16 })),
    createLinearGradient: vi.fn(() => ({
      addColorStop: (_o: number, color: string) => stops.push(color),
    })),
    drawImage: vi.fn(),
  }
  return { ctx: ctx as unknown as ShareCanvasContext, stops, texts }
}

const MODEL: ShareCardModel = {
  nickname: 'fei',
  avatarUrl: '',
  scoreText: '89.7',
  tokens: [
    { text: 'A', level: '' },
    { text: 'pessimist', level: '' },
    { text: 'makes', level: '' },
    { text: 'difficulties', level: 'good' },
    { text: 'opportunities', level: 'warn' },
  ],
  translation: '悲观的人把机会弄成困难。',
  bg: '#ffe8cc',
  fg: '#2b132c',
  footer: ['朗读英文励志短句，', '口语测评，挑战上榜'],
  voiceOpen: false,
  participationId: '0123456789abcdef01234567',
  articleId: 'a1b2c3d4e5f60718',
}

describe('drawShareCard —— 画布绘制（不依赖真 canvas）', () => {
  it('⭐ 卡片尺寸 320×540（用户 2026-12-09）', () => {
    expect(SHARE_CARD_W).toBe(320)
    expect(SHARE_CARD_H).toBe(540)
  })
  it('⭐ 卡面是 theme 背景色 → 白色；正文用 theme 前景色，逐词语义色只在两个高亮上', () => {
    const { ctx, stops, texts } = fakeCtx()
    drawShareCard(ctx, MODEL, { avatar: null, qr: null })
    /** 渐变的起点与终点就是需求里的"theme 背景色 + 白色过渡" */
    expect(stops[0]).toBe('#ffe8cc')
    expect(stops[stops.length - 1]).toBe('#FFFFFF')
    expect(texts.some((t) => t.text === '89.7')).toBe(true)
    expect(texts.some((t) => t.text === 'difficulties' && t.color === '#21B99B')).toBe(true)
    expect(texts.some((t) => t.text === 'opportunities' && t.color === '#F59E0B')).toBe(true)
    expect(texts.some((t) => t.text === '悲观的人把机会弄成困难。')).toBe(true)
    /** 小程序码还没取到 ⇒ 画占位，不能空着（用户要知道那里会有一张码） */
    expect(texts.some((t) => t.text === '小程序码')).toBe(true)
  })

  it('⭐ 语音关 / 开两种态都能画（关闭时声波是静音态）', () => {
    const { ctx } = fakeCtx()
    expect(() => drawShareCard(ctx, { ...MODEL, voiceOpen: true }, { avatar: null, qr: null })).not.toThrow()
    expect(() => drawShareCard(ctx, { ...MODEL, voiceOpen: false }, { avatar: null, qr: null })).not.toThrow()
  })

  it('没有 token / 译文 / 图片也能画完（不抛错）', () => {
    const { ctx } = fakeCtx()
    expect(() =>
      drawShareCard(ctx, { ...MODEL, tokens: [], translation: '', nickname: '' }, { avatar: null, qr: null }),
    ).not.toThrow()
  })
})
