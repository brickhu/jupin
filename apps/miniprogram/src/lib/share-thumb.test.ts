import { BRAND } from '@jushuo/shared'
import { describe, expect, it } from 'vitest'

import { COPY } from '../copy/zh-CN'

describe('share-thumb 底部文案', () => {
  it('⭐ 左下角为「英文金句，跟读上榜 →」，与分享卡共用定位短句', () => {
    expect(COPY.messages.lib.shareThumb.buildShareThumb).toBe(BRAND.shareTagline + ' →')
    expect(COPY.messages.lib.shareThumb.buildShareThumb).toBe('英文金句，跟读上榜 →')
  })
})
