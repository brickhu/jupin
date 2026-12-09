/**
 * ⭐⭐ **战绩卡的隐藏画布**（prd §7.11a）。
 *
 * 用户 2026-12-09 定：`wx.showShareImageMenu` 是现成的系统分享面板，
 * **不再自绘「分享战绩」弹层**；页面点 pb 分享按钮后：
 *   ① 这个组件把卡片画出来、导出成本地 PNG；
 *   ② 页面把临时路径交给 `wx.showShareImageMenu`（保存 / 朋友 / 朋友圈都在里面）。
 *
 * ⚠️ 画布必须留在渲染树里（canvas 2d 的节点查询 / 导出都依赖它），
 *    所以用**屏幕外**的固定定位，而不是 `display:none` / 条件渲染。
 * ⚠️ 它没有任何 UI / 弹层；只暴露 `exportImage(model, qrFile)`。
 */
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

interface Scratch {
  canvas: ShareCanvasNode | null
  ctx: ShareCanvasContext | null
  dpr: number
  /** 正在查节点时，后续调用共用同一个 Promise */
  preparing: Promise<void> | null
  tries: number
  retryTimer: ReturnType<typeof setTimeout> | null
  avatar: { src: string; image: ShareCanvasImage | null } | null
  qr: { src: string; image: ShareCanvasImage | null } | null
}

function newScratch(): Scratch {
  return {
    canvas: null,
    ctx: null,
    dpr: 2,
    preparing: null,
    tries: 0,
    retryTimer: null,
    avatar: null,
    qr: null,
  }
}

/** 本地文件大小（不是图片解码，只查字节数） */
function statSize(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().stat({
      path: filePath,
      success: (r) => {
        const stats = r.stats as { size?: number } | { size?: number }[]
        const first = Array.isArray(stats) ? stats[0] : stats
        resolve(Number(first?.size) || 0)
      },
      fail: (e) => reject(new Error(e?.errMsg || '读不到分享卡文件')),
    })
  })
}

/** 让图片解码器真的解一次（坏图会失败 / 宽高为 0） */
function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    wx.getImageInfo({
      src,
      success: (r) => resolve({ width: Number(r.width) || 0, height: Number(r.height) || 0 }),
      fail: (e) => reject(new Error(e?.errMsg || '分享卡图片解不开')),
    })
  })
}

Component({
  data: {
    scratch: newScratch(),
  },

  lifetimes: {
    attached() {
      this.data.scratch = newScratch()
      /** 提前查一次节点：用户点分享时通常已经就位 */
      void this.ensureCanvas()
    },
    detached() {
      const s = this.data.scratch
      s.preparing = null
      if (s.retryTimer !== null) clearTimeout(s.retryTimer)
      s.retryTimer = null
    },
  },

  methods: {
    /** 拿到画布节点（懒渲染 / 节点晚到 ⇒ 重试） */
    ensureCanvas(): Promise<void> {
      const s = this.data.scratch
      if (s.ctx && s.canvas) return Promise.resolve()
      if (s.preparing) return s.preparing

      /** 上一次失败后 tries 已经用满：新的一次从 0 开始重试 */
      s.tries = 0
      s.preparing = new Promise<void>((resolve, reject) => {
        const query = (): void => {
          this.createSelectorQuery()
            .select('#shareCard')
            .fields({ node: true, size: true })
            .exec((res) => {
              const info = res?.[0] as { node?: ShareCanvasNode } | undefined
              const node = info?.node
              if (!node) {
                if (s.tries++ < 20) {
                  s.retryTimer = setTimeout(query, 80)
                  return
                }
                s.preparing = null
                reject(new Error('分享卡画布没准备好'))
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
              s.preparing = null
              resolve()
            })
        }
        query()
      })
      return s.preparing
    },

    /** 画一张卡并导出成本地 PNG，返回临时文件路径 */
    async exportImage(model: ShareCardModel, qrFile: string): Promise<string> {
      await this.ensureCanvas()
      const s = this.data.scratch
      if (!s.ctx || !s.canvas) throw new Error('分享卡画布没准备好')

      const avatarP =
        s.avatar && s.avatar.src === model.avatarUrl
          ? Promise.resolve(s.avatar.image)
          : loadShareCanvasImage(s.canvas, model.avatarUrl, 2500).then((image) => {
              s.avatar = { src: model.avatarUrl, image }
              return image
            })
      const qrSrc = String(qrFile ?? '')
      const qrP =
        s.qr && s.qr.src === qrSrc
          ? Promise.resolve(s.qr.image)
          : loadShareCanvasImage(s.canvas, qrSrc, 4000).then((image) => {
              s.qr = { src: qrSrc, image }
              return image
            })
      const [avatar, qr] = await Promise.all([avatarP, qrP])
      /**
       * ⚠️ 码没加载出来就**不要导出**：那会发出一张写着「小程序码」的空框。
       *    页面会把它变成"暂时不能分享"的原生弹窗，用户能重试。
       */
      if (!qr) throw new Error('小程序码图片没加载出来，请重试')

      s.ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0)
      drawShareCard(s.ctx, model, { avatar, qr })
      /**
       * ⚠️ 给原生画布一帧时间把绘制落盘：真机上有过"刚画完立刻导出得到空白图"的时序坑。
       *    页面在 loading 里，这 60ms 用户无感。
       */
      await new Promise<void>((r) => setTimeout(r, 60))

      const tempFilePath = await new Promise<string>((resolve, reject) => {
        wx.canvasToTempFilePath({
          canvas: s.canvas as unknown as WechatMiniprogram.Canvas,
          /** 导出尺寸按 backing store 给，避免某些基础库按 CSS 尺寸导出一张糊图 */
          destWidth: SHARE_CARD_W * s.dpr,
          destHeight: SHARE_CARD_H * s.dpr,
          fileType: 'png',
          quality: 1,
          success: (r) => resolve(r.tempFilePath),
          fail: (e) => reject(new Error(e?.errMsg || '导出图片失败')),
        })
      })

      /**
       * ⚠️⚠️ **导出后必须验一遍文件**（真机踩过）：
       *    canvas 在离屏 / 未渲染时，`canvasToTempFilePath` 仍会 success，
       *    但返回的是一张坏图 —— 系统分享面板里显示破图，用户点保存也存不了。
       *    ⇒ 先查文件大小，再让图片解码器真的解一次；任一步失败都按"导出失败"抛，
       *      页面会弹「暂时不能分享」，而不是把坏图交给微信。
       */
      const size = await statSize(tempFilePath)
      if (size < 1000) throw new Error('分享卡导出为空（图片只有 ' + size + ' 字节）')
      const dims = await imageSize(tempFilePath)
      if (!dims.width || !dims.height) throw new Error('分享卡图片解不开')
      return tempFilePath
    },
  },
})
