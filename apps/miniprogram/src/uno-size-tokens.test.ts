import { describe, expect, it } from 'vitest'
import { createGenerator } from 'unocss'

// @ts-expect-error —— uno.config.mjs 是 Node 侧配置，没有类型声明
import unoConfig, { rawTheme } from '../uno.config.mjs'

describe('UnoCSS Numbers / Size 刻度', () => {
  it('Size 只接到 w-* / h-* / size-*，不与 spacing 混用', async () => {
    expect(rawTheme.size).toMatchObject({
      '0.5': '16rpx',
      '0.5n': '16rpx',
      '0.75n': '24rpx',
      '1n': '32rpx',
      '2n': '64rpx',
      '2.25n': '72rpx',
      '3n': '96rpx',
      '10n': '320rpx',
    })

    const uno = await createGenerator(unoConfig)
    const css = async (token: string) => (await uno.generate(`<view class="${token}"></view>`, { preflights: false })).css

    expect(await css('w-1n')).toContain('width:32rpx;')
    expect(await css('h-2n')).toContain('height:64rpx;')
    expect(await css('size-2.25n')).toContain('width:72rpx;height:72rpx;')
    expect(await css('h-0.5n')).toContain('height:16rpx;')
    expect(await css('h-0.5')).toContain('height:16rpx;')
    expect(await css('min-w-1n')).toContain('min-width:32rpx;')
    expect(await css('max-w-2.25n')).toContain('max-width:72rpx;')
    expect(await css('min-h-2n')).toContain('min-height:64rpx;')
    expect(await css('max-h-3n')).toContain('max-height:96rpx;')
    expect(await css('min-w-0')).toContain('min-width:0;')
    expect(await css('w-full')).toContain('width:100%;')
    expect(await css('p-1n')).toBe('')
  })
})
