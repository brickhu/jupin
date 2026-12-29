import { reviewLogin } from '../../lib/api/client'
import { navPadTop } from '../../lib/nav'
import { HOME_URL, ROUTES } from '../../lib/route'
import { COPY } from '../../copy/zh-CN'

Page({
  data: {
    copy: COPY.pages.joinLogin,
    navTop: 0,
    username: '',
    password: '',
    submitting: false,
    error: '',
    canSubmit: false,
  },

  from: '',

  onLoad(options?: Record<string, string | undefined>) {
    this.from = String(options?.from ?? '')
    this.setData({ navTop: navPadTop() })
  },

  onUsername(e: WechatMiniprogram.Input) {
    this.setData({ username: e.detail?.value ?? '' }, () => this.refreshCanSubmit())
  },

  onPassword(e: WechatMiniprogram.Input) {
    this.setData({ password: e.detail?.value ?? '' }, () => this.refreshCanSubmit())
  },

  refreshCanSubmit() {
    this.setData({
      canSubmit: String(this.data.username ?? '').trim() !== '' && String(this.data.password ?? '') !== '',
    })
  },

  async onSubmit() {
    if (this.data.submitting || !this.data.canSubmit) return
    this.setData({ submitting: true, error: '' })
    try {
      await reviewLogin({
        username: String(this.data.username ?? '').trim(),
        password: String(this.data.password ?? ''),
      })
      wx.reLaunch({ url: this.from === 'orders' ? ROUTES.orders.url : HOME_URL })
    } catch (err) {
      this.setData({ error: (err as Error).message || COPY.pages.joinLogin.failed })
    } finally {
      this.setData({ submitting: false })
    }
  },
})
