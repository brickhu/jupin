import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const TS = readFileSync(DIR + 'edit-user.ts', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/\/\/[^\n]*/g, ' ')

describe('修改资料保存成功', () => {
  it('留在当前页 toast「资料修改成功」，不再做页面跳转', () => {
    expect(TS).toContain(
      "wx.showToast({ title: COPY.messages.pages.meEditUser.onSavedTitle, icon: 'none' })",
    )
    expect(TS).not.toContain('wx.navigateBack')
    expect(TS).not.toContain('wx.reLaunch')
    expect(TS).not.toContain('HOME_PAGE')
  })
})
