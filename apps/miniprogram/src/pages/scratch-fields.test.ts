import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

/**
 * ⭐⭐ **守：`this.scratch.xxx` 用到的字段都必须在 `newScratch()` 里声明过**。
 *
 * ⚠️⚠️ 为什么需要：`scratch` 是页面里"不参与渲染的可变状态"，而它现在由工厂
 *    `newScratch()` 每实例新建 —— 往页面里加了一个字段却忘了加进工厂，
 *    `tsc` 查不出来（`this` 是 any 型实例），只有**真的滑到那一屏**才炸：
 *    `Cannot read properties of undefined (reading 'push')`（本项目刚踩过：
 *    `pendingViews` 漏声明，滑屏就崩）。
 *
 * ⚠️ 判据故意简单：从 `newScratch()` 的返回对象里抓 `name:` 形式的键，
 *    与 `this.scratch.name` 的用法对比。防的是"漏声明"，不防"声明了但类型错"（那是 tsc 的事）。
 */
const FILE = new URL('./index/index.ts', import.meta.url)

function declaredFields(src: string): Set<string> {
  const start = src.indexOf('function newScratch()')
  if (start < 0) return new Set()
  const body = src.slice(start)
  const out = new Set<string>()
  /** 形如 `      name: value,` 或 `      name,` —— 只认工厂里那一层（缩进 6 格） */
  for (const m of body.matchAll(/^ {6}([a-zA-Z_]\w*)\s*[:,]/gm)) out.add(m[1]!)
  return out
}

describe('页面 scratch 字段完整性', () => {
  const src = readFileSync(FILE, 'utf-8')
  const declared = declaredFields(src)
  const used = new Set(Array.from(src.matchAll(/this\.scratch\.([a-zA-Z_]\w*)/g)).map((m) => m[1]!))

  it('工厂里声明得足够多（防止正则失效后静默通过）', () => {
    expect(declared.size).toBeGreaterThan(20)
    expect(used.size).toBeGreaterThan(10)
  })

  it('⭐⭐ 每个 this.scratch.xxx 都在 newScratch() 里声明过', () => {
    const missing = Array.from(used).filter((k) => !declared.has(k))
    expect(missing, '这些字段没在 newScratch() 里声明 —— 运行时会是 undefined').toEqual([])
  })
})
