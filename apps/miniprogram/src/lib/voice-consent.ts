/**
 * ⭐ 录音采集授权同意（客户端门槛，PRD §7.16）。
 *
 * 协议是独立的《录音采集协议》：只采集朗读录音，不采集、不提取声纹。这里只保存
 * 「当前协议版本是否已被同意」——真正的门槛在首次录音前；加入页勾选只是通过方式之一。
 *
 * ⚠️ 版本号变化 = 重新询问。不能把旧版本的同意当新版本继续用。
 *    日期是页面展示给人看的；版本号才是同意记录的判据（同一天内改协议也要换版本）。
 * ⚠️ 目前是按设备保存；换设备 / 清缓存后会重新弹出。若以后要做跨设备同步，
 *    应把同样的版本号记录到服务端，而不是继续扩大本地缓存的含义。
 */
export const VOICE_CONSENT_DATE = '2026-12-31'
/** 协议内容版本：2026-12-31.2 改为《录音采集协议》并把运营者改为成都如晤科技有限公司 */
export const VOICE_CONSENT_VERSION = '2026-12-31.2'

const KEY = 'jushuo.voiceConsent'

interface VoiceConsentRecord {
  version?: unknown
  acceptedAt?: unknown
}

function recordOf(raw: unknown): VoiceConsentRecord | null {
  if (!raw || typeof raw !== 'object') return null
  return raw as VoiceConsentRecord
}

/** 当前版本是否已同意；只认版本号完全一致的记录。 */
export function hasVoiceConsent(): boolean {
  try {
    const record = recordOf(wx.getStorageSync(KEY))
    return record?.version === VOICE_CONSENT_VERSION
  } catch {
    return false
  }
}

/** 在用户明确同意当前版本后调用；记录成功才返回 true（写不进去不能假装已同意）。 */
export function markVoiceConsent(): boolean {
  try {
    wx.setStorageSync(KEY, { version: VOICE_CONSENT_VERSION, acceptedAt: Date.now() })
    return hasVoiceConsent()
  } catch {
    /* 存不下就不能假装同意成功：保持未同意，下次继续问 */
    return false
  }
}

/** 撤回 / 清除（给撤回入口与测试用）；清除后下一次录音会重新要求同意。 */
export function clearVoiceConsent(): void {
  try {
    wx.removeStorageSync(KEY)
  } catch {
    /* 清不掉不阻断页面；下一次仍会按未同意处理 */
  }
}
