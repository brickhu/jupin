import { beforeEach, describe, expect, it, vi } from 'vitest'
import { wxSearchPageOf } from '@jushuo/shared'

const mocks = vi.hoisted(() => ({
  callWxApi: vi.fn(),
  env: { WX_SEARCH_PUSH_MODE: 'off' as 'off' | 'test' | 'live' },
}))

vi.mock('./wx-access-token', () => ({ callWxApi: mocks.callWxApi }))
vi.mock('../env', () => ({ env: mocks.env }))
vi.mock('../db', () => ({ db: {} }))

import {
  WX_SEARCH_SUBMIT_URL,
  explainWxSearchError,
  submitWxSearchPages,
  wxSearchAutoMode,
} from './wx-search'

describe('微信搜一搜内容接入 · 服务端', () => {
  beforeEach(() => {
    mocks.callWxApi.mockReset()
    mocks.env.WX_SEARCH_PUSH_MODE = 'off'
  })

  it('调用官方 wxaapi_submitpages；每批最多 100 页，跨多批累计成功数', async () => {
    const pages = Array.from({ length: 205 }, (_, i) =>
      wxSearchPageOf(
        { id: 'a' + i, text: 'Sentence ' + i, translation: '译文 ' + i },
        { mode: 'test', nowSec: 1798761600 },
      ),
    )
    mocks.callWxApi.mockResolvedValue({ errcode: 0, errmsg: 'ok' })
    const result = await submitWxSearchPages(pages, 'test')
    expect(result).toEqual({ pushed: 205, batches: 3 })
    expect(mocks.callWxApi).toHaveBeenCalledTimes(3)
    expect(mocks.callWxApi.mock.calls[0]?.[0]).toBe(WX_SEARCH_SUBMIT_URL)
    expect((mocks.callWxApi.mock.calls[0]?.[1] as { pages: unknown[] }).pages).toHaveLength(100)
    expect((mocks.callWxApi.mock.calls[2]?.[1] as { pages: unknown[] }).pages).toHaveLength(5)
    expect(mocks.callWxApi.mock.calls[0]?.[2]).toBeUndefined()
  })

  it('成功时也保留微信接口的原始错误码，并把 108003 翻成未获内容接入资格的提示', async () => {
    mocks.callWxApi.mockRejectedValueOnce(
      new Error('微信接口失败（https://api.weixin.qq.com/wxa/search/wxaapi_submitpages）：108003 permission denied | body={"pages":[]}'),
    )
    await expect(
      submitWxSearchPages(
        [wxSearchPageOf({ id: 'a', text: 'Hello', translation: '你好' }, { mode: 'live' })],
        'live',
      ),
    ).rejects.toThrow(/108003 permission denied/)
    expect(explainWxSearchError(new Error('108003 permission denied'))).toContain('内容接入未获权限')
    expect(explainWxSearchError(new Error('85091 search status was turned off'))).toContain('搜索开关被关闭')
    expect(explainWxSearchError(new Error('40211 invalid scope_data'))).toContain('数据结构校验失败')
  })

  it('errcode=0 但带 scope_data_errmsg（AppID 暂不允许推送）也必须按失败处理', async () => {
    mocks.callWxApi.mockResolvedValueOnce({
      errcode: 0,
      errmsg: 'ok',
      scope_data_errmsg: '该 appid 暂不允许推送数据',
    })
    await expect(
      submitWxSearchPages(
        [wxSearchPageOf({ id: 'a', text: 'Hello', translation: '你好' }, { mode: 'test' })],
        'test',
      ),
    ).rejects.toThrow(/当前 AppID 暂未获得内容接入推送权限/)
  })

  it('自动推送模式默认 off；test / live 原样返回', () => {
    expect(wxSearchAutoMode()).toBeNull()
    mocks.env.WX_SEARCH_PUSH_MODE = 'test'
    expect(wxSearchAutoMode()).toBe('test')
    mocks.env.WX_SEARCH_PUSH_MODE = 'live'
    expect(wxSearchAutoMode()).toBe('live')
  })
})
