import { describe, expect, it, vi } from 'vitest'

import { SHARE_CARD_H, SHARE_CARD_SCALE, SHARE_CARD_W, drawShareCard, type ShareCanvasContext } from './share-card-canvas'
import type { ShareCardModel } from './share-card'

function fakeCtx() {
  const fills: { w: number; h: number; color: string }[] = []
  const texts: { text: string; color: string; font: string; x: number; y: number; alpha: number }[] = []
  const draws: { x: number; y: number; w: number; h: number }[] = []
  const coverDraws: { alpha: number; x: number; y: number; w: number; h: number }[] = []
  const strokes: { alpha: number; color: string }[] = []
  const gradients: { offset: number; color: string }[][] = []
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
    fillRect: vi.fn((_x: number, _y: number, w: number, h: number) => {
      fills.push({ w, h, color: String(ctx.fillStyle) })
    }),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arcTo: vi.fn(),
    strokeRect: vi.fn(),
    arc: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(() => {
      strokes.push({ alpha: ctx.globalAlpha, color: String(ctx.strokeStyle) })
    }),
    save: vi.fn(),
    restore: vi.fn(),
    fillText: vi.fn((text: string, x: number, y: number) => {
      texts.push({ text, color: String(ctx.fillStyle), font: ctx.font, x, y, alpha: ctx.globalAlpha })
    }),
    measureText: vi.fn((text: string) => ({ width: String(text).length * 16 })),
    createLinearGradient: vi.fn(() => {
      const stops: { offset: number; color: string }[] = []
      gradients.push(stops)
      return { addColorStop: (offset: number, color: string) => stops.push({ offset, color }) }
    }),
    drawImage: vi.fn((_img: unknown, ...args: number[]) => {
      if (args.length >= 8) {
        coverDraws.push({ alpha: ctx.globalAlpha, x: args[4] ?? 0, y: args[5] ?? 0, w: args[6] ?? 0, h: args[7] ?? 0 })
      } else {
        draws.push({ x: args[0] ?? 0, y: args[1] ?? 0, w: args[2] ?? 0, h: args[3] ?? 0 })
      }
    }),
  }
  return { ctx: ctx as unknown as ShareCanvasContext, fills, texts, draws, coverDraws, strokes, gradients }
}

const MODEL: ShareCardModel = {
  nickname: 'fei',
  avatarUrl: '',
  scoreText: '89.7',
  scoreColor: '#21B99B',
  tokens: [
    { text: 'A', color: '#290E2A' },
    { text: 'pessimist', color: '#FF4C4C' },
    { text: 'makes', color: '#FBCA58' },
    { text: 'difficulties', color: '#290E2A' },
    { text: 'opportunities', color: '#21B99B' },
  ],
  translation: '悲观的人把机会弄成困难。',
  bg: '#F6F6F6',
  fg: '#290E2A',
  coverUrl: '',
  footer: ['听读英文金句，', 'AI测评，挑战上榜'],
  voiceOpen: false,
  participationId: '0123456789abcdef01234567',
  articleId: 'a1b2c3d4e5f60718',
}

describe('drawShareCard —— 画布绘制（不依赖真 canvas）', () => {
  it('⭐ 设计尺寸 640×1080；导出 2 倍 1280×2160', () => {
    expect(SHARE_CARD_W).toBe(640)
    expect(SHARE_CARD_H).toBe(1160)
    expect(SHARE_CARD_SCALE).toBe(2)
  })
  it('⭐ 固定底色 / 文字色；逐词四档色；封面 15% 叠底', () => {
    const { ctx, fills, texts, coverDraws } = fakeCtx()
    drawShareCard(ctx, MODEL, { avatar: null, qr: null, cover: null })
    expect(fills[0]).toMatchObject({ w: SHARE_CARD_W, h: SHARE_CARD_H, color: '#F6F6F6' })
    expect(texts.find((t) => t.text === 'fei')?.color).toBe('#290E2A')
    expect(texts.find((t) => t.text === 'pessimist')?.color).toBe('#FF4C4C')
    expect(texts.find((t) => t.text === 'makes')?.color).toBe('#FBCA58')
    expect(texts.find((t) => t.text === 'difficulties')?.color).toBe('#290E2A')
    expect(texts.find((t) => t.text === 'opportunities')?.color).toBe('#21B99B')
    expect(texts.find((t) => t.text === '89')?.color).toBe('#21B99B')
    expect(texts.some((t) => t.text === '悲观的人把机会弄成困难。')).toBe(true)
    expect(texts.some((t) => t.text === '小程序码')).toBe(true)
    expect(coverDraws.length).toBe(0)
  })

  it('⭐ 有封面时以 15% 透明度铺满整张卡', () => {
    const { ctx, coverDraws, gradients } = fakeCtx()
    drawShareCard(ctx, MODEL, {
      avatar: null,
      qr: null,
      cover: { width: 1000, height: 500, src: 'cover', onload: null, onerror: null },
    })
    expect(coverDraws[0]).toMatchObject({ alpha: 1, x: 0, y: 0, w: SHARE_CARD_W, h: SHARE_CARD_H })
    expect(gradients[0]).toEqual([
      { offset: 0, color: 'rgba(246,246,246,1)' },
      { offset: 0.5, color: 'rgba(246,246,246,0.85)' },
      { offset: 1, color: 'rgba(246,246,246,1)' },
    ])
  })

  it('⭐ 640×1080 稿的尺寸 / 间距 / 字号 / 二维码位置（2026-12-09）', () => {
    const { ctx, texts, draws, strokes } = fakeCtx()
    drawShareCard(ctx, MODEL, {
      avatar: null,
      qr: { width: 430, height: 430, src: 'qr', onload: null, onerror: null },
      cover: null,
    })

    /** 左右边距 56：头像左边、原文左边、底部文案左边都对齐 56 */
    expect(texts.find((t) => t.text === 'fei')?.x).toBe(136)
    expect(texts.find((t) => t.text === 'A')?.x).toBe(56)
    /** 头像底部 120 + 48 = 168 */
    expect(texts.find((t) => t.text === 'A')?.y).toBe(168)
    expect(texts.find((t) => t.text === '听读英文金句，')?.x).toBe(56)

    /** 分数整数 40 / 小数 34；昵称 24；原文 40；译文 24 / 50%；底栏 24 */
    expect(texts.find((t) => t.text === '89')?.font).toContain('48px')
    expect(texts.find((t) => t.text === '.7')?.font).toContain('24px')
    /** 小数与整数顶边对齐（上标） */
    expect(texts.find((t) => t.text === '.7')?.y).toBe(texts.find((t) => t.text === '89')?.y)
    expect(texts.find((t) => t.text === 'fei')?.font).toContain('24px')
    expect(texts.find((t) => t.text === 'A')?.font).toContain('48px')
    expect(texts.find((t) => t.text === 'A')?.font).toContain('JupinSerif')
    expect(texts.find((t) => t.text.startsWith('悲观'))?.font).toContain('24px')
    expect(texts.find((t) => t.text.startsWith('悲观'))?.alpha).toBe(0.5)
    expect(texts.find((t) => t.text === '听读英文金句，')?.font).toContain('24px')
    expect(texts.find((t) => t.text === 'AI测评，挑战上榜')?.font).toContain('24px')

    /** 二维码 128，右下角距边 56 */
    expect(draws).toContainEqual({ x: 456, y: 976, w: 128, h: 128 })

    /** 左侧整组（两行文案 + 箭头）中心 = 二维码中心 960 */
    const f1 = texts.find((t) => t.text === '听读英文金句，')
    expect(f1?.y).toBe(989)
    expect((f1?.y ?? 0) + 51).toBe(1040)
    /** 底部文案 / 箭头都是 50% 不透明度 */
    expect(f1?.alpha).toBe(0.5)
    expect(strokes.some((s) => s.alpha === 0.5)).toBe(true)
  })

  it('⭐ 语音关 / 开两种态都能画（关闭时声波是静音态）', () => {
    const { ctx } = fakeCtx()
    expect(() => drawShareCard(ctx, { ...MODEL, voiceOpen: true }, { avatar: null, qr: null, cover: null })).not.toThrow()
    expect(() => drawShareCard(ctx, { ...MODEL, voiceOpen: false }, { avatar: null, qr: null, cover: null })).not.toThrow()
  })

  it('没有 token / 译文 / 图片也能画完（不抛错）', () => {
    const { ctx } = fakeCtx()
    expect(() =>
      drawShareCard(ctx, { ...MODEL, tokens: [], translation: '', nickname: '' }, { avatar: null, qr: null, cover: null }),
    ).not.toThrow()
  })
})
