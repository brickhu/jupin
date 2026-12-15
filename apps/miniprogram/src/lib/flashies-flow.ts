/**
 * ⭐ flashies-three 的页面侧调用面 + 「分包异步化」就绪等待（纯逻辑，不依赖 wx / Three）。
 *
 * flashies-three 在公共分包 `subpackages/flashies` 里：页面 JSON 用
 *   `"flashies-three": "/subpackages/flashies/components/flashies-three/index"`
 * 引用跨分包组件，并配 `"componentPlaceholder": { "flashies-three": "view" }`。
 *
 * ⚠️ 首帧渲染时分包还没下载/注入 ⇒ 页面里只是一个占位 view，
 *    `selectComponent('#flashies-flow')` 返回 null（拿不到组件实例），不能直接 show()。
 *    分包下载完成、占位被替换成真组件后才拿得到带 show/translate/hide 的实例。
 * ⇒ 页面在 show 之前用 `waitForFlashies()` 等它就绪；超时 / 流程被中断返回 null，
 *    由调用方按 failed 收口（绝不能把确认 Promise 挂住）。
 *
 * 分包下载：`subpackages/flashies` 是**公共组件分包**，里面只有一个占位入口页 `index`（微信分包必须
 * 至少有一个页面；空 pages 时 DevTools 能跑、但 preloadRule 校验只认带页面的分包，真机下载也没有
 * 官方保证）。业务页在 app.json 的 preloadRule 里预下载它；组件常驻 WXML，占位组件在页面渲染后
 * 自动触发下载并替换，正常在用户打开 flash 之前就已经就绪。
 * 这里的轮询只是兜底（真机慢 / 分包注入晚）；超时按 failed 收口，不把确认 Promise 挂住。
 */
import type { FlashiesViewInput } from '../subpackages/flashies/components/flashies-three/view'

/** flashies-three 的命令面（真实组件实例上都有） */
export interface FlashiesFlowHandle {
  show(view: FlashiesViewInput, opts?: { coverTest?: boolean }): boolean
  translate(view: FlashiesViewInput): boolean
  hide(): boolean
}

/** 业务页的组件 id（index / vocab-review） */
export const FLASHIES_FLOW_SELECTOR = '#flashies-flow'
/** ui-kit 演示的组件 id */
export const FLASHIES_DEMO_SELECTOR = '#flashies-demo'
/** 等分包组件就绪的上限；超时按 failed 收口（不把流程挂死） */
export const FLASHIES_READY_TIMEOUT_MS = 6000 // 真机分包下载 + 注入可能慢；超时后页面 toast + 收口
const POLL_MS = 40

export interface WaitFlashiesOptions {
  selector?: string
  timeoutMs?: number
  intervalMs?: number
  /** 等待期间流程被中断 / 收尾 ⇒ 尽快结束等待（resolve null） */
  alive?: () => boolean
}

/**
 * 轮询到分包里的 flashies-three 真正就绪（占位 view 已被替换成自定义组件）为止。
 * 拿到带 show/translate/hide 的实例即 resolve；`alive()` 变 false 或超时 resolve(null)。
 */
export function waitForFlashies(
  host: { selectComponent: (selector: string) => unknown },
  opts: WaitFlashiesOptions = {},
): Promise<FlashiesFlowHandle | null> {
  const selector = opts.selector || FLASHIES_FLOW_SELECTOR
  const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) ? Number(opts.timeoutMs) : FLASHIES_READY_TIMEOUT_MS
  const intervalMs = Number.isFinite(Number(opts.intervalMs)) ? Number(opts.intervalMs) : POLL_MS
  return new Promise((resolve) => {
    const startedAt = Date.now()
    const tick = () => {
      if (opts.alive && !opts.alive()) {
        resolve(null)
        return
      }
      let comp: unknown = null
      try {
        comp = host.selectComponent(selector)
      } catch (e) {
        comp = null
      }
      const handle = comp as Partial<FlashiesFlowHandle> | null
      if (
        handle &&
        typeof handle.show === 'function' &&
        typeof handle.translate === 'function' &&
        typeof handle.hide === 'function'
      ) {
        resolve(handle as FlashiesFlowHandle)
        return
      }
      if (Date.now() - startedAt >= timeoutMs) {
        resolve(null)
        return
      }
      setTimeout(tick, intervalMs)
    }
    tick()
  })
}
