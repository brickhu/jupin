import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('./', import.meta.url))
const read = (name: string) => readFileSync(DIR + name, 'utf8')
const TS = read('nav-bar.ts').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')
const WXML = read('nav-bar.wxml').replace(/<!--[\s\S]*?-->/g, ' ')
const FLAT = WXML.replace(/\s+/g, ' ')

describe('统一 navbar 的 loading 态', () => {
  it('对外有 loading 属性，左侧在 loading 时换成 spinner 且点击直接 return', () => {
    expect(TS).toContain('loading: { type: Boolean, value: false }')
    expect(TS).toContain('if (this.data.leaveDisabled || this.data.loading) return')
    expect(FLAT).toContain('<spinner wx:if="{{loading}}"')
    expect(FLAT).toContain('<block wx:elif="{{leftMode === \'avatar\'}}">')
    expect(FLAT).toContain('leaveDisabled || loading')
  })

  it('加入页与修改资料页都把 submitting 传给 navbar，并接住 busy 事件', () => {
    const joinWxml = readFileSync(DIR + '../../pages/join/join.wxml', 'utf8').replace(/\s+/g, ' ')
    const editWxml = readFileSync(DIR + '../../pages/me/edit-user/edit-user.wxml', 'utf8').replace(/\s+/g, ' ')
    const joinTs = readFileSync(DIR + '../../pages/join/join.ts', 'utf8')
    const editTs = readFileSync(DIR + '../../pages/me/edit-user/edit-user.ts', 'utf8')
    expect(joinWxml).toContain('loading="{{submitting}}"')
    expect(editWxml).toContain('loading="{{submitting}}"')
    expect(joinWxml).toContain('bind:busychange="onBusyChange"')
    expect(editWxml).toContain('bind:busychange="onBusyChange"')
    expect(joinTs).toContain('onBusyChange')
    expect(editTs).toContain('onBusyChange')
  })
})
