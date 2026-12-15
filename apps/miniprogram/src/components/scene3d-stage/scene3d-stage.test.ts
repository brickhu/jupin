import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const SCENE_DIR = fileURLToPath(new URL('../../pages/scene3d/', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf-8')
const readScene = (name: string) => readFileSync(SCENE_DIR + name, 'utf-8')
const stripHtml = (s: string) => s.replace(/<!--[\s\S]*?-->/g, ' ')
const stripTs = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')

const TS = stripTs(read('scene3d-stage.ts'))
const WXML = stripHtml(read('scene3d-stage.wxml'))
const MODEL = stripTs(readScene('trophy3d-model.ts'))
const COOKIE_MODEL = stripTs(readScene('cookie3d-model.ts'))
const FLAME_MODEL = stripTs(readScene('flame3d-model.ts'))

/**
 * flow-modal 的 trophy / cookie / flame 三个 step 已从 2D 描摹切到 WebGL 3D。
 * 这些错不会报 JSON 错，只会让「游戏画布一张白画布」或「动画又开始上下晃」。
 */
describe('scene3d-stage · flow-modal 的 WebGL 3D 舞台', () => {
  it('⭐ 画布必须是 type="webgl"，节点走 node+size 查询；id 要按实例区分', () => {
    expect(WXML).toContain('type="webgl"')
    expect(WXML).not.toContain('type="2d"')
    expect(TS).toContain('fields({ node: true, size: true })')
    expect(TS).toContain("'#s3-' + uid")
    expect(WXML).toContain('id="s3-{{uid}}"')
    expect(TS).not.toContain('virtualHost')
    expect(WXML).toContain('wx:if="{{err}}"')
  })

  it('⭐ 实测开发者工具 getContext 只认 webgl（不认 webgl2）', () => {
    expect(TS).toContain("getContext('webgl'")
    expect(TS).not.toContain("getContext('webgl2'")
    expect(TS).toContain('canvas.addEventListener')
    expect(TS).toContain('createTrophy3DScene')
    expect(TS).toContain('createCookie3DScene')
    expect(TS).toContain('createFlame3DScene')
  })

  it('⭐ 跟着 run 启停 rAF；静态预览画落定帧；离场释放上下文；同实例切 scene 会重建视图', () => {
    expect(TS).toContain('requestAnimationFrame')
    expect(TS).toContain('cancelAnimationFrame')
    expect(TS).toContain('if (this.data.run) this.start()')
    expect(TS).toContain('this.drawSettled()')
    expect(TS).toContain('frameWatchdog')
    expect(TS).toContain('p.view?.dispose()')
    expect(MODEL).toContain('forceContextLoss')
    expect(COOKIE_MODEL).toContain('forceContextLoss')
    expect(TS).toContain('rebuildScene()')
    expect(TS).not.toContain('startAfterEnter')
    expect(TS).not.toContain('ENTER_SETTLE_MS')
    expect(TS).toContain('startAnchor')
    expect(TS).toContain('scene() {')
  })

  it('⭐ 音效按时钟播：trophy 0ms / cookie 220ms 都从 registry 的 sounds 取', () => {
    expect(TS).toContain('canvasSceneOf(this.data.scene)?.sounds')
    expect(TS).toContain('playSound(cue.src)')
    expect(TS).not.toContain("triggerEvent('started'")
    expect(TS).toContain('t * 1000 >= cue.at')
    expect(TS).toContain('SCENE_EXIT_MS')
    expect(TS).toContain('exitAt')
    expect(TS).toContain('p.view.renderAt(t, exit)')
    expect(WXML).not.toContain('opacity:{{exit')
  })

  it('⭐ 奖杯是真实三维几何：车削杯身 / 圆环双耳 / 厚倒角星 / 地面投影 / 星光', () => {
    expect(MODEL).toContain('new LatheGeometry')
    expect(MODEL).toContain('new TorusGeometry')
    expect(MODEL).toContain('new ExtrudeGeometry')
    expect(MODEL).toContain('SPARK_DATA')
    expect(MODEL).toContain('groundShadow')
    expect(MODEL).toContain('uOpacity')
    expect(MODEL).toContain('bevelSize: 7.0')
    expect(MODEL).toContain('bevelSegments: 9')
  })

  it('⭐ 奖杯 0.55s 放大后绕 Y 自转，不再上下晃', () => {
    expect(MODEL).toContain('TROPHY3D_POP_END = 0.55')
    expect(MODEL).toContain('trophy.position.y = TROPHY3D_CENTER_Y')
    expect(MODEL).toContain('TROPHY3D_ART_SCALE = 0.82')
    expect(MODEL).toContain('trophy.position.x = 0')
    expect(MODEL).toContain('trophy.rotation.y =')
    expect(MODEL).not.toMatch(/BOB_AMP|bob\b/)
    expect(MODEL).toContain('camera.zoom = 1 - exit')
  })

  it('⭐ 饼干 3D：参考图轮廓 / 正反面巧克力豆 / 红黄蓝圆点 / 投影 / 自转不上下晃', () => {
    expect(COOKIE_MODEL).toContain('COOKIE_OUTLINE')
    expect(COOKIE_MODEL).toContain('COOKIE_CHIPS')
    expect(COOKIE_MODEL).toContain('COLOR_DOTS')
    expect(COOKIE_MODEL).toContain("color: '#FF4D4F'")
    expect(COOKIE_MODEL).toContain("color: '#FFD43B'")
    expect(COOKIE_MODEL).toContain("color: '#3D7CFF'")
    expect(COOKIE_MODEL).toContain('makeChipGeometry')
    expect(COOKIE_MODEL).toContain('for (let i = 0; i < COOKIE_CHIPS.length; i++) addChip(COOKIE_CHIPS[i], 1, i)')
    expect(COOKIE_MODEL).toContain('addChip({ x: bx, y: by, rx: back.rx, ry: back.ry }, -1, i + 3)')
    expect(COOKIE_MODEL).toContain('ShadowMaterial')
    expect(COOKIE_MODEL).toContain('shadowGround.receiveShadow = true')
    expect(COOKIE_MODEL).toContain('key.position.set(0, 760, 400)')
    expect(COOKIE_MODEL).toContain('shadowGround.rotation.x = -Math.PI / 2')
    expect(COOKIE_MODEL).not.toContain('new ShaderMaterial')
    expect(COOKIE_MODEL).toContain('new CircleGeometry(1, 24)')
    expect(COOKIE_MODEL).toContain('mat.opacity =')
    expect(COOKIE_MODEL).toContain('COOKIE3D_POP_END = 0.55')
    expect(COOKIE_MODEL).toContain('COOKIE3D_ART_SCALE = 0.76')
    expect(COOKIE_MODEL).toContain('VSMShadowMap')
    expect(COOKIE_MODEL).toContain('key.shadow.radius = 10')
    expect(COOKIE_MODEL).toContain('key.shadow.blurSamples = 24')
    expect(COOKIE_MODEL).toContain('cookie.rotation.y =')
    expect(COOKIE_MODEL).not.toMatch(/bob\b/)
    expect(COOKIE_MODEL).toContain('camera.zoom = 1 - exit')
  })

  it('⭐ Three.js 只按用到的 class 导出（可 tree-shake，不整包 657K）', () => {
    const BUNDLE = stripTs(readScene('three-bundle.ts'))
    expect(BUNDLE).not.toContain('export *')
    expect(BUNDLE).toContain('WebGLRenderer')
    expect(MODEL).toContain("from './three-bundle'")
    expect(MODEL).not.toContain('import * as THREE')
    expect(COOKIE_MODEL).not.toContain('import * as THREE')
    expect(FLAME_MODEL).not.toContain('import * as THREE')
  })

  it('⭐ vendor three.js 与许可文件跟着进包；scene 值会分派到两个模型', () => {
    expect(existsSync(DIR + '../../lib/vendor/three/three.module.js')).toBe(true)
    expect(existsSync(DIR + '../../lib/vendor/THREE-LICENSE.txt')).toBe(true)
    expect(TS).toContain("name === 'cookie'")
    expect(TS).toContain("name === 'trophy'")
    expect(TS).toContain("name === 'flame'")
  })

  it('⭐ Three 模型在 pages/scene3d 普通分包，主包只留类型 import + require.async', () => {
    const LOADER = stripTs(read('scene3d-loader.ts'))
    const MODELS = stripTs(readScene('models.ts'))
    expect(LOADER).toContain("require.async('../../pages/scene3d/models.js')")
    expect(TS).toContain("import type { Trophy3DScene } from '../../pages/scene3d/trophy3d-model'")
    expect(TS).not.toContain("from '../../lib/vendor/three-bundle'")
    expect(TS).not.toMatch(/import\s*\{[^}]*\bcreate(?:Trophy|Cookie|Flame)3DScene\b[^}]*\}\s*from/)
    expect(MODELS).toContain('createTrophy3DScene')
    expect(MODELS).toContain('createCookie3DScene')
    expect(MODELS).toContain('createFlame3DScene')
    expect(existsSync(SCENE_DIR + 'three-bundle.ts')).toBe(true)
    expect(existsSync(DIR + 'trophy3d-model.ts')).toBe(false)
  })

  it('⭐ app.json: scene3d 普通分包 + 首页/生词复习预下载（欠流量不用等首次弹层）', () => {
    const app = JSON.parse(readFileSync(new URL('../../app.json', import.meta.url), 'utf-8')) as {
      subpackages: { root: string; name?: string; pages: string[]; independent?: boolean }[]
      preloadRule: Record<string, { network?: string; packages: string[] }>
    }
    const pkg = app.subpackages.find((p) => p.root === 'pages/scene3d')
    expect(pkg?.pages).toContain('index')
    expect(pkg?.name).toBe('scene3d')
    expect(pkg?.independent).toBeFalsy()
    const homePreload = app.preloadRule['pages/index/index']
    const reviewPreload = app.preloadRule['pages/me/vocab-review/vocab-review']
    expect(homePreload?.packages).toContain('scene3d')
    expect(reviewPreload?.packages).toContain('scene3d')
  })

  it('⭐ flame 也是 WebGL：三层轮廓 / 流体摆动 + 外焰高 65%', () => {
    expect(FLAME_MODEL).toContain('FLAME3D_HEIGHT_RATIO = 0.65')
    expect(FLAME_MODEL).toContain('new WebGLRenderer')
    expect(FLAME_MODEL).toContain('new ShapeGeometry')
    expect(FLAME_MODEL).toContain('MeshBasicMaterial')
    expect(FLAME_MODEL).toContain('wobbleX')
    expect(FLAME_MODEL).toContain('camera.zoom = 1 - exit')
    expect(FLAME_MODEL).toContain('height * FLAME3D_HEIGHT_RATIO')
  })
})
