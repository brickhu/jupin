# Vendored libraries

## three.js r162（`three/`）

`scene3d-stage` 的排名 3D 奖杯（`trophy3d-model.ts`）与 3D 饼干（`cookie3d-model.ts`）使用。来源：npm `three@0.162.0` 的 `build/three.module.js` 与
`examples/jsm/environments/RoomEnvironment.js`（后者的 `three` 裸导入改成了相对路径）。

⚠️ 固定在 r162：实测微信开发者工具的 `Canvas#getContext` 只接受 `webgl`，不接受 `webgl2`；
r163 起 Three.js 只支持 WebGL2。升级前先在开发者工具里确认 `getContext('webgl')` 仍能跑。

`three-bundle.ts` 是唯一入口（`export * from './three/three.module.js'`），由 esbuild 编译成
`lib/vendor/three-bundle.js`；两个 3D 模型都 require 它，Three 只在包里存在一份。
`three.module.js` **不会**作为静态资源再拷一份到 dist。许可证在 `THREE-LICENSE.txt`（MIT）。

升级步骤：换 `three/three.module.js`、`three/addons/RoomEnvironment.js` 与许可证；
RoomEnvironment 的导入指向 `../../three-bundle`，两个模型的 THREE 导入也指向它；
重新 build，并在开发者工具里用 ui-kit 的排名 / 饼干演示验证。
