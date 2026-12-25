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
    expect(WXML_NO_COMMENTS).toContain('近 7 日表现')
    expect(WXML_NO_COMMENTS).toContain('weekChart.segments')
    expect(WXML_NO_COMMENTS).toContain('{{conqueredCount}}')
    expect(WXML_NO_COMMENTS).toContain('{{pointsMain}}')
    expect(WXML_NO_COMMENTS).toContain('{{streakDays}}')
    expect(WXML_NO_COMMENTS).toContain('wx:for="{{levelRows}}"')
    expect(TS).toContain('buildWeekChart(p.weekly)')
    expect(TS).toContain('buildLevelRows(p.levelStats)')
  })

  it('不把私有的账户余额和旧口径搬上主页', () => {
    for (const word of ['饼干', '能量', '挑战回合', '分享']) {
      expect(WXML_NO_COMMENTS, word + ' 不该出现在个人主页').not.toContain(word)
    }
    expect(JSON_CONF).not.toContain('enableShareAppMessage')
    expect(JSON_CONF).not.toContain('enableShareTimeline')
    expect(TS).not.toContain('onShareAppMessage')
    expect(TS).not.toContain('cookieRows')
  })

  it('关注：本人不画按钮；按钮切换走 onFollowTap', () => {
    expect(WXML_NO_COMMENTS).toContain('wx:if="{{showFollowButton}}"')
    expect(WXML_NO_COMMENTS).toContain("isFollowing ? '已关注' : '关注'")
    expect(WXML_NO_COMMENTS).toContain('bindtap="onFollowTap"')
    expect(TS).toContain('showFollowButton: !p.isSelf')
    expect(TS).toContain('followUser(this.viewId)')
    expect(TS).toContain('unfollowUser(this.viewId)')
  })
})
