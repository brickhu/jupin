# XR-FRAME 小样试跑（2026-12-15）

**角色**：官方 3D 方案的本机可行性证据；不是现行方案。现行仍是 Three.js（`components/scene3d-stage/`）。

## 结论

XR-FRAME 确实是微信小程序官方内置的 3D/XR 方案，官方文档也给了 `<xr-scene>` 声明式写法；但**当前开发者工具环境（Stable 2.02.2608060 / 基础库 3.18.2）跑不起来**：
最小 `<xr-scene>`（一个内置球体 + 环境光 + 平行光 + 相机）一挂载就报

```
Cannot read properties of undefined (reading 'PhysSystem')
```

我们在以下位置都复现了：

- ui-kit（分包）里打开小样组件：`components/xr-probe` + `<xr-probe>`；
- 为排除分包因素，另建主包页面 `pages/xr-probe/index`，仍报同样错误；
- 按官方 quickstart 补上组件的数字 `width` / `height`；
- 打开示例工程同款设置 `useMultiFrameRuntime` / `useIsolateContext` 后仍报同样错误。

现场探测：`typeof wx.getXrFrameSystem === 'function'`，返回对象里有 `PhysicsSystem` / `AnimationSystem` 等，
但**没有初始化时读取的 `PhysSystem`**；社区也有人报过 devtools 里同一错误（与插件模式相关），真机未验证。
官方文档「限制和展望」也说明开发工具需要最新版并**建议 Nightly**；我们没换 Nightly。

## 结论 / 下一步

- 目前无法在当前 devtools 里做效果 / 性能 / 包体三边对比，小样代码已全部撤回，不把不可用组件留在包内。
- 若要继续，需要先换 Nightly 工具 / 真机确认 XR-FRAME 能初始化，再把一个场景（优先 cookie，PBR 球体 + 巧克力豆最接近内置能力）
  做可回退的小样；目前 **不能**断言切 XR-FRAME 一定减包或效果更好。

## 参考

- [XR-FRAME 指南](https://developers.weixin.qq.com/miniprogram/dev/framework/xr-frame/)
- [XR-FRAME 组件概述 / 限制与展望](https://developers.weixin.qq.com/miniprogram/dev/reference/xr-frame/component/overview/)
