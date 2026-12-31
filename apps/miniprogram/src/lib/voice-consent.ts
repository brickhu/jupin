/**
 * 加入页《录音采集协议》的同意记录（PRD §7.16）。
 *
 * 协议是独立的《录音采集协议》：只采集朗读录音，不采集、不提取声纹。
 * 用户只在加入页勾选并提交；注册成功后把当前协议版本记在本机作为同意留痕。
 *
 * ⚠️ 录音前不检查这份记录、不据此弹窗——录音只走微信系统麦克风权限。
 * ⚠️ 日期是页面展示给人看的；版本号记录加入时同意的协议版本（同一天内改协议也要换版本）。
 */
export const VOICE_CONSENT_DATE = '2026-12-31'
/** 协议内容版本：.4 改为按单条录音决定是否允许别人在榜单收听；分享回流不受影响 */
export const VOICE_CONSENT_VERSION = '2026-12-31.4'

const KEY = 'jushuo.voiceConsent'

/** 加入页注册成功后记录当前版本；写不进去返回 false（不伪造已记录）。 */
export function markVoiceConsent(): boolean {
  try {
    wx.setStorageSync(KEY, { version: VOICE_CONSENT_VERSION, acceptedAt: Date.now() })
    return true
  } catch {
    /* 本地记录失败不影响已完成的加入 */
    return false
  }
}
