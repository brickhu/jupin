import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const FONTS = read('../fonts.wxss')
const BUILD = read('../../build.mjs')
const CANVAS = read('./share-card-canvas.ts')
const EXPORT = read('./share-card-export.ts')

describe('Canvas JupinSerif 真机字体加载', () => {
  it('⭐ 字体源是 WOFF（不是 WOFF2）；base64 解出来是合法 wOFF', () => {
    expect(FONTS).toContain('data:font/woff;base64,')
    expect(FONTS).not.toContain('data:font/woff2')
    /** fontTools 已把内部 name 表 family 从 Noto Serif 改为 JupinSerif（真机 Canvas 按内部 family 匹配） */
    expect(FONTS).toContain('内部 name 表 family 也改成 JupinSerif')
    const b64 = FONTS.match(/data:font\/woff;base64,([A-Za-z0-9+/=]+)/)?.[1] ?? ''
    expect(b64.length).toBeGreaterThan(10000)
    const bytes = Buffer.from(b64, 'base64')
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('wOFF')
    expect(bytes.length).toBeGreaterThan(15000)
  })

  it('⭐ build 的 __JUPIN_FONT_SOURCE__ 从 fonts.wxss 读 MIME（不再写死 woff2）', () => {
    expect(BUILD).toContain('const FONT_MIME = FONT_WXSS.match')
    expect(BUILD).toContain('data:${FONT_MIME};charset=utf-8;base64,${FONT_BASE64}')
    expect(BUILD).not.toContain('data:font/woff2')
  })

  it('⭐ 画布字体栈与 UI font-jupin 一致（JupinSerif → Georgia → Times → Songti SC → serif）', () => {
    expect(CANVAS).toContain('const SERIF_FALLBACK_FAMILY = \'"JupinSerif", Georgia, "Times New Roman", "Songti SC", serif\'')
    expect(CANVAS).not.toContain('"Noto Serif"')
    expect(CANVAS).toContain("canvasSerifFontFamily = loaded ? 'JupinSerif' : SERIF_FALLBACK_FAMILY")
  })

  it('⭐ ensureCanvasFont 成功一次后缓存，重复分享不重复 loadFontFace', async () => {
    let loads = 0
    let lastOpts: Record<string, unknown> = {}
    vi.stubGlobal('__JUPIN_FONT_SOURCE__', 'url("data:font/woff;charset=utf-8;base64,AAAA")')
    vi.stubGlobal('wx', {
      loadFontFace: (opts: { success?: () => void } & Record<string, unknown>) => {
        loads += 1
        lastOpts = opts
        Promise.resolve().then(() => opts.success?.())
      },
    })
    const mod = await import('./share-card-export')
    const [a, b] = await Promise.all([mod.ensureCanvasFont(), mod.ensureCanvasFont()])
    expect(a).toBe(true)
    expect(b).toBe(true)
    expect(await mod.ensureCanvasFont()).toBe(true)
    expect(loads).toBe(1)
    /** ⭐ 必须在 App.onLaunch 以 global:true 调用（官方文档：否则只在调用页面生效、offscreen canvas 不命中） */
    expect(lastOpts.global).toBe(true)
    expect(lastOpts.scopes).toEqual(['native'])
    /** 成功后在真机 Canvas 里只写单个 family（带 fallback 列表会被忽略） */
    const canvas = await import('./share-card-canvas')
    expect(canvas.canvasSerifFontFamilyOf()).toBe('JupinSerif')
  })

  it('失败不缓存：下次分享重试；仍失败则照常返回 false（不阻塞绘制兜底）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let loads = 0
    vi.stubGlobal('__JUPIN_FONT_SOURCE__', 'url("data:font/woff;charset=utf-8;base64,AAAA")')
    vi.stubGlobal('wx', {
      loadFontFace: (opts: { fail?: (err: unknown) => void }) => {
        loads += 1
        opts.fail?.({ errMsg: 'network error' })
      },
    })
    const mod = await import('./share-card-export')
    expect(await mod.ensureCanvasFont()).toBe(false)
    expect(await mod.ensureCanvasFont()).toBe(false)
    expect(loads).toBe(2)
    expect(warn).toHaveBeenCalled()
    await import('./share-card-canvas').then((canvas) => {
      expect(canvas.canvasSerifFontFamilyOf()).toContain('Georgia')
    })
    warn.mockRestore()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })
})

describe('字体加载代码不是每次绘制都调', () => {
  it('exportShareCard 只在导出入口 await ensureCanvasFont（绘制函数里没有 loadFontFace）', () => {
    expect((EXPORT.match(/await ensureCanvasFont\(\)/g) ?? []).length).toBe(1)
    expect(CANVAS).not.toContain('loadFontFace(')
  })

  it('App.onLaunch 预热一次（global:true 需在 app.js 调用）', () => {
    const APP = read('../app.ts')
    expect(APP).toContain('void ensureCanvasFont()')
  })
})
