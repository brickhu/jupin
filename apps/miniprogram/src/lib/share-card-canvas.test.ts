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
  const dots: { x: number; y: number; r: number; color: string }[] = []
  let lastArc: { x: number; y: number; r: number } | null = null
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
    arc: vi.fn((x: number, y: number, r: number) => {
      lastArc = { x, y, r }
    }),
    clip: vi.fn(),
    fill: vi.fn(() => {
      if (lastArc) dots.push({ ...lastArc, color: String(ctx.fillStyle) })
    }),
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
  return { ctx: ctx as unknown as ShareCanvasContext, fills, texts, draws, coverDraws, strokes, gradients, dots }
}

const MODEL: ShareCardModel = {
  nickname: 'fei',
  avatarUrl: '',
  scoreText: '89.7',
  scoreColor: '#21B99B',
  tokens: [
    { text: 'A', color: '#171217', underline: true },
    { text: 'pessimist', color: '#FF4C4C', underline: true },
    { text: 'makes', color: '#FBCA58', underline: true },
    { text: 'difficulties', color: '#171217', underline: true },
    { text: 'opportunities', color: '#21B99B', underline: true },
  ],
  translation: '悲观的人把机会弄成困难。',
  bg: '#F1F1F1',
  fg: '#290E2A',
  coverUrl: '',
  footer: ['听读金句', '口语测评', '挑战上榜'],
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
    const { ctx, fills, texts, coverDraws, dots } = fakeCtx()
    drawShareCard(ctx, MODEL, { avatar: null, qr: null, cover: null })
    expect(fills[0]).toMatchObject({ w: SHARE_CARD_W, h: SHARE_CARD_H, color: '#F1F1F1' })
    expect(texts.find((t) => t.text === 'fei的听读挑战')?.color).toBe('#290E2A')
    /** 正文不再按分值色；分值色只在点状下划线 */
    expect(texts.find((t) => t.text === 'pessimist')?.color).toBe('#290E2A')
    expect(texts.find((t) => t.text === 'makes')?.color).toBe('#290E2A')
    expect(texts.find((t) => t.text === 'difficulties')?.color).toBe('#290E2A')
    expect(texts.find((t) => t.text === 'opportunities')?.color).toBe('#290E2A')
    expect(dots.some((d) => d.color === '#FF4C4C')).toBe(true)
    expect(dots.some((d) => d.color === '#FBCA58')).toBe(true)
    expect(dots.some((d) => d.color === '#21B99B')).toBe(true)
    expect(dots.some((d) => d.color === '#171217')).toBe(true)
    expect(dots.every((d) => d.r === 1.5)).toBe(true)
    expect(texts.find((t) => t.text === '89')?.color).toBe('#000000')
    expect(texts.some((t) => t.text === '悲观的人把机会弄成困难。')).toBe(true)
    expect(texts.some((t) => t.text === '小程序码')).toBe(true)
    expect(coverDraws.length).toBe(0)
  })

  it('⭐ 有封面时以 15% 透明度铺满整张卡', () => {
    const { ctx, coverDraws } = fakeCtx()
    drawShareCard(ctx, MODEL, {
      avatar: null,
      qr: null,
      cover: { width: 1000, height: 500, src: 'cover', onload: null, onerror: null },
    })
    /** 120 个切片，峰值 0.15；两端接近 0（真透明，不是盖背景色） */
    expect(coverDraws.length).toBe(120)
    expect(coverDraws[0]?.alpha).toBeLessThan(0.01)
    expect(coverDraws[0]?.w).toBe(SHARE_CARD_W)
    expect(coverDraws[60]?.alpha).toBeCloseTo(0.15, 2)
  })

  it('⭐ 640×1080 稿的尺寸 / 间距 / 字号 / 二维码位置（2026-12-09）', () => {
    const { ctx, texts, draws, fills } = fakeCtx()
    drawShareCard(ctx, MODEL, {
      avatar: null,
      qr: { width: 430, height: 430, src: 'qr', onload: null, onerror: null },
      cover: null,
    })

    /** 左右边距 56：头像左边、原文左边、底部文案左边都对齐 56 */
    expect(texts.find((t) => t.text === 'fei的听读挑战')?.x).toBe(136)
    expect(texts.find((t) => t.text === 'A')?.x).toBe(56)
    /** 头像底部 120 + 48 = 168 */
    expect(texts.find((t) => t.text === 'A')?.y).toBe(168)
    expect(texts.find((t) => t.text === '听读金句')?.x).toBe(178)

    /** 分数整数 100 / 小数 40（JupinSerif 加粗纯黑）；昵称 24；原文 48；译文 24 / 50%；底栏 24 */
    expect(texts.find((t) => t.text === '89')?.font).toContain('100px')
    expect(texts.find((t) => t.text === '89')?.font).toContain('JupinSerif')
    expect(texts.find((t) => t.text === '89')?.font).toContain('500')
    expect(texts.find((t) => t.text === '.7')?.font).toContain('40px')
    expect(texts.find((t) => t.text === '89')?.color).toBe('#000000')
    expect((texts.find((t) => t.text === '89')?.y ?? 0)).toBeGreaterThan(900)
    /** 小数与整数顶边对齐（上标） */
    expect(texts.find((t) => t.text === '.7')?.y).toBe(texts.find((t) => t.text === '89')?.y)
    expect(texts.find((t) => t.text === 'fei的听读挑战')?.font).toContain('20px')
    expect(texts.find((t) => t.text === 'A')?.font).toContain('48px')
    expect(texts.find((t) => t.text === 'A')?.font).toContain('JupinSerif')
    expect(texts.find((t) => t.text.startsWith('悲观'))?.font).toContain('24px')
    expect(texts.find((t) => t.text.startsWith('悲观'))?.alpha).toBe(0.5)
    expect(texts.find((t) => t.text === '听读金句')?.font).toContain('20px')
    expect(texts.find((t) => t.text === '口语测评')?.font).toContain('20px')
    expect(texts.find((t) => t.text === '挑战上榜')?.font).toContain('20px')

    /** 二维码 128，右下角距边 56 */
    expect(draws).toContainEqual({ x: 456, y: 976, w: 128, h: 128 })

    /** 分数与文案之间的灰色竖线：2×96，从三行文案顶到底 */
    expect(fills.some((f) => f.color === '#D9D9D9' && f.w === 2 && f.h === 84)).toBe(true)

    /** 左侧整组（三行文案）中心 = 二维码中心 1040 */
    const f1 = texts.find((t) => t.text === '听读金句')
    const f2 = texts.find((t) => t.text === '口语测评')
    const f3 = texts.find((t) => t.text === '挑战上榜')
    expect(f1?.y).toBe(998)
    expect(f2?.y).toBe(1026)
    expect(f3?.y).toBe(1054)
    expect((f1?.y ?? 0) + 42).toBe(1040)
    /** 底部文案 50% 不透明度 */
    expect(f1?.alpha).toBe(0.5)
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
