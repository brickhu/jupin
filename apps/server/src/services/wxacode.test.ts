import { describe, expect, it } from 'vitest'

import { wxacodePathOf } from './wxacode'

/**
 * ⚠️ 这个字符串是**二维码契约**：分享卡上的码扫出来就是它。
 *    改了它 = 回流弹层拿不到参与 id / 导航自动播了 —— 两件都是用户可见的行为。
 */
describe('wxacodePathOf —— 分享卡小程序码的 path', () => {
  it('participation + autoplay=false，且是真实页面路径（pages 复数）', () => {
    expect(wxacodePathOf('0123456789abcdef01234567')).toBe(
      'pages/index/index?participation=0123456789abcdef01234567&autoplay=false',
    )
  })

  it('id 原样拼进去（调用方负责先校验 24 位十六进制）', () => {
    expect(wxacodePathOf('ffffffffffffffffffffffff')).toContain(
      'participation=ffffffffffffffffffffffff&autoplay=false',
    )
  })

  it('⚠️ 码里不带语音授权（录音默认不公开）', () => {
    expect(wxacodePathOf('0123456789abcdef01234567')).not.toContain('voice=')
  })
})
