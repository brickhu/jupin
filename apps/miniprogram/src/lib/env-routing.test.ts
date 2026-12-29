import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { resolveEnvFor } from './env-routing'

describe('小程序运行环境分流', () => {
  it('模拟器始终走 local（即使版本形态是体验版/正式版）', () => {
    expect(resolveEnvFor('devtools', 'develop')).toBe('local')
    expect(resolveEnvFor('devtools', 'trial')).toBe('local')
    expect(resolveEnvFor('devtools', 'release')).toBe('local')
  })

  it('真机开发版走 dev，体验版和正式版都走 prod', () => {
    expect(resolveEnvFor('ios', 'develop')).toBe('dev')
    expect(resolveEnvFor('android', 'develop')).toBe('dev')
    expect(resolveEnvFor('ios', 'trial')).toBe('prod')
    expect(resolveEnvFor('android', 'trial')).toBe('prod')
    expect(resolveEnvFor('ios', 'release')).toBe('prod')
    expect(resolveEnvFor('android', 'release')).toBe('prod')
  })

  it('config.ts 的 resolveEnv 使用同一纯函数，不保留第二份分流规则', () => {
    const src = readFileSync(new URL('../config.ts', import.meta.url), 'utf-8')
    expect(src).toContain('return resolveEnvFor(detectPlatform(), detectEnvVersion())')
    expect(src).not.toContain("version === 'release'")
  })
})
