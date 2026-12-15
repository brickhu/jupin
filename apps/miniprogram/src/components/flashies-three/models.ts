/**
 * ⭐ 3D 分包对外唯一入口：主包的 `scene3d-stage` 通过 `require.async` 指到这里。
 * ⚠️ 主包只能 `require.async` 这个文件，**不能静态 import** 这里或下面任何模型，
 *    否则 Three.js 又被并回主包（分包就白拆了）。
 */
export { createCookie3DScene } from './cookie3d-model'
export { createTrophy3DScene } from './trophy3d-model'
export { createFlameBonfire as createFlame3DScene } from './flame-bonfire'
export type { Cookie3DScene } from './cookie3d-model'
export type { Trophy3DScene } from './trophy3d-model'
export type { Flame3DScene } from './flame3d-model'
