import fs from 'node:fs'
import path from 'node:path'

import { OpenAPIHono } from '@hono/zod-openapi'
import * as ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * ⭐⭐ **接口契约守门**：两个客户端（小程序 / admin 工具）调用的**每一条路径**，
 *     都必须在服务端生成的 OpenAPI spec 里存在。
 *
 * ⭐⭐⭐ 用户 2026-09 定：**"后续 API 的事实来源与 api doc 为准"** ——
 *     这条测试就是那句话的**执行者**：文档（spec）说没有的接口，客户端就不许调；
 *     而 spec 是从 `createRoute` 声明生成的，所以"以文档为准"= "以声明为准"。
 *
 * ⚠️⚠️ 为什么需要它（用户定的"接口工作做完再校准端侧"的**机器化**形式）：
 *     手工对齐靠记性 —— 服务端删一条路由（比如 `/api/schedules` 那次），
 *     客户端还照着调，直到真机上才报错。这里把它变成一条会红的测试。
 *
 * ⚠️ spec 是**从真实挂载表生成**的（解析 `index.ts` 的 `app.route(前缀, 标识符)`），
 *    不是另抄一份列表 —— 挂载变了，这个测试跟着变。
 */

const ROOT = path.resolve(__dirname, '../../../..')
const INDEX = path.join(ROOT, 'apps/server/src/index.ts')
const CLIENTS = [
  path.join(ROOT, 'apps/miniprogram/src/lib/api/client.ts'),
  path.join(ROOT, 'tools/admin/server.ts'),
]

/**
 * ⚠️⚠️ `tools/admin/server.ts` **自己也是一个 Node 服务**（它有 `/api/login`、`/api/envs`
 *    这些**属于它自己**的路由，还有 `require('…/lib/api/cloudapiDirect')` 这种包路径）。
 *    ⇒ 对它只收 `/api/admin/*`：那才是它调**我们服务端**的部分。
 */
const OWN_PREFIX: Record<string, string> = {
  'server.ts': '/api/admin',
}

const CLIENT_FILE = CLIENTS[0]!
const ADMIN_FILE = CLIENTS[1]!
const MINIPROGRAM_SRC = path.join(ROOT, 'apps/miniprogram/src')

/**
 * ⚠️ 客户端内部复用的导出 helper（不直接代表一条接口）。
 *    `setToken` 只是把 token 写回本机；`wxLoginCode` 是 `login()` 和下单前刷新
 *    session_key 共用的 `wx.login` 包装。它们没有 `/api/*` 调用，但下面的
 *    可达性扫描只把「业务代码引用了的导出函数」当根，所以这两个必须显式豁免，
 *    否则以后它们里面的公共 helper 会被误删或误判死代码。
 */
const INTERNAL_REUSED_EXPORTS = new Set(['setToken', 'wxLoginCode'])

/** 路径参数一律归一成 `{}`：`:id`（spec）和动态拼接出来的值用同一种占位符比较 */
const normalize = (p: string) =>
  p
    .replace(/:([A-Za-z_]\w*)/g, '{}')
    .replace(/\{[^}]+\}/g, '{}')
    .replace(/\/+$/, '')

function containsPath(text: string): boolean {
  return /\/(?:api|media)\//.test(text)
}

function isPathLiteral(text: string): boolean {
  return /^\/(?:api|media)\//.test(text)
}

/**
 * 把一个表达式还原成「路径模板」：
 *   '/api/user/vocab/' + encodeURIComponent(word)  ⇒  '/api/user/vocab/{}'
 * 只把字符串字面量/模板字符串当路径起点；动态部分统一记成 `{}`。
 * 这样相邻的 /api/articles 与 /api/articles/{id}/... 就不会被前缀匹配混为一谈。
 */
function pathPatternOf(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return isPathLiteral(node.text) ? node.text : null
  }
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text
    for (const span of node.templateSpans) text += '{}' + span.literal.text
    return containsPath(text) ? text : null
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = pathPatternOf(node.left) ?? literalFragmentOf(node.left)
    const right = pathPatternOf(node.right) ?? literalFragmentOf(node.right)
    if (!(left && containsPath(left)) && !(right && containsPath(right))) return null
    return (left ?? '{}') + (right ?? '{}')
  }
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node)
  ) {
    return pathPatternOf(node.expression)
  }
  if (ts.isConditionalExpression(node)) {
    const a = pathPatternOf(node.whenTrue)
    const b = pathPatternOf(node.whenFalse)
    // 同一路径的两个分支（如可选的 query）只保留一份；不同路径交给遍历分开收
    if (a && b) return a === b ? a : null
    return a ?? b
  }
  return null
}

/** 拼接表达式里的后缀字面量（如 `'/audio'`）：它不是路径起点，但属于路径的一部分 */
function literalFragmentOf(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  return null
}

/** 客户端表达式 → 规范化路径模板（剥掉查询串；拼接在路径后面的条件 query 不算路径段） */
function normalizeClientPattern(raw: string): string {
  const match = raw.match(/\/(?:api|media)\//)
  let path = match?.index === undefined ? raw : raw.slice(match.index)
  path = path.split('?')[0] ?? ''
  while (path.endsWith('{}') && path.length >= 2 && path[path.length - 3] !== '/') {
    path = path.slice(0, -2)
  }
  return path
}

/** 收集一个语法子树里的路径表达式（命中后不再向下拆，避免把拼接片段重复算成接口） */
function extractPathPatterns(root: ts.Node): string[] {
  const out = new Set<string>()
  const visit = (node: ts.Node): void => {
    const pattern = pathPatternOf(node)
    if (pattern) {
      out.add(pattern)
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(root)
  return [...out]
}

/**
 * 客户端专属：只从 `request(...)` 的路径参数（以及持有该参数的局部变量）收集路径。
 * 这样 `path.startsWith('/api/user/')` 这类前缀判断、日志里的人话、注释都不会被当成接口。
 */
function extractClientRequestPaths(root: ts.Node): string[] {
  const out = new Set<string>()
  const indirect = new Set<string>()
  const declarations = new Map<string, ts.VariableDeclaration>()
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'request'
    ) {
      const arg = node.arguments[0]
      if (arg) {
        const pattern = pathPatternOf(arg)
        if (pattern) out.add(normalizeClientPattern(pattern))
        walkNode(arg, (n) => {
          if (ts.isIdentifier(n)) indirect.add(n.text)
        })
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      declarations.set(node.name.text, node)
    }
    ts.forEachChild(node, visit)
  }
  visit(root)
  for (const name of indirect) {
    const initializer = declarations.get(name)?.initializer
    const pattern = initializer ? pathPatternOf(initializer) : null
    if (pattern) out.add(normalizeClientPattern(pattern))
  }
  return [...out]
}

/** 非 client.ts 文件里直接走 wx.request / wx.uploadFile 的 `/api/*` 路径（目前只有上传与正文取数） */
function extractWxNetworkPaths(root: ts.Node): string[] {
  const out = new Set<string>()
  walkNode(root, (node) => {
    if (
      !ts.isCallExpression(node) ||
      !ts.isPropertyAccessExpression(node.expression) ||
      !ts.isIdentifier(node.expression.expression) ||
      node.expression.expression.text !== 'wx' ||
      !['request', 'uploadFile'].includes(node.expression.name.text)
    ) {
      return
    }
    const options = node.arguments[0]
    if (!options || !ts.isObjectLiteralExpression(options)) return
    for (const prop of options.properties) {
      if (
        ts.isPropertyAssignment(prop) &&
        ts.isIdentifier(prop.name) &&
        prop.name.text === 'url'
      ) {
        const pattern = pathPatternOf(prop.initializer)
        if (pattern) out.add(normalizeClientPattern(pattern))
      }
    }
  })
  return [...out]
}

function walkNode(node: ts.Node, visit: (n: ts.Node) => void): void {
  visit(node)
  ts.forEachChild(node, (child) => walkNode(child, visit))
}

function hasExport(node: ts.Node): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined
  return Boolean(modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
}

interface ClientFunctionInfo {
  exported: boolean
  calls: Set<string>
  paths: string[]
}

/** 解析 client.ts 顶层函数（function 声明或 const 箭头函数）：调用边 + 路径字面量 */
function parseClientFunctions(source: string): Map<string, ClientFunctionInfo> {
  const sf = ts.createSourceFile(
    'client.ts',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )
  const functions = new Map<string, ClientFunctionInfo>()

  const add = (name: string, exported: boolean, body: ts.Node): void => {
    const calls = new Set<string>()
    walkNode(body, (node) => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        calls.add(node.expression.text)
      }
    })
    functions.set(name, { exported, calls, paths: extractClientRequestPaths(body) })
  }

  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
      add(stmt.name.text, hasExport(stmt), stmt.body)
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue
        if (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer)) {
          add(decl.name.text, hasExport(stmt), decl.initializer.body)
        }
      }
    }
  }
  return functions
}

/**
 * 只收「真的被业务代码引用到的导出函数」及其可达 helper 内的路径。
 *
 * ⚠️ 一个导出的 `fetchDead()` 即使函数体里有 `'/api/dead'`，只要没有任何业务文件
 *    引用它（测试不算消费者），这里就不会把路径算进 used —— 对应路由因此会在
 *    「有没有死接口」那条测试里被标成孤儿，而不是被死函数“救活”。
 */
function activeClientPaths(
  source: string,
  externallyUsed: ReadonlySet<string>,
  internalReused: ReadonlySet<string> = INTERNAL_REUSED_EXPORTS,
): string[] {
  const functions = parseClientFunctions(source)
  const exported = new Set(
    [...functions].filter(([, info]) => info.exported).map(([name]) => name),
  )
  const seen = new Set<string>()
  const queue: string[] = []
  const enqueue = (name: string, requireExport: boolean): void => {
    if (requireExport && !exported.has(name)) return
    if (!functions.has(name) || seen.has(name)) return
    seen.add(name)
    queue.push(name)
  }
  for (const name of externallyUsed) enqueue(name, true)
  for (const name of internalReused) enqueue(name, true)

  const paths = new Set<string>()
  for (let i = 0; i < queue.length; i++) {
    const fn = functions.get(queue[i]!)
    if (!fn) continue
    for (const raw of fn.paths) paths.add(normalizeClientPattern(raw))
    for (const called of fn.calls) enqueue(called, false)
  }
  return [...paths]
}

function listTsFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...listTsFiles(full))
    } else if (
      entry.isFile() &&
      full.endsWith('.ts') &&
      !full.endsWith('.test.ts') &&
      !full.endsWith('.d.ts')
    ) {
      out.push(full)
    }
  }
  return out
}

function resolvesToClient(fromFile: string, specifier: string): boolean {
  if (!specifier.startsWith('.')) return false
  const base = path.resolve(path.dirname(fromFile), specifier)
  return (
    base === CLIENT_FILE ||
    base + '.ts' === CLIENT_FILE ||
    path.join(base, 'index.ts') === CLIENT_FILE
  )
}

/** 小程序生产源码里实际引用（不是只 import 未用、也不是测试）的导出函数名 */
function externallyUsedClientExports(): Set<string> {
  const used = new Set<string>()
  for (const file of listTsFiles(MINIPROGRAM_SRC)) {
    if (path.resolve(file) === CLIENT_FILE) continue
    const source = fs.readFileSync(file, 'utf8')
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const localToExport = new Map<string, string>()
    for (const stmt of sf.statements) {
      if (
        !ts.isImportDeclaration(stmt) ||
        !ts.isStringLiteral(stmt.moduleSpecifier) ||
        !resolvesToClient(file, stmt.moduleSpecifier.text)
      ) {
        continue
      }
      const bindings = stmt.importClause?.namedBindings
      if (bindings && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          localToExport.set(el.name.text, el.propertyName?.text ?? el.name.text)
        }
      }
    }
    if (localToExport.size === 0) continue

    const referenced = new Set<string>()
    for (const stmt of sf.statements) {
      if (ts.isImportDeclaration(stmt)) continue
      walkNode(stmt, (node) => {
        if (ts.isIdentifier(node) && localToExport.has(node.text)) referenced.add(node.text)
      })
    }
    for (const local of referenced) {
      const exportedName = localToExport.get(local)
      if (exportedName) used.add(exportedName)
    }
  }
  return used
}

/** 从 index.ts 解析真实挂载表：前缀 → 标识符 → 模块 */
function mountsOf() {
  const src = fs.readFileSync(INDEX, 'utf8')
  const identModule = new Map<string, string>()
  for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*'(\.\/routes\/[^']+)'/g)) {
    // ⚠️ `m[1]` / `m[2]` 在类型上是可能 undefined 的（noUncheckedIndexedAccess）——
    //    正则已保证有捕获组，这里显式兜一下，否则 `pnpm typecheck` 会红。
    const rel = (m[2] ?? '').replace(/^\.\//, '')
    for (const raw of (m[1] ?? '').split(',')) {
      const ident = raw.trim().split(/\s+as\s+/).pop()?.trim()
      if (ident) identModule.set(ident, rel)
    }
  }
  const out: { prefix: string; ident: string; module: string }[] = []
  for (const m of src.matchAll(/app\.route\(\s*'([^']+)'\s*,\s*(\w+)\s*\)/g)) {
    // ⚠️ 同上：类型层可能 undefined（正则已保证有值）
    const prefix = m[1] ?? ''
    const ident = m[2] ?? ''
    const module = identModule.get(ident)
    if (module) out.push({ prefix, ident, module })
  }
  return out
}

/** spec 里一条操作的形状（只取这条守门要看的字段） */
type SpecOperation = { security?: unknown[]; tags?: string[] }
type Spec = { paths?: Record<string, Record<string, SpecOperation>> }

/** 用一个"只有注册表"的 app 生成 spec（不启服务、不连库） */
async function buildSpec(): Promise<Spec> {
  const app = new OpenAPIHono()
  for (const mount of mountsOf()) {
    const mod = (await import(path.join(ROOT, 'apps/server/src', mount.module))) as Record<string, unknown>
    const sub = mod[mount.ident]
    if (!sub) throw new Error(`挂载表里的 ${mount.ident} 在 ${mount.module} 里找不到`)
    // route() 会合并子应用的注册表（见 @hono/zod-openapi 的实现）—— 正是它在产文档
    app.route(mount.prefix, sub as never)
  }
  return app.getOpenAPI31Document({
    openapi: '3.1.0',
    info: { title: 'jushuo API', version: '1.0.0' },
  }) as Spec
}

async function buildSpecPaths(): Promise<Set<string>> {
  return new Set(Object.keys((await buildSpec()).paths ?? {}).map(normalize))
}

/**
 * 客户端（小程序 / admin 工具）实际在用的完整路径模板。
 *
 * ⚠️ 小程序只按 AST 从**业务代码引用到的导出函数**开始收集（含它们可达的内部
 *    helper）；admin 工具自身就是一个 Node 服务，按 AST 收集它发出的 `/api/admin/*`
 *    请求。注释、散文里的 `/api/...`、未调用的导出 wrapper 都不再让接口“有人用”。
 */
function clientPaths(): { file: string; literal: string }[] {
  const out: { file: string; literal: string }[] = []
  const clientSource = fs.readFileSync(CLIENT_FILE, 'utf8')
  for (const literal of activeClientPaths(clientSource, externallyUsedClientExports())) {
    out.push({ file: path.basename(CLIENT_FILE), literal })
  }
  for (const file of listTsFiles(MINIPROGRAM_SRC)) {
    if (path.resolve(file) === CLIENT_FILE) continue
    const source = fs.readFileSync(file, 'utf8')
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    const relative = path.relative(MINIPROGRAM_SRC, file)
    for (const literal of extractClientRequestPaths(sf)) out.push({ file: relative, literal })
    for (const literal of extractWxNetworkPaths(sf)) out.push({ file: relative, literal })
  }

  const adminSource = fs.readFileSync(ADMIN_FILE, 'utf8')
  const adminSf = ts.createSourceFile(
    ADMIN_FILE,
    adminSource,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  )
  const own = OWN_PREFIX[path.basename(ADMIN_FILE)]
  for (const raw of extractPathPatterns(adminSf)) {
    const literal = normalizeClientPattern(raw)
    // ⚠️ 只收“调我们服务端”的路径（admin 工具自己的路由不收）
    if (!literal || (own && !literal.startsWith(own))) continue
    out.push({ file: path.basename(ADMIN_FILE), literal })
  }
  return out
}

describe('接口契约 —— 两个客户端调的路径都在 spec 里', () => {
  it('没有"客户端在调、服务端却没有"的路径（删路由不再静默打断端侧）', async () => {
    const spec = await buildSpecPaths()
    const missing: string[] = []
    for (const { file, literal } of clientPaths()) {
      const key = normalize(literal)
      if (!spec.has(key)) missing.push(`${file} → ${literal}`)
    }
    expect(
      [...new Set(missing)],
      '这些路径客户端在调、但服务端 spec 里没有（服务端删/改了路由？）：\n' + missing.join('\n'),
    ).toEqual([])
  })

  it('spec 里的每条路径都至少有一个客户端在用，或是明确的服务端专用（无死接口）', async () => {
    const spec = await buildSpecPaths()
    const used = new Set(clientPaths().map((c) => normalize(c.literal)))
    /**
     * ⚠️ **显式登记的无端侧调用接口** —— 它们确实没有客户端在调，但有明确的存在理由。
     *    登记这一步是刻意的：新增"没有消费者的接口"必须在这里写清理由，否则测试会红。
     *    · `/media/*`        —— 由 <audio src> 直接播，不走 client.ts 的 request()
     *    · `/api/pay/notify` —— 支付平台回调
     *    · `/health`、`/api/openapi.json`、`/api/docs` —— 运维/文档自身
     *    · `/api/cron/sweep` —— **定时触发器**打的（微信云托管），调用方不是端侧
     *    · `/api/cron/reminders` —— **定时触发器**打的（容器内 crond），发打卡订阅消息
     *    · `/api/admin/participations/rebuild` —— **运维回填**：口径变更后按 submissions
     *      重算参与记录（curl 手动调，幂等）；端侧永远不该调它，但接口必须留着
     *    · `/api/admin/db/repair-times` —— **一次性数据修复**：把历史 +8h 偏移的
     *      createdAt 改回来，并重算连战 / 参与记录（`apply:false` 只报告）
     *    · `/api/admin/articles/{}/envelope` —— **运维回填/修复**：从已有标准音重算
     *      响度包络，由 `tools/backfill-envelopes.mjs` 逐句 curl，管理台不接这块按钮
     *    · `/api/admin/ad-events/summary` —— **运维查看**：激励视频失败分布
     *      （正常波动 vs 故障），curl 手动调；管理台不接这块按钮
     *    · `/api/admin/playlist-weights` —— **推荐权重配置**：jupin skill 的 weights.sh
     *      直接增删改查（GET/PUT/DELETE），管理台不接这块界面
     *    · `/api/admin/wx-search/sync` —— **搜一搜内容接入推送**：由
     *      `tools/push-wx-search.mjs` 在审核前后批量同步公开句页；管理台不接这块界面
     *    · `/api/users` —— **公开用户目录**，2026-09 用户明确要求保留：
     *      它是"有哪些用户"这一问的出口，端侧目前没有入口，但对外（运营 / 未来页面）要用；
     *      且它是**唯一公开返回 energy 的接口**（见 AGENTS.md 的数据模型一节）。
     *      ⇒ 不是死接口，不许为了这条测试删掉它。
     */
    const explicitlyNoClient = [
      '/media',
      '/api/pay/notify',
      '/health',
      '/api/openapi.json',
      '/api/docs',
      '/api/cron/sweep',
      '/api/cron/reminders',
      '/api/users',
      '/api/admin/participations/rebuild',
      '/api/admin/db/repair-times',
      '/api/admin/articles/{}/envelope',
      '/api/admin/ad-events/summary',
      '/api/admin/playlist-weights',
      '/api/admin/wx-search/sync',
    ]
    const allowed = new Set(explicitlyNoClient.map(normalize))
    const orphans = [...spec].filter((p) => {
      if ([...allowed].some((s) => p === s || p.startsWith(s + '/'))) return false
      return !used.has(p)
    })
    expect(
      orphans,
      '这些接口没有任何客户端在用（要么删掉，要么在上面显式登记为无端侧调用并写清理由）：\n' + orphans.join('\n'),
    ).toEqual([])
  })
})

describe('契约守卫自身 —— 不被未调用的 wrapper 或注释骗过', () => {
  it('只统计业务代码引用到的导出函数及其可达 helper；未调用导出与不可达 helper 不计', () => {
    const source = [
      "function helper() { return request('/api/helper') }",
      "function deadHelper() { return request('/api/dead-helper') }",
      "export function fetchUsed() { return helper() }",
      "export function fetchDead() { return request('/api/dead') }",
      "export function fetchDeadViaHelper() { return deadHelper() }",
    ].join('\n')
    expect(activeClientPaths(source, new Set(['fetchUsed']))).toEqual(['/api/helper'])
  })

  it('内部复用的导出 helper 必须显式登记，才会成为可达性根', () => {
    const source = "export function internalOnly() { return request('/api/internal') }"
    expect(activeClientPaths(source, new Set())).toEqual([])
    expect(activeClientPaths(source, new Set(), new Set(['internalOnly']))).toEqual([
      '/api/internal',
    ])
  })

  it('已删除的死接口不再出现在 OpenAPI spec 或客户端路径里', async () => {
    const spec = await buildSpecPaths()
    const client = new Set(
      clientPaths()
        .filter((c) => c.file === 'client.ts')
        .map((c) => normalize(c.literal)),
    )
    for (const dead of ['/api/auth/session', '/api/articles/latest']) {
      expect(spec.has(normalize(dead)), dead + ' 仍在 spec 里').toBe(false)
      expect(client.has(normalize(dead)), dead + ' 仍被客户端引用').toBe(false)
    }
    expect(fs.readFileSync(CLIENT_FILE, 'utf8')).not.toContain('fetchLatestCards')
  })

  it('article-events 注册在用户路由，不在公开的 playlistRoutes', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'apps/server/src/routes/playlist.ts'),
      'utf8',
    )
    const publicPart = src.slice(
      src.indexOf('export const playlistRoutes'),
      src.indexOf('export const userPlaylistRoutes'),
    )
    const userPart = src.slice(src.indexOf('export const userPlaylistRoutes'))
    expect(publicPart).not.toContain('eventsRoute')
    expect(userPart).toContain('userPlaylistRoutes.openapi(eventsRoute')
  })

  it('商店下单仍用请求体 code 刷新 session_key，不再依赖已删除的 /session', () => {
    const src = fs.readFileSync(path.join(ROOT, 'apps/server/src/routes/shop.ts'), 'utf8')
    expect(src).toContain('code2session(body.code)')
    expect(src).toContain('s.openid === user.openid && s.sessionKey')
    expect(src).not.toContain('/api/auth/session')
  })
})

/** 会被 spec 记成一条操作的 HTTP 方法（paths 里还有 `parameters` 这种非方法键，要跳过） */
const HTTP_METHODS = new Set(['get', 'post', 'put', 'delete', 'patch', 'head', 'options'])

describe('鉴权声明 —— /api/user/* 的每条接口都要在文档里写明「要带身份」', () => {
  /**
   * ⚠️⚠️ 为什么需要它（2026-09 修 favorites / shop 时定的）：
   *    运行时鉴权由 index.ts 的 `app.use('/api/user/*', authMiddleware)` 兜住，
   *    所以**漏写 security 不会让接口真的变公开** —— 但 OpenAPI 会说谎：
   *    Swagger UI 上它们与 `/api/articles` 长得一样（都不带锁），
   *    而"谁能调"恰恰是接口文档最要紧的一件事。
   *    ⇒ 判据：**路径**是权威（`/api/user/*` = 要身份），文档必须与它一致。
   *    ⚠️ 别改成"扫源码里有没有写 security"：那样只能证明写了，证明不了写对。
   */
  it('每个 /api/user/* 操作都有 security: [{ userToken: [] }]', async () => {
    const spec = await buildSpec()
    const missing: string[] = []
    let checked = 0

    for (const [p, ops] of Object.entries(spec.paths ?? {})) {
      /**
       * ⚠️⚠️ 判据必须**按路径段**匹配，不能用 `p.startsWith('/api/user')`：
       *    `/api/users`（复数，公开的用户目录）也以这串字符开头 ——
       *    写成前缀比较会把它错误地当成鉴权接口（2026-09 加 `/api/users` 时当场被这条测试抓到）。
       *    ⇒ 只有 `/api/user` 本身与 `/api/user/...` 才是鉴权命名空间。
       */
      if (p !== '/api/user' && !p.startsWith('/api/user/')) continue
      for (const [method, op] of Object.entries(ops)) {
        if (!HTTP_METHODS.has(method)) continue
        checked++
        const declared = Array.isArray(op.security) && op.security.some(
          (s) => typeof s === 'object' && s !== null && 'userToken' in s,
        )
        if (!declared) missing.push(method.toUpperCase() + ' ' + p)
      }
    }

    // ⚠️ 底下这条是防"正则/spec 生成悄悄失效"：一条都没扫到的话，上面永远是绿的
    expect(checked, '一条 /api/user/* 操作都没扫到 —— spec 生成或前缀判定失效了').toBeGreaterThan(5)
    expect(
      missing,
      '这些接口挂在 /api/user/* 下（运行时确实要鉴权），但 OpenAPI 没写 security —— ' +
        'Swagger 会把它们标成公开接口：\n' + missing.join('\n'),
    ).toEqual([])
  })
})
