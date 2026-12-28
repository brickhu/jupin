import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HIDE_SOUND_SRC, SCENE_ENTER_SOUNDS, createSceneSoundTimeline, sceneEnterSounds } from './sounds'

/**
 * 场景音效归 scene 的入场动画时钟：cookie 220ms / trophy 0ms / flame 0ms；每 cue 只响一次。
 */
describe('flashies-three 场景音效', () => {
  it('固定配套表：cookie / trophy / flame / infinity 各自使用对应入场 cue', () => {
    expect(SCENE_ENTER_SOUNDS.cookie).toEqual([{ at: 220, src: '/subpackages/flashies/assets/cookie-land.mp3' }])
    expect(SCENE_ENTER_SOUNDS.trophy).toEqual([{ at: 0, src: '/subpackages/flashies/assets/trophy.mp3' }])
    expect(SCENE_ENTER_SOUNDS.flame).toEqual([{ at: 0, src: '/subpackages/flashies/assets/match.mp3' }])
    expect(SCENE_ENTER_SOUNDS.infinity).toEqual([{ at: 110, src: '/subpackages/flashies/assets/liquid-glass-flow.mp3' }])
    expect(sceneEnterSounds('infinity')).toEqual([{ at: 110, src: '/subpackages/flashies/assets/liquid-glass-flow.mp3' }])
  })

  it('5 个场景音效资源都存在于 flashies 分包资产目录', () => {
    for (const src of [
      ...Object.values(SCENE_ENTER_SOUNDS).flat().map((c) => c.src),
      HIDE_SOUND_SRC,
    ]) {
      expect(src.startsWith('/subpackages/flashies/assets/'), src).toBe(true)
      expect(existsSync(new URL('../../assets/' + src.split('/').pop(), import.meta.url)), src).toBe(true)
    }
  })

  it('返回副本 + 未知 scene 回落 cookie', () => {
    const a = sceneEnterSounds('cookie')
    expect(a).toEqual([{ at: 220, src: '/subpackages/flashies/assets/cookie-land.mp3' }])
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
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3'])
    tl.tick(1221)
    tl.tick(2000)
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3'])
  })

  it('trophy / flame：0ms cue 在 begin 立刻响一次；tick 不再重复', () => {
    const played: string[] = []
    const tl = createSceneSoundTimeline((src) => played.push(src))
    tl.begin('trophy', 5000)
    expect(played).toEqual(['/subpackages/flashies/assets/trophy.mp3'])
    tl.tick(5000)
    tl.tick(6000)
    expect(played).toEqual(['/subpackages/flashies/assets/trophy.mp3'])
    tl.begin('flame', 7000)
    expect(played).toEqual(['/subpackages/flashies/assets/trophy.mp3', '/subpackages/flashies/assets/match.mp3'])
    tl.tick(7500)
    expect(played).toEqual(['/subpackages/flashies/assets/trophy.mp3', '/subpackages/flashies/assets/match.mp3'])
  })

  it('infinity：入场 110ms 播放液体流过玻璃管道声，且只响一次', () => {
    const played: string[] = []
    const tl = createSceneSoundTimeline((src) => played.push(src))
    tl.begin('infinity', 4000)
    expect(played).toEqual([])
    tl.tick(4109)
    expect(played).toEqual([])
    tl.tick(4110)
    expect(played).toEqual(['/subpackages/flashies/assets/liquid-glass-flow.mp3'])
    tl.tick(4200)
    expect(played).toEqual(['/subpackages/flashies/assets/liquid-glass-flow.mp3'])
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
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3'])
    tl.tick(2221)
    expect(played).toEqual(['/subpackages/flashies/assets/cookie-land.mp3'])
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
    expect(played).toEqual([HIDE_SOUND_SRC, '/subpackages/flashies/assets/trophy.mp3'])
    tl.leave()
    expect(played).toEqual([HIDE_SOUND_SRC, '/subpackages/flashies/assets/trophy.mp3', HIDE_SOUND_SRC])
  })
})
