import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const PLAYER = readFileSync(DIR + 'player.wxml', 'utf-8')
const PLAYER_TS = readFileSync(DIR + 'player.ts', 'utf-8')
const ACTIONS = readFileSync(DIR + '../player-actions/player-actions.wxml', 'utf-8')

/** 首页 player 里所有交互按钮都必须走统一 ui-button（B57）；蒙层 / 整卡点击不算按钮 */
describe('player 按钮统一走 ui-button', () => {
  it('底部 / confirm 的按钮全部 bind:press，不再手写可点 view', () => {
    const handlers = [
      'onRecord',
      'onOpenPending',
      'onOpenBest',
      'onOpenShareBest',
      'onRetrySentence',
      'onRecStop',
      'onRecSubmit',
      'onRecDiscard',
      'onRecRedo',
      'onConfirm',
    ]
    for (const h of handlers) {
      expect(PLAYER, h).toContain(`bind:press="${h}"`)
      expect(PLAYER, h).not.toMatch(new RegExp(`<(view|button)[^>]*\\b(bindtap|catchtap)="${h}"`))
    }
    expect(PLAYER).toContain('size="104rpx"')
    expect(PLAYER).not.toContain('variant="outline"')
    expect(PLAYER).toContain('variant="glass"')
  })

  it('句子屏右侧收藏 / 分享 / 详情也走 ui-button onlyIcon', () => {
    expect(ACTIONS).toContain('<ui-button')
    expect(ACTIONS).toContain('onlyIcon')
    for (const h of ['onFav', 'onShare', 'onDetail']) {
      expect(ACTIONS, h).toContain(`bind:press="${h}"`)
      expect(ACTIONS, h).not.toMatch(new RegExp(`<(view|button)[^>]*\\b(bindtap|catchtap)="${h}"`))
    }
  })

  it('⭐ 浏览态已参与胶囊的分享按钮独立可点（24×24px），不触发整颗胶囊的 onOpenBest', () => {
    expect(PLAYER).toContain('bind:press="onOpenShareBest"')
    expect(PLAYER).toContain('icon="local:share"')
    expect(PLAYER).toContain('size="24px"')
    expect(PLAYER).toContain('onlyIcon')
    // 分享按钮是内层 ui-button（自带 catchtap）：不会冒泡触发外层 onOpenBest 的 press
    expect(PLAYER).toContain('bind:press="onOpenBest"')
    expect(PLAYER_TS).toContain("emitStateChange({ kind: 'shareBest'")
  })

  it('⭐ 浏览态胶囊文案：左侧「最佳：」，右侧 No.N（不带总人数），与分享按钮 8px', () => {
    expect(PLAYER).toContain('{{copy.bestPrefix}}')
    expect(PLAYER).not.toContain('最高分：')
    expect(PLAYER).toContain('{{dockRankText}}')
    expect(PLAYER).not.toContain('dockRankTotal')
    expect(PLAYER).toContain('gap-2')
    expect(PLAYER_TS).toContain("'No.' + rank")
    expect(PLAYER_TS).not.toContain('dockRankTotal')
  })
})
