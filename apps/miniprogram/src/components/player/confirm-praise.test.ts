import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf-8')
const PLAYER_WXML = read('./player.wxml')
const PLAYER_TS = read('./player.ts')
const CONTROLLER = read('../../pages/index/player-controller.ts')

describe('confirm 顶部的得分点评（替换「👍 第N次挑战」）', () => {
  it('⭐ WXML：有 checkPraiseText 就显示新点评，没有才回退挑战次数', () => {
    expect(PLAYER_WXML).toContain("{{checkPraiseEmoji || '👍'}}")
    expect(PLAYER_WXML).toContain('wx:if="{{checkPraiseText}}"')
    expect(PLAYER_WXML).toContain('wx:elif="{{checkAttemptNo > 0}}"')
    expect(PLAYER_WXML).toContain('{{checkPraiseText}}')
  })

  it('⭐ player：confirm 的点评从 check 带进 data，离开 / 清 confirm 时清掉', () => {
    expect(PLAYER_TS).toContain('checkPraiseEmoji: check.praiseEmoji ?? \'\'')
    expect(PLAYER_TS).toContain('checkPraiseText: check.praiseText ?? \'\'')
    expect(PLAYER_TS).toContain("checkPraiseEmoji: '',") // clearCheckView 里要复位
  })

  it('⭐ controller：checkOf 按三维分算 feedback，两处入口都带（不再区分 fresh / pending）', () => {
    expect(CONTROLLER).toContain('voiceFeedbackOf(r.parts as ScoreParts | undefined)')
    expect(CONTROLLER).toContain('praiseEmoji: feedback?.emoji')
    expect(CONTROLLER).toContain('praiseText: feedback?.text')
    // 声音只跟总分十档走（不再从点评的 key 取音频）
    expect(CONTROLLER).toContain('scoreSoundSrcOf(r.score)')
    expect(CONTROLLER).toContain('scoreSoundSrc,')
    expect(CONTROLLER).not.toContain('voiceFeedbackSrcOf(')
    expect(CONTROLLER).not.toContain('withVoiceFeedback')
    // 两个「服务端结果 → confirm」的入口都是同一个 checkOf
    expect((CONTROLLER.match(/\.check\s*=\s*checkOf\(/g) ?? []).length).toBe(2)
  })
})
