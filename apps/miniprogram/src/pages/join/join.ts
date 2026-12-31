import { HOME_PAGE, joinSuccessReturnMode } from '../../lib/join'
import { ROUTES, goPublic } from '../../lib/route'
import { navPadTop } from '../../lib/nav'
import { stopProfileEntryGuard, syncProfileEntryGuard } from '../../lib/profile-entry'
import { COPY } from '../../copy/zh-CN'
import { ENV } from '../../config'

/**
 * ⭐ 「加入句拼」页 —— 用户从「一个打开小程序的人」变成「榜上有名字的人」。
 *
 * ⚠️ 它是一整页而不是弹层：微信头像选择浮层与键盘都直接作用在页面上，不会叠灰。
 * ⚠️ 表单、校验、注册与上传都在 components/profile-form。
 *    这一页只负责：把提交中的 loading 传给 navbar、失败 toast、成功后回首页
 *    （上一页是首页时 navigateBack，保留已录态与未提交录音；否则 reLaunch 回首页）。
 * ⚠️ 提交中 navbar 的返回位也变 spinner 且点不动（loading={{submitting}}）；
 *    失败时 form 会先抛 busychange(false)，再抛 failed，所以这里只弹统一文案。
 * ⚠️ 入口互斥：已加入的人打开这一页会被直接替换到修改资料页（见 lib/profile-entry）。
 */
Page({
  data: {
    /** 导航栏让出的高度（见 lib/nav.ts） */
    copy: COPY.pages.join,
    navTop: 0,
    /** 与 profile-form 的 saving 同步：导航栏 loading / 返回禁用靠它 */
    submitting: false,
    /** ⭐ 审核账号登录入口只在 prod 显示 */
    showReviewLogin: ENV === 'prod',
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    syncProfileEntryGuard(this, 'join')
  },

  onShow() {
    // 冷启动时 session 还在 pending，由守卫订阅并在 ready 后决定；这里重试已有的判断
    syncProfileEntryGuard(this, 'join')
  },

  onUnload() {
    stopProfileEntryGuard(this)
  },

  onBusyChange(e: WechatMiniprogram.CustomEvent<{ saving?: boolean }>) {
    const submitting = e.detail?.saving === true
    if (submitting !== this.data.submitting) this.setData({ submitting })
  },

  /** 加入失败统一文案；输入值保留，按钮 / 导航栏已在 form 的 finally 里释放 */
  onFailed() {
    wx.showToast({ title: COPY.messages.pages.join.onFailedTitle, icon: 'none' })
  },

  onOpenReviewLogin() {
    goPublic(ROUTES.reviewLogin.url, true)
  },

  /**
   * 成功：回首页并提示。
   * ⚠️ 上一页是首页时**必须 navigateBack**：首页可能处于「已录待提交」，
   *    reLaunch 会卸载它并清掉未提交录音（用户 2026-12-31 报的 bug）。
   *    只有上一页不是首页（可能回到只读页）才 reLaunch 回首页；navigateBack 失败同样兜底 reLaunch。
   */
  onSaved() {
    const announce = (): void => {
      wx.showToast({ title: COPY.messages.pages.join.successTitle, icon: 'none', duration: 2500 })
    }
    const backHome = (): void => {
      wx.reLaunch({
        url: HOME_PAGE,
        success: announce,
        fail: () => {
          this.setData({ submitting: false })
          wx.showToast({ title: COPY.messages.pages.join.failTitle, icon: 'none' })
        },
      })
    }
    if (joinSuccessReturnMode(getCurrentPages()) === 'back') {
      wx.navigateBack({
        delta: 1,
        success: announce,
        fail: backHome,
      })
      return
    }
    backHome()
  },
})
