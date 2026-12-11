import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * ⭐⭐ 录音管线（`lib/audio/mic-recorder.ts`）的守门。
 *
 * 原来这些规则在 `components/recorder` 的测试里；组件收成通用方法之后搬到这里。
 * ⚠️ 只守**管线**（麦克风 / VAD / 提示音顺序），不守 UI —— UI 归 `<player>`。
 */
const SRC = readFileSync(new URL('./mic-recorder.ts', import.meta.url), 'utf-8')
  .split('\n')
  .filter((l) => {
    const t = l.trim()
    return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
  })
  .join('\n')

/** 取 `const <name> = (...) => { ... }` 的函数体（2 空格缩进，结尾 `\n  }`） */
function fnBody(name: string): string {
  const i = SRC.indexOf('const ' + name + ' = ')
  expect(i, '找不到 ' + name).toBeGreaterThan(-1)
  const end = SRC.indexOf('\n  }\n', i)
  return SRC.slice(i, end === -1 ? undefined : end)
}

describe('录音管线 —— 麦克风开着时不放声音', () => {
  it('⭐⭐ 开始录音：先停所有声音 → 再"嘟" → 最后开麦', () => {
    const body = fnBody('start')
    const stop = body.indexOf('stopAudio()')
    const cues = body.indexOf('stopCues()')
    const beep = body.indexOf('playBeep()')
    const start = body.indexOf('session.start()')
    expect(stop).toBeGreaterThan(-1)
    expect(cues).toBeGreaterThan(-1)
    expect(beep).toBeGreaterThan(stop)
    expect(beep).toBeGreaterThan(cues)
    expect(start, '开麦排到了"嘟"之前 ⇒ 提示音会被录进去').toBeGreaterThan(beep)
  })

  it('⭐⭐ "叮"只在录音落地回调里响，不在"说停"那一刻', () => {
    expect(fnBody('onDone')).toContain('playDing()')
    expect(fnBody('requestStop')).not.toContain('playDing()')
  })

  it('⭐ 全文件只放两次提示音（开录"嘟" + 落地"叮"）', () => {
    const plays = [...SRC.matchAll(/\bplay(?:Beep|Ding)\w*\(/g)].map((m) => m[0])
    expect(plays.sort()).toEqual(['playBeep(', 'playDing('])
  })
})

describe('录音管线 —— 结束条件与兜底', () => {
  it('⭐⭐ 词数为 0 一律不自停（否则词表一空，自动结束静默失效）', () => {
    const body = fnBody('onFrame')
    expect(body).toContain('if (opts.wordCount <= 0) return')
  })

  it('⭐ 自动结束要防重入（满足条件后每帧都会再判一次）', () => {
    const body = fnBody('onFrame')
    expect(body.indexOf('if (stopSent) return')).toBeGreaterThan(-1)
  })

  it('⭐ 30 秒硬上限 + 3 秒停止看门狗都还在', () => {
    expect(SRC).toMatch(/const MAX_RECORD_MS = 30_000/)
    expect(SRC).toMatch(/const STOP_WATCHDOG_MS = 3_000/)
  })

  it('⭐ 失败/结束都会清掉定时器，不留悬挂的 setTimeout', () => {
    expect(fnBody('onDone')).toContain('clearTimers()')
    expect(fnBody('fail')).toContain('dispose()')
    expect(fnBody('dispose')).toContain('clearTimers()')
  })
})

describe('录音管线 —— 纯 headless', () => {
  it('⭐ 不再是组件：没有 Component / 选择器 / canvas', () => {
    expect(SRC, '又变回组件了').not.toContain('Component(')
    expect(SRC).not.toContain('createSelectorQuery')
    expect(SRC).not.toContain('#wave')
  })
})
