// @ts-nocheck -- RoomEnvironment is JS-only and three-bundle re-exports the untyped vendor build (see three-bundle.ts).
/**
 * ⭐ 3D 模型的唯一入口：shared-stage.ts（共享 Scene 舞台）从这里取模型；
 *    ui-kit 的 flashies-three 也经 shared-stage 走 `createFlashiesModel`。
 *
 * ── 模型契约（共享 Scene 用）──────────────────────────────────────────────
 * 每个程序化模型都通过 `createXxxModel()` 暴露一个**不含 renderer / camera / scene / 灯光**的几何 root：
 *   · `root`：直接 `scene.add(root)`。原点＝静止姿态（入场完成）的视觉包围盒中心，root 自身不带缩放/旋转；
 *     调用方（共享舞台）可以自由设置 `root.position` / `root.scale` / `root.rotation` 来定位、fit、转场。
 *   · `bounds`：静止姿态包围盒（root 局部单位，x/y/z 尺寸；不含地面投影）。按画框 fit 时：
 *       `scale = 目标最长边世界尺寸 / Math.max(bounds.width, bounds.height)`
 *       `root.position.y = groundY + bounds.height / 2 * scale`（底边落在统一 groundY 上）
 *     cookie / trophy 都是「高 > 宽」，同比例 fit 后高度一致，底边自然对齐同一水平面。
 *   · `update(t, exitProgress?)`：只驱动 root 内部节点（弹入缩放、绕 Y 自转、星星 / 粒子）和材质透明度；
 *     `t` 是入场后的秒数（与旧 `renderAt(t)` 同一套时间常量），`exitProgress` 0..1 只做材质淡出。
 *     **不会改 root 的 position/scale/rotation/visible**，所以舞台每帧可以放心先摆 root 再 update。
 *   · `dispose()`：释放模型自己的 geometry / material / texture；不碰舞台的 renderer / environment。
 *
 * 共享舞台还必须自己布光 / 环境（模型不带灯）：
 *   `const lighting = createFlashiesLighting(); scene.add(lighting.group)`（带阴影的主光等；`lighting.group.position`
 *   跟随当前图标即可，`key.target` 跟着 group 走）；`scene.environment = createFlashiesEnvironment(renderer)`。
 *   渲染器设置：`outputColorSpace = SRGBColorSpace`、`toneMapping = ACESFilmicToneMapping`、
 *   `toneMappingExposure = 0.78`、`shadowMap.enabled = true`；cookie 的真实地面投影用 `VSMShadowMap`
 *   （与 `key.shadow.radius=10 / blurSamples=24` 配套），PCF 也能跑但边缘更硬。
 *   按 60–70% 画框宽度 fit（全屏相机，aspect = 画框宽/高）：
 *   `target = 0.65 * 2 * distance * tan(fov/2) * aspect`，`scale = target / Math.max(bounds.width, bounds.height)`；
 *   `root.position.y = F3_GROUND_Y + bounds.height/2*scale` 时底边统一落在 groundY，中心约在 F3_ICON_Y。
 *   参考（全屏 375×812、FOV 45、home 机位到目标≈4.14 → 可见宽≈1.585 → 目标最长边≈1.03 世界单位）：
 *   cookie≈0.00237、trophy≈0.00238、flame≈0.00342 → root.y≈0.753（F3_ICON_Y=0.745），
 *   中心在画框中心上方约 22%，最大边≈68% 画框宽度、屏幕 y≈96..350。
 *
 * flashies-three 的 show/translate/hide 流程只走 shared-stage 的共享 Scene：
 * `createFlashiesModel` + 共享灯光/环境（旧的独立正交相机渲染包装已清退）。
 */
import { AmbientLight, DirectionalLight, Group, PMREMGenerator } from './three-bundle'
import { RoomEnvironment } from './RoomEnvironment.js'
import { createCookie3DModel } from './cookie3d-model'
import { createTrophy3DModel } from './trophy3d-model'
import { createFlameBonfireModel } from './flame-bonfire'
import { createInfinity3DModel } from './infinity3d-model'
import { createPoints3DModel } from './points3d-model'

export interface FlashiesModelBounds {
  width: number
  height: number
  depth: number
}

export interface FlashiesModel {
  /** 可直接 add 到任意 Three.Scene 的几何根；原点＝静止姿态包围盒中心 */
  root: any
  /** 静止姿态包围盒（root 局部单位）；用于共享舞台按画框 fit 与统一 groundY 落地 */
  bounds: FlashiesModelBounds
  /** 每帧动画：入场秒数 t + 可选退场进度 0..1（只做材质淡出）；不改 root 变换 */
  update(t: number, exitProgress?: number): void
  /** 释放本模型创建的 geometry / material / texture */
  dispose(): void
}

export type FlashiesModelKind = 'cookie' | 'trophy' | 'flame' | 'infinity' | 'points'

/** 按 scene 名建一个共享 Scene 可用的模型（cookie / trophy / flame / infinity / points）；未知名字回落 cookie。 */
export function createFlashiesModel(kind: string): FlashiesModel {
  if (kind === 'trophy') return createTrophy3DModel()
  if (kind === 'flame') return createFlameBonfireModel()
  if (kind === 'infinity') return createInfinity3DModel()
  if (kind === 'points') return createPoints3DModel()
  return createCookie3DModel()
}

/**
 * 共享 Scene 的灯光：沿用旧三个单独场景的棚灯方向与强度，缩放到「图标约 2–2.5 世界单位」的尺度和阴影相机。
 * 返回的 `group` 放到当前图标中心（或图标地面中心）即可整组跟随；主光 target 是 group 的子节点，会一起移动。
 * 若共享舞台已有自己的布光可不用；`key` 的 shadow.camera 可按实际跨度再调。
 */
export function createFlashiesLighting() {
  const group = new Group()

  const ambient = new AmbientLight(0xffffff, 0.65)
  group.add(ambient)

  const key = new DirectionalLight(0xfff1df, 2.2)
  key.position.set(0, 3.04, 1.6)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.left = -3.2
  key.shadow.camera.right = 3.2
  key.shadow.camera.top = 3.2
  key.shadow.camera.bottom = -3.2
  key.shadow.camera.near = 0.1
  key.shadow.camera.far = 12
  key.shadow.bias = -0.0008
  key.shadow.radius = 10
  key.shadow.blurSamples = 24
  group.add(key)
  group.add(key.target)

  const fill = new DirectionalLight(0xffeadb, 0.72)
  fill.position.set(1.72, 0.32, 2.48)
  group.add(fill)

  const rim = new DirectionalLight(0xffffff, 0.45)
  rim.position.set(0.32, 1.04, -2.4)
  group.add(rim)

  const bounce = new DirectionalLight(0xffd8bc, 1.8)
  bounce.position.set(-0.4, -1.68, 2.08)
  group.add(bounce)

  return { group, key, fill, rim, bounce, ambient }
}

/**
 * 共享 Scene 的环境贴图（RoomEnvironment + PMREM）。
 * 调用方负责 `scene.environment = env` 与销毁时 `env.dispose()`；渲染器自身的 PMREM 已在此释放。
 */
export function createFlashiesEnvironment(renderer) {
  const pmrem = new PMREMGenerator(renderer)
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()
  return env
}

export { createCookie3DModel } from './cookie3d-model'
export { createTrophy3DModel } from './trophy3d-model'
export { createFlameBonfireModel } from './flame-bonfire'
export { createInfinity3DModel } from './infinity3d-model'
export type { Cookie3DModel } from './cookie3d-model'
export type { Trophy3DModel } from './trophy3d-model'
export type { FlameBonfireModel } from './flame-bonfire'
export type { Infinity3DModel } from './infinity3d-model'
