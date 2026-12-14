import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf-8')
const stripHtml = (s: string) => s.replace(/<!--[\s\S]*?-->/g, ' ')
const stripTs = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')

const TS = stripTs(read('trophy3d-stage.ts'))
const WXML = stripHtml(read('trophy3d-stage.wxml'))
const MODEL = stripTs(read('trophy3d-model.ts'))

/**
 * 排名提示已从 2D 描摹切到 WebGL 3D。
 * 这些错不会报 JSON 错，只会让「排名 step 一张白画布」或「动画又开始上下晃」。
 */
describe('trophy3d-stage · 排名 step 的 WebGL 舞台', () => {
  it('⭐ 画布必须是 type="webgl"，节点走 node+size 查询；id 要按实例区分', () => {
    expect(WXML).toContain('type="webgl"')
    expect(WXML).not.toContain('type="2d"')
    expect(TS).toContain('fields({ node: true, size: true })')
    expect(TS).toContain("'#ts-' + uid")
    expect(WXML).toContain('id="ts-{{uid}}"')
    expect(TS).not.toContain('virtualHost')
    expect(WXML).toContain('wx:if="{{err}}"')
  })

  it('⭐ 实测开发者工具 getContext 只认 webgl（不认 webgl2）', () => {
    expect(TS).toContain("getContext('webgl'")
    expect(TS).not.toContain("getContext('webgl2'")
    expect(TS).toContain('canvas.addEventListener')
    expect(TS).toContain('createTrophy3DScene')
  })

  it('⭐ 跟着 run 启停 rAF；静态预览画 0.7s 落定帧；离场释放上下文', () => {
    expect(TS).toContain('requestAnimationFrame')
    expect(TS).toContain('cancelAnimationFrame')
    expect(TS).toContain('if (this.data.run) this.start()')
    expect(TS).toContain('this.drawSettled()')
    expect(TS).toContain('frameWatchdog')
    expect(TS).toContain('p.view?.dispose()')
    expect(MODEL).toContain('forceContextLoss')
  })

  it('⭐ 音效仍走 0ms 的 trophy.wav；退场交给 flow-modal 的 exiting', () => {
    expect(TS).toContain("canvasSceneOf('trophy')")
    expect(TS).toContain('playSound(cue.src)')
    expect(WXML).toContain('exit ? 0 : 1')
    expect(WXML).toContain('240ms')
  })

  it('⭐ 是真实三维几何：车削杯身 / 圆环双耳 / 厚倒角星 / 地面投影 / 星光', () => {
    expect(MODEL).toContain('new THREE.LatheGeometry')
    expect(MODEL).toContain('new THREE.TorusGeometry')
    expect(MODEL).toContain('new THREE.ExtrudeGeometry')
    expect(MODEL).toContain('SPARK_DATA')
    expect(MODEL).toContain('groundShadow')
    expect(MODEL).toContain('uOpacity')
    expect(MODEL).toContain('bevelSize: 7.0')
    expect(MODEL).toContain('bevelSegments: 9')
  })

  it('⭐ 0.55s 放大后绕 Y 自转，不再上下晃', () => {
    expect(MODEL).toContain('TROPHY3D_POP_END = 0.55')
    expect(MODEL).toContain('trophy.position.y = TROPHY3D_CENTER_Y')
    expect(MODEL).toContain('trophy.rotation.y =')
    expect(MODEL).not.toMatch(/BOB_AMP|bob\b/)
    expect(MODEL).not.toContain('Math.sin((Math.PI * 2 * bobAge)')
  })

  it('⭐ 离线脚本需要 vendor three.js；许可文件跟着进包', () => {
    expect(existsSync(DIR + '../../lib/vendor/three/three.module.js')).toBe(true)
    expect(existsSync(DIR + '../../lib/vendor/THREE-LICENSE.txt')).toBe(true)
  })
})
