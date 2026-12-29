import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')
const DOCKERFILE = read('../../../Dockerfile')
const DOCKERIGNORE = read('../../../.dockerignore')
const PACKAGE = JSON.parse(read('../package.json')) as { scripts: Record<string, string> }
const BUILD_TSCONFIG = JSON.parse(read('../tsconfig.build.json')) as {
  include: string[]
  exclude: string[]
}

describe('云托管构建上下文 —— 服务端镜像不依赖内容流水线源码', () => {
  it('服务端 build 只检查运行时代码，运维脚本交给全仓 typecheck', () => {
    expect(PACKAGE.scripts.build).toBe('tsc --noEmit -p tsconfig.build.json && node build.mjs')
    expect(BUILD_TSCONFIG.include).toContain('src/**/*.ts')
    expect(BUILD_TSCONFIG.exclude).toContain('scripts/**/*.ts')
    expect(BUILD_TSCONFIG.exclude).toContain('src/**/*.test.ts')
  })

  it('Docker 构建阶段不再复制 tools/pipeline 文件', () => {
    expect(DOCKERFILE).not.toContain('COPY tools/pipeline ./tools/pipeline')
    expect(DOCKERFILE).not.toContain('COPY tools/pipeline/src/lib/word-info.ts')
  })

  it('上传包忽略本机大目录，但保留 .deploy-stage 作为云端构建目录', () => {
    for (const dir of ['.agents', '.tools', '.venv-align', 'content', 'reports', 'skills']) {
      expect(DOCKERIGNORE).toContain('\n' + dir + '\n')
      expect(DOCKERIGNORE).toContain('\n' + dir + '/**')
    }
    expect(DOCKERIGNORE).toContain('\ntools/pipeline/data/**')
    expect(DOCKERIGNORE).not.toContain('\n.deploy-stage\n')
    expect(DOCKERIGNORE).not.toContain('\n.deploy-stage/**')
  })
})
