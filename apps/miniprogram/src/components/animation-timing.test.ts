import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const UNO = readFileSync(fileURLToPath(new URL('../../uno.config.mjs', import.meta.url)), 'utf-8')

/**
 * ⭐ 用户调过的动画节奏：通知未读闪烁与"呼吸"动画都放慢，避免抢眼。
 *    这些时长只在 uno.config.mjs 定义一次，组件只写 animate-*。
 */
describe('动画节奏', () => {
  it('通知未读闪烁放慢到 2.4s', () => {
    expect(UNO).toContain("uv-blink 2.4s steps(2, start) infinite")
  })

  it('底部光与待确认胶囊的呼吸放慢', () => {
    expect(UNO).toContain('np-glow-breathe 4.2s ease-in-out infinite')
    expect(UNO).toContain('dock-ai-breathe 2.4s ease-in-out infinite')
  })
})
