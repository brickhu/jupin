import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../', import.meta.url))
const files: string[] = []
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (name.endsWith('.wxss')) files.push(p)
  }
}
walk(SRC)

/**
 * ⭐ 主题派生值（spacing / font / radius 的 calc）必须写在 WXML 的任意值类里，
 *    不能藏回组件 WXSS 的中间层。
 * ⚠️ 唯一例外：safe-area 双声明（constant/env）本身在 WXSS 里，允许同一行带 calc。
 */
describe('派生值只在 WXML', () => {
  it('⭐ WXSS 里不许再出现主题派生的 calc（safe-area 例外）', () => {
    const bad: string[] = []
    for (const p of files) {
      for (const line of readFileSync(p, 'utf8').split('\n')) {
        if (!/calc\(var\(--colors-(space|font|radius)-/.test(line)) continue
        if (/safe-area-inset-bottom/.test(line)) continue
        bad.push(relative(SRC, p) + ': ' + line.trim())
      }
    }
    expect(bad, '派生值又躲回 WXSS 了').toEqual([])
  })
})
