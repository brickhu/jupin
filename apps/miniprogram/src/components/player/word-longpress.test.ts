import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const TS = readFileSync(
  fileURLToPath(new URL('./player.ts', import.meta.url)),
  'utf-8',
)

/**
 * 长按词块 = 弹词典 + 轻震。
 * ⚠️ 只守"长按这条路径"：confirm 态单击也走 wordtap，但不应震动。
 */
describe('长按单词', () => {
  it('长按触发 wordtap 前发一次 light 震动', () => {
    expect(TS).toContain('onWordLongPress')
    expect(TS).toContain("wx.vibrateShort({ type: 'light' })")
    expect(TS).toContain("triggerEvent('wordtap'")
  })
})
