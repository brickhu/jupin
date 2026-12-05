import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * ⭐⭐ **守：页面里 `this.xxx()` 调用的方法必须真的定义过**。
 *
 * ⚠️⚠️ 为什么需要这条测试：重构时用"按行/按标记区间删除"清理旧实现，
 *    **很容易连相邻的方法一起删掉**，而 `tsc` 查不出来 ——
 *    `Page({...})` 的 `this` 是 any 类型的实例，`this.ensureTiming(...)` 编译期完全合法，
 *    只有**运行到那一行**才炸（真机弹 `_this16.ensureTiming is not a function`）。
 *    这个坑本项目已经踩过两次（`playSlide` 与 `ensureTiming`）。
 *
 * ⚠️ 判据故意放宽：只要**同名方法在文件里出现过定义**就算数 ——
 *    这里防的是"整段被删"，不是防"定义写错了"（那交给 tsc）。
 */
const PAGES_DIR = new URL('./', import.meta.url).pathname
/** 页面实例上由框架提供、不需要自己定义的方法 */
const BUILTIN = new Set([
  'setData',
  'selectComponent',
  'selectAllComponents',
  'createSelectorQuery',
  'triggerEvent',
  'getTabBar',
  'hasBehavior',
  'animate',
  'setUpdatePerformanceListener',
  'groupSetData',
  'getOpenerEventChannel',
  'route',
])

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (p.endsWith('.ts') && !p.endsWith('.test.ts')) out.push(p)
  }
  return out
}

describe('页面方法完整性', () => {
  const files = walk(PAGES_DIR)
  it('扫到的页面文件数量正常', () => {
    expect(files.length).toBeGreaterThan(5)
  })

  for (const file of files) {
    const rel = file.slice(PAGES_DIR.length)
    it(`⭐⭐ ${rel}：this.xxx() 都有定义`, () => {
      const src = readFileSync(file, 'utf-8')
      /** 调用了哪些方法 */
      const called = new Set(Array.from(src.matchAll(/this\.([a-zA-Z_]\w*)\s*\(/g)).map((m) => m[1]!))
      const missing = Array.from(called).filter((name) => {
        if (BUILTIN.has(name)) return false
        /**
         * 定义有三种写法：`name() {` / `async name() {` / `name: function` /
         * `name = () =>`（组件式）。三种都算。
         */
        const re = new RegExp(
          '(^|\\n)\\s*(async\\s+)?' + name + '\\s*[(:]|\\b' + name + '\\s*=\\s*(async\\s*)?\\(',
          'm',
        )
        return !re.test(src)
      })
      expect(missing, '这些方法被调用了但没有定义（很可能被区间删除误删）').toEqual([])
    })
  }
})
