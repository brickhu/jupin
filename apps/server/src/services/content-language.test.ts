import { describe, expect, it } from 'vitest'

import { languageGateOf } from './content-language'

const ENGLISH = 'Simplicity is the ultimate sophistication.'

describe('languageGateOf —— 相似度之前的语言硬门槛', () => {
  it('中文 / 日文 / 韩文 / 俄文等非拉丁文字直接拒绝，并带具体片段', () => {
    for (const text of ['你好世界', 'こんにちは', '안녕하세요', 'привет', 'Simplicity 你好']) {
      const r = languageGateOf(text, ENGLISH)
      expect(r).not.toBeNull()
      expect(r?.detail).toContain('非英文')
    }
    expect(languageGateOf('Simplicity 你好', ENGLISH)?.detail).toContain('你好')
  })

  it('拉丁字母的其它语言（法 / 西 / 德）也拒绝', () => {
    for (const text of ['Bonjour tout le monde', 'Hola, cómo estás', 'Guten Morgen', 'Merci beaucoup']) {
      const r = languageGateOf(text, ENGLISH)
      expect(r, text).not.toBeNull()
      expect(r?.detail).toContain('非英文')
    }
  })

  it('英文正常句 / 短英文原文读取放行；数字与百分比等价写法不被语言识别误伤', () => {
    expect(languageGateOf('Simplicity is ultimate wrong', ENGLISH)).toBeNull()
    expect(languageGateOf('alpha bravo wrong', 'alpha bravo charlie delta echo foxtrot')).toBeNull()
    expect(languageGateOf('simplicity is the ultimate sophistication', ENGLISH)).toBeNull()
    expect(languageGateOf('Open the door', 'Open the door now')).toBeNull()
    expect(languageGateOf('I love you', 'I love you')).toBeNull()
    expect(languageGateOf('In twenty twenty-six we start', 'In 2026 we start')).toBeNull()
    expect(languageGateOf('Sales grew ten percent this year', 'Sales grew 10% this year')).toBeNull()
  })

  it('空白 / 纯数字纯符号不靠语言识别拦截（留给后续相似度 / 空转写处理）', () => {
    expect(languageGateOf('   ', ENGLISH)).toBeNull()
    expect(languageGateOf('2026', 'In 2026 we start')).toBeNull()
    expect(languageGateOf('...', ENGLISH)).toBeNull()
  })
})
