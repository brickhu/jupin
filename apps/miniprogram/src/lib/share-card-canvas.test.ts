import { describe, expect, it, vi } from 'vitest'

import { SHARE_CARD_H, SHARE_CARD_W, drawShareCard, type ShareCanvasContext } from './share-card-canvas'
import type { ShareCardModel } from './share-card'

function fakeCtx() {
  const fills: { w: number; h: number; color: string }[] = []
  const texts: { text: string; color: string; font: string; x: number; y: number; alpha: number }[] = []
  const draws: { x: number; y: number; w: number; h: number }[] = []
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
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    fillText: vi.fn((text: string, x: number, y: number) => {
      texts.push({ text, color: String(ctx.fillStyle), font: ctx.font, x, y, alpha: ctx.globalAlpha })
    }),
    measureText: vi.fn((text: string) => ({ width: String(text).length * 16 })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    drawImage: vi.fn((_img: unknown, x: number, y: number, w?: number, h?: number) => {
      draws.push({ x, y, w: w ?? 0, h: h ?? 0 })
    }),
  }
  return { ctx: ctx as unknown as ShareCanvasContext, fills, texts, draws }
}

const MODEL: ShareCardModel = {
  nickname: 'fei',
  avatarUrl: '',
  scoreText: '89.7',
  tokens: [
    { text: 'A' },
    { text: 'pessimist' },
    { text: 'makes' },
    { text: 'difficulties' },
    { text: 'opportunities' },
  ],
  translation: '悲观的人把机会弄成困难。',
  bg: '#ffe8cc',
  fg: '#2b132c',
  footer: ['听读英文扎心短句，', 'AI测评，挑战上榜'],
  voiceOpen: false,
  participationId: '0123456789abcdef01234567',
  articleId: 'a1b2c3d4e5f60718',
  userId: '7',
}

describe('drawShareCard —— 画布绘制（不依赖真 canvas）', () => {
  it('⭐ 卡片尺寸 640×1080（用户 2026-12-09 要求更高清）', () => {
    expect(SHARE_CARD_W).toBe(640)
    expect(SHARE_CARD_H).toBe(1080)
  })
  it('⭐ 卡面是 theme 背景纯色；正文全部 theme 前景色，不做逐词高亮', () => {
    const { ctx, fills, texts } = fakeCtx()
    drawShareCard(ctx, MODEL, { avatar: null, qr: null })
    /** 整张底就是 theme 背景色，没有渐变 / 白色过渡 */
    expect(fills[0]).toMatchObject({ w: SHARE_CARD_W, h: SHARE_CARD_H, color: MODEL.bg })
    expect(texts.some((t) => t.text === '89')).toBe(true)
    expect(texts.some((t) => t.text === '.7')).toBe(true)
    /** 原来绿 / 橙的词，现在与其他词一样用 theme 文字色 */
    const words = ['A', 'pessimist', 'makes', 'difficulties', 'opportunities']
    const colored = texts.filter((t) => words.includes(t.text))
    expect(colored.length).toBeGreaterThan(0)
    expect(colored.every((t) => t.color === MODEL.fg)).toBe(true)
    expect(texts.some((t) => t.color === '#21B99B')).toBe(false)
    expect(texts.some((t) => t.color === '#F59E0B')).toBe(false)
    expect(texts.some((t) => t.text === '悲观的人把机会弄成困难。')).toBe(true)
    /** 小程序码还没取到 ⇒ 画占位，不能空着（用户要知道那里会有一张码） */
    expect(texts.some((t) => t.text === '小程序码')).toBe(true)
  })

  it('⭐ 640×1080 稿的尺寸 / 间距 / 字号 / 二维码位置（2026-12-09）', () => {
    const { ctx, texts, draws } = fakeCtx()
    drawShareCard(ctx, MODEL, {
      avatar: null,
      qr: { width: 430, height: 430, src: 'qr', onload: null, onerror: null },
    })

    /** 左右边距 56：头像左边、原文左边、底部文案左边都对齐 56 */
    expect(texts.find((t) => t.text === 'fei')?.x).toBe(136)
    expect(texts.find((t) => t.text === 'A')?.x).toBe(56)
    expect(texts.find((t) => t.text === '听读英文扎心短句，')?.x).toBe(56)

    /** 分数整数 40 / 小数 34；昵称 24；原文 40；译文 24 / 50%；底栏 24 */
    expect(texts.find((t) => t.text === '89')?.font).toContain('40px')
    expect(texts.find((t) => t.text === '.7')?.font).toContain('34px')
    expect(texts.find((t) => t.text === 'fei')?.font).toContain('24px')
    expect(texts.find((t) => t.text === 'A')?.font).toContain('40px')
    expect(texts.find((t) => t.text === 'A')?.font).toContain('Noto Serif')
    expect(texts.find((t) => t.text.startsWith('悲观'))?.font).toContain('24px')
    expect(texts.find((t) => t.text.startsWith('悲观'))?.alpha).toBe(0.5)
    expect(texts.find((t) => t.text === '听读英文扎心短句，')?.font).toContain('24px')
    expect(texts.find((t) => t.text === 'AI测评，挑战上榜')?.font).toContain('24px')

    /** 二维码 128，右下角距边 56 */
    expect(draws).toContainEqual({ x: 456, y: 896, w: 128, h: 128 })

    /** 左侧整组（两行文案 + 箭头）中心 = 二维码中心 960 */
    const f1 = texts.find((t) => t.text === '听读英文扎心短句，')
    expect(f1?.y).toBe(911)
    expect((f1?.y ?? 0) + 49).toBe(960)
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
