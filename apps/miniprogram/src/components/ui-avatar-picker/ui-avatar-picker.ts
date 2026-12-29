/**
 * 圆形头像选择器：头像 88×88px，中间加号 24×24px。
 *
 * ⚠️ 中间加号用 .icons.json 的 <plus>（发布名 local:plus），不再用文本字符。
 * ⚠️ 头像下方文案跟随 src：无头像「添加头像」，已有头像「修改头像」；
 *    aria-label 共用同一句 actionLabel，不另写一份。
 * ⚠️ 只有 <button open-type="chooseAvatar"> 才能让微信把用户选的头像交回来；
 *    这里只抛 `choose`，上传和落库仍由资料表单统一处理。
 * ⚠️ 选择中的 disabled 会同时挡掉按钮与事件；加载时不能让用户换头像。
 */
import { COPY } from '../../copy/zh-CN'
Component({
  options: { virtualHost: true },

  properties: {
    /** 可显示的本地临时路径 / 已换址的头像地址 */
    src: {
      type: String,
      value: '',
      observer(src: string) {
        this.syncActionLabel(src)
      },
    },
    disabled: { type: Boolean, value: false },
  },

  data: {
    /** 头像下方文案 / aria-label 共用 */
    actionLabel: COPY.messages.common.addAvatar,
  },

  lifetimes: {
    attached() {
      this.syncActionLabel(this.data.src)
    },
  },

  methods: {
    syncActionLabel(src: string) {
      const actionLabel = src ? COPY.messages.components.uiAvatarPicker.syncActionLabel : COPY.messages.common.addAvatar
      if (this.data.actionLabel !== actionLabel) this.setData({ actionLabel })
    },

    onChooseAvatar(e: WechatMiniprogram.CustomEvent<{ avatarUrl: string }>) {
      if (this.data.disabled) return
      const avatarUrl = e.detail?.avatarUrl ?? ''
      if (avatarUrl) this.triggerEvent('choose', { avatarUrl })
    },
  },
})
