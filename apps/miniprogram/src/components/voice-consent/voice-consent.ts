/**
 * ⭐ 首次录音前的独立录音采集授权半屏（PRD §7.16）。
 *
 * 这里只负责展示与收集「明确同意」：勾选默认不选中、不预勾；点同意时只抛事件，
 * 由首页决定记录同意并继续原录音流程。点关闭 / 暂不同意都不采集声音。
 * 外层关闭 / 遮罩由 half-screen-dialog 统一处理。
 */
import { ROUTES } from '../../lib/app-routes'
import { COPY } from '../../copy/zh-CN'

Component({
  options: { styleIsolation: 'apply-shared' },

  properties: {
    show: {
      type: Boolean,
      value: false,
      /** 每次重新打开都从「未勾选」开始；不能沿用上一次的同意 */
      observer(value: boolean) {
        if (value === true) this.setData({ agreed: false })
      },
    },
  },

  data: {
    copy: COPY.components.voiceConsent,
    agreed: false,
    agreementUrl: ROUTES.voiceAgreement.url,
  },

  methods: {
    onDialogClose(e: WechatMiniprogram.CustomEvent<{ source?: string }>) {
      this.triggerEvent('close', e.detail || {})
    },

    onCheck(e: WechatMiniprogram.CustomEvent<{ checked?: boolean }>) {
      this.setData({ agreed: e.detail?.checked === true })
    },

    onToggle() {
      this.setData({ agreed: !this.data.agreed })
    },

    onAgree() {
      if (!this.data.agreed) return
      this.triggerEvent('agree')
    },

    onDecline() {
      this.triggerEvent('decline')
    },
  },
})
