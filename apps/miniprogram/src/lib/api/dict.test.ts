import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ lookupDict: vi.fn() }))
vi.mock('./client', () => ({ lookupDict: m.lookupDict }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.resetModules()
  vi.stubGlobal('wx', {
    getStorageSync: vi.fn(() => undefined),
    setStorageSync: vi.fn(),
  })
})

describe('lookupWord —— 同一个词的在途查词合并', () => {
  it('⭐ 同一词并发查两次只发一次 /api/dict/:word，两边拿同一份结果', async () => {
    let release: (v: { entry: null }) => void = () => {}
    m.lookupDict.mockReturnValue(
      new Promise((resolve) => {
        release = resolve
      }),
    )
    const { lookupWord } = await import('./dict')

    const a = lookupWord('zzInflightWord')
    const b = lookupWord('zzInflightWord')

    expect(m.lookupDict).toHaveBeenCalledTimes(1)
    expect(m.lookupDict).toHaveBeenCalledWith('zzinflightword')

    release({ entry: null })
    const [ra, rb] = await Promise.all([a, b])
    expect(ra).toEqual({ entry: null, error: '词典里查不到这个词' })
    expect(rb).toEqual(ra)
  })

  it('查完（尤其失败后）就释放：下一次重试会重新发请求，不被旧结果卡死', async () => {
    m.lookupDict.mockRejectedValueOnce(new Error('网络不太好')).mockResolvedValueOnce({ entry: null })
    const { lookupWord } = await import('./dict')

    await expect(lookupWord('zzRetryWord')).resolves.toEqual({ entry: null, error: '网络不太好' })
    await expect(lookupWord('zzRetryWord')).resolves.toEqual({
      entry: null,
      error: '词典里查不到这个词',
    })
    expect(m.lookupDict).toHaveBeenCalledTimes(2)
  })
})
