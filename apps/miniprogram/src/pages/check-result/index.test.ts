import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ⭐⭐ **口语测评结果页的行为**用例（不是纯函数）：
 *    把 `Page({...})` 的配置抓住、造一个页面实例，喂通道事件，断言
 *    「点按钮 → 发 confirm → 只有收到 done 才收 loading / 返回」这条契约。
 *
 * ⚠️ 这条契约断了的表现是**按钮永远转圈**（done 没到）或**确认发两次**（写操作重复），
 *    两种都不会报错，只能靠用例钉住。
 */

const emitted: { name: string; data: unknown }[] = []
let listeners: Record<string, (data: unknown) => void> = {}
let cfg: Record<string, unknown> | null = null
let channelObj: { emit(name: string, data?: unknown): void; on(name: string, fn: (data: unknown) => void): void }
let navigateBack: ReturnType<typeof vi.fn>
let reLaunch: ReturnType<typeof vi.fn>
let showToast: ReturnType<typeof vi.fn>

interface PageLike {
  data: Record<string, unknown>
  setData(patch: Record<string, unknown>): void
  onLoad(): void
  onConfirm(): void
  onDone(result: unknown): void
  getOpenerEventChannel(): unknown
}

/** 导入页面模块并造一个页面实例（`Page({...})` 的配置在模块加载时被桩抓住） */
async function makePage(hasChannel = true): Promise<PageLike> {
  await import('./index')
  const def = cfg as unknown as Record<string, unknown>
  const inst: PageLike = {
    data: JSON.parse(JSON.stringify(def.data)) as Record<string, unknown>,
    setData(patch: Record<string, unknown>) {
      Object.assign(inst.data, patch)
    },
    onLoad() {},
    onConfirm() {},
    onDone() {},
    getOpenerEventChannel: () => (hasChannel ? channelObj : {}),
  }
  for (const [name, fn] of Object.entries(def)) {
    if (typeof fn === 'function') (inst as unknown as Record<string, unknown>)[name] = (fn as Function).bind(inst)
  }
  return inst
}

beforeEach(() => {
  emitted.length = 0
  listeners = {}
  cfg = null
  channelObj = {
    emit(name: string, data?: unknown) {
      emitted.push({ name, data })
    },
    on(name: string, fn: (data: unknown) => void) {
      listeners[name] = fn
    },
  }
  navigateBack = vi.fn()
  reLaunch = vi.fn()
  showToast = vi.fn()
  vi.stubGlobal('Page', (c: Record<string, unknown>) => {
    cfg = c
  })
  vi.stubGlobal('wx', {
    getMenuButtonBoundingClientRect: () => ({ top: 48, height: 32, width: 87 }),
    getWindowInfo: () => ({ statusBarHeight: 44 }),
    navigateBack,
    reLaunch,
    showToast,
  })
  vi.resetModules()
})

describe('口语测评结果页', () => {
  it('⭐ onLoad 订阅 data / done；收到 data 只摆渲染字段（提交 id 这类不进 data）', async () => {
    const page = await makePage()
    page.onLoad()
    expect(Object.keys(listeners).sort()).toEqual(['data', 'done'])

    listeners.data?.({
      scoreText: '98.7',
      dims: [{ key: 'acc', label: '准确', value: '98', pct: 98 }],
      wordViews: [{ i: 0, text: 'Hello', cls: 'wc-ok' }],
      btnText: '更新战绩：85.9 → 98.7',
      hint: '',
      busy: false,
      /** 下面三个只给首页看（通道里带过来），本页不该收 */
      visible: true,
      submissionId: 's1',
      articleId: 'a1',
    })

    expect(page.data.scoreText).toBe('98.7')
    expect(page.data.btnText).toBe('更新战绩：85.9 → 98.7')
    expect(page.data.wordViews).toHaveLength(1)
    expect(page.data.submissionId).toBeUndefined()
    expect(page.data.articleId).toBeUndefined()
  })

  it('⭐⭐ 点按钮：先自己进 loading、再发 confirm；请求在飞时重复点只发一次', async () => {
    const page = await makePage()
    page.onLoad()
    page.onConfirm()
    expect(page.data.busy).toBe(true)
    expect(emitted).toEqual([{ name: 'confirm', data: undefined }])

    page.onConfirm()
    expect(emitted).toHaveLength(1)
  })

  it('⭐ done ok:false ⇒ 解除 loading、不关页面（可以再点一次重试）', async () => {
    const page = await makePage()
    page.onLoad()
    page.onConfirm()
    listeners.done?.({ ok: false })

    expect(page.data.busy).toBe(false)
    expect(navigateBack).not.toHaveBeenCalled()

    page.onConfirm()
    expect(emitted.filter((e) => e.name === 'confirm')).toHaveLength(2)
  })

  it('⭐⭐ done ok:true ⇒ navigateBack（返回首页看 pb 态）', async () => {
    const page = await makePage()
    page.onLoad()
    page.onConfirm()
    listeners.done?.({ ok: true })
    expect(navigateBack).toHaveBeenCalledTimes(1)
  })

  it('⚠️ 没有通道（不是从首页打开）时不崩：onLoad 提示，按钮只解除 loading', async () => {
    const page = await makePage(false)
    expect(() => page.onLoad()).not.toThrow()
    expect(showToast).toHaveBeenCalled()

    page.onConfirm()
    expect(page.data.busy).toBe(false)
    expect(emitted).toHaveLength(0)
  })
})
