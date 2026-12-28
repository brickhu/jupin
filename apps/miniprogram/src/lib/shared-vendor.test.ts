import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as shared from '@jushuo/shared'
import * as vendor from './shared-vendor'

/**
 * ⭐⭐ 守 `lib/shared-vendor.ts` 的导出表与小程序真实 import 一致。
 *
 * ⚠️ 为什么需要它：`@jushuo/shared` 的 import 在构建时被统一改写成
 *    `require('lib/shared-vendor.js')`。如果这里漏导出一个运行时符号，
 *    tsc 看的是 shared 源码、构建也不报错，运行时才变成 undefined ——
 *    这类“静默失效”必须在校验阶段拦住。
 */
const SRC = fileURLToPath(new URL('..', import.meta.url))

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) out.push(p)
  }
  return out
}

function importedNames(): Set<string> {
  const names = new Set<string>()
  for (const file of walk(SRC)) {
    if (file.endsWith('/lib/shared-vendor.ts')) continue
    const src = readFileSync(file, 'utf8')
    const collect = (spec: string) => {
      for (const raw of spec.split(',')) {
        const part = raw.trim()
        if (!part || /^type\s/.test(part)) continue
        names.add(part.split(/\s+as\s+/)[0]!.trim())
      }
    }
    for (const m of src.matchAll(/import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['"]@jushuo\/shared['"]/g)) {
      if (/^import\s+type\s/.test(m[0])) continue
      collect(m[1]!)
    }
    for (const m of src.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['"]@jushuo\/shared['"]/g)) {
      if (/^export\s+type\s/.test(m[0])) continue
      collect(m[1]!)
    }
  }
  return names
}

describe('shared-vendor 只导出小程序真正用到的运行时符号', () => {
  it('真实 import 里没有 `export *` 或命名空间 import（否则下面的对账会漏）', () => {
    const bad: string[] = []
    for (const file of walk(SRC)) {
      if (file.endsWith('/lib/shared-vendor.ts')) continue
      const src = readFileSync(file, 'utf8')
      if (/export\s+\*\s+from\s+['"]@jushuo\/shared['"]/.test(src)) bad.push(`${file}: export *`)
      if (/import\s+\*\s+as\s+\w+\s+from\s+['"]@jushuo\/shared['"]/.test(src)) bad.push(`${file}: import * as`)
    }
    expect(bad).toEqual([])
  })

  it('⭐ vendor 导出集合 === 小程序用到的 shared 运行时导出集合', () => {
    const sharedRuntime = shared as Record<string, unknown>
    const usedRuntime = [...importedNames()].filter(
      (name) => name in sharedRuntime && sharedRuntime[name] !== undefined,
    )
    const vendorKeys = Object.keys(vendor).filter((k) => k !== 'default' && k !== '__esModule')
    expect(vendorKeys.sort()).toEqual(usedRuntime.sort())
  })
})
