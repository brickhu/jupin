import { describe, expect, it } from 'vitest'
import { PACKAGE_LIMIT, summarizePackageSizes } from './package-size.mjs'

describe('summarizePackageSizes', () => {
  it('排除 watch 调试 sourcemap，并按分包 root 的路径边界归包', () => {
    const report = summarizePackageSizes(
      [
        { rel: 'app.js', bytes: 100 },
        { rel: 'app.js.map', bytes: 1000 },
        { rel: 'pages/me/index.js', bytes: 200 },
        { rel: 'pages/me/index.js.map', bytes: 2000 },
        { rel: 'pages/me-extra/index.js', bytes: 50 },
        { rel: 'subpackages/flashies/three-bundle.js', bytes: 300 },
        { rel: 'subpackages/flashies/three-bundle.js.map', bytes: 3000 },
      ],
      ['pages/me', 'subpackages/flashies'],
    )

    expect(report.main).toEqual({ bytes: 150, files: 2 })
    expect(report.subpackages).toEqual([
      { root: 'pages/me', bytes: 200, files: 1 },
      { root: 'subpackages/flashies', bytes: 300, files: 1 },
    ])
    expect(report.total).toEqual({ bytes: 650, files: 4 })
    expect(report.sourcemap).toEqual({ bytes: 6000, files: 3 })
    expect(report.largest.map((f) => f.rel)).toEqual([
      'subpackages/flashies/three-bundle.js',
      'pages/me/index.js',
      'app.js',
      'pages/me-extra/index.js',
    ])
    expect(report.over).toEqual([])
  })

  it('只有计入包体的文件超过 2 MiB 才报超限', () => {
    const report = summarizePackageSizes(
      [
        { rel: 'app.js', bytes: PACKAGE_LIMIT },
        { rel: 'app.js.map', bytes: PACKAGE_LIMIT * 10 },
        { rel: 'subpackages/flashies/three-bundle.js', bytes: PACKAGE_LIMIT + 1 },
      ],
      ['subpackages/flashies'],
    )

    expect(report.main.bytes).toBe(PACKAGE_LIMIT)
    expect(report.over).toEqual([
      { label: '分包 subpackages/flashies', bytes: PACKAGE_LIMIT + 1 },
    ])
  })
})
