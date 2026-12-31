import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * ⭐ **分包边界守卫**（2026-12-31 真机 / 模拟器踩到）：
 *    主包（app.ts / lib/*）引用分包模块（如 `pages/me/lib/ad-energy`）时，
 *    打包能过、单测能过，但模拟器启动直接报
 *    `module 'pages/me/lib/ad-energy.js' is not defined` —— 小程序运行时主包
 *    根本加载不到分包文件。所以「主包 / 其他分包 → 某个分包」的运行时代码引用一律禁止。
 *
 * ⚠️ 只查相对路径的**值**引用（type-only 编译后会被擦掉）；跨分包的纯类型 import 不拦。
 */

const SRC = fileURLToPath(new URL('.', import.meta.url))
const app = JSON.parse(readFileSync(new URL('./app.json', import.meta.url), 'utf-8')) as {
  subpackages?: { root: string }[]
}
const SUB_ROOTS = (app.subpackages ?? []).map((p) => p.root.replace(/\/$/, ''))

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

function subpackageOf(relPosix: string): string | null {
  for (const root of SUB_ROOTS) {
    if (relPosix === root || relPosix.startsWith(root + '/')) return root
  }
  return null
}

describe('小程序分包边界', () => {
  it('主包 / 其他分包不引用某个分包的运行时代码（否则启动报 module ... is not defined）', () => {
    const bad: string[] = []
    const files = walk(SRC).filter(
      (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.d.ts'),
    )
    for (const file of files) {
      const rel = relative(SRC, file).split(sep).join('/')
      const fromSub = subpackageOf(rel)
      const src = readFileSync(file, 'utf-8')
      const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true)
      const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
          const typeOnly = ts.isImportDeclaration(node)
            ? (node.importClause?.isTypeOnly ?? false)
            : node.isTypeOnly
          const specNode = node.moduleSpecifier
          if (!typeOnly && specNode && ts.isStringLiteral(specNode) && specNode.text.startsWith('.')) {
            const target = relative(SRC, resolve(dirname(file), specNode.text)).split(sep).join('/')
            const targetSub = subpackageOf(target)
            if (targetSub && targetSub !== fromSub) bad.push(`${rel} → ${target}`)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(bad, '主包 / 其他分包不能 require 分包模块；把共享纯逻辑移到主包 lib/').toEqual([])
  })

  it('待补队列在主包 lib，app.ts 与分包共用同一份', () => {
    const pending = readFileSync(new URL('./lib/ad-pending.ts', import.meta.url), 'utf-8')
    expect(pending).toContain("from './ad-pending-store'")
    expect(pending).not.toContain('pages/me')
    const store = readFileSync(new URL('./lib/ad-pending-store.ts', import.meta.url), 'utf-8')
    expect(store).toContain("'ad_energy_pending'")
  })
})
