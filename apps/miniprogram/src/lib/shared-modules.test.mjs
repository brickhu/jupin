import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * ⭐⭐ **守：有模块级状态的库必须"只有一份"**（用户 2026-12-05「全局控制不了」）。
 *
 * ⚠️⚠️ 背景：esbuild 默认把每个入口（页面/组件）连同它 import 的库**内联**进去。
 *    `lib/player` 持有播放器状态、`lib/audio/play` 持有 InnerAudioContext 单例 ——
 *    一旦被内联，`nav-bar` 调用的 `enterOverlay()` 作用在**它自己那份**上，
 *    首页那份收不到 ⇒ "浮层开着、声音照放"，而**类型检查、构建、测试全绿**。
 *
 * ⇒ 判据（构建产物级）：`dist/pages/**` 与 `dist/components/**` 里**不许出现**
 *    这些库的源码标记，必须是 `require('../../lib/xxx.js')`。
 */
const DIST = new URL('../../dist/', import.meta.url).pathname
/** 这些库的源码里独有的一行标记（出现在别的产物里 = 被内联了） */
const MARKS = {
  'lib/player': 'player 状态机',
  'lib/audio/play': 'InnerAudioContext',
}

function walkJs(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) walkJs(p, out)
    else if (p.endsWith('.js')) out.push(p)
  }
  return out
}

describe('模块级状态只许一份', () => {
  it('dist/ 存在（先构建）', () => {
    expect(walkJs(join(DIST, 'pages')).length).toBeGreaterThan(3)
  })

  it('⭐ pages/ 与 components/ 里不许内联 lib/player 与 lib/audio/play', () => {
    const entries = [...walkJs(join(DIST, 'pages')), ...walkJs(join(DIST, 'components'))]
    const bad = []
    for (const f of entries) {
      const src = readFileSync(f, 'utf-8')
      for (const [lib, mark] of Object.entries(MARKS)) {
        if (lib === 'lib/player' && src.includes('function playTrack(')) bad.push(`${f} 内联了 ${lib}`)
        if (lib === 'lib/audio/play' && src.includes('createInnerAudioContext(') && src.includes('let audio = null')) {
          bad.push(`${f} 内联了 ${lib}`)
        }
      }
    }
    expect(bad).toEqual([])
  })
})
