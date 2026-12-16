import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const FONTS = read('../fonts.wxss')
const BUILD = read('../../build.mjs')
const CANVAS = read('./share-card-canvas.ts')
const EXPORT = read('./share-card-export.ts')
const CANVAS_EXPORT = read('./canvas-card-export.ts')
const BEST = read('./share-best.ts')
const BEST_TS = read('../pages/personal-best/index.ts')
const BEST_WXML = read('../pages/personal-best/index.wxml')

describe('Canvas JupinSerif 真机字体加载', () => {
  it('⭐ 字体源是 TTF（不是 WOFF/WOFF2）；base64 解出来是合法 TrueType', () => {
    expect(FONTS).toContain('data:font/ttf;base64,')
    expect(FONTS).not.toContain('data:font/woff2')
    expect(FONTS).not.toContain('data:font/woff;base64,')
    /** fontTools 已把内部 name 表 family 从 Noto Serif 改为 JupinSerif（真机 Canvas 按内部 family 匹配） */
    expect(FONTS).toContain('内部 name 表 family 也改成 JupinSerif')
    const b64 = FONTS.match(/data:font\/ttf;base64,([A-Za-z0-9+/=]+)/)?.[1] ?? ''
    expect(b64.length).toBeGreaterThan(40000)
    const bytes = Buffer.from(b64, 'base64')
    expect(bytes.readUInt32BE(0)).toBe(0x00010000)
    expect(bytes.length).toBeGreaterThan(30000)
  })

  it('⭐ build 的 __JUPIN_FONT_SOURCE__ 从 fonts.wxss 读 MIME（不再写死 woff2）', () => {
    expect(BUILD).toContain('const FONT_MIME = FONT_WXSS.match')
    expect(BUILD).toContain('data:${FONT_MIME};charset=utf-8;base64,${FONT_BASE64}')
    expect(BUILD).not.toContain('data:font/woff2')
  })

  it('⭐ 画布字体栈与 UI font-jupin 一致（JupinSerif → Georgia → Times → Songti SC → serif）', () => {
    expect(CANVAS).toContain('const SERIF_FALLBACK_FAMILY = \'"JupinSerif", Georgia, "Times New Roman", "Songti SC", serif\'')
    expect(CANVAS).not.toContain('"Noto Serif"')
    expect(CANVAS).toContain('canvasSerifFontFamily = loaded ? \'"JupinSerif"\' : SERIF_FALLBACK_FAMILY')
  })

  it('⭐ ensureCanvasFont 成功一次后缓存，重复分享不重复 loadFontFace', async () => {
    let loads = 0
    let lastOpts: Record<string, unknown> = {}
    vi.stubGlobal('__JUPIN_FONT_SOURCE__', 'url("data:font/ttf;charset=utf-8;base64,AAAA")')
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
    expect(lastOpts.scopes).toEqual(['webview', 'native'])
    expect(lastOpts.desc).toEqual({ style: 'normal', weight: '400' })
    /** 成功后在真机 Canvas 里只写单个 family（带 fallback 列表会被忽略） */
    const canvas = await import('./share-card-canvas')
    expect(canvas.canvasSerifFontFamilyOf()).toBe('"JupinSerif"')
  })

  it('失败不缓存：下次分享重试；仍失败则照常返回 false（不阻塞绘制兜底）', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let loads = 0
    vi.stubGlobal('__JUPIN_FONT_SOURCE__', 'url("data:font/ttf;charset=utf-8;base64,AAAA")')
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

  it('success 回调但 res.status 不是 loaded：仍算失败，不用单 family 赌字体已加载', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('__JUPIN_FONT_SOURCE__', 'url("data:font/ttf;charset=utf-8;base64,AAAA")')
    vi.stubGlobal('wx', {
      loadFontFace: (opts: { success?: (res: { status?: string }) => void }) => {
        opts.success?.({ status: 'error' })
      },
    })
    const mod = await import('./share-card-export')
    expect(await mod.ensureCanvasFont()).toBe(false)
    expect(warn).toHaveBeenCalled()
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
    expect(APP).toContain('void ensureCanvasFontFile()')
  })
})

describe('战绩分享改用页面真实 canvas 2d（离屏 canvas 字体兼容性）', () => {
  it('⭐ 页面有隐藏 canvas 2d，onShare 取到 node 才调 shareBestRecord', () => {
    expect(BEST_WXML).toContain('<canvas type="2d" id="share-card-canvas"')
    expect(BEST_WXML).toContain('left:-9999px')
    expect(BEST_TS).toContain("select('#share-card-canvas')")
    expect(BEST_TS).toContain('shareBestRecord(this.articleId, node)')
  })

  it('⭐ shareBestRecord → exportShareCard → exportOffscreenCard 可以把该 node 一路传下去', () => {
    expect(BEST).toContain('shareCanvas?: WechatMiniprogram.Canvas | null')
    expect(EXPORT).toContain('presetCanvas?: OffscreenCanvasLike')
    expect(EXPORT).toContain('presetCanvas,')
    expect(CANVAS_EXPORT).toContain('presetCanvas?: OffscreenCanvasLike')
    expect(CANVAS_EXPORT).toContain('presetCanvas ??')
  })

  it('⚖️ 金句卡还走离屏 canvas 与 UI 回退栈，不被战绩卡的单 family 连累', () => {
    const quote = CANVAS.slice(CANVAS.indexOf('export function drawQuoteCard'))
    expect(quote).not.toContain('canvasSerifFontFamily')
    expect(quote).toContain('SERIF_FALLBACK_FAMILY')
  })
})

describe('canvas.loadFont 本地 TTF 路线', () => {
  it('⭐ 把 TTF base64 写进 USER_DATA；同一张 canvas 只 loadFont 一次（WeakMap 缓存）', async () => {
    let writes = 0
    let calls = 0
    let loadedPath = ''
    const fakeCanvas = {
      loadFont: (path: string) => {
        calls += 1
        loadedPath = path
        return 'JupinSerif'
      },
    }
    vi.stubGlobal('__JUPIN_FONT_SOURCE__', 'url("data:font/ttf;charset=utf-8;base64,AAAA")')
    vi.stubGlobal('wx', {
      env: { USER_DATA_PATH: '/userdata' },
      getFileSystemManager: () => ({
        writeFile: (opts: { success?: () => void }) => {
          writes += 1
          opts.success?.()
        },
      }),
    })
    const mod = await import('./share-card-export')
    const first = await mod.loadCanvasFontLocal(fakeCanvas as never)
    const second = await mod.loadCanvasFontLocal(fakeCanvas as never)
    expect(first).toBe('JupinSerif')
    expect(second).toBe('JupinSerif')
    expect(writes).toBe(1)
    expect(calls).toBe(1)
    expect(loadedPath).toBe('/userdata/jupin-serif-canvas.ttf')
    const canvas = await import('./share-card-canvas')
    expect(canvas.canvasSerifFontFamilyOf()).toBe('JupinSerif')
  })
})
