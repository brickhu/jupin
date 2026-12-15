// @ts-nocheck
/** 共享场景的相机规则：与当前 XR flashies 的 fixed frame / 左右交错 / 纵深一致。 */
import { AmbientLight, Color, DirectionalLight, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector3 } from './three-bundle'
import { F3_ICON_CENTERS, F3_ICON_Y, F3_HOME_SIDE_X, F3_HOME_FRONT_Z, F3_HOME_CAMERA_LIFT, F3_BASE_FOV } from './timeline'

export const F3_GROUND_Y = F3_ICON_CENTERS[0][1] - 0.5069 // cookie bottom at scale .00165; shared ground plane

export function f3HomePose(i) {
  const p = F3_ICON_CENTERS[i] || F3_ICON_CENTERS[0]
  const side = (i % 2 === 0 ? 1 : -1) * F3_HOME_SIDE_X
  return {
    cam: [p[0] + side, p[1] - F3_ICON_Y + F3_HOME_CAMERA_LIFT, p[2] + F3_HOME_FRONT_Z],
    target: [p[0], p[1] - F3_ICON_Y, p[2]],
  }
}
export function f3TransitPose(i, e) {
  const from = f3HomePose(i), to = f3HomePose(i + 1)
  const mid = [0, 1, 2].map(k => (from.cam[k] + to.cam[k]) / 2)
  const sign = i % 2 === 0 ? -1 : 1
  const ctrl = [mid[0] + sign * 1.6, mid[1] + 0.5, mid[2]]
  const cam = [0, 1, 2].map(k => (1 - e) * (1 - e) * from.cam[k] + 2 * (1 - e) * e * ctrl[k] + e * e * to.cam[k])
  const target = [0, 1, 2].map(k => from.target[k] + (to.target[k] - from.target[k]) * e)
  return { cam, target }
}
export function f3ExitPose(i, e) {
  const h = f3HomePose(i)
  const exit = [h.target[0] + 7.2, h.target[1] + 3.2, h.target[2] + 8.2]
  const ctrl = [0, 1, 2].map(k => (h.cam[k] + exit[k]) / 2 + [1.1, 0.8, 0][k])
  return { cam: [0, 1, 2].map(k => (1 - e) * (1 - e) * h.cam[k] + 2 * (1 - e) * e * ctrl[k] + e * e * exit[k]), target: h.target }
}
export function createSharedThreeStage(canvas, gl, width, height, dpr) {
  const renderer = new (require('./three-bundle').WebGLRenderer)({ canvas, context: gl, antialias: true, alpha: true, preserveDrawingBuffer: true })
  // placeholder for shared geometry refactor; camera + ground already unified
}
