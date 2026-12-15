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
 * 分包下载由「跨分包组件引用 + 占位组件」在页面首次渲染后自动触发（组件常驻在 WXML 里，
 * 所以页面一渲染就会开始下载，正常在用户打开 flash 之前就已经就绪）。
 * ⚠️ 这个分包只有组件、`pages: []`（WeChat 允许；组件引用/异步加载照常工作，实测 runtime 的
 *    `__wxConfig.subpackages` 里有它）。但**不能配 preloadRule**：DevTools 的构建校验只认
 *    「带页面」的分包，会报 `["preloadRule"]["..."]["packages"][0]: subpackages/flashies/ not found`
 *    直接让模拟器起不来 ⇒ 就绪由占位自动下载 + 这里的轮询兜底。
 */
import type { FlashiesViewInput } from '../subpackages/flashies/components/flashies-three/view'

/** flashies-three 的命令面（真实组件实例上都有） */
export interface FlashiesFlowHandle {
  show(view: FlashiesViewInput): boolean
  translate(view: FlashiesViewInput): boolean
  hide(): boolean
}

/** 业务页的组件 id（index / vocab-review） */
export const FLASHIES_FLOW_SELECTOR = '#flashies-flow'
/** ui-kit 演示的组件 id */
export const FLASHIES_DEMO_SELECTOR = '#flashies-demo'
/** 等分包组件就绪的上限；超时按 failed 收口（不把流程挂死） */
export const FLASHIES_READY_TIMEOUT_MS = 3000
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
