/**
 * ⭐⭐ **分享战绩面板**（prd §7.11a）—— pb 态那第三颗按钮的落点。
 *
 * 它负责三件事：
 *   ① 把页面喂进来的 `model`（头像 / 昵称 / 分数 / 原文 / 译文 / theme）画成 canvas；
 *   ② 保存到相册（`wx.saveImageToPhotosAlbum`）；
 *   ③ 朋友圈 / 转发好友 —— 两者都走 `wx.showShareImageMenu`，
 *      **分享的是这张图，不是页面**（基础库 3.8.2+ 的菜单才含朋友圈）。
 *
 * ⚠️ 小程序码由页面取（服务端生成 base64 → 写临时文件 → `qr-file`），
 *    canvas 只负责把它画进右下角；取数失败时面板显示「点重试」。
 * ⚠️ 外框 / 遮罩 / 出入场全部交给 `bottom-sheet` —— 本组件不自己写那一层。
 */
import { saveImageToPhotosAlbum, ensureAlbumPermission } from '../../lib/album'
import {
  SHARE_CARD_H,
  SHARE_CARD_W,
  drawShareCard,
  loadShareCanvasImage,
  type ShareCanvasContext,
  type ShareCanvasImage,
  type ShareCanvasNode,
} from '../../lib/share-card-canvas'
import type { ShareCardModel } from '../../lib/share-card'

interface SharePanelScratch {
  canvas: ShareCanvasNode | null
  ctx: ShareCanvasContext | null
  dpr: number
  /** 每次重画 +1；异步图片回来时用它判断"这一轮是不是已经过期" */
  seq: number
  /** 画布节点还没渲染出来时的重试次数 / 定时器 */
  tries: number
  querying: boolean
  retryTimer: ReturnType<typeof setTimeout> | null
  /** 已经完整画过一版（之后的重画不再盖"正在生成"遮罩） */
  ready: boolean
  /** 小程序码**已经真的画进卡里**（只拿到文件路径不算：图片加载是异步的） */
  qrDrawn: boolean
  /** 按 src 缓存已加载的图片：小程序码到达时不重复下载头像 */
  avatar: { src: string; image: ShareCanvasImage | null } | null
  qr: { src: string; image: ShareCanvasImage | null } | null
}

function newScratch(): SharePanelScratch {
  return {
    canvas: null,
    ctx: null,
    dpr: 2,
    seq: 0,
    tries: 0,
    querying: false,
    retryTimer: null,
    ready: false,
    qrDrawn: false,
    avatar: null,
    qr: null,
  }
}

/** `wx.showShareImageMenu` 的本地声明（旧 typings 里可能没有） */
type ShowShareImageMenu = (opts: {
  path: string
  success?: () => void
  fail?: (err: { errMsg?: string }) => void
}) => void

Component({
  properties: {
    /** 受控开关（父组件持有） */
    show: { type: Boolean, value: false },
    /** 分享卡模型（见 lib/share-card.ts）；空对象 = 还没准备好 */
    model: { type: Object, value: {} as Record<string, unknown> },
    /** 小程序码本地路径（空 = 还没取到，画占位） */
    qrFile: { type: String, value: '' },
    /** 小程序码失败原因（非空 ⇒ 面板显示重试） */
    qrError: { type: String, value: '' },
  },

  data: {
    /** 正在画（图片加载 / 重画） */
    drawing: false,
    /** 正在保存 / 拉起分享菜单 —— 防连点 */
    busy: false,
    scratch: newScratch(),
  },

  observers: {
    show(v: boolean) {
      if (v) {
        this.scheduleDraw()
      } else {
        const s = this.data.scratch
        s.seq += 1
        /** bottom-sheet 收起后 canvas 节点会被摘掉：下一次打开必须重新查节点 */
        s.canvas = null
        s.ctx = null
        s.querying = false
        s.ready = false
        s.qrDrawn = false
        s.avatar = null
        s.qr = null
        if (s.retryTimer !== null) {
          clearTimeout(s.retryTimer)
          s.retryTimer = null
        }
        if (this.data.drawing) this.setData({ drawing: false })
      }
    },
    'model, qrFile'() {
      if (!this.data.show) return
      /** 新数据 / 新码到达 ⇒ 旧的那张不算数，等这次重画完成再放开按钮 */
      this.data.scratch.qrDrawn = false
      this.scheduleDraw()
    },
  },

  lifetimes: {
    attached() {
      this.data.scratch = newScratch()
    },
    detached() {
      const s = this.data.scratch
      s.seq += 1
      if (s.retryTimer !== null) clearTimeout(s.retryTimer)
      s.retryTimer = null
    },
  },

  methods: {
    // ── 对外事件（父组件负责开关与取码） ──────────────────────
    onClose() {
      this.triggerEvent('close')
    },
    onRetryQr() {
      this.triggerEvent('retryqr')
    },

    // ── 画布 ──────────────────────────────────────────────────
    /** 取画布节点（bottom-sheet 是懒挂载的：节点要等它渲染出来才存在） */
    prepareCanvas() {
      const s = this.data.scratch
      if (s.querying || !this.data.show) return
      s.querying = true
      this.createSelectorQuery()
        .select('#shareCard')
        .fields({ node: true, size: true })
        .exec((res) => {
          s.querying = false
          /** 查节点期间面板可能已经关了：别把死节点留在 scratch 里 */
          if (!this.data.show) return
          const info = res?.[0] as { node?: ShareCanvasNode } | undefined
          const node = info?.node
          if (!node) {
            if (s.tries++ < 12 && this.data.show) {
              s.retryTimer = setTimeout(() => this.prepareCanvas(), 60)
            }
            return
          }
          s.tries = 0
          /** 导出 1500×2000 已经够清晰；不跟 3x 屏把 backing store 撑到 27MB */
          const dpr = Math.min(2, (wx.getWindowInfo?.().pixelRatio as number) || 2)
          node.width = SHARE_CARD_W * dpr
          node.height = SHARE_CARD_H * dpr
          s.canvas = node
          s.ctx = node.getContext('2d')
          s.dpr = dpr
          void this.redraw()
        })
    },

    scheduleDraw() {
      const s = this.data.scratch
      if (!this.data.show) return
      if (s.canvas && s.ctx) {
        void this.redraw()
        return
      }
      this.prepareCanvas()
    },

    /** 按当前 model / qrFile 重画（图片异步加载；seq 防过期） */
    async redraw(): Promise<void> {
      const s = this.data.scratch
      const model = this.data.model as unknown as ShareCardModel | null
      if (!this.data.show || !s.ctx || !s.canvas || !model || !Array.isArray(model.tokens)) return
      const seq = ++s.seq
      const first = !s.ready
      if (first) this.setData({ drawing: true })
      const avatarP =
        s.avatar && s.avatar.src === model.avatarUrl
          ? Promise.resolve(s.avatar.image)
          : loadShareCanvasImage(s.canvas, model.avatarUrl, 2500).then((image) => {
              s.avatar = { src: model.avatarUrl, image }
              return image
            })
      const qrSrc = String(this.data.qrFile ?? '')
      const qrP =
        s.qr && s.qr.src === qrSrc
          ? Promise.resolve(s.qr.image)
          : loadShareCanvasImage(s.canvas, qrSrc, 4000).then((image) => {
              s.qr = { src: qrSrc, image }
              return image
            })
      const [avatar, qr] = await Promise.all([avatarP, qrP])
      if (seq !== s.seq || !this.data.show || !s.ctx) return
      try {
        s.ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0)
        drawShareCard(s.ctx, model, { avatar, qr })
        s.ready = true
        s.qrDrawn = !!qr
      } finally {
        /** 画失败也不能把"生成中"永久留在界面上 */
        if (first) this.setData({ drawing: false })
      }
    },

    /** canvas → 本地 PNG 临时文件 */
    exportCard(): Promise<string> {
      const node = this.data.scratch.canvas
      if (!node) return Promise.reject(new Error('卡片还在生成，稍等一下'))
      return new Promise((resolve, reject) => {
        const dpr = this.data.scratch.dpr || 2
        wx.canvasToTempFilePath({
          canvas: node as unknown as WechatMiniprogram.Canvas,
          /** 导出尺寸按 backing store 给，避免某些基础库按 CSS 尺寸导出一张糊图 */
          destWidth: SHARE_CARD_W * dpr,
          destHeight: SHARE_CARD_H * dpr,
          fileType: 'png',
          quality: 1,
          success: (r) => resolve(r.tempFilePath),
          fail: (e) => reject(new Error(e?.errMsg || '导出图片失败')),
        })
      })
    },

    // ── 三种分享 ──────────────────────────────────────────────
    async onSave() {
      if (this.data.busy) return
      if (!this.data.scratch.ready) {
        wx.showToast({ title: '卡片还在生成，稍等一下', icon: 'none' })
        return
      }
      /**
       * ⚠️ 只判断 `qrFile` 不够：它一到达按钮就可点，而 canvas 里那张码是**异步**才画进去的。
       *    必须等 `qrDrawn`（真的画进卡里）—— 否则会导出一张写着"小程序码"的空框。
       */
      if (!this.data.scratch.qrDrawn) {
        wx.showToast({
          title: this.data.qrError ? '小程序码没生成，点重试' : '小程序码还在生成，稍等一下',
          icon: 'none',
        })
        return
      }
      this.setData({ busy: true })
      let loading = false
      try {
        /** ⚠️ 先问权限再 showLoading：loading 的遮罩会盖住授权框，用户会以为卡死 */
        const ok = await ensureAlbumPermission()
        if (!ok) throw new Error('没有相册权限')
        wx.showLoading({ title: '正在保存', mask: true })
        loading = true
        const path = await this.exportCard()
        await saveImageToPhotosAlbum(path)
        if (loading) {
          wx.hideLoading()
          loading = false
        }
        wx.showToast({ title: '已保存到相册', icon: 'success' })
      } catch (err) {
        /** ⚠️ 先撤 loading 再弹 toast：顺序反了的话 hideLoading 会把刚弹的 toast 一起收掉 */
        if (loading) {
          wx.hideLoading()
          loading = false
        }
        wx.showToast({ title: (err as Error).message || '保存失败', icon: 'none' })
      } finally {
        if (loading) wx.hideLoading()
        this.setData({ busy: false })
      }
    },

    /**
     * 朋友圈 / 转发好友。
     * ⚠️ 微信**没有**"直接把图片发到朋友圈"的 API：唯一的入口是
     *    `wx.showShareImageMenu`（菜单里含 发送给朋友 / 分享到朋友圈 / 收藏 / 下载）。
     *    所以两个按钮调同一个接口 —— 区别只在用户点进来的意图。
     */
    async shareCard() {
      if (this.data.busy) return
      if (!this.data.scratch.ready) {
        wx.showToast({ title: '卡片还在生成，稍等一下', icon: 'none' })
        return
      }
      /**
       * ⚠️ 只判断 `qrFile` 不够：它一到达按钮就可点，而 canvas 里那张码是**异步**才画进去的。
       *    必须等 `qrDrawn`（真的画进卡里）—— 否则会导出一张写着"小程序码"的空框。
       */
      if (!this.data.scratch.qrDrawn) {
        wx.showToast({
          title: this.data.qrError ? '小程序码没生成，点重试' : '小程序码还在生成，稍等一下',
          icon: 'none',
        })
        return
      }
      this.setData({ busy: true })
      try {
        const path = await this.exportCard()
        const showMenu = (wx as unknown as { showShareImageMenu?: ShowShareImageMenu }).showShareImageMenu
        if (typeof showMenu === 'function') {
          showMenu({
            path,
            fail: (e) => {
              /** 用户点取消不算错误，不弹提示 */
              const msg = String(e?.errMsg || '')
              if (!/cancel/i.test(msg)) wx.showToast({ title: msg || '分享失败', icon: 'none' })
            },
          })
        } else {
          /** 老基础库：退化成预览，用户长按图片转发 */
          wx.previewImage({ urls: [path] })
          wx.showToast({ title: '长按图片可转发', icon: 'none' })
        }
      } catch (err) {
        wx.showToast({ title: (err as Error).message || '分享失败', icon: 'none' })
      } finally {
        this.setData({ busy: false })
      }
    },

    onMoments() {
      void this.shareCard()
    },
    onFriend() {
      void this.shareCard()
    },
  },
})
