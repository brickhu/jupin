import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const PLAYER = readFileSync(DIR + 'player.wxml', 'utf-8')
const ACTIONS = readFileSync(DIR + '../player-actions/player-actions.wxml', 'utf-8')

/** 首页 player 里所有交互按钮都必须走统一 ui-button（B57）；蒙层 / 整卡点击不算按钮 */
describe('player 按钮统一走 ui-button', () => {
  it('底部 / confirm 的按钮全部 bind:press，不再手写可点 view', () => {
    const handlers = [
      'onRecord',
      'onOpenPending',
      'onOpenBest',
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
})
