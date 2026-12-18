// @ts-nocheck -- vendor three.js r162 is JS-only; this thin TS entry gives every model one shared copy.
/**
 * 3D 场景（trophy / cookie / flame）共用的一份 Three.js。
 * 每个 src 下的 .ts 都是一个独立小程序模块（build 的 externalStateful 外置本地 import）；
 * 模型直接 import vendor 的 JS 会被各自 inline 一份 Three（两份 ~1 MB），
 * 所以统一从这里 require —— 只构建/存在一份 Three。
 * ⚠️ 导出名单必须只列四个模型 + 共享舞台 + HUD overlay（ui.ts：CanvasTexture / OrthographicCamera 等）用到的 class：
 *    `export *` 会让这个入口把整包 Three 都保住；按名导出只保留需要的类。新增用到的 class 要加进这里。
 */
export {
  ACESFilmicToneMapping,
  AmbientLight,
  BackSide,
  BoxGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Points,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PMREMGenerator,
  PointLight,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  Shape,
  SphereGeometry,
  SplineCurve,
  TorusGeometry,
  VSMShadowMap,
  Vector2,
  Vector3,
  WebGLRenderer,
} from '../../../../lib/vendor/three/three.module.js'
