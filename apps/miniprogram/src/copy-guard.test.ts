import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ts from 'typescript'
import { describe, expect, it } from 'vitest'

import { COPY, TERMS } from './copy/zh-CN'

const SRC = fileURLToPath(new URL('.', import.meta.url))
const CJK = /[\u4e00-\u9fa5]/

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

/**
 * 源文件 → 文案切片路径。与 `copy/zh-CN.ts` 的分组一一对应：
 * 页面 / 组件 = `<root>.<目录与文件名 camelCase>`；WXML 的 `copy` 取 `COPY.pages.xxx` 这一份。
 */
function namespaceOf(rel: string): string {
  const camel = (s: string) =>
    s
      .replace(/[-_]+(.)/g, (_, c: string) => c.toUpperCase())
      .replace(/[^a-zA-Z0-9]/g, '')
      .replace(/^./, (c) => c.toLowerCase())
  const segs = rel.replace(/\.(ts|wxml)$/, '').split('/')
  if (segs.length === 1) return camel(segs[0]!)
  const root = camel(segs[0]!)
  const rest = segs.slice(1)
  if (rest.length >= 2 && rest[rest.length - 1] === rest[rest.length - 2]) rest.pop()
  const name = rest
    .map(camel)
    .map((s, i) => (i === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1)))
    .join('')
  return root + '.' + name
}

function sliceAt(path: string): Record<string, unknown> | undefined {
  let cur: unknown = COPY
  for (const seg of path.split('.')) {
    if (!cur || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[seg]
  }
  return cur && typeof cur === 'object' ? (cur as Record<string, unknown>) : undefined
}

function insideConsole(node: ts.Node, sf: ts.SourceFile): boolean {
  let p: ts.Node | undefined = node
  while (p && p !== sf) {
    if (
      ts.isCallExpression(p) &&
      ts.isPropertyAccessExpression(p.expression) &&
      ts.isIdentifier(p.expression.expression) &&
      p.expression.expression.text === 'console'
    ) {
      return true
    }
    p = p.parent
  }
  return false
}

function insideImportOrType(node: ts.Node): boolean {
  let p: ts.Node | undefined = node.parent
  while (p) {
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isImportEqualsDeclaration(p)) return true
    if (ts.isTypeNode(p)) return true
    p = p.parent
  }
  return false
}

const allFiles = walk(SRC)
const wxmlFiles = allFiles.filter((f) => f.endsWith('.wxml') && !f.includes('/ui-kit/'))
const tsFiles = allFiles.filter(
  (f) =>
    f.endsWith('.ts') &&
    !f.endsWith('.test.ts') &&
    !f.endsWith('.d.ts') &&
    !f.includes('/ui-kit/') &&
    !f.endsWith('/copy/zh-CN.ts'),
)

/**
 * 非界面文案的显式例外：这三份是 GLSL 着色器源码，中文字符只出现在着色器注释里。
 * 它们必须以模板字符串留在代码里（不能进文案表，也不能被翻译）。
 */
const SHADER_SOURCE_FILES = new Set([
  'subpackages/flashies/components/flashies-three/backdrop.ts',
  'subpackages/flashies/components/flashies-three/flame-bonfire.ts',
  'subpackages/flashies/components/flashies-three/infinity3d-model.ts',
])

const lineOf = (src: string, pos: number) => src.slice(0, pos).split('\n').length

/**
 * ⭐ 界面文案守卫（方案见 spec 第十二节）：
 *    · WXML 只写 `{{copy.xxx}}`，不直接写中文文案；
 *    · 每个页面 / 组件的 `data.copy` 只放自己的切片（不整包、不放 messages）；
 *    · TS 侧的用户可见中文也在文案表里；注释、console、测试、ui-kit 例外；
 *    · 文案表只含字符串（可直接经 data 序列化）。
 * 这些都是「静默失效」型错误：拼错 key 只会显示空白，漏迁回散会让术语改名漏一半。
 */
describe('界面文案守卫（单一 TS 语言包）', () => {
  it('WXML 注释以外没有硬编码中文文案', () => {
    const bad: string[] = []
    for (const file of wxmlFiles) {
      const src = readFileSync(file, 'utf8')
      const stripped = src.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
      stripped.split('\n').forEach((line, i) => {
        if (CJK.test(line)) bad.push(relative(SRC, file) + ':' + (i + 1) + ' → ' + line.trim())
      })
    }
    expect(bad).toEqual([])
  })

  it('WXML 里的 copy.* key 在对应切片里存在，且切片精确注入初始 data', () => {
    const bad: string[] = []
    for (const file of wxmlFiles) {
      const rel = relative(SRC, file)
      const src = readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '')
      const refs = new Set<string>()
      for (const m of src.matchAll(/\bcopy\.([A-Za-z_$][\w$]*)/g)) refs.add(m[1]!)
      if (refs.size === 0) continue

      const ns = namespaceOf(rel)
      const slice = sliceAt(ns)
      if (!slice) {
        bad.push(rel + ' → 文案切片不存在: COPY.' + ns)
        continue
      }
      for (const key of refs) {
        if (!Object.prototype.hasOwnProperty.call(slice, key)) bad.push(rel + ' → COPY.' + ns + '.' + key + ' 不存在')
      }

      const tsFile = file.replace(/\.wxml$/, '.ts')
      const sf = ts.createSourceFile(tsFile, readFileSync(tsFile, 'utf8'), ts.ScriptTarget.Latest, true)
      const injected: string[] = []
      const visit = (node: ts.Node): void => {
        if (
          ts.isPropertyAssignment(node) &&
          node.name &&
          ts.isIdentifier(node.name) &&
          node.name.text === 'copy'
        ) {
          injected.push(node.initializer.getText(sf).trim())
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
      if (injected.length !== 1 || injected[0] !== 'COPY.' + ns) {
        bad.push(rel + ' → data.copy 应为 COPY.' + ns + '，实际: ' + JSON.stringify(injected))
      }
    }
    expect(bad).toEqual([])
  })

  it('TS 用户可见中文都在语言包里（注释 / console / 测试 / ui-kit 除外）', () => {
    const bad: string[] = []
    for (const file of tsFiles) {
      if (SHADER_SOURCE_FILES.has(relative(SRC, file))) continue
      const src = readFileSync(file, 'utf8')
      const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true)
      const visit = (node: ts.Node): void => {
        if (
          (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
          CJK.test(node.text) &&
          !insideImportOrType(node) &&
          !insideConsole(node, sf)
        ) {
          bad.push(relative(SRC, file) + ':' + lineOf(src, node.getStart(sf)) + ' → ' + JSON.stringify(node.text))
        }
        if (ts.isTemplateExpression(node) && !insideConsole(node, sf)) {
          for (const q of [node.head, ...node.templateSpans.map((s) => s.literal)]) {
            if (CJK.test(q.text)) {
              bad.push(relative(SRC, file) + ':' + lineOf(src, q.getStart(sf)) + ' → 模板 ' + JSON.stringify(q.text))
            }
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(bad).toEqual([])
  })

  it('文案表只含字符串（纯数据，可直接进 data）', () => {
    const bad: string[] = []
    const walkCopy = (value: unknown, path: string): void => {
      if (typeof value === 'string') return
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        bad.push(path + ' 不是字符串 / 普通对象')
        return
      }
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) walkCopy(v, path ? path + '.' + k : k)
    }
    walkCopy(COPY, 'COPY')
    expect(bad).toEqual([])
  })

  it('领域术语只在 TERMS 定义一次，其余文案值里必须用 ${TERMS.xxx} 引用', () => {
    const file = join(SRC, 'copy/zh-CN.ts')
    const src = readFileSync(file, 'utf8')
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true)
    const termValues = Object.values(TERMS)
    let termsRange: [number, number] | null = null
    const locate = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'TERMS') {
        termsRange = [node.getStart(sf), node.end]
      }
      ts.forEachChild(node, locate)
    }
    locate(sf)
    const bad: string[] = []
    const check = (text: string, node: ts.Node): void => {
      for (const term of termValues) {
        if (text.includes(term)) {
          bad.push(src.slice(0, node.getStart(sf)).split('\n').length + ' → 含术语「' + term + '」的文案没有引用 TERMS')
        }
      }
    }
    const visit = (node: ts.Node): void => {
      if (termsRange && node.getStart(sf) >= termsRange[0] && node.end <= termsRange[1]) return
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) check(node.text, node)
      if (ts.isTemplateExpression(node)) {
        for (const q of [node.head, ...node.templateSpans.map((s) => s.literal)]) check(q.text, node)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    expect(bad).toEqual([])
  })
})
