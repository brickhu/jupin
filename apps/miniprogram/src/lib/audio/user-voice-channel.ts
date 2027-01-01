/**
 * ⭐ 用户录音共享播放通道的**所有权与请求代次**。
 *
 * 全站所有 `user-voice` 共用同一条旁路通道（Web Audio 的 voice 通道，低版本回退
 * InnerAudioContext）。排行榜 swiper 里每张卡各有一个 `user-voice`，滑屏 / 自动播放时
 * 必须保证：
 *   · 同一时刻只有**最后一次请求**能出声；
 *   · 旧卡的 `stop()` 不能把新卡已经接管的播放停掉；
 *   · 切卡 / 关半屏 / 离页时可以在页面层立即作废所有在途取音并停声。
 *   · 领取通道开始播用户录音前先停掉标准音 / 词音 / 提示音，内容音频全站互斥。
 *
 * 所以把 owner / token 放在这里，组件只领 token、页面只调 `stopUserVoiceChannel()`。
 */
import { stopAudio, stopCues } from './play'
import {
  pauseWebAudio,
  setVoiceEndedHandler,
  stopVoice,
  webAudioAvailable,
  webAudioStatus,
} from './webaudio'

let owner = 0
let token = 0

function stopChannelAudio(): void {
  if (webAudioAvailable()) {
    setVoiceEndedHandler(null)
    stopVoice()
  } else {
    stopAudio()
  }
}

/** 领取通道（同时立即停掉上一段），返回本次播放 token */
export function claimUserVoice(ownerId: number): number {
  stopChannelAudio()
  /** 开始用户录音前先停掉其它内容音频；标准音若正在播则暂停保留位置，不直接 stop 成 idle */
  stopAudio()
  stopCues()
  if (webAudioStatus() === 'playing') pauseWebAudio()
  owner = ownerId
  return ++token
}

export function isUserVoiceOwner(ownerId: number, tokenValue: number): boolean {
  return owner === ownerId && token === tokenValue
}

/**
 * 释放自己持有的通道；只有仍持有 token 的那一个会真的停声。
 * 返回 true 表示确实由本次调用释放并停了声。
 */
export function releaseUserVoice(ownerId: number, tokenValue: number): boolean {
  if (!ownerId || owner !== ownerId || token !== tokenValue) return false
  owner = 0
  token++
  stopChannelAudio()
  return true
}

/** 页面级强制停声并作废所有在途请求（滑屏开始 / 关闭半屏 / 离页） */
export function stopUserVoiceChannel(): void {
  owner = 0
  token++
  stopChannelAudio()
}
