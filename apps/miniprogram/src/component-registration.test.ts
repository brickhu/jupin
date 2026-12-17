import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * ⭐⭐ 守「wxml 里用了某组件，却忘了在 usingComponents 里注册」这一类静默空白。
 *
 * ⚠️⚠️ 真实事故：B128 能量页改版把商品图换成 <ui-icon>，但 energy.json 仍只注册了
 *    nav-bar ⇒ 道具图 / 余额环图标 / 帮助问号在真机上全是空的，编译和测试却都不报错
 *    （用户 2026-12-17 报的）。cookies 页也漏了同一个注册。
 *    ⇒ 判据：wxml 里出现的每个带连字符的自定义组件标签，必须在同目录 json 的
 *      usingComponents 或 app.json 的全局 usingComponents 里登记。
 */

const SRC = fileURLToPath(new URL('./', import.meta.url))

const appJson = JSON.parse(readFileSync(SRC + 'app.json', 'utf-8')) as {
  usingComponents?: Record<string, string>
}
const GLOBAL_COMPONENTS = new Set(Object.keys(appJson.usingComponents ?? {}))

/** 小程序内置、但名字也带连字符的组件 —— 不是自定义组件，不需要注册 */
const BUILTIN = new Set(['scroll-view', 'swiper-item', 'rich-text'])

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.wxml')) out.push(p)
  }
  return out
}

/** 这个 wxml 用到的带连字符标签（去掉注释 —— 注释里的示例标签不算） */
function tagsIn(file: string): string[] {
  const text = readFileSync(file, 'utf-8').replace(/<!--[\s\S]*?-->/g, '')
  const tags = new Set<string>()
  for (const m of text.matchAll(/<([a-z][a-z0-9-]*)/g)) {
    const tag = m[1]
    if (tag && tag.includes('-')) tags.add(tag)
  }
  return [...tags]
}

describe('WXML 用到的自定义组件必须注册（usingComponents）', () => {
  const files = walk(SRC)

  it('每个带连字符的组件标签都在本页 json 或 app.json 里登记', () => {
    const missing: string[] = []
    for (const f of files) {
      const jsonPath = f.replace(/\.wxml$/, '.json')
      let own: Record<string, string> = {}
      try {
        const parsed = JSON.parse(readFileSync(jsonPath, 'utf-8')) as {
          usingComponents?: Record<string, string>
        }
        own = parsed.usingComponents ?? {}
      } catch {
        /* 缺 json 的，所有标签都会落入「未登记」被照出来 */
      }
      const declared = new Set([...GLOBAL_COMPONENTS, ...Object.keys(own)])
      for (const tag of tagsIn(f)) {
        if (BUILTIN.has(tag)) continue
        if (!declared.has(tag)) missing.push(relative(SRC, f) + ' → <' + tag + '>')
      }
    }
    expect(missing, '这些组件没注册 ⇒ 小程序里只会渲染成空白：').toEqual([])
  })
})
