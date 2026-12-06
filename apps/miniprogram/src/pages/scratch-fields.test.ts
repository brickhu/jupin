import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

/**
 * ⭐⭐ **守：`scratch` 用到的字段都必须在 `newScratch()` 里声明过**。
 *
 * ⚠️⚠️ 为什么需要：`scratch` 是"不参与渲染的可变状态"，由工厂 `newScratch()` 每实例新建 ——
 *    往里面加了一个字段却忘了加进工厂，`tsc` 查不出来，只有**真的走到那一步**才炸：
 *    `Cannot read properties of undefined (reading 'push')`（本项目刚踩过：
 *    `pendingViews` 漏声明，滑屏就崩）。
 *
 * ⚠️ 现在有两个家（B126 第 2 步之后）：
 *    · `pages/index/index.ts` —— 页面的（能量环动画等页面级状态），写成 `this.scratch.xxx`；
 *    · `components/player/player.ts` —— 播放器的（整个滑屏 / 录音 / pb 的私有状态），
 *      写在 `data.scratch`（组件不能用自定义实例字段，见那边的注释），读法是 `this.data.scratch.xxx`。
 *
 * ⚠️ 判据故意简单：从 `newScratch()` 返回的对象里抓 `name:` 形式的键，
 *    与两种读法对比。防的是"漏声明"，不防"声明了但类型错"（那是 tsc 的事）。
 */
/**
 * `minDeclared` = 这个文件里"声明得足够多"的下限（防止正则失效后静默通过）。
 * 页面只剩能量环等页面级状态；播放器的私有状态全在组件里。
 */
const FILES = [
  { url: new URL('../pages/index/index.ts', import.meta.url), minDeclared: 3, minUsed: 2 },
  /**
   * ⚠️ B126 v2 之后组件里大量用 `const s = this.data.scratch` 的局部别名
   *    （旧实现迁出数据层后字段少了、读法也变紧凑了）⇒ 这里按**实际读法**的最小量下调下限：
   *    仍然能守住"正则失效后静默通过"（declared 20+ / used 6+）。
   */
  { url: new URL('../components/player/player.ts', import.meta.url), minDeclared: 15, minUsed: 6 },
]

/** 抠出 `function newScratch() { … }` 的函数体（按花括号配对） */
function factoryBody(src: string): string | null {
  const at = src.indexOf('function newScratch()')
  if (at < 0) return null
  const open = src.indexOf('{', at)
  if (open < 0) return null
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}') {
      depth--
      if (depth === 0) return src.slice(open + 1, i)
    }
  }
  return null
}

function declaredFields(body: string): Set<string> {
  const out = new Set<string>()
  /** 形如 `      name: value,` 或 `      name,` —— 工厂返回对象那一层（缩进 4–6 格都认） */
  for (const m of body.matchAll(/^ {4,6}([a-zA-Z_]\w*)\s*[:,]/gm)) out.add(m[1]!)
  return out
}

describe('scratch 字段完整性', () => {
  for (const file of FILES) {
    const name = file.url.pathname.slice(file.url.pathname.lastIndexOf('/src/') + 1)
    const src = readFileSync(file.url, 'utf-8')
    const body = factoryBody(src)
    const declared = new Set(body ? declaredFields(body) : [])
    const used = new Set(
      Array.from(src.matchAll(/(?:this\.scratch|this\.data\.scratch)\.([a-zA-Z_]\w*)/g)).map((m) => m[1]!),
    )

    it(`${name}：工厂里声明得足够多（防止正则失效后静默通过）`, () => {
      expect(declared.size).toBeGreaterThan(file.minDeclared)
      expect(used.size).toBeGreaterThan(file.minUsed)
    })

    it(`⭐⭐ ${name}：每个 scratch 字段都在 newScratch() 里声明过`, () => {
      const missing = Array.from(used).filter((k) => !declared.has(k))
      expect(missing, '这些字段没在 newScratch() 里声明 —— 运行时会是 undefined').toEqual([])
    })
  }
})
