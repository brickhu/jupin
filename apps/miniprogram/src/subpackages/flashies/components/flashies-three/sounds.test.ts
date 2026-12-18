import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HIDE_SOUND_SRC, SCENE_ENTER_SOUNDS, createSceneSoundTimeline, sceneEnterSounds } from './sounds'

/**
 * 场景音效归 scene 的入场动画时钟：cookie 220ms / trophy 0ms / flame 0ms；每 cue 只响一次。
 */
describe('flashies-three 场景音效', () => {
  it('固定配套表：cookie / trophy / flame / infinity 各自使用对应入场 cue', () => {
    expect(SCENE_ENTER_SOUNDS.cookie).toEqual([{ at: 220, src: '/assets/cookie-land.wav' }])
    expect(SCENE_ENTER_SOUNDS.trophy).toEqual([{ at: 0, src: '/assets/trophy.wav' }])
    expect(SCENE_ENTER_SOUNDS.flame).toEqual([{ at: 0, src: '/assets/match.wav' }])
    expect(SCENE_ENTER_SOUNDS.infinity).toEqual([{ at: 110, src: '/assets/liquid-glass-flow.wav' }])
    expect(sceneEnterSounds('infinity')).toEqual([{ at: 110, src: '/assets/liquid-glass-flow.wav' }])
  })

  it('infinity 的液体玻璃管道音效资源存在于小程序静态资产目录', () => {
    expect(existsSync(new URL('../../../../assets/liquid-glass-flow.wav', import.meta.url))).toBe(true)
  })

  it('返回副本 + 未知 scene 回落 cookie', () => {
    const a = sceneEnterSounds('cookie')
    expect(a).toEqual([{ at: 220, src: '/assets/cookie-land.wav' }])
    a[0]!.at = 999
    expect(sceneEnterSounds('cookie')[0]!.at).toBe(220)
    expect(sceneEnterSounds('nope')).toEqual(sceneEnterSounds('cookie'))
  })

  it('cookie：从入场起点 220ms 后才响，且只响一次', () => {
    const played: string[] = []
    const tl = createSceneSoundTimeline((src) => played.push(src))
    tl.begin('cookie', 1000)
    expect(played).toEqual([]) // 220ms cue 不能提前响
    tl.tick(1219)
    expect(played).toEqual([])
    tl.tick(1220)
    expect(played).toEqual(['/assets/cookie-land.wav'])
    tl.tick(1221)
    tl.tick(2000)
    expect(played).toEqual(['/assets/cookie-land.wav'])
  })

  it('trophy / flame：0ms cue 在 begin 立刻响一次；tick 不再重复', () => {
    const played: string[] = []
    const tl = createSceneSoundTimeline((src) => played.push(src))
    tl.begin('trophy', 5000)
    expect(played).toEqual(['/assets/trophy.wav'])
    tl.tick(5000)
    tl.tick(6000)
    expect(played).toEqual(['/assets/trophy.wav'])
    tl.begin('flame', 7000)
    expect(played).toEqual(['/assets/trophy.wav', '/assets/match.wav'])
    tl.tick(7500)
    expect(played).toEqual(['/assets/trophy.wav', '/assets/match.wav'])
  })

  it('infinity：入场 110ms 播放液体流过玻璃管道声，且只响一次', () => {
    const played: string[] = []
    const tl = createSceneSoundTimeline((src) => played.push(src))
    tl.begin('infinity', 4000)
    expect(played).toEqual([])
    tl.tick(4109)
    expect(played).toEqual([])
    tl.tick(4110)
    expect(played).toEqual(['/assets/liquid-glass-flow.wav'])
    tl.tick(4200)
    expect(played).toEqual(['/assets/liquid-glass-flow.wav'])
  })

  it('reset 会停掉未触发的 cue；切 scene 重新起时钟；播放抛错不影响状态', () => {
    const played: string[] = []
    const tl = createSceneSoundTimeline((src) => {
      if (src.includes('match')) throw new Error('boom')
      played.push(src)
    })
    tl.begin('cookie', 100)
    tl.tick(250) // 还没到 220
    expect(tl.debug().fired).toEqual([false])
    tl.reset()
    tl.tick(1000)
    expect(played).toEqual([])
    tl.begin('cookie', 2000)
    expect(tl.debug().fired).toEqual([false])
    tl.tick(2220)
    expect(played).toEqual(['/assets/cookie-land.wav'])
    tl.tick(2221)
    expect(played).toEqual(['/assets/cookie-land.wav'])
    // 0ms 抛错的 cue 也标记 fired，不会每帧重试
    tl.begin('flame', 3000)
    expect(tl.debug().fired).toEqual([true])
    tl.tick(3100)
    expect(tl.debug().fired).toEqual([true])
  })
})


describe('flashies-three 统一离场「收起」音', () => {
  it('任何 scene 真正离场都只播一次 collapse；未响的入场 cue 不再补响', () => {
    const played: string[] = []
    const tl = createSceneSoundTimeline((src) => played.push(src))
    tl.begin('cookie', 1000)
    expect(played).toEqual([])
    tl.leave()
    expect(played).toEqual([HIDE_SOUND_SRC])
    tl.leave() // 重复 hide 不重复响
    tl.tick(1220)
    expect(played).toEqual([HIDE_SOUND_SRC])
    tl.reset()
    tl.begin('trophy', 2000)
    expect(played).toEqual([HIDE_SOUND_SRC, '/assets/trophy.wav'])
    tl.leave()
    expect(played).toEqual([HIDE_SOUND_SRC, '/assets/trophy.wav', HIDE_SOUND_SRC])
  })
})
