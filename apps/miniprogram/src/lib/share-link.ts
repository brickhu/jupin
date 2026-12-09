/**
 * ⭐ **扫码进入首页时解析分享链接的参数**（prd §7.11a）。
 *
 * 小程序码的 path 是 `pages/index/index?participation=<id>&autoplay=false`，
 * 打开时这些参数直接落在 `onLoad(options)` 上。
 *
 * 兼容两件事：
 *   · `scene`（如果将来换成 unlimited 码，参数会塞在 scene 里）；
 *   · `autoplay` 缺省 = **true**（只有显式 false 才不自动播）。
 *
 * ⚠️ 纯函数（不碰 wx / 页面）：单测钉住"哪些形状能认出来"。
 */
export interface ShareLaunch {
  /** 要展示的参与记录 id；'' = 这不是分享战绩链接 */
  participationId: string
  /** 第一屏加载完要不要自动播（只有显式 `autoplay=false` 才是 false） */
  autoplay: boolean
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
  let autoplay = String(opts.autoplay ?? '') !== 'false'

  /**
   * `scene` 的两种形态：
   *   · `participation=<id>&autoplay=false`（把查询串整段塞进 scene）；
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
    if (autoplay && paramOf(scene, 'autoplay') === 'false') autoplay = false
  }

  const id = participationId.trim()
  return { participationId: isParticipationId(id) ? id : '', autoplay }
}
