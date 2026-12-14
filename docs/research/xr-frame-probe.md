# XR-FRAME 小样试跑（2026-12-15）

**角色**：官方 3D 方案的本机可行性证据；不是现行方案。现行仍是 Three.js（`components/scene3d-stage/`）。

## 结果摘要

- **Stable 开发者工具跑不起来**（2.02.2608060 / 基础库 3.18.2）：最小 `<xr-scene>` 一挂载就报
  `Cannot read properties of undefined (reading 'PhysSystem')`。
- **换 Nightly 后跑通**（2.02.2612142 / 同一基础库 3.18.2、同一项目配置）：最小球体 + 环境光 +
  平行光 + 相机正常渲染，控制台依次 `[xr-frame] scene ready` → `[xr-probe] ready`。
  ⇒ 问题在 Stable 的 XR 运行时，不在项目代码；要试 XR-FRAME 得用 Nightly。
- 最小小样 `components/xr-probe`（默认关，ui-kit 里点开）保留；dist 只多了约 10.7KB
  （组件 0.9KB + ui-kit 入口/按钮/文案；XR 运行时是基础库内置，不进包）。
- **还没做到可对比的 cookie 小样**：用内置 sphere 近似饼干，主体椭球能显示；20 颗巧克力豆用 WXML
  `wx:for` 只显示 1 颗；改 `scene.createElement(xr.XRMesh)` 并在 ready 后显式写 Transform（已确认坐标/缩放值
  写到了 0.3568 等）后，画面仍只见 1 颗。原因未明，因此**还没有效果 / 性能结论，也没有迁移生产场景**。

## Stable 失败现场

在以下位置都复现 `PhysSystem` 错误：

- ui-kit（分包）里打开小样组件 `components/xr-probe`；
- 为排除分包因素，另建主包页面 `pages/xr-probe/index`，仍同样报错；
- 按官方 quickstart 补上组件的数字 `width` / `height`；
- 打开示例工程同款设置 `useMultiFrameRuntime` / `useIsolateContext` 后仍报同样错误。

现场探测：`typeof wx.getXrFrameSystem === 'function'`，返回对象里有 `PhysicsSystem` / `AnimationSystem` 等，
但**没有初始化时读取的 `PhysSystem`**。社区也有人报过 devtools 里同一错误（与插件模式相关）。

## Nightly 验证

安装 Nightly 后不启用任何额外工程设置、只把最小小样放回 ui-kit；打开后正常渲染橙色球体（见 `xr-probe`）。
`<xr-scene render-system="alpha:true">` + `xr-mesh geometry="sphere"` + 内置环境光/平行光/相机即可。

## 下一步

- 先搞清 XR-FRAME 里多条巧克力豆网格的正确做法（或把现有 cookie 几何导出成 glTF 用 `<xr-gltf>`），
  再做能和你现有 Three 版并排看的 cookie 小样；比较通过前不迁生产。
- 小样代码 `components/xr-probe` + ui-kit 入口可随时删。

## 参考

- [XR-FRAME 指南](https://developers.weixin.qq.com/miniprogram/dev/framework/xr-frame/)
- [XR-FRAME 组件概述 / 限制与展望](https://developers.weixin.qq.com/miniprogram/dev/reference/xr-frame/component/overview/)
