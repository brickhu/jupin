/**
 * Three.js 3D 模型的分包异步加载器（主包唯一入口）。
 *
 * 体积：`lib/vendor/three-bundle` + 三个 model 都在 `pages/scene3d` 分包里，约 0.54MB；
 * 主包只剩本文件 + WXML / 控制器。小程序的分包文件不能在主包内同步 require，
 * 所以用官方「分包异步化」的 `require.async`；同一分包只下载一次。
 *
 * ⚠️ 这个路径必须是可静态分析的字符串字面量（末尾 .js 是产物文件名，别省略）。
 * ⚠️ 主包任何 .ts 都不能静态 import `pages/scene3d/models`（也别类型以外的 import），
 *    `scene3d-stage.test.ts` 会守这条。
 */
export type Scene3DModels = typeof import('../../pages/scene3d/models')

let loading: Promise<Scene3DModels> | null = null

/** 首次调用触发子包下载；成功/失败都缓存，失败会清掉 Promise 以允许下次重试 */
export function loadScene3DModels(): Promise<Scene3DModels> {
  if (loading) return loading
  loading = require.async('../../pages/scene3d/models.js').then(
    (mod: Scene3DModels) => mod,
    (err: unknown) => {
      loading = null
      throw err
    },
  )
  return loading
}
