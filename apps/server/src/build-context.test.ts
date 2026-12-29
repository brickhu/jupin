import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const DOCKERFILE = read('../../../Dockerfile')
const BACKFILL = read('../scripts/backfill-word-syllables.ts')

describe('云托管构建上下文 —— 服务端脚本依赖不能只在本地可见', () => {
  it('音节回填脚本引用的内容流水线源码会被 Docker 构建阶段复制', () => {
    expect(BACKFILL).toContain("'../../../tools/pipeline/src/lib/word-info'")
    expect(DOCKERFILE).toContain(
      'COPY tools/pipeline/src/lib/word-info.ts ./tools/pipeline/src/lib/word-info.ts',
    )
  })

  it('构建阶段只补这一份纯函数源码，不复制整条内容流水线', () => {
    const buildStage = DOCKERFILE.slice(
      DOCKERFILE.indexOf('FROM node:20-alpine AS build'),
      DOCKERFILE.indexOf('FROM node:20-alpine\nWORKDIR /app'),
    )
    expect(buildStage).toContain('COPY tools/pipeline/src/lib/word-info.ts')
    expect(DOCKERFILE).not.toContain('COPY tools/pipeline ./tools/pipeline')
  })
})
