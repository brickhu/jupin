import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = fileURLToPath(new URL('./', import.meta.url))
const TS = readFileSync(HERE + 'flashies.ts', 'utf-8')

describe('flashies · 音效归图标自己的入场动画', () => {
  it('三个 scene 的入场动画自带音效，时间从该图标开始出场起算', () => {
    expect(TS).toContain("cookie: [{ at: 220, src: '/assets/cookie-land.wav' }]")
    expect(TS).toContain("trophy: [{ at: 0, src: '/assets/trophy.wav' }]")
    expect(TS).toContain("flame: [{ at: 0, src: '/assets/match.wav' }]")
    expect(TS).toContain('beginIconSound(0, p.startedAt)')
    expect(TS).toContain('beginIconSound(p.index + 1, p.startedAt)')
    expect(TS).toContain('tickIconSound(now)')
  })

  it('每个 cue 只响一次，且从 scene 自身取而不是相机层硬编码', () => {
    expect(TS).toContain('p.soundFired[i] = true')
    expect(TS).toContain('sceneEnterSounds(scene)')
    expect(TS).toContain('playSound(cue.src)')
  })
})
