/**
 * 圆形头像选择器：头像 88×88px，中间加号 24×24px。
 *
 * ⚠️ 中间加号用 .icons.json 的 <plus>（发布名 local:plus），不再用文本字符。
 * ⚠️ 只有 <button open-type="chooseAvatar"> 才能让微信把用户选的头像交回来；
 *    这里只抛 `choose`，上传和落库仍由资料表单统一处理。
 * ⚠️ 选择中的 disabled 会同时挡掉按钮与事件；加载时不能让用户换头像。
 */
Component({
  options: { virtualHost: true },

  properties: {
    /** 可显示的本地临时路径 / 已换址的头像地址 */
    src: { type: String, value: '' },
    /** 头像下方的字段名 */
    label: { type: String, value: '头像' },
    disabled: { type: Boolean, value: false },
  },

  methods: {
    onChooseAvatar(e: WechatMiniprogram.CustomEvent<{ avatarUrl: string }>) {
      if (this.data.disabled) return
      const avatarUrl = e.detail?.avatarUrl ?? ''
      if (avatarUrl) this.triggerEvent('choose', { avatarUrl })
    },
  },
})
