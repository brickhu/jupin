import { describe, expect, it } from 'vitest'

import {
  PARTICIPATION_WINDOW_KEEP,
  PARTICIPATION_WINDOW_MAX,
  trimParticipationWindow,
} from './participation-window'

const listOf = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

describe('我的跟读列表滑动窗口', () => {
  it('不超过上限时原样保留、offset 不丢', () => {
    const rows = listOf(PARTICIPATION_WINDOW_MAX)
    const out = trimParticipationWindow(rows, 70)
    expect(out.rows).toEqual(rows)
    expect(out.current).toBe(70)
    expect(out.dropFront).toBe(0)
    expect(out.dropTail).toBe(0)
  })

  it('超过上限时裁到固定大小，保留当前卡及前后窗口', () => {
    const rows = listOf(PARTICIPATION_WINDOW_MAX + 30)
    const current = PARTICIPATION_WINDOW_MAX + 20
    const out = trimParticipationWindow(rows, current)
    expect(out.rows).toHaveLength(PARTICIPATION_WINDOW_KEEP)
    expect(out.rows[out.current]).toBe(rows[current])
    expect(out.dropFront + out.dropTail).toBe(rows.length - PARTICIPATION_WINDOW_KEEP)
  })

  it('在头部附近回看时优先保留前面与当前，裁掉尾部；在尾部时裁掉头部', () => {
    const rows = listOf(PARTICIPATION_WINDOW_MAX + 40)
    const nearHead = trimParticipationWindow(rows, 2)
    expect(nearHead.rows[0]).toBe(1)
    expect(nearHead.dropFront).toBe(0)
    expect(nearHead.dropTail).toBeGreaterThan(0)
    expect(nearHead.rows[nearHead.current]).toBe(3)

    const nearTail = trimParticipationWindow(rows, rows.length - 2)
    expect(nearTail.dropFront).toBeGreaterThan(0)
    expect(nearTail.dropTail).toBe(0)
    expect(nearTail.rows[nearTail.current]).toBe(rows[rows.length - 2])
  })
})
