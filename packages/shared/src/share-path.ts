/**
 * ⭐⭐ **战绩分享的页面路径** —— 小程序码 / 图片消息入口 / 端侧解析共用一份。
 *
 * ⚠️ 为什么必须唯一：同一条分享有**三个入口**都在拼这个地址 ——
 *    · 服务端 `wxacode.get` 的 path（不带前导斜杠）；
 *    · 客户端 `wx.showShareImageMenu` 的 `entrancePath`（图片消息上的小程序入口，**要前导斜杠**）；
 *    · 端侧 onLoad 解析 `participation` / `autoplay`。
 *    三处各拼一遍，改一个参数就会有一处悄悄失配（用户点图片入口 / 扫码进去看到的不是同一条战绩）。
 *
 * ⚠️ `participation` 是 `participations.id`（24 位十六进制），`autoplay=false`
 *    表示首页列表加载完不自动播、先弹回流浮层（prd §7.11a）。
 */
export function participationSharePath(participationId: string): string {
  return `pages/index/index?participation=${participationId}&autoplay=false`
}

/**
 * 同一条路径，但给「小程序入口」类字段用（`entrancePath` / `onShareAppMessage.path` 要前导斜杠）。
 * ⚠️ 只差一个斜杠，别手写。
 */
export function participationEntrancePath(participationId: string): string {
  return '/' + participationSharePath(participationId)
}
