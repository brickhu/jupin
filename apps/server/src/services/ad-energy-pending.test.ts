import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const SERVICE = read('./ad-energy.ts')
const EVENTS = read('./ad-events.ts')
const NOTIFICATIONS = read('./notifications.ts')
const SCHEMA = read('../db/schema.ts')
const CRON = read('../routes/cron.ts')
const USER = read('../routes/user.ts')
const MIGRATION = read('../../drizzle/0112_ad_energy_pending_and_events.sql')

/**
 * ⭐ 看广告补能量（prd §7.7）的失败与补偿：
 *    · 太近 → 服务端记待补（pending），不再直接丢掉；
 *    · 待补由 cron 自动补发，真发了能量就发一条站内系统通知；
 *    · 客户端按阶段 + 错误码上报失败，服务端分类落库。
 */
describe('广告能量待补发与到账通知', () => {
  it('最小间隔不是丢弃：受理成待补、返回 pending: true', () => {
    expect(SERVICE).toContain('adRewardClaims')
    expect(SERVICE).toContain('pending: true')
    expect(SERVICE).toContain('.insert(adRewardClaims).ignore()')
  })

  it('待补由 cron 自动补发，并给到账用户发 energy 系统通知', () => {
    expect(SERVICE).toContain('export async function processPendingAdRewards(')
    expect(SERVICE).toContain("kind: 'energy'")
    expect(SERVICE).toContain('targetKey: row.requestId')
    expect(SERVICE).toContain('isNull(adRewardClaims.grantedAt)')
    expect(CRON).toContain('processPendingAdRewards()')
    expect(CRON).toContain('adRewards')
  })

  it('系统通知没有 actor：列表里 actor=null，落库用收件人占位', () => {
    expect(NOTIFICATIONS).toContain('def.system === true')
    expect(NOTIFICATIONS).toContain('actorId: system ? recipientId : input.actorId!')
    expect(NOTIFICATIONS).toContain('actor: system')
    expect(SCHEMA).toContain("mysqlTable('ad_reward_claims'")
    expect(SCHEMA).toContain("mysqlTable('ad_error_events'")
  })

  it('失败事件按阶段 + 错误码上报；服务端分类后落库', () => {
    expect(USER).toContain("path: '/ad-events'")
    expect(USER).toContain('recordAdError(userId, body)')
    expect(EVENTS).toContain('adErrorCategory(errCode ?? undefined)')
    expect(MIGRATION).toContain('CREATE TABLE `ad_error_events`')
    expect(MIGRATION).toContain('CREATE TABLE `ad_reward_claims`')
  })
})
