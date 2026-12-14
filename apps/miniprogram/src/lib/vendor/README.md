# Vendored libraries

## three.js r162（`three/`）

`pages/scene3d` 分包的 3D 奖杯 / 饼干 / 火焰模型使用。来源：npm `three@0.162.0` 的
`build/three.module.js` 与 `examples/jsm/environments/RoomEnvironment.js`（后者的 `three` 裸导入改成相对路径）。

⚠️ 固定在 r162：实测微信开发者工具的 `Canvas#getContext` 只接受 `webgl`，不接受 `webgl2`；
r163 起 Three.js 只支持 WebGL2。升级前先在开发者工具里确认 `getContext('webgl')` 仍能跑。

`pages/scene3d/three-bundle.ts` 是导入口（按用到 class 显式导出，`export *` 会把整包 Three 保进包），
由 esbuild 编译成 `pages/scene3d/three-bundle.js`，三个模型与 `RoomEnvironment.js` 都 require 它。
Three.js + 三个 model 都在普通分包 `pages/scene3d`，由主包 `scene3d-loader.ts` 的 `require.async` 加载；
**主包不能静态 import 这个目录**，否则 513KB 又回主包。
`three.module.js` **不会**作为静态资源再拷一份到 dist。许可证在 `THREE-LICENSE.txt`（MIT）。

升级步骤：换 `three/three.module.js`、`pages/scene3d/RoomEnvironment.js` 与许可证；用到的 class 若有增减，
改 `pages/scene3d/three-bundle.ts` 的显式导出；重新 build，并在开发者工具里验证三个 3D 场景。
