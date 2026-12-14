import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ⭐ 句子搜索页的行为用例：登录后的自动聚焦 / 防抖 / 翻页 / 选句回传。
 *
 * ⚠️ 这几条断掉都不会报错：
 *    · 不聚焦 ⇒ 打开页面键盘不弹，用户以为不能输入；
 *    · 不防抖或旧请求覆盖新结果 ⇒ 显示的不是当前关键词的结果；
 *    · 选句只返回不落盘 ⇒ 回到首页还停在旧句子。
 */

const fetchArticleLibrary = vi.fn()
vi.mock('../../lib/api/client', () => ({
  fetchArticleLibrary: (q: unknown) => fetchArticleLibrary(q),
}))
vi.mock('../../lib/nav', () => ({ navPadTop: () => 92 }))

const backToHome = vi.fn()
vi.mock('../../lib/route', () => ({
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
  data: Record<string, any>
  offset: number
  total: number
  generation: number
  loadingMore: boolean
  picking: boolean
  searchedQuery: string
  setData(patch: Record<string, unknown>, done?: () => void): void
  onLoad(): void
  onUnload(): void
  onInput(e: { detail: { value: string } }): void
  onConfirm(e?: { detail?: { value?: string } }): void
  onClear(): void
  onLoadMore(): Promise<void>
  onRetry(): void
  onSelect(e: unknown): void
  searchNow(value?: string): Promise<void>
}

let cfg: Record<string, unknown> | null = null
const storage: Record<string, unknown> = {}
let navigateBack: ReturnType<typeof vi.fn>

/** 等微任务跑完（onLoad / 防抖都没有同步请求） */
const flush = async () => {
  await vi.advanceTimersByTimeAsync(0)
}

async function makePage(options: { advanceFocus?: boolean } = {}): Promise<PageLike> {
  await import('./index')
  const def = cfg as unknown as Record<string, unknown>
  const inst = {
    data: JSON.parse(JSON.stringify(def.data)) as Record<string, unknown>,
    setData(patch: Record<string, unknown>, done?: () => void) {
      Object.assign(inst.data, patch)
      done?.()
    },
  } as unknown as PageLike
  for (const [name, value] of Object.entries(def)) {
    if (name === 'data') continue
    ;(inst as unknown as Record<string, unknown>)[name] =
      typeof value === 'function' ? (value as Function).bind(inst) : value
  }
  inst.onLoad()
  if (options.advanceFocus !== false) await vi.advanceTimersByTimeAsync(320)
  return inst
}

beforeEach(() => {
  cfg = null
  fetchArticleLibrary.mockReset()
  backToHome.mockReset()
  navigateBack = vi.fn()
  for (const k of Object.keys(storage)) delete storage[k]
  vi.useFakeTimers()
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

afterEach(() => {
  vi.useRealTimers()
})

describe('句子搜索页', () => {
  it('⭐ 打开后输入框自动聚焦（键盘弹起），空关键词不发请求', async () => {
    const page = await makePage({ advanceFocus: false })
    expect(page.data.inputFocus).toBe(false)
    await vi.advanceTimersByTimeAsync(320)
    expect(page.data.inputFocus).toBe(true)
    expect(page.data.navTop).toBe(92)
    expect(fetchArticleLibrary).not.toHaveBeenCalled()
    expect(page.data.emptyText).toBe('输入关键词搜索短句')
  })

  it('⭐ 输入防抖 250ms 后才搜：q / limit / offset 正确，结果进 rows', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a'), card('b')], total: 30 })
    const page = await makePage()

    page.onInput({ detail: { value: 'hello' } })
    expect(page.data.loading).toBe(true)
    await vi.advanceTimersByTimeAsync(249)
    expect(fetchArticleLibrary).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await flush()

    expect(fetchArticleLibrary).toHaveBeenCalledWith({ q: 'hello', limit: 20, offset: 0 })
    expect(page.data.loading).toBe(false)
    expect(page.data.more).toBe(true)
    expect((page.data.rows as { articleId: string }[]).map((r) => r.articleId)).toEqual(['a', 'b'])
  })

  it('⭐ 键盘确认键立即搜（不等防抖）', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a')], total: 1 })
    const page = await makePage()

    page.onConfirm({ detail: { value: '好奇' } })
    await flush()
    expect(fetchArticleLibrary).toHaveBeenCalledWith({ q: '好奇', limit: 20, offset: 0 })
    /** 防抖定时器已经被确认键取消，不会再发第二次 */
    await vi.advanceTimersByTimeAsync(500)
    expect(fetchArticleLibrary).toHaveBeenCalledTimes(1)
  })

  it('空关键词（只有空白）不请求，并回到引导空态', async () => {
    const page = await makePage()
    page.onInput({ detail: { value: '   ' } })
    await vi.advanceTimersByTimeAsync(500)
    expect(fetchArticleLibrary).not.toHaveBeenCalled()
    expect(page.data.rows).toEqual([])
    expect(page.data.emptyText).toBe('输入关键词搜索短句')
  })

  it('⭐⭐ 旧关键词的请求晚回来也不会覆盖新关键词的结果', async () => {
    let resolveOld: (v: unknown) => void = () => {}
    fetchArticleLibrary.mockImplementationOnce(
      () => new Promise((resolve) => { resolveOld = resolve }),
    )
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('new')], total: 1 })
    const page = await makePage()

    page.onInput({ detail: { value: 'old' } })
    await vi.advanceTimersByTimeAsync(250)
    expect(fetchArticleLibrary).toHaveBeenCalledTimes(1)

    page.onInput({ detail: { value: 'new' } })
    await vi.advanceTimersByTimeAsync(250)
    await flush()
    expect((page.data.rows as { articleId: string }[]).map((r) => r.articleId)).toEqual(['new'])

    resolveOld({ items: [card('old')], total: 1 })
    await flush()
    expect((page.data.rows as { articleId: string }[]).map((r) => r.articleId)).toEqual(['new'])
  })

  it('⭐⭐ 触底翻页带同一关键词与递进 offset，跨页去重', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a'), card('b')], total: 30 })
    const page = await makePage()
    page.onConfirm({ detail: { value: 'hello' } })
    await flush()

    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('b'), card('c')], total: 30 })
    await page.onLoadMore()
    expect(fetchArticleLibrary).toHaveBeenLastCalledWith({ q: 'hello', limit: 20, offset: 2 })
    expect((page.data.rows as { articleId: string }[]).map((r) => r.articleId)).toEqual(['a', 'b', 'c'])
  })

  it('⭐ 清空：回到空态、不发请求、输入框重新聚焦', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a')], total: 1 })
    const page = await makePage()
    page.onConfirm({ detail: { value: 'hello' } })
    await flush()
    expect(page.data.rows).toHaveLength(1)

    page.onClear()
    expect(page.data.query).toBe('')
    expect(page.data.rows).toEqual([])
    expect(page.data.inputFocus).toBe(true)
    await vi.advanceTimersByTimeAsync(500)
    expect(fetchArticleLibrary).toHaveBeenCalledTimes(1)
  })

  it('⭐⭐ 选一条结果：写 pendingLocate 并 navigateBack；连点只发一次', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a')], total: 1 })
    const page = await makePage()
    page.onConfirm({ detail: { value: 'hello' } })
    await flush()

    page.onSelect({ detail: { articleId: 'a', i: 0 } })
    expect(storage['jushuo.pendingLocate']).toBe('a')
    expect(navigateBack).toHaveBeenCalledTimes(1)
    expect(navigateBack).toHaveBeenCalledWith(expect.objectContaining({ delta: 1 }))

    page.onSelect({ detail: { articleId: 'a', i: 0 } })
    expect(navigateBack).toHaveBeenCalledTimes(1)
  })

  it('⭐ 栈底直达（navigateBack 失败）⇒ 带 id 回首页', async () => {
    fetchArticleLibrary.mockResolvedValueOnce({ items: [card('a')], total: 1 })
    const page = await makePage()
    page.onConfirm({ detail: { value: 'hello' } })
    await flush()
    navigateBack.mockImplementation((opts: { fail?: () => void }) => opts.fail?.())
    page.onSelect({ detail: { articleId: 'a', i: 0 } })
    expect(backToHome).toHaveBeenCalledWith('a')
  })

  it('⭐ 第一页失败 ⇒ 错误态，不再 loading', async () => {
    fetchArticleLibrary.mockRejectedValueOnce(new Error('没连上服务器'))
    const page = await makePage()
    page.onConfirm({ detail: { value: 'hello' } })
    await flush()
    expect(page.data.loading).toBe(false)
    expect(page.data.error).toBe('没连上服务器')
    expect(page.data.rows).toEqual([])
  })
})
