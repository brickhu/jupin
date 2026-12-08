import { afterEach, describe, expect, it } from 'vitest'
import { env } from '../env'
import { audioKeyOf, audioRefOf, localStandardAudioKey } from './standard-audio'

/**
 * ⚠️ 这是**回归测试**：本机的标准音一度去云桶里找，报「拿不到标准音」。
 *    原因不是「本机没有对象存储」，而是判据用错了：
 *    `.env.local` 里同时配着 WX_CLOUD_ENV_ID / COS_BUCKET（本机也要能直传录音、头像），
 *    于是 fileIdOf() 在本机也成功 —— 只看它就等于把本机也当成云托管。
 */
const ID = 'a'.repeat(64)
const KEY = 'content/audio/' + ID + '.mp3'

describe('audioRefOf', () => {
  const original = env.STORAGE
  afterEach(() => {
    env.STORAGE = original
  })

  it('本机（STORAGE=local）给服务端路径 —— 云环境变量配了也不能走云', () => {
    env.STORAGE = 'local'
    expect(audioRefOf({ key: KEY })).toEqual({ full: '/media/articles/' + ID + '.mp3', kind: 'http' })
  })

  it('没有 key ⇒ null（客户端据此隐藏播放入口，而不是给一个点了 404 的按钮）', () => {
    expect(audioRefOf({ key: '' })).toBe(null)
  })

  it('云托管（STORAGE=wxcloud）给 fileID；云环境变量缺失时退回服务端路径', () => {
    env.STORAGE = 'wxcloud'
    const ref = audioRefOf({ key: KEY })
    if (env.WX_CLOUD_ENV_ID && env.COS_BUCKET) {
      expect(ref).toEqual({
        full: 'cloud://' + env.WX_CLOUD_ENV_ID + '.' + env.COS_BUCKET + '/' + KEY,
        kind: 'cloud',
      })
    } else {
      // 裸环境（CI）没有云坐标 —— 只能退回本机那条路，但至少不能是空的
      expect(ref?.kind).toBe('http')
    }
  })
})

/**
 * ⭐ `localStandardAudioKey` —— "本机这一行该不该有标准音"的**唯一判断**：
 *    判据只有"盘上有没有这个 mp3"（不查清单、不看是谁写的）。
 */
describe('localStandardAudioKey —— 本机标准音的判据', () => {
  const root = '/tmp/root'
  const hit = (abs: string) => abs === root + '/' + KEY

  it('盘上有这个文件 ⇒ 返回 key', () => {
    expect(localStandardAudioKey(ID, { root, exists: hit })).toBe(KEY)
  })

  it('盘上没有 ⇒ null（不是"补一个默认 key"）', () => {
    expect(localStandardAudioKey(ID, { root, exists: () => false })).toBe(null)
  })

  it('静态根缺失 ⇒ null（不猜路径）', () => {
    expect(localStandardAudioKey(ID, { root: null, exists: () => true })).toBe(null)
  })

  it('音色 → key 的规则：英音是 .uk.mp3（美音沿用 .mp3）', () => {
    expect(audioKeyOf(ID)).toBe(KEY)
    expect(audioKeyOf(ID, 'uk')).toBe('content/audio/' + ID + '.uk.mp3')
  })
})
