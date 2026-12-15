// @ts-nocheck -- vendored three.js is JS-only; this adapter keeps the canvas/context contract identical for all three scenes.
/**
 * flashies-three 的 3D 舞台适配层：同一块全屏 WebGL canvas / context 上按 scene 创建代码几何场景。
 * 模型全部来自 ./models（cookie/trophy/flame），不加载任何 GLB。
 */
import { createCookie3DScene, createTrophy3DScene, createFlame3DScene } from './models'

export interface ThreeStage {
  renderAt(t: number, exitProgress?: number): void
  dispose(): void
}

export function createThreeStage(sceneName: string, canvas: any, gl: any, width: number, height: number, dpr: number): ThreeStage {
  if (sceneName === 'trophy') return createTrophy3DScene(canvas, gl, width, height, dpr)
  if (sceneName === 'flame') return createFlame3DScene(canvas, gl, width, height, dpr)
  return createCookie3DScene(canvas, gl, width, height, dpr)
}
