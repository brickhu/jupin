import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * ⭐ flashies-three 的分包收尾守卫：
 *   · 重 Three 组件（three-bundle / 三个 3D 模型 / HUD）在公共分包 `subpackages/flashies` 里，
 *     主包不再带它（老 XR flashies 组件 + GLB/PNG 已清退）；
 *   · 三个使用页跨分包引用 + `componentPlaceholder: view`（分包异步化）；
 *   · 进入页面 preloadRule 预下载分包；页面 show 前用 waitForFlashies 等就绪；
 *   · src 里不再有 XR-FRAME / 旧 flashies 残留，flashies-three 不再有旧独立渲染包装。
 */

const SRC = fileURLToPath(new URL('./', import.meta.url))
const SUB = 'subpackages/flashies'
const COMP = '/subpackages/flashies/components/flashies-three/index'
const APP = JSON.parse(readFileSync(SRC + 'app.json', 'utf-8')) as {
  subpackages?: Array<{ root: string; pages: string[] }>
  preloadRule?: Record<string, { network?: string; packages?: string[] }>
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

describe('flashies-three 公共分包（分包异步化 + 占位组件）', () => {
  it('app.json 声明 subpackages/flashies；重组件在分包，主包 components 里不再有它', () => {
    const sub = APP.subpackages?.find((p) => p.root === SUB)
    expect(sub).toBeTruthy()
    /** 分包必须至少有一个页面（占位入口页 index；真机分包下载 / preloadRule 才被认可） */
    expect(sub?.pages).toEqual(['index'])
    expect(existsSync(SRC + SUB + '/index.ts')).toBe(true)
    expect(existsSync(SRC + SUB + '/index.json')).toBe(true)
    expect(existsSync(SRC + SUB + '/index.wxml')).toBe(true)
    expect(existsSync(SRC + SUB + '/components/flashies-three/index.ts')).toBe(true)
    expect(existsSync(SRC + SUB + '/components/flashies-three/index.json')).toBe(true)
    expect(existsSync(SRC + SUB + '/components/flashies-three/three-bundle.ts')).toBe(true)
    expect(existsSync(SRC + 'components/flashies-three')).toBe(false)
  })

  it('旧 XR flashies 组件 / GLB / PNG / 旧测试已清退；flashies-steps 迁到 lib 且功能保留', () => {
    expect(existsSync(SRC + 'components/flashies')).toBe(false)
    expect(existsSync(SRC + 'components/flashies/assets')).toBe(false)
    expect(existsSync(SRC + 'lib/flashies-steps.ts')).toBe(true)
    const steps = readFileSync(SRC + 'lib/flashies-steps.ts', 'utf-8')
    expect(steps).toContain('export function cookieFlowStep')
    expect(steps).toContain('export function rankFlowStep')
  })

  it('三个使用页都跨分包引用 flashies-three，并配 componentPlaceholder（占位 view）', () => {
    for (const rel of ['pages/index/index.json', 'pages/me/vocab-review/vocab-review.json', 'pages/ui-kit/ui-kit.json']) {
      const json = JSON.parse(readFileSync(SRC + rel, 'utf-8')) as {
        usingComponents?: Record<string, string>
        componentPlaceholder?: Record<string, string>
      }
      expect(json.usingComponents?.['flashies-three'], rel).toBe(COMP)
      expect(json.componentPlaceholder?.['flashies-three'], rel).toBe('view')
    }
  })

  it('preloadRule：进入 index / vocab-review / ui-kit 就预下载 flashies 分包（占位页让分包合法可预载）', () => {
    for (const page of ['pages/index/index', 'pages/me/vocab-review/vocab-review', 'pages/ui-kit/ui-kit']) {
      const rule = APP.preloadRule?.[page]
      expect(rule, page).toBeTruthy()
      expect(rule?.packages, page).toContain(SUB)
    }
  })

  it('WXML 只有一张全屏 WebGL canvas（#f3c）；HUD 是嵌套在 canvas 内的 cover-view，无第二张 canvas', () => {
    const dir = SRC + SUB + '/components/flashies-three/'
    const wxml = readFileSync(dir + 'index.wxml', 'utf-8')
    const canvases = wxml.match(/<canvas\b[^>]*>/g) || []
    expect(canvases).toHaveLength(1)
    expect(canvases[0]).toContain('type="webgl"')
    expect(canvases[0]).toContain('id="f3c-{{uid}}"')
    expect(wxml).not.toContain('f3ui')
    expect(wxml).not.toContain('type="2d"')

    const ui = readFileSync(dir + 'ui.ts', 'utf-8')
    expect(ui).toContain('createHudUI')
    expect(ui).toContain('CanvasTexture')
    expect(ui).toContain('OrthographicCamera')
    expect(ui).toContain('overlay')
    expect(ui).not.toContain("getContext('webgl')")
    expect(ui).not.toContain('createThreeUI')
    expect(ui).toContain('createOffscreenCanvas') // 1024×1624 级别的整屏 HUD 纹理走离屏 2D（不再第二张可见 canvas）

    const index = readFileSync(dir + 'index.ts', 'utf-8')
    expect(index).not.toContain('createThreeUI')
    expect(index).not.toContain("select('#f3ui-")
    expect(index).not.toContain('_ensureUi')
    expect(index).toContain('buildCoverHud(this._view')
    expect(index).toContain('onHudTap')
    expect(index).toContain('renderAt(now, null)')
    expect(wxml).toContain('<cover-view')
    expect(wxml).toContain('bindtap="onHudTap"')
    expect(wxml).not.toContain('<block')

    const stage = readFileSync(dir + 'shared-stage.ts', 'utf-8')
    expect(stage).toContain('f3RenderLayers')
    expect(stage).toContain('createFlashiesBackdrop')
    expect(stage).toContain('clearDepth()')
    expect(stage).toContain('renderer.autoClear = false')
    expect(stage).toContain('renderer.clear(true, true, true)')

    /**
     * 真机黑底修复：getContext 必须带 alpha:true（官方 tip），且背景（底色 + bglight）画进同一 canvas 的
     * backdrop pass（先于 3D）—— 不再依赖外层 view 的 background / <image> 透出。
     */
    expect(index).toContain("getContext('webgl', { alpha: true, premultipliedAlpha: true })")
    expect(index).toContain('setBackdrop')
    expect(wxml).not.toContain('<image')
    expect(wxml).not.toContain('background:{{bg}}')
    expect(wxml).toContain('opacity:{{viewOpacity}}')
    const backdrop = readFileSync(dir + 'backdrop.ts', 'utf-8')
    expect(backdrop).toContain('createFlashiesBackdrop')
    expect(backdrop).toContain('ShaderMaterial')
    expect(backdrop).toContain('uBg')
    expect(backdrop).toContain('uLightOpacity')
    expect(backdrop).toContain('flashies-bglight.png')
  })

  it('页面只 type-only 引 view 类型 + 用 waitForFlashies 等就绪（运行时不直接 require 分包 JS）', () => {
    for (const rel of ['pages/index/index.ts', 'pages/me/vocab-review/vocab-review.ts', 'pages/ui-kit/ui-kit.ts']) {
      const src = readFileSync(SRC + rel, 'utf-8')
      expect(src, rel).toMatch(/import type \{ FlashiesViewInput \} from '[^']*subpackages\/flashies\/components\/flashies-three\/view'/)
      expect(src, rel).toMatch(/import \{[^}]*waitForFlashies[^}]*\} from '[^']*lib\/flashies-flow'/)
      /** 不允许运行时同步 require 分包里的 JS（import 语句必须带 type） */
      expect(src).not.toMatch(/^import (?!type )[^\n]*subpackages\/flashies/m)
    }
  })


  it('three-bundle 的导出覆盖 flashies-three 所有文件（含 RoomEnvironment.js）的 import', () => {
    const dir = SRC + SUB + '/components/flashies-three/'
    const tb = readFileSync(dir + 'three-bundle.ts', 'utf-8')
    const exported = new Set(
      ((tb.match(/export\s*\{([\s\S]*?)\}\s*from/) || ['', ''])[1] || '')
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean),
    )
    const missing: string[] = []
    for (const f of readdirSync(dir).filter((n) => /\.(ts|js)$/.test(n) && !n.endsWith('.test.ts') && n !== 'three-bundle.ts')) {
      const src = readFileSync(dir + f, 'utf-8')
      for (const m of src.matchAll(/import\s*\{([\s\S]*?)\}\s*from\s*'\.\/three-bundle'/g)) {
        for (const n of (m[1] || '').split(',').map((x) => x.trim()).filter(Boolean)) {
          if (!exported.has(n)) missing.push(f + ' -> ' + n)
        }
      }
    }
    expect(missing, '这些 three class 没从 three-bundle 导出 → 真机/模拟器运行时报 is not a constructor').toEqual([])
  })


  it('bglight 资源路径跟着分包走：不再在 WXML 里 <image>，由 backdrop.ts 用离屏 2D 加载（同分包绝对路径）', () => {
    const dir = SRC + SUB + '/components/flashies-three/'
    const wxml = readFileSync(dir + 'index.wxml', 'utf-8')
    expect(wxml).not.toContain('<image')
    const backdrop = readFileSync(dir + 'backdrop.ts', 'utf-8')
    const m = /LIGHT_SRC = '(\/[^']+)'/.exec(backdrop) || []
    const src = m[1] || ''
    expect(src).toContain('/subpackages/flashies/components/flashies-three/')
    expect(src).toContain('flashies-bglight.png')
    expect(existsSync(SRC + src.slice(1)), 'backdrop LIGHT_SRC 指向的文件不存在: ' + src).toBe(true)
    expect(existsSync(dir + 'flashies-bglight.png')).toBe(true)
    expect(backdrop).not.toContain('components/flashies-three/flashies-bglight.png'.replace('components/flashies-three', 'components/flashies/'))
  })

  it('src 里不再有 XR-FRAME / 旧 flashies 代码残留', () => {
    const files = walk(SRC).filter(
      (f) => /\.(ts|wxml|json|wxss)$/.test(f) && !f.endsWith('.test.ts') && !f.endsWith('flashies-package.test.ts'),
    )
    const bad: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf-8')
      if (/xr-frame|xr-scene|xr-gltf|xr-text|xr-particle|getXrFrameSystem|XR-FRAME|components\/flashies\/flashies/i.test(src)) {
        bad.push(f.slice(SRC.length) + ' (XR-FRAME / 旧 flashies 引用)')
      }
    }
    expect(bad).toEqual([])
  })

  it('flashies-three 内旧独立渲染包装 / 旧 steps adapter 已清掉（只留共享 stage 模型 / UI / 音频）', () => {
    const dir = SRC + SUB + '/components/flashies-three/'
    expect(existsSync(dir + 'stage.ts')).toBe(false)
    expect(existsSync(dir + 'flame3d-model.ts')).toBe(false)
    const files = walk(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    const bad: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf-8')
      if (/createCookie3DScene|createTrophy3DScene|createFlame3DScene|createFlameBonfire\b|legacyPosition|normalizeLegacySteps|LEGACY_SLOT_SCENES/.test(src)) {
        bad.push(f.slice(dir.length))
      }
    }
    expect(bad).toEqual([])
    /** 共享舞台 / 模型 / HUD / 音频这些必须还在 */
    for (const keep of ['shared-stage.ts', 'models.ts', 'cookie3d-model.ts', 'trophy3d-model.ts', 'flame-bonfire.ts', 'ui.ts', 'ui-layout.ts', 'sounds.ts', 'view.ts', 'timeline.ts', 'three-bundle.ts']) {
      expect(existsSync(dir + keep), keep).toBe(true)
    }
  })
})
