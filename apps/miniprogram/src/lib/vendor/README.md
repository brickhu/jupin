# Vendored libraries

## three.js r162（`three/`）

`trophy3d-stage` 的排名 3D 奖杯使用。来源：npm `three@0.162.0` 的 `build/three.module.js` 与
`examples/jsm/environments/RoomEnvironment.js`（后者的 `three` 裸导入改成了相对路径）。

⚠️ 固定在 r162：实测微信开发者工具的 `Canvas#getContext` 只接受 `webgl`，不接受 `webgl2`；
r163 起 Three.js 只支持 WebGL2。升级前先在开发者工具里确认 `getContext('webgl')` 仍能跑。

`three.module.js` 由 `apps/miniprogram/build.mjs` 用 esbuild 打进 `trophy3d-model.js`，
**不会**作为静态资源再拷一份到 dist。许可证在 `THREE-LICENSE.txt`（MIT）。

升级步骤：换 `three/three.module.js`、`three/addons/RoomEnvironment.js` 与许可证，
改回相对导入，重新 build，并在开发者工具里用 ui-kit 的排名演示验证。
