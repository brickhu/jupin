import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * ⭐⭐ 守的是 **`app.json` 的深色模式配置必须自洽**。
 *
 * ⚠️⚠️ 踩过的真实事故：删掉 `theme.json`、而 `app.json` 还留着 `themeLocation` ——
 *    开发者工具直接报 `app.json: "dist/theme.json" file not found`，
 *    **模拟器启动失败、整屏黑**，看起来像"配色写反了"，实际是编译就挂了。
 *    ⇒ 这条测试把「引用 / 文件」成对钉住，谁单独删一半都会红。
 */

const APP = new URL('./app.json', import.meta.url)
const app = JSON.parse(readFileSync(APP, 'utf-8')) as {
  darkmode?: boolean
  themeLocation?: string
  pages?: string[]
  subpackages?: { root: string; pages: string[] }[]
}

describe('app.json 的深色模式配置', () => {
  it('darkmode 与 themeLocation 必须成对出现', () => {
    if (app.darkmode === true) {
      expect(app.themeLocation, 'darkmode:true 时 themeLocation 是必填项').toBeTruthy()
    } else {
      expect(app.themeLocation, '没有 darkmode 时不要留 themeLocation（会去找一个不存在的文件）').toBeFalsy()
    }
  })

  it('themeLocation 指向的文件真的存在（同目录）', () => {
    if (!app.themeLocation) return
    const file = new URL('./' + app.themeLocation, import.meta.url)
    expect(existsSync(file), 'app.json 指向了不存在的 ' + app.themeLocation).toBe(true)
    const theme = JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>
    expect(theme.light, 'theme.json 必须有 light').toBeTruthy()
    expect(theme.dark, 'theme.json 必须有 dark').toBeTruthy()
  })
})

describe('app.json 页面声明（含分包）', () => {
  it('主包 + 分包路径唯一，且每个声明的页面都有 .ts / .json', () => {
    const main = app.pages ?? []
    const sub = app.subpackages ?? []
    const full = [
      ...main,
      ...sub.flatMap((pkg) => pkg.pages.map((page) => pkg.root + '/' + page)),
    ]
    expect(new Set(full).size, '同一个页面被声明了两次').toBe(full.length)
    expect(main.length, '主包不能为空').toBeGreaterThan(0)

    /** ⚠️ 页面路径是相对 src 根（`pages/...` 或共享分包 `subpackages/...`），不能假定都在 pages/ 下 */
    const root = new URL('./', import.meta.url)
    const missing = full.filter((page) => {
      return !existsSync(new URL(page + '.ts', root)) || !existsSync(new URL(page + '.json', root))
    })
    expect(missing, '这些页面在 app.json 里声明了但源码不存在').toEqual([])
  })
})
