# XR-FRAME cookie 小样试跑（2026-12-15）

**角色**：官方 3D 方案的本机可行性证据；不是现行方案。现行仍是 Three.js（3D 实现位于 `pages/scene3d` 分包，`scene3d-stage` 负责舞台）。
**状态**：B213–B214 期间在 ui-kit 留过 `components/xr-probe` 小样，**B215 已随用户决定全部删除**；本文只留试跑证据。

## 结果

- **Stable 开发者工具跑不起来**（2.02.2608060 / 基础库 3.18.2）：最小 `<xr-scene>` 一挂载就报
  `Cannot read properties of undefined (reading 'PhysSystem')`。
- **换 Nightly 后跑通**（2.02.2612142 / 同一基础库 3.18.2、同一项目配置）。当时在 ui-kit 里挂过
  `components/xr-probe` 小样（B215 已删），能显示一个「用内置几何近似的 cookie」：
  - 主体：内置 `sphere`，`scale="1 1 0.22"` 压扁；
  - 20 颗巧克力豆：`scene.createElement(xr.XRMesh)` 逐颗 `addChild`，再写 `Transform.position/scale.setArray`；
  - `xr-cookie-anim.json` keyframe：整组 (主体 + 豆) 4s 绕 Y 轴匀速转，`anim-autoplay="clip:spin"` 生效。

## 踩坑

- **内置 `sphere` 半径是 1**（官方文档），不是 0.5。之前按 0.5 换算坐标/厚度，巧克力豆被埋进
  椭球内，只露出大的那 1 颗；把 x/y 乘 2、z 按 0.22 厚的椭球面重算、豆子半径用 `rx/278` 后 20 颗都出现。
  ⇒ 之前「wx:for 只出 1 颗 / createElement 不出多条」是误判，实际是坐标问题；现在用的动态节点写法只是
  沿用了官方 xr-basic-shadow 的样例，未再验证 wx:for。
- Nightly 的自动化窗口是 `liteMode`，没有完整的调试侧栏；用小样的 Compile 按钮编译即可。
- XR 运行时是基础库内置、不进包（没有引入 Three.js）：整个小样 + ui-kit 入口让 dist 增加约 12KB。

## 和现版 Three.js cookie 的对比

| | 现版 Three.js | XR-FRAME 小样 |
|---|---|---|
| 轮廓 | 专门建模的不规则饼干边 | 内置椭球，只有光滑椭圆 |
| 巧克力豆 | 厚厚的倒角方块 | 内置球体 |
| 光影 / 氛围 | 环境光、软阴影、星光圆点 | 环境光 + 平行光，无地面阴影/星光 |
| 动画 | 0–0.55s 放大，0.55s 后自转 | 只有匀速自转（keyframe）测试 |

小样**证明了 XR-FRAME 能跑，也验证了内置动画系统**；但只靠内置几何，效果明显比现版简单。
要追平需要导出 glTF / 自定义几何和材质，不能把它当成「换个库就减包」的确定收益。
**性能没有在真机上测；包体净收益要等整个 Three 场景迁移后才能算**，现在不能下结论。

## 下一步

- 如果要继续：把现有 cookie 几何导出为 glTF，用 `<xr-gltf>` 做同形对比，再比较效果 / 性能 / 包体。
- 小样 `components/xr-probe`、`assets/xr-cookie-anim.json` 与 ui-kit 入口已在 B215 删除。

## 参考

- [XR-FRAME 指南](https://developers.weixin.qq.com/miniprogram/dev/framework/xr-frame/)
- [XR-FRAME 组件概述 / 限制与展望](https://developers.weixin.qq.com/miniprogram/dev/reference/xr-frame/component/overview/)
- [内置几何数据（sphere 半径 1）](https://developers.weixin.qq.com/miniprogram/dev/reference/xr-frame/component/builtin/geometry.html)
