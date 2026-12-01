import { describe, expect, it } from 'vitest'
import {
  ARTICLE_DELIVERIES,
  DELIVERY_HINT,
  DELIVERY_LABEL,
  deliveryOptions,
  normalizeDelivery,
} from './delivery'

describe('表达档位（delivery）', () => {
  it('七档都认得出来，且每档都有中文名与念法', () => {
    for (const d of ARTICLE_DELIVERIES) {
      expect(normalizeDelivery(d)).toBe(d)
      expect(DELIVERY_LABEL[d].length).toBeGreaterThan(0)
      expect(DELIVERY_HINT[d].length).toBeGreaterThan(0)
    }
    expect(ARTICLE_DELIVERIES).toHaveLength(7)
  })

  it('大小写 / 前后空白不影响（手改过的 JSON 很常见）', () => {
    expect(normalizeDelivery('  WARM ')).toBe('warm')
    expect(normalizeDelivery('Calm')).toBe('calm')
  })

  it('中文名也认 —— 表单里人写的是「温和鼓励」', () => {
    expect(normalizeDelivery('温和鼓励')).toBe('warm')
    expect(normalizeDelivery('抒情收束')).toBe('awe')
  })

  it('认不出就是 null，绝不补默认档位', () => {
    expect(normalizeDelivery(undefined)).toBeNull()
    expect(normalizeDelivery(null)).toBeNull()
    expect(normalizeDelivery('')).toBeNull()
    expect(normalizeDelivery('   ')).toBeNull()
    expect(normalizeDelivery('excited')).toBeNull()
    expect(normalizeDelivery(3)).toBeNull()
    expect(normalizeDelivery({})).toBeNull()
    // ⚠️ 表演腔不在枚举里：狂喜 / 耳语会扭曲元音与重音（见 prd §8.1）
    expect(normalizeDelivery('angry')).toBeNull()
    expect(normalizeDelivery('whisper')).toBeNull()
  })

  it('下拉选项 = 枚举顺序，值一律是英文 key', () => {
    const opts = deliveryOptions()
    expect(opts.map((o) => o.value)).toEqual([...ARTICLE_DELIVERIES])
    expect(opts.map((o) => o.label)).toEqual(ARTICLE_DELIVERIES.map((d) => DELIVERY_LABEL[d]))
  })
})
