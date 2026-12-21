import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(DIR + p, 'utf-8')
const TS = read('sentence-cover/sentence-cover.ts')
const WXML = read('sentence-cover/sentence-cover.wxml')

describe('sentence-cover', () => {
  it('⭐ 两个视觉元素：图片 + 遮盖', () => {
    expect(WXML).toContain('<image')
    expect(WXML).toContain('bg-page-1')
    expect(WXML).toContain('linear-gradient(180deg,var(--colors-page-1) 10%,transparent 60%,var(--colors-page-1) 95%)')
    expect(WXML).toContain('opacity:{{centerOpacity}}')
  })

  it('⭐ show 只在外层做一次 opacity 过渡，图片和遮罩不各自淡', () => {
    expect(WXML).toContain('style="opacity:{{show ? 1 : 0}};transition:opacity 500ms"')
    expect(WXML.match(/opacity:\{\{show \? 1 : 0\}\}/g)?.length).toBe(1)
  })

  it('⭐ Skyline 只保留单函数 blur，不叠加 saturate', () => {
    expect(WXML).toContain('filter:blur({{blur}}px)')
    expect(WXML).not.toContain('saturate')
  })

  it('⭐ 1:1 封面按高度铺满：aspectFill（横向居中裁，不拉伸）', () => {
    expect(WXML).toContain('mode="aspectFill"')
  })

  it('⭐ 只受控于 show / scale / blur，不判断 phase', () => {
    expect(TS).toContain('show: { type: Boolean')
    expect(TS).toContain('scale: { type: Number')
    expect(TS).toContain('blur: { type: Number')
    expect(TS).not.toContain('phase ===')
  })

  it('⭐ 纯工具类 + virtualHost，无 WXSS', () => {
    expect(TS).toContain('virtualHost: true')
    expect(existsSync(DIR + 'sentence-cover/sentence-cover.wxss')).toBe(false)
  })
})
