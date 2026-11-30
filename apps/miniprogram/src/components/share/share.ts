/**
 * ⭐ `<share>` —— 分享入口（句末那排动作的第四个）。
 *
 * ⚠️⚠️ 小程序**没有内置的 `<share>` 组件**，触发分享只有
 *    `<button open-type="share">`（或右上角菜单）这一条路 ——
 *    所以这个组件内部就是一个 button，外面看起来才像「一个 share 元素」。
 *    用一个组件而不是每次写 button：原生 button 那套块级默认样式（撑满 / padding / margin auto /
 *    ::after 边框）只在这里压一次，页面里只管摆位置。
 */
Component({})
