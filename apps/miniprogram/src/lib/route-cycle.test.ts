import { existsSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const AUTH = read('./auth.ts')
const ROUTE = read('./route.ts')
const APP_ROUTES = read('./app-routes.ts')

/**
 * ⭐ auth ↔ route 不能互相 import：小程序产物是 CommonJS，循环依赖会让其中一方
 *    拿到被替换前的空导出对象（真机报 `goPublic is not a function`）。
 */
describe('auth / route 模块依赖无环', () => {
  it('auth 与 route 不直接互相 import；共用的路由常量 / goPublic 在 app-routes', () => {
    expect(AUTH).not.toMatch(/from ['"]\.\/route['"]/)
    expect(AUTH).toContain("from './app-routes'")
    expect(APP_ROUTES).not.toMatch(/from ['"]\.\/(?:auth|route)['"]/)
    expect(ROUTE).toContain("from './auth'")
    expect(ROUTE).toContain("from './app-routes'")
  })

  it('route 原样 re-export 共用路由，调用方 import 路径不变', () => {
    expect(ROUTE).toContain(
      "export { HOME_URL, JOIN_URL, ROUTES, currentRoute, goPublic } from './app-routes'",
    )
  })

  it('构建产物里 auth 不 require route（防止循环依赖回归）', () => {
    const distAuth = fileURLToPath(new URL('../../dist/lib/auth.js', import.meta.url))
    if (!existsSync(distAuth)) return
    /** 读的是旧产物（还没重新构建）时跳过：只校验与当前源码同步的产物 */
    const srcMtime = Math.max(
      statSync(fileURLToPath(new URL('./auth.ts', import.meta.url))).mtimeMs,
      statSync(fileURLToPath(new URL('./app-routes.ts', import.meta.url))).mtimeMs,
    )
    if (statSync(distAuth).mtimeMs < srcMtime) return
    const code = readFileSync(distAuth, 'utf-8')
    expect(code).not.toMatch(/require\(["']\.\/route\.js["']\)/)
    expect(code).toMatch(/require\(["']\.\/app-routes\.js["']\)/)
  })
})
