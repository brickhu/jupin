import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ⭐ 标签浏览页的行为用例：首屏 / 触底翻页去重 / 选句回传。
 *
 * ⚠️ 为什么值得写：这三条断掉都不会报错 ——
 *    · 首屏读错参数 ⇒ 页面永远空（用户以为这个标签没句子）；
 *    · 翻页不去重 ⇒ 同一张卡出现两次，`wx:key` 冲突出不可预期的渲染；
 *    · 选句只返回不 emit ⇒ 用户回到首页，但停在上一次那句（点了等于没点）。
 */

const fetchArticleLibrary = vi.fn()
vi.mock('../../lib/api/client', () => ({
  fetchArticleLibrary: (q: unknown) => fetchArticleLibrary(q),
}))
vi.mock('../../lib/nav', () => ({
  getNavMetrics: () => ({ statusBarHeight: 40, navBarHeight: 40, totalHeight: 80, sideWidth: 87 }),
  navPadTop: () => 92,
}))

const back = vi.fn()
const backToHome = vi.fn()
vi.mock('../../lib/route', () => ({
  back: () => back(),
  backToHome: (id: string) => backToHome(id),
}))

/** 一页的最小 ArticleCard */
function card(articleId: string) {
  return {
    articleId,
    text: 'Sentence ' + articleId,
    translation: '译文 ' + articleId,
    difficulty: null,
    tags: [],
    audio: null,
    theme: null,
  }
}

interface PageLike {
  data: Record<string, unknown>
  offset: number
  total: number
  busy: boolean
  picking: boolean
  setData(patch: Record<string, unknown>): void
  onLoad(options?: Record<string, string | undefined>): void
  load(): Promise<void>
  onLoadMore(): Promise<void>
  onSelect(e: unknown): void
  onRetry(): void
  onRefresh(): void
  onBack(): void
}

let cfg: Record<string, unknown> | null = null
/** wx storage 的桩（选句交接走落盘，见 lib/pending-locate） */
const storage: Record<string, unknown> = {}
let emitted: { name: string; data: unknown }[] = []
let navigateBack: ReturnType<typeof vi.fn>

/** 等一轮微任务 + 宏任务：onLoad 里的 `void this.load()` 是异步的 */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function makePage(rawTag: string): Promise<PageLike> {
  await import('./tag')
  const def = cfg as unknown as Record<string, unknown>
  const inst = {
    data: JSON.parse(JSON.stringify(def.data)) as Record<string, unknown>,
    setData(patch: Record<string, unknown>) {
      Object.assign(inst.data, patch)
    },
    getOpenerEventChannel: () => ({
      emit(name: string, data?: unknown) {
        emitted.push({ name, data })
      },
      on() {
        /* 本用例只看 emit；tag 监听走 URL 那条 */
      },
    }),
  } as unknown as PageLike
  for (const [name, value] of Object.entries(def)) {
    if (name === 'data') continue
    ;(inst as unknown as Record<string, unknown>)[name] =
      typeof value === 'function' ? (value as Function).bind(inst) : value
  }
  inst.onLoad({ tag: rawTag })
  await flush()
  return inst
}

beforeEach(() => {
  cfg = null
  emitted = []
  fetchArticleLibrary.mockReset()
  back.mockReset()
  backToHome.mockReset()
  navigateBack = vi.fn()
  for (const k of Object.keys(storage)) delete storage[k]
  vi.stubGlobal('Page', (c: Record<string, unknown>) => {
    cfg = c
  })
  vi.stubGlobal('wx', {
    navigateBack,
    setStorageSync: (k: string, v: unknown) => {
      storage[k] = v
    },
    getStorageSync: (k: string) => storage[k] ?? '',
    removeStorageSync: (k: string) => {
      delete storage[k]
    },
  })
  vi.resetModules()
})

describe('标签浏览页', () => {
  it('⭐ onLoad 按 ?tag= 拉第一页：请求参数 / 标题 / rows / more 都对', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a'), card('b')], total: 30 })
    const page = await makePage('科技')

    expect(fetchArticleLibrary).toHaveBeenCalledWith({ tags: '科技', limit: 20, offset: 0 })
    expect(page.data.title).toBe('科技')
    expect(page.data.tag).toBe('科技')
    expect((page.data.rows as { articleId: string }[]).map((r) => r.articleId)).toEqual(['a', 'b'])
    expect(page.data.loading).toBe(false)
    expect(page.data.error).toBe('')
    expect(page.data.more).toBe(true)
  })

  it('⭐⭐ 触底翻页：offset 递进，且**跨页重复的句子只留一条**', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a'), card('b')], total: 30 })
    const page = await makePage('科技')

    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('b'), card('c')], total: 30 })
    await page.onLoadMore()

    expect(fetchArticleLibrary).toHaveBeenLastCalledWith({ tags: '科技', limit: 20, offset: 2 })
    expect((page.data.rows as { articleId: string }[]).map((r) => r.articleId)).toEqual(['a', 'b', 'c'])
    expect(page.data.more).toBe(true)
  })

  it('⭐⭐ 翻页拿到 0 条 ⇒ 判到底（不能因为 total 还大于 offset 就无限触底）', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a')], total: 5 })
    const page = await makePage('科技')

    fetchArticleLibrary.mockResolvedValueOnce({ items: [], total: 5 })
    await page.onLoadMore()
    expect(page.data.more).toBe(false)
  })

  it('⭐ 第一页失败 ⇒ 错误态，且不再画 loading', async () => {
    fetchArticleLibrary.mockRejectedValueOnce(new Error('没连上服务器'))
    const page = await makePage('科技')
    expect(page.data.loading).toBe(false)
    expect(page.data.error).toBe('没连上服务器')
    expect(page.data.rows).toEqual([])
  })

  it('⭐⭐ 选一句：把待定位 id 交给首页并 navigateBack；连点只发一次', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a')], total: 1 })
    const page = await makePage('科技')

    page.onSelect({ detail: { articleId: 'a', i: 0 } })
    /**
     * ⭐ 交接方式已从 EventChannel 改成落盘（`markPendingLocate`）：
     *    子页 emit + navigateBack 的先后不确定，首页会收不到（用户 2026-12-07）。
     */
    expect(storage['jushuo.pendingLocate']).toBe('a')
    expect(navigateBack).toHaveBeenCalledTimes(1)

    page.onSelect({ detail: { articleId: 'a', i: 0 } })
    expect(navigateBack).toHaveBeenCalledTimes(1)
  })

  it('⭐ 返回失败（栈底直达）⇒ 回首页并带上那一句', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a')], total: 1 })
    const page = await makePage('科技')
    fetchArticleLibrary.mockResolvedValue({ items: [], total: 0 })
    /** navigateBack 的 fail 回调由框架触发：这里手动模拟"栈底回不去" */
    navigateBack.mockImplementation((opts: { fail?: () => void }) => opts.fail?.())
    page.onSelect({ detail: { articleId: 'a', i: 0 } })
    expect(backToHome).toHaveBeenCalledWith('a')
  })
})
