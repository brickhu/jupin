/**
 * ⭐ **扫码进入首页时解析分享链接的参数**（prd §7.11a）。
 *
 * 现在的路径只有两种：
 *   · `pages/index/index?participation=<id>`            —— 不带语音
 *   · `pages/index/index?participation=<id>&audio=true` —— 带语音
 *
 * ⚠️ **不再有 `autoplay` 参数**（用户 2026-12-09 定）：
 *    只要带 `participation`，首页就「先弹回流浮层、列表不自动播」；
 *    是否自动播由页面决定，不由 URL 决定。
 *
 * 兼容 `scene`（unlimited 码的形态），纯函数，单测钉住形状。
 */
export interface ShareLaunch {
  /** 要展示的参与记录 id；'' = 这不是分享战绩链接 */
  participationId: string
  /** 这次分享有没有开放语音（URL 里的 `audio=true`） */
  audio: boolean
}

function paramOf(query: string, key: string): string {
  for (const part of String(query ?? '').split('&')) {
    if (!part) continue
    const at = part.indexOf('=')
    const rawKey = at < 0 ? part : part.slice(0, at)
    const rawVal = at < 0 ? '' : part.slice(at + 1)
    let k = rawKey
    let v = rawVal
    try {
      k = decodeURIComponent(rawKey)
      v = decodeURIComponent(rawVal)
    } catch {
      /* 不是合法的 URL 编码：按原文比 */
    }
    if (k === key) return v
  }
  return ''
}

/** 24 位十六进制 = 一条参与记录的地址（见 shared/participation-id） */
export function isParticipationId(value: string): boolean {
  return /^[0-9a-f]{24}$/.test(String(value ?? '').trim())
}

export function parseShareLaunch(
  options?: Record<string, string | undefined> | null,
): ShareLaunch {
  const opts = options ?? {}
  let participationId = String(opts.participation ?? '').trim()
  let audio = String(opts.audio ?? '') === 'true'

  /**
   * `scene` 的形态：
   *   · `participation=<id>&audio=true`（整段查询串塞进 scene）；
   *   · 直接就是 id（unlimited 码的常见用法）。
   * ⚠️ 只在这一条上做兜底，**不覆盖**显式的 query 参数。
   */
  const sceneRaw = String(opts.scene ?? '').trim()
  if (sceneRaw) {
    let scene = sceneRaw
    try {
      scene = decodeURIComponent(sceneRaw)
    } catch {
      /* 保持原文 */
    }
    if (!participationId) participationId = paramOf(scene, 'participation') || paramOf(scene, 'p')
    if (!participationId && isParticipationId(scene)) participationId = scene
    if (!audio && paramOf(scene, 'audio') === 'true') audio = true
  }

  const id = participationId.trim()
  const valid = isParticipationId(id)
  /** audio 只属于「有 participation」的链接；没有参与 id 时它没有意义 */
  return { participationId: valid ? id : '', audio: valid ? audio : false }
}
