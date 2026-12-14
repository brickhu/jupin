/**
 * ⭐⭐ **战绩分享的页面路径** —— 小程序码 / 图片消息入口 / 端侧解析共用一份。
 *
 * ⚠️ 为什么必须唯一：同一条分享有**三个入口**都在拼这个地址 ——
 *    · 服务端 `wxacode.get` 的 path（不带前导斜杠）；
 *    · 客户端 `wx.showShareImageMenu` 的 `entrancePath`（图片消息上的小程序入口，**要前导斜杠**）；
 *    · 端侧 onLoad 解析 `participation` / `audio`。
 *    三处各拼一遍，改一个参数就会有一处悄悄失配（用户点图片入口 / 扫码进去看到的不是同一条战绩）。
 *
 * ⚠️ `participation` 是 `participations.id`（24 位十六进制）；**带它就不再自动播、先弹回流浮层**。
 *    `audio=true` = 这次分享带语音（服务端公开详情才下发 audio）。
 */
export function participationSharePath(participationId: string, audio = false): string {
  /**
   * ⚠️ 不再带 autoplay 参数：**只要带 participation 就弹回流浮层、且不自动播**
   *    （用户 2026-12-09 定）。带语音分享时多一个 audio=true。
   */
  const base = `pages/index/index?participation=${participationId}`
  return audio ? base + '&audio=true' : base
}

/**
 * 同一条路径，但给「小程序入口」类字段用（`entrancePath` / `onShareAppMessage.path` 要前导斜杠）。
 * ⚠️ 只差一个斜杠，别手写。
 */
export function participationEntrancePath(participationId: string, audio = false): string {
  return '/' + participationSharePath(participationId, audio)
}

/**
 * ⭐⭐ **金句分享的页面路径**（prd §7.11b）—— 小程序码 / 图片消息入口共用一份。
 *
 * ⚠️ 与 participation 那条**语义不同**：带 `articleId` 是「锁到这一句」的普通打开
 *    （首页 `onLoad` 据此定位），不会弹回流浮层；两条路径不能混用。
 * ⚠️ 同样只在这里拼：服务端 `wxacode.get` 的 path 不要前导斜杠，`entrancePath` 要。
 */
export function articleSharePath(articleId: string): string {
  return `pages/index/index?articleId=${articleId}`
}

/** 同一条路径，给「小程序入口」类字段用（要前导斜杠）；只差一个斜杠，别手写。 */
export function articleEntrancePath(articleId: string): string {
  return '/' + articleSharePath(articleId)
}
