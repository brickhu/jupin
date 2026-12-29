import { describe, expect, it } from 'vitest'

import { footerLabel, type FooterLabelInput } from './user-sheet-footer'

const base: FooterLabelInput = {
  env: 'local',
  envVersion: 'develop',
  version: '',
  buildTime: '2026-01-01T00:00:00.000Z',
  brandName: '句拼',
  buildPrefix: '构建',
}

describe('用户面板底部小字', () => {
  it('本地（模拟器）显示构建时间', () => {
    expect(footerLabel(base)).toBe('构建 2026-01-01T00:00:00.000Z')
  })

  it('开发版（真机调试 / 预览）显示构建时间', () => {
    expect(footerLabel({ ...base, env: 'dev' })).toBe('构建 2026-01-01T00:00:00.000Z')
  })

  it('正式版与体验版显示「句拼 + 线上版本号」', () => {
    expect(footerLabel({ ...base, env: 'prod', envVersion: 'release', version: '1.2.3' })).toBe(
      '句拼 1.2.3',
    )
    expect(footerLabel({ ...base, env: 'prod', envVersion: 'trial', version: '1.2.3' })).toBe(
      '句拼 1.2.3',
    )
  })

  it('开发者工具里打开体验版 / 正式版也显示句拼与版本号', () => {
    expect(footerLabel({ ...base, env: 'local', envVersion: 'trial', version: '1.2.3' })).toBe(
      '句拼 1.2.3',
    )
    expect(footerLabel({ ...base, env: 'local', envVersion: 'release', version: '1.2.3' })).toBe(
      '句拼 1.2.3',
    )
  })

  it('版本号取不到时退回构建标记，不留白', () => {
    expect(footerLabel({ ...base, env: 'prod', envVersion: 'trial', version: '' })).toBe(
      '构建 2026-01-01T00:00:00.000Z',
    )
    expect(footerLabel({ ...base, env: 'prod', envVersion: 'release', version: '  ' })).toBe(
      '构建 2026-01-01T00:00:00.000Z',
    )
  })
})
