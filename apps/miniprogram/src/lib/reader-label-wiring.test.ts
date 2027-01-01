import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const STATS = read('./stats.ts')
const STORE = read('./store.ts')
const CLIENT = read('./api/client.ts')
const CONTROLLER = read('../pages/index/player-controller.ts')
const PLAY_ITEM_INFO = read('../components/player/play-item-info.ts')
const PLAYER = read('../components/player/player.ts')
const PEOPLE = read('../components/player-people/player-people.wxml')

/** `飞等N人参与` 的数据链路（prd §7.1c）：已加入才拉、随统计并行、不落盘、进 player */
describe('关注者点名链路', () => {
  it('客户端：批量鉴权接口 + 与参与统计并行拉；未加入不调；并发去重', () => {
    expect(CLIENT).toContain("'/api/user/followee-readers?ids='")
    expect(STATS).toContain('withFolloweeNames')
    expect(STATS).toContain('ensureFolloweeNames(articleIds)')
    expect(STATS).toContain('if (!me.hasJoined()) return true')
    expect(STATS).toContain('fetchFolloweeReaders')
    expect(STATS).toContain('createStatsBatcher')
    expect(STATS).toContain('inflight.get(id)')
    expect(STATS).toContain('me.applyFolloweeNames(items)')
    expect(STATS).toContain("opts.withFolloweeNames === true ? ensureFolloweeNames(articleIds) : Promise.resolve(true)")
    expect(CONTROLLER).toContain('ensureStats([articleId], { withFolloweeNames: needFollowee })')
    expect(read('./play-item.ts')).toContain('ensureStats([id], { withFolloweeNames })')
  })

  it('会话级按观看者：store 有映射，但不写进 storage、清身份时清掉', () => {
    expect(STORE).toContain('followeeNames: Record<string, string[]>')
    expect(STORE).toContain('export function getFolloweeNames(')
    expect(STORE).toContain('export function applyFolloweeNames(')
    expect(STORE).toContain('slice(0, 1)')
    expect(STORE).toContain('delete snapshot.followeeNames')
    expect(STORE).toContain('userInfo: null, participation: {}, followeeNames: {}')
  })

  it('进入 PlayItemStats，由 reader-label 生成文案（模板不再写死 N人读）', () => {
    expect(CONTROLLER).toContain('followeeNames: me.getFolloweeNames(id)')
    expect(PLAY_ITEM_INFO).toContain('followeeNames: Array.isArray(stats.followeeNames)')
    expect(PLAYER).toContain('readerLabelOf(participants, info.stats.followeeNames)')
    expect(PLAYER).not.toContain('人读')
    expect(PEOPLE).not.toContain('人读')
  })
})
