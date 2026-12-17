import { describe, expect, it } from 'vitest'

import { cleanScore, jpegSize } from './cover-art'

describe('cover-art 的纯逻辑', () => {
  it('人物图淘汰，干净氛围图加分', () => {
    expect(cleanScore('portrait of a woman')).toBe(-1)
    expect(cleanScore('foggy sea minimal cinematic')).toBeGreaterThan(cleanScore('vase'))
  })

  it('jpegSize 读 SOF 的宽高（不是图库报的原图尺寸）', () => {
    const jpg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0xd0, 0x05, 0x00, 0x03,
      0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
    ])
    expect(jpegSize(jpg)).toEqual({ width: 1280, height: 720 })
    expect(jpegSize(new Uint8Array([1, 2, 3]))).toEqual({ width: 0, height: 0 })
  })
})
