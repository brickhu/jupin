/**
 * ⭐ **交给微信系统图片分享面板**（保存 / 发送给朋友 / 分享到朋友圈 / 收藏）。
 *
 * 战绩卡与金句卡共用：分享的是**生成的图片**，不是页面。
 * ⚠️ 系统面板是原生浮层，**小程序不能主动关闭它**；用户选完 / 取消后由微信自己收起。
 * ⚠️ 旧基础库没有这个 API ⇒ 退化成预览，用户长按保存 / 转发。
 */
import { COPY } from '../copy/zh-CN'
export interface ShareImageMenuOptions {
  /** 本地图片路径 */
  path: string
  /** 图片消息上那个「小程序入口」点进去的路径（基础库 3.2.0+，要前导斜杠） */
  entrancePath: string
  /** 面板关闭（成功 / 取消 / 失败）时回调：用来释放"这张图正在被读"的标记 */
  onDone?: () => void
}

type ShowShareImageMenu = (opts: {
  path: string
  entrancePath?: string
  needShowEntrance?: boolean
  success?: () => void
  fail?: (err: { errMsg?: string }) => void
}) => void

export function openShareImageMenu(opts: ShareImageMenuOptions): void {
  const done = (): void => {
    try {
      opts.onDone?.()
    } catch {
      /* 清理失败不影响分享 */
    }
  }
  const showMenu = (wx as unknown as { showShareImageMenu?: ShowShareImageMenu }).showShareImageMenu
  if (typeof showMenu === 'function') {
    showMenu({
      path: opts.path,
      entrancePath: opts.entrancePath,
      needShowEntrance: true,
      success: done,
      fail: (e) => {
        /** 用户点取消不算错误，不弹提示 */
        const msg = String(e?.errMsg || '')
        if (!/cancel/i.test(msg)) wx.showToast({ title: msg || COPY.messages.lib.shareImageMenu.fail, icon: 'none' })
        done()
      },
    })
    return
  }
  /** 老基础库：退化成预览，用户长按图片保存 / 转发 */
  wx.previewImage({ urls: [opts.path] })
  wx.showToast({ title: COPY.messages.lib.shareImageMenu.openShareImageMenuTitle, icon: 'none' })
  done()
}
