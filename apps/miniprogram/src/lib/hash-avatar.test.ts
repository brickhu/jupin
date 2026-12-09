import { inflateSync } from 'node:zlib'

import { describe, expect, it } from 'vitest'

import { hashAvatarDataUri, hashAvatarPngBytes, hashAvatarSpecOf } from './hash-avatar'

function chunksOf(bytes: number[]): { type: string; data: number[] }[] {
  const out: { type: string; data: number[] }[] = []
  let at = 8
  while (at < bytes.length) {
    const len = ((bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!) >>> 0
    const type = String.fromCharCode(...bytes.slice(at + 4, at + 8))
    const data = bytes.slice(at + 8, at + 8 + len)
    out.push({ type, data })
    at += 12 + len
  }
  return out
}

describe('hash-avatar —— 没有头像时由用户 id 生成的确定性头像', () => {
  it('同一个 id 永远同一张；不同 id 有不同图案 / 颜色', () => {
    expect(hashAvatarSpecOf('7')).toEqual(hashAvatarSpecOf('7'))
    expect(hashAvatarSpecOf('7')).not.toEqual(hashAvatarSpecOf('8'))
    expect(hashAvatarDataUri('7')).toBe(hashAvatarDataUri('7'))
    expect(hashAvatarDataUri('7')).not.toBe(hashAvatarDataUri('8'))
  })

  it('5×5 左右对称（看起来像徽章，不是随机噪点）', () => {
    const spec = hashAvatarSpecOf('42')
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        expect(spec.cells[row * 5 + col]).toBe(spec.cells[row * 5 + (4 - col)])
      }
    }
    expect(spec.cells.length).toBe(25)
  })

  it('PNG 结构合法：IHDR 25×25、IDAT 可 inflate、原始像素长度 1900', () => {
    const bytes = hashAvatarPngBytes('42')
    expect(bytes.slice(0, 8)).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const chunks = chunksOf(bytes)
    expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND'])

    const ihdr = chunks[0]!.data
    const width = ((ihdr[0]! << 24) | (ihdr[1]! << 16) | (ihdr[2]! << 8) | ihdr[3]!) >>> 0
    const height = ((ihdr[4]! << 24) | (ihdr[5]! << 16) | (ihdr[6]! << 8) | ihdr[7]!) >>> 0
    expect(width).toBe(25)
    expect(height).toBe(25)

    const raw = inflateSync(Buffer.from(chunks[1]!.data))
    expect(raw.length).toBe(25 * (1 + 25 * 3))
    expect(raw[0]).toBe(0)
  })

  it('data URI 是 PNG base64，可直接给 <image src> / 离屏画布', () => {
    const uri = hashAvatarDataUri('42')
    expect(uri.startsWith('data:image/png;base64,')).toBe(true)
    const b64 = uri.slice('data:image/png;base64,'.length)
    const bytes = Array.from(Buffer.from(b64, 'base64'))
    expect(bytes.slice(0, 8)).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  })
})
