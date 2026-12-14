import { beforeEach, describe, expect, it } from 'vitest'

import {
  registerSheetDrag,
  sheetDragOf,
  unregisterSheetDrag,
  type SheetDragApi,
} from './sheet-drag'

const api = (tag: string): SheetDragApi => ({
  beginDrag: () => {},
  dragMove: () => {},
  dragEnd: () => {},
})

describe('sheet-drag 注册表', () => {
  beforeEach(() => {
    unregisterSheetDrag('a', api('x'))
    unregisterSheetDrag('b', api('x'))
  })

  it('按 key 取回同一个实例', () => {
    const a = api('a')
    registerSheetDrag('a', a)
    expect(sheetDragOf('a')).toBe(a)
    expect(sheetDragOf('b')).toBeNull()
  })

  it('卸载只删自己登记的那份', () => {
    const a1 = api('a1')
    const a2 = api('a2')
    registerSheetDrag('a', a1)
    registerSheetDrag('a', a2)
    unregisterSheetDrag('a', a1)
    expect(sheetDragOf('a')).toBe(a2)
    unregisterSheetDrag('a', a2)
    expect(sheetDragOf('a')).toBeNull()
  })

  it('空 key 不登记', () => {
    const a = api('a')
    registerSheetDrag('', a)
    expect(sheetDragOf('')).toBeNull()
  })
})
