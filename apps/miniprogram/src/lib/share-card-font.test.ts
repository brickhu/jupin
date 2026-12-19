import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const FONTS = read('../fonts.wxss')
const BUILD = read('../../build.mjs')
const CANVAS = read('./share-card-canvas.ts')
const EXPORT = read('./share-card-export.ts')
const CFG = read('../config.ts')
const DEPLOY = read('../../../../tools/deploy-cloud.mjs')
const CANVAS_EXPORT = read('./canvas-card-export.ts')
const BEST = read('./share-best.ts')
const BEST_TS = read('../pages/personal-best/index.ts')
const BEST_WXML = read('../pages/personal-best/index.wxml')
const HOME_TS = read('../pages/index/index.ts')
const HOME_WXML = read('../pages/index/index.wxml')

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
    expect(CANVAS).toContain("const CANVAS_SERIF_FAMILY = 'JupinSerifCanvas'")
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
    /** ⭐ 页面上下文调用（不设 global）：首次 loadFontFace 发生在分享页而不是 App.onLaunch 预热 */
    expect(lastOpts.global).toBeFalsy()
    expect(lastOpts.scopes).toEqual(['webview', 'native'])
    expect(lastOpts.desc).toEqual({ style: 'normal', weight: '400' })
    /** ⭐ source 是 build define 注入的稳定 CDN URL（不是 Data URL，也不是临时地址） */
    expect(lastOpts.source).toBe('https://test-cdn.example/jupin-serif-v1.ttf')
    /** 成功后在真机 Canvas 里只写单个 family（带 fallback 列表会被忽略） */
    const canvas = await import('./share-card-canvas')
    expect(canvas.canvasSerifFontFamilyOf()).toBe('"JupinSerifCanvas"')
  })

  it('⭐ HTTPS 字体源失败 → DataURL fallback 成功，仍算加载成功', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const sources: string[] = []
    vi.stubGlobal('__JUPIN_FONT_SOURCE__', 'url("data:font/ttf;charset=utf-8;base64,AAAA")')
    vi.stubGlobal('wx', {
      loadFontFace: (opts: { source: string; fail?: (err: unknown) => void; success?: (res: { status: string }) => void }) => {
        sources.push(String(opts.source))
        if (sources.length === 1) opts.fail?.({ errMsg: 'network error' })
        else opts.success?.({ status: 'loaded' })
      },
    })
    const mod = await import('./share-card-export')
    expect(await mod.ensureCanvasFont()).toBe(true)
    expect(sources.length).toBe(2)
    expect(sources[0]).toBe('https://test-cdn.example/jupin-serif-v1.ttf')
    expect(sources[1]).toContain('data:font/ttf;charset=utf-8;base64')
    const canvas = await import('./share-card-canvas')
    expect(canvas.canvasSerifFontFamilyOf()).toBe('"JupinSerifCanvas"')
    warn.mockRestore()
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
    /** 每次尝试两个源：HTTPS → DataURL（fallback） */
    expect(loads).toBe(4)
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

  it('App.onLaunch 不再预热画布字体：让 loadFontFace 在页面上下文发生', () => {
    const APP = read('../app.ts')
    expect(APP).not.toContain('ensureCanvasFont')
  })
})

describe('战绩分享改用页面真实 canvas 2d（离屏 canvas 字体兼容性）', () => {
  it('⭐ 页面有隐藏 canvas 2d；分享先弹 best-share，选定后取 node 调 shareBestRecord', () => {
    expect(BEST_WXML).toContain('<canvas type="2d" id="share-card-canvas"')
    expect(BEST_WXML).toContain('left:-9999px')
    expect(BEST_WXML).toContain('<best-share show="{{bestShare.visible}}" article-id="{{bestShare.articleId}}"')
    expect(BEST_TS).toContain('this.setData({ bestShare: { visible: true, articleId } })')
    expect(BEST_TS).toContain('shareBestRecordFromPage(this, articleId, d.withVoice === true)')
    expect(BEST).toContain("select('#share-card-canvas')")
    expect(BEST).toContain('shareBestRecord(articleId, withVoice, node)')
    expect(BEST).not.toContain('wx.showActionSheet')
    // 浏览态胶囊的分享入口共用同一套：首页也有页面级 canvas + 同一个 best-share
    expect(HOME_WXML).toContain('<canvas type="2d" id="share-card-canvas"')
    expect(HOME_WXML).toContain('left:-9999px')
    expect(HOME_WXML).toContain('<best-share show="{{bestShare.visible}}" article-id="{{bestShare.articleId}}"')
    expect(HOME_TS).toContain('this.setData({ bestShare: { visible: true, articleId } })')
    expect(HOME_TS).toContain('shareBestRecordFromPage(this, articleId, d.withVoice === true)')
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



describe('稳定 HTTPS 字体源（环境初始化 CdnDomain URL）', () => {
  it('⭐ deploy 初始化把 CdnDomain URL 写 .env → build define → config.SHARE_FONT_URL → loadFontFace', () => {
    expect(DEPLOY).toContain('ensureSharedCanvasFont')
    expect(DEPLOY).toContain('CdnDomain')
    expect(DEPLOY).toContain('MP_SHARE_FONT_URL_DEV')
    expect(DEPLOY).toContain('share-card/fonts/jupin-serif-v1.ttf')
    expect(BUILD).toContain('__MP_SHARE_FONT_URL_DEV__')
    expect(CFG).toContain('SHARE_FONT_URL')
    expect(EXPORT).toContain('SHARE_FONT_URL')
    expect(EXPORT).not.toContain('getTempFileURL')
    expect(EXPORT).not.toContain('uploadFile')
  })
})
