/**
 * flashies 公共分包的入口页。
 *
 * ⚠️ 微信分包规则要求至少声明一个页面（空 pages 的分包在 DevTools 里能编译，但 `preloadRule` 校验
 *    只认带页面的分包，真机对「无页面分包」的下载/注入也没有官方保证）。重 Three 组件
 *    `components/flashies-three` 才是跨分包异步引用的主角（页面 JSON 用 componentPlaceholder 占位）；
 *    本页只是让 `subpackages/flashies` 成为合法分包、好配 app.json 的 preloadRule（进入业务页时预下载）。
 *    不承载业务，被直接打开时回首页。
 */
Page({
  onLoad() {
    wx.reLaunch({ url: '/pages/index/index' })
  },
})
