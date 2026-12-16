import { describe, expect, it, vi } from 'vitest'

import { SHARE_CARD_H, SHARE_CARD_SCALE, SHARE_CARD_W, drawShareCard, type ShareCanvasContext } from './share-card-canvas'
import type { ShareCardModel } from './share-card'

function fakeCtx() {
  const fills: { x: number; y: number; w: number; h: number; color: string; alpha: number }[] = []
  const texts: { text: string; color: string; font: string; x: number; y: number; alpha: number }[] = []
  const draws: { x: number; y: number; w: number; h: number }[] = []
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
    fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
      fills.push({ x, y, w, h, color: String(ctx.fillStyle), alpha: ctx.globalAlpha })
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
    createLinearGradient: vi.fn(() => {
      const stops: { offset: number; color: string }[] = []
      gradients.push(stops)
      return { addColorStop: (offset: number, color: string) => stops.push({ offset, color }) }
    }),
    drawImage: vi.fn((_img: unknown, ...args: number[]) => {
      draws.push({ x: args[0] ?? 0, y: args[1] ?? 0, w: args[2] ?? 0, h: args[3] ?? 0 })
    }),
  }
  return { ctx: ctx as unknown as ShareCanvasContext, fills, texts, draws, gradients }
}

const MODEL: ShareCardModel = {
  nickname: 'fei',
  avatarUrl: '',
  scoreText: '89.7',
  scoreColor: '#13a200',
  tokens: [
    { text: 'A', color: '#171217', scored: false },
    { text: 'pessimist', color: '#FF4C4C', scored: true },
    { text: 'makes', color: '#FBCA58', scored: true },
    { text: 'difficulties', color: '#0A7178', scored: true },
    { text: 'opportunities', color: '#13a200', scored: true },
  ],
  translation: '悲观的人把机会弄成困难。',
  bg: '#FDFDFD',
  fg: '#290E2A',
  dims: [
    { key: 'standard', label: '地道', value: '80.1', pct: 80 },
    { key: 'accuracy', label: '精准', value: '90.2', pct: 90 },
    { key: 'fluency', label: '流利', value: '70.3', pct: 70 },
  ],
  voiceOpen: false,
  participationId: '0123456789abcdef01234567',
  articleId: 'a1b2c3d4e5f60718',
}

const QR = { width: 430, height: 430, src: 'qr', onload: null, onerror: null }

describe('drawShareCard —— 画布绘制（不依赖真 canvas）', () => {
  it('⭐ 设计尺寸 640×1080；导出 2 倍 1280×2160', () => {
    expect(SHARE_CARD_W).toBe(640)
    expect(SHARE_CARD_H).toBe(1160)
    expect(SHARE_CARD_SCALE).toBe(2)
  })

  it('⭐ 卡面 = #FDFDFD 纯色：不画封面、不用渐变', () => {
    const { ctx, fills, gradients, draws } = fakeCtx()
    drawShareCard(ctx, MODEL, { avatar: null, qr: null })
    expect(fills[0]).toMatchObject({ x: 0, y: 0, w: SHARE_CARD_W, h: SHARE_CARD_H, color: '#FDFDFD', alpha: 1 })
    expect(gradients.length).toBe(0)
    expect(draws.length).toBe(0)
  })

  it('⭐ 逐词标色 = 分值色 @20% 背景块 + 卡片文字色（没有下划线与圆点）', () => {
    const { ctx, fills, texts } = fakeCtx()
    drawShareCard(ctx, MODEL, { avatar: null, qr: null })
    for (const word of ['pessimist', 'makes', 'difficulties', 'opportunities']) {
      expect(texts.find((t) => t.text === word)?.color).toBe('#290E2A')
    }
    // 有分词：色块 20% alpha，48px 字 + 上下各 8px 内边距 = 64 高
    for (const color of ['#FF4C4C', '#FBCA58', '#0A7178', '#13a200']) {
      expect(fills.some((f) => f.color === color && f.alpha === 0.2 && f.h === 64)).toBe(true)
    }
    // 第一个色块：A 未评分不铺底，pessimist 从 56+32+2=90 开始；宽 = 9*16 + 16
    expect(fills).toContainEqual({ x: 90, y: 168, w: 160, h: 64, color: '#FF4C4C', alpha: 0.2 })
    expect(texts.find((t) => t.text === 'pessimist')?.x).toBe(98)
    expect(texts.find((t) => t.text === 'pessimist')?.y).toBe(176)
    // 未评分词 A 不铺背景
    expect(fills.some((f) => f.color === '#171217' && f.alpha === 0.2)).toBe(false)
    // 不再画点状下划线（fake 的 arc 不记点了也能从源码断言）
    expect(String(drawShareCard)).not.toContain('UNDERLINE_DOT')
  })

  it('⭐ 底部三个维度：直接显示数值（不画分值条），数值用各自测评维度的专用色', () => {
    const { ctx, fills, texts } = fakeCtx()
    drawShareCard(ctx, MODEL, { avatar: null, qr: null })
    // 不再画 80×12 的条
    expect(fills.some((f) => f.h === 12 && ['#8A38F5', '#21B99B', '#EF7203'].includes(f.color))).toBe(false)

    // 标签 + 数值，数值颜色分别对应：地道紫 / 精准橙 / 流利青绿
    const expected: [string, string, string][] = [
      ['地道：', '80.1', '#8A38F5'],
      ['精准：', '90.2', '#EF7203'],
      ['流利：', '70.3', '#21B99B'],
    ]
    const scoreX = texts.find((t) => t.text === '89')?.x ?? 0
    for (const [label, value, color] of expected) {
      const l = texts.find((x) => x.text === label)
      const v = texts.find((x) => x.text === value)
      expect(l).toBeTruthy()
      expect(v).toBeTruthy()
      expect(l!.x).toBeGreaterThan(scoreX)
      expect(l!.alpha).toBe(0.5)
      expect(v!.color).toBe(color)
      expect(v!.font).toContain('20px')
      expect(v!.x).toBeGreaterThan(l!.x)
    }
  })

  it('⭐ 底部字号 / 小程序码 / 对齐：整数 96 · 小数 32 · 码 104；底栏文案与竖线已去掉', () => {
    const { ctx, texts, draws, fills } = fakeCtx()
    drawShareCard(ctx, MODEL, { avatar: null, qr: QR })
    const int = texts.find((t) => t.text === '89')
    const dec = texts.find((t) => t.text === '.7')
    expect(int?.font).toContain('96px')
    expect(int?.font).toContain('JupinSerif')
    expect(int?.font).toContain('500')
    expect(int?.color).toBe('#000000')
    expect(dec?.font).toContain('32px')
    // ⭐ 整数位与小数位顶边对齐（用户 2026-12-17：真机渲染不同，撤掉下移 8px）
    expect(dec?.y).toBe(1004)
    expect(int?.y).toBe(1004)

    // 二维码 104，右下角距边 56；中线 1052
    expect(draws).toContainEqual({ x: 480, y: 1000, w: 104, h: 104 })
    // 不再画旧的竖线与三行底栏文案
    expect(fills.some((f) => f.color === '#D9D9D9')).toBe(false)
    expect(texts.some((t) => t.text === '听读金句' || t.text === '口语测评' || t.text === '挑战上榜')).toBe(false)
  })

  it('⭐ 头像旁文案 = <username>的金句听读；用户名 / 译文 / 维度标签统一 20px', () => {
    const { ctx, texts } = fakeCtx()
    drawShareCard(ctx, MODEL, { avatar: null, qr: null })
    const name = texts.find((t) => t.text === 'fei的金句听读')
    expect(name).toBeTruthy()
    expect(name?.font).toContain('20px')
    expect(texts.some((t) => t.text === 'fei的听读挑战')).toBe(false)

    const trans = texts.find((t) => t.text.startsWith('悲观'))
    expect(trans?.font).toContain('20px')
    for (const label of ['地道：', '精准：', '流利：']) {
      expect(texts.find((t) => t.text === label)?.font).toContain('20px')
    }
  })

  it('⭐ 没有维度数据 / 没有词分 / 没有译文时也能画完（不抛错）', () => {
    const { ctx } = fakeCtx()
    expect(() =>
      drawShareCard(
        ctx,
        { ...MODEL, tokens: [], translation: '', nickname: '', dims: [] },
        { avatar: null, qr: null },
      ),
    ).not.toThrow()
  })

  it('⭐ 语音关 / 开两种态都能画', () => {
    const { ctx } = fakeCtx()
    expect(() => drawShareCard(ctx, { ...MODEL, voiceOpen: true }, { avatar: null, qr: null })).not.toThrow()
    expect(() => drawShareCard(ctx, { ...MODEL, voiceOpen: false }, { avatar: null, qr: null })).not.toThrow()
  })
})
