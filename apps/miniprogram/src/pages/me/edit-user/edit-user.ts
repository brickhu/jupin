import { HOME_PAGE } from '../../../lib/join'
import { navPadTop } from '../../../lib/nav'
import { stopProfileEntryGuard, syncProfileEntryGuard } from '../../../lib/profile-entry'

/**
 * ⭐ 「修改资料」页 —— 改昵称 / 头像 / 性别 / 年龄 / 简介（私有表单）。
 *
 * ⚠️ 与「加入句拼」页共用 components/profile-form：
 *    · 加入页提交按钮「确认加入」、自动聚焦、不展示简介、提交走 register；
 *    · 这一页按钮「保存」、不自动聚焦、show-bio=true（额外保留简介）、提交走 saveProfile。
 * ⚠️ 提交期间同样把 loading 传给导航栏、锁住表单；保存失败恢复状态并 toast。
 * ⚠️ 入口互斥：未加入的人打开这一页会被直接替换到加入页（见 lib/profile-entry）。
 */
Page({
  data: {
    /** 导航栏让出的高度（见 lib/nav.ts） */
    navTop: 0,
    /** 与 profile-form 的 saving 同步：导航栏 loading / 返回禁用靠它 */
    submitting: false,
  },

  onLoad() {
    this.setData({ navTop: navPadTop() })
    syncProfileEntryGuard(this, 'edit')
  },

  onShow() {
    // session 还在 pending 时由守卫订阅；这里在回到页面时重试判断
    syncProfileEntryGuard(this, 'edit')
  },

  onUnload() {
    stopProfileEntryGuard(this)
  },

  onBusyChange(e: WechatMiniprogram.CustomEvent<{ saving?: boolean }>) {
    const submitting = e.detail?.saving === true
    if (submitting !== this.data.submitting) this.setData({ submitting })
  },

  onFailed(e: WechatMiniprogram.CustomEvent<{ message?: string }>) {
    wx.showToast({ title: e.detail?.message || '保存失败', icon: 'none' })
  },

  /** 保存成功 → 回上一页；页面栈被清过就兜底回首页 */
  onSaved() {
    if (getCurrentPages().length > 1) {
      wx.navigateBack({ delta: 1, fail: () => wx.reLaunch({ url: HOME_PAGE }) })
      return
    }
    wx.reLaunch({ url: HOME_PAGE })
  },
})
