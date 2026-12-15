// @ts-nocheck -- vendor three.js r162 is JS-only; this thin TS entry gives every model one shared copy.
/**
 * 3D 场景（trophy / cookie / flame）共用的一份 Three.js。
 * 每个 src 下的 .ts 都是一个独立小程序模块（build 的 externalStateful 外置本地 import）；
 * 模型直接 import vendor 的 JS 会被各自 inline 一份 Three（两份 ~1 MB），
 * 所以统一从这里 require —— 只构建/存在一份 Three。
 * ⚠️ 导出名单必须只列三个模型 + RoomEnvironment + 共享舞台（shared-stage 的 PerspectiveCamera）用到的 class：
 *    `export *` 会让这个入口把整包 Three 都保住（minify 后 672KB）；按名导出降到约 513KB。新增用到的 class 要加进这里。
 */
export {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  AmbientLight,
  CylinderGeometry,
  DodecahedronGeometry,
  Points,
  PointsMaterial,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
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
  PCFShadowMap,
  PMREMGenerator,
  PlaneGeometry,
  PointLight,
  Quaternion,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SplineCurve,
  TorusGeometry,
  VSMShadowMap,
  Vector2,
  Vector3,
  WebGLRenderer,
} from '../../lib/vendor/three/three.module.js'
