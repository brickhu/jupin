import fs from 'node:fs'
import { describe, expect, it } from 'vitest'

import { wxacodePathOf, wxacodePathOfArticle } from './wxacode'

const SRC = fs.readFileSync(new URL('./wxacode.ts', import.meta.url), 'utf8')

/**
 * ⚠️ 这个字符串是**二维码契约**：分享卡上的码扫出来就是它。
 *    改了它 = 回流弹层拿不到参与 id / 导航自动播了 —— 两件都是用户可见的行为。
 */
describe('wxacodePathOf —— 分享卡小程序码的 path', () => {
  it('默认只有 participation（带它就不自动播）；真实页面路径（pages 复数）', () => {
    expect(wxacodePathOf('0123456789abcdef01234567')).toBe(
      'pages/index/index?participation=0123456789abcdef01234567',
    )
    expect(wxacodePathOf('0123456789abcdef01234567')).not.toContain('autoplay')
  })

  it('id 原样拼进去（调用方负责先校验 24 位十六进制）', () => {
    expect(wxacodePathOf('ffffffffffffffffffffffff')).toContain(
      'participation=ffffffffffffffffffffffff',
    )
  })

  it('带语音分享：码里多一个 audio=true', () => {
    expect(wxacodePathOf('0123456789abcdef01234567', true)).toContain('&audio=true')
    expect(wxacodePathOf('0123456789abcdef01234567')).not.toContain('audio=')
  })

  it('⭐ 小程序码是透明底 PNG（卡片上不要白底）', () => {
    expect(SRC).toContain('is_hyaline: true')
  })
})

/**
 * ⭐ 金句卡的小程序码（prd §7.11b）：扫码回到首页并**锁到这一句**。
 *    ⚠️ 与战绩卡那条语义不同：这里没有 participation，也就不弹回流浮层。
 */
describe('wxacodePathOfArticle —— 金句卡小程序码的 path', () => {
  it('只有 articleId（真实页面路径，不带前导斜杠）', () => {
    expect(wxacodePathOfArticle('0123456789abcdef')).toBe(
      'pages/index/index?articleId=0123456789abcdef',
    )
  })

  it('不带 participation / audio：金句卡与战绩卡是两套地址', () => {
    expect(wxacodePathOfArticle('0123456789abcdef')).not.toContain('participation=')
    expect(wxacodePathOfArticle('0123456789abcdef')).not.toContain('audio=')
  })
})
