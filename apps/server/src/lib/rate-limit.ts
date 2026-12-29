/**
 * ⭐ 进程内固定窗口限流（单副本够用；重启会清零，不承诺跨实例共享额度）。
 */
export interface RateLimitDecision {
  allowed: boolean
  limit: number
  /** 当前窗口里还允许几次（被拒时为 0） */
  remaining: number
  /** 被拒时距离窗口重置的秒数（至少 1） */
  retryAfterSec: number
  /** 当前窗口开始时刻（毫秒） */
  windowStart: number
}

interface Bucket {
  windowStart: number
  count: number
}

export class FixedWindowRateLimiter {
  private readonly buckets = new Map<string, Bucket>()

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {
    if (!Number.isInteger(limit) || limit <= 0) throw new Error('limit 必须为正整数')
    if (!Number.isFinite(windowMs) || windowMs <= 0) throw new Error('windowMs 必须为正数')
  }

  consume(key: string, now: number = Date.now()): RateLimitDecision {
    let bucket = this.buckets.get(key)
    if (!bucket || now - bucket.windowStart >= this.windowMs) {
      if (!bucket) this.evictIfNeeded(now)
      bucket = { windowStart: now, count: 0 }
      this.buckets.delete(key)
      this.buckets.set(key, bucket)
    }

    if (bucket.count >= this.limit) {
      return {
        allowed: false,
        limit: this.limit,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((bucket.windowStart + this.windowMs - now) / 1000)),
        windowStart: bucket.windowStart,
      }
    }

    bucket.count += 1
    return {
      allowed: true,
      limit: this.limit,
      remaining: Math.max(0, this.limit - bucket.count),
      retryAfterSec: 0,
      windowStart: bucket.windowStart,
    }
  }

  private evictIfNeeded(now: number): void {
    if (this.buckets.size < this.maxKeys) return
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.windowStart >= this.windowMs) this.buckets.delete(key)
    }
    while (this.buckets.size >= this.maxKeys) {
      const oldest = this.buckets.keys().next()
      if (oldest.done) break
      this.buckets.delete(oldest.value)
    }
  }
}

/**
 * ⭐ 从代理头 / socket 地址里取限流桶的 key。
 *
 * 只有当直连地址是本机 / 私网（即请求来自我们自己的反向代理）时才信任
 * `X-Forwarded-For` 的第一个地址；公网直连时忽略客户端可伪造的转发头。
 * Node 的 IPv4-mapped IPv6（`::ffff:127.0.0.1`）按 IPv4 处理。
 */
export function resolveClientAddress(
  remoteAddress: string | null | undefined,
  forwardedFor: string | null | undefined,
): string {
  const direct = normaliseAddress(remoteAddress)
  const forwarded = String(forwardedFor ?? '').split(',')[0]?.trim() ?? ''
  if (direct && !isPrivateOrLoopback(direct)) return direct
  if (forwarded) return normaliseAddress(forwarded) || forwarded
  return direct || 'unknown'
}

function normaliseAddress(raw: string | null | undefined): string {
  const value = String(raw ?? '').trim().toLowerCase()
  return value.startsWith('::ffff:') ? value.slice(7) : value
}

function isPrivateOrLoopback(address: string): boolean {
  if (address === '::1' || address === 'localhost') return true
  if (address.startsWith('127.') || address.startsWith('10.') || address.startsWith('192.168.')) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return true
  if (/^(fc|fd|fe80:)/.test(address)) return true
  return false
}
