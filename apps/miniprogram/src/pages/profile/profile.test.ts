import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (p: string) => readFileSync(p, 'utf-8')
const WXML = read(DIR + 'profile.wxml')
const TS = read(DIR + 'profile.ts')
const JSON_CONF = read(DIR + 'profile.json')
const WXML_NO_COMMENTS = WXML.replace(/<!--[\s\S]*?-->/g, '')

/**
 * 个人主页（prd §7.10，2026-12-25 设计稿 v3）
 * —— 公开 performance 名片：关注、近 7 日表现、概要三卡、CEFR 参与统计。
 */
describe('个人主页 · 2026-12-25 设计稿', () => {
  it('显示近 7 日表现、概要三卡与 CEFR 参与统计', () => {
    expect(WXML_NO_COMMENTS).toContain('{{copy.last7Days}}')
    expect(WXML_NO_COMMENTS).toContain('weekChart.segments')
    expect(WXML_NO_COMMENTS).toContain('{{conqueredCount}}')
    expect(WXML_NO_COMMENTS).toContain('{{pointsMain}}')
    expect(WXML_NO_COMMENTS).toContain('{{streakDays}}')
    expect(WXML_NO_COMMENTS).toContain('wx:for="{{levelRows}}"')
    expect(TS).toContain('buildWeekChart(p.weekly)')
    expect(TS).toContain('buildLevelRows(p.levelStats)')
  })

  it('不把私有的账户余额和旧口径搬上主页', () => {
    for (const word of ['饼干', '能量', '挑战回合']) {
      expect(WXML_NO_COMMENTS, word + ' 不该出现在个人主页').not.toContain(word)
    }
    expect(TS).not.toContain('cookieRows')
  })

  it('访客主页显示关注；关注切换走 onFollowTap', () => {
    expect(WXML_NO_COMMENTS).toContain('wx:elif="{{showFollowButton}}"')
    expect(WXML_NO_COMMENTS).toContain('isFollowing ? copy.followed : copy.follow')
    expect(WXML_NO_COMMENTS).toContain('bindtap="onFollowTap"')
    expect(TS).toContain('showFollowButton: !p.isSelf')
    expect(TS).toContain('followUser(this.viewId)')
    expect(TS).toContain('unfollowUser(this.viewId)')
  })

  it('本人主页不显示关注，显示分享按钮；菜单只对本人开放', () => {
    expect(WXML_NO_COMMENTS).toContain('wx:if="{{showShareButton}}"')
    expect(WXML_NO_COMMENTS).toContain('open-type="share"')
    expect(TS).toContain('showShareButton: p.isSelf')
    expect(TS).toContain('onShareAppMessage()')
    expect(TS).toContain('onShareTimeline()')
    expect(TS).toContain("'/pages/profile/profile?u=' + this.viewId")
    expect(TS).toContain('wx.hideShareMenu?.()')
    expect(TS).toContain("wx.showShareMenu?.({ menus: ['shareAppMessage', 'shareTimeline'] })")
    expect(JSON_CONF).toContain('"enableShareAppMessage":true')
    expect(JSON_CONF).toContain('"enableShareTimeline":true')
  })

  it('分享和关注按钮是同一个宽度限制（136rpx），关注 / 粉丝不折行', () => {
    const buttonWidths = WXML_NO_COMMENTS.match(/w-\[136rpx\]/g) ?? []
    expect(buttonWidths.length).toBeGreaterThanOrEqual(2)
    // 原生 button 的默认宽度会压过普通 class；宽度必须直接内联在 button 自己身上
    expect(WXML_NO_COMMENTS).toContain(
      'style="width:136rpx !important;max-width:136rpx !important;min-width:0 !important;flex:none;padding:0 !important;margin:0 !important;"',
    )
    expect(WXML_NO_COMMENTS).toContain(
      'shrink-0 whitespace-nowrap text-xs leading-tight text-page-on/50">{{copy.follow}}',
    )
    expect(WXML_NO_COMMENTS).toContain(
      'shrink-0 whitespace-nowrap text-xs leading-tight text-page-on/50">{{copy.fans}}',
    )
  })

  it('个人简介在页面尾部，有内容才渲染；空白等同没有', () => {
    expect(TS).toContain("bioText: (p.bio ?? '').trim()")
    expect(WXML_NO_COMMENTS).toContain('wx:if="{{bioText}}"')
    expect(WXML_NO_COMMENTS).toContain('>{{bioText}}</text>')
    expect(WXML_NO_COMMENTS).toContain('>{{copy.bio}}</text>')
    const introAt = WXML_NO_COMMENTS.indexOf('{{bioText}}</text>')
    const levelsAt = WXML_NO_COMMENTS.indexOf('wx:for="{{levelRows}}"')
    expect(introAt).toBeGreaterThan(levelsAt)
  })
})
