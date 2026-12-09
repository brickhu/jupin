/**
 * ⭐⭐ **没有头像的用户 = 由 id 生成的 hash-avatar**（用户 2026-12-09 定）。
 *
 * 以前头像有三套兜底：有的地方用本地默认图、有的地方用「底色 + 昵称首字」，
 * 同一个用户在导航栏 / 榜单 / 回流弹层里长得不一样。现在只有一条规则：
 *
 *   **有 avatarUrl ⇒ 用真实头像；没有 ⇒ `hashAvatarDataUri(userId)`。**
 *
 * 为什么是**本地生成的 PNG data URI**，不是远程 hash-avatar 服务：
 *   · 小程序 <image> 用远程地址要配 downloadFile 合法域名，多一个上线坑；
 *   · 头像要进离屏画布画到分享卡上，data URI 的 PNG 两端都能吃；
 *   · 纯函数、同 id 永远同一张，不发网络请求，也不用往包里塞几十张占位图。
 *
 * ⚠️ PNG 用 **deflate 的 stored block（不压缩）**：25×25 只有 1.9KB 原始数据，
 *    换来的好处是**不需要 zlib / canvas / 第三方依赖**，纯 JS 就能生成。
 * ⚠️ 图案是 5×5 的对称 identicon：中心列左右镜像，所以看起来像一张"脸/徽章"，
 *    而不是随机噪点。
 */

export interface HashAvatarSpec {
  /** 底色（RGB 0..255） */
  bg: [number, number, number]
  /** 图案色（RGB 0..255） */
  fg: [number, number, number]
  /** 5×5 = 25 格；true = 画图案色 */
  cells: boolean[]
}

const GRID = 5
const CELL_PX = 5
const SIZE = GRID * CELL_PX
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

/** 同 id 的 data URI 只算一次（榜单一次 100 行，不重复拼 PNG） */
const cache = new Map<string, string>()

function seedKeyOf(seed: string | number | null | undefined): string {
  const s = String(seed ?? '').trim()
  return s || 'anon'
}

/** FNV-1a 32 位 —— 只要稳定、分布够用，不需要密码学强度 */
function fnv1a(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** HSL(0..360, 0..100, 0..100) → RGB 0..255 */
function hsl(h: number, s: number, l: number): [number, number, number] {
  const sat = s / 100
  const light = l / 100
  const c = (1 - Math.abs(2 * light - 1)) * sat
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = light - c / 2
  let r = 0
  let g = 0
  let b = 0
  if (h < 60) [r, g, b] = [c, x, 0]
  else if (h < 120) [r, g, b] = [x, c, 0]
  else if (h < 180) [r, g, b] = [0, c, x]
  else if (h < 240) [r, g, b] = [0, x, c]
  else if (h < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]
}

/**
 * 由 id 得到确定的图案 + 配色。
 * ⚠️ 只做纯映射，不碰 wx / canvas —— 单测与分享卡画布都直接用它。
 */
export function hashAvatarSpecOf(seed: string | number | null | undefined): HashAvatarSpec {
  const h = fnv1a(seedKeyOf(seed))
  const hue = h % 360
  /** 底色饱和、图案近白：缩到 40px 也分得清；深浅色主题下都不脏 */
  const bg = hsl(hue, 58, 52)
  const fg = hsl(hue, 64, 94)

  /** xorshift32 —— 比连续取 h 的位更像随机图案 */
  let state = h || 1
  const rand = (): number => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }

  /**
   * 5×5 对称格。⚠️ 只按 34% 随机会出现"几乎全空"的色块（id=100 只有一格格子），
   *    所以重试到 8–18 格；实在太稀再补中心十字，保证每张都像一张徽章。
   */
  const cells = new Array<boolean>(GRID * GRID).fill(false)
  let count = 0
  for (let attempt = 0; attempt < 6; attempt += 1) {
    cells.fill(false)
    for (let row = 0; row < GRID; row += 1) {
      for (let col = 0; col <= Math.floor(GRID / 2); col += 1) {
        const on = rand() > 0.4
        cells[row * GRID + col] = on
        cells[row * GRID + (GRID - 1 - col)] = on
      }
    }
    count = cells.filter(Boolean).length
    if (count >= 8 && count <= 18) break
  }
  if (count < 8) {
    const center = Math.floor(GRID / 2)
    const seedCells = [
      center * GRID + center,
      center * GRID + center - 1,
      center * GRID + center + 1,
      (center - 1) * GRID + center,
      (center + 1) * GRID + center,
      center * GRID,
      center * GRID + GRID - 1,
    ]
    for (const at of seedCells) cells[at] = true
  }
  return { bg, fg, cells }
}

/** CRC32（PNG 每个 chunk 都要） */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: number[]): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Adler32（zlib 尾） */
function adler32(bytes: number[]): number {
  let a = 1
  let b = 0
  for (const v of bytes) {
    a = (a + v) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

function u32be(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
}

function chunk(type: string, data: number[]): number[] {
  const typeBytes = Array.from(type).map((ch) => ch.charCodeAt(0))
  return [...u32be(data.length), ...typeBytes, ...data, ...u32be(crc32([...typeBytes, ...data]))]
}

/**
 * 把 25×25 的 spec 落成一张 PNG（RGB、无压缩 stored block）。
 * 返回完整文件字节；对外用 data URI。
 */
export function hashAvatarPngBytes(seed: string | number | null | undefined): number[] {
  const spec = hashAvatarSpecOf(seed)
  /** 每行开头一个 filter 字节 0，然后 RGB×SIZE */
  const raw: number[] = []
  for (let y = 0; y < SIZE; y += 1) {
    raw.push(0)
    const row = Math.floor(y / CELL_PX)
    for (let x = 0; x < SIZE; x += 1) {
      const col = Math.floor(x / CELL_PX)
      const [r, g, b] = spec.cells[row * GRID + col] ? spec.fg : spec.bg
      raw.push(r, g, b)
    }
  }

  /** zlib：2 字节头 + 1 个 stored block（BFINAL=1, BTYPE=00） + Adler32 */
  const len = raw.length
  const nlen = ~len & 0xffff
  const zlib = [
    0x78,
    0x01,
    0x01,
    len & 0xff,
    (len >>> 8) & 0xff,
    nlen & 0xff,
    (nlen >>> 8) & 0xff,
    ...raw,
    ...u32be(adler32(raw)),
  ]

  const ihdr = [...u32be(SIZE), ...u32be(SIZE), 8, 2, 0, 0, 0]
  return [...PNG_SIGNATURE, ...chunk('IHDR', ihdr), ...chunk('IDAT', zlib), ...chunk('IEND', [])]
}

/** 标准 base64（小程序没有 btoa；自己实现，纯函数） */
function base64(bytes: number[]): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0
    const b = bytes[i + 1] ?? 0
    const c = bytes[i + 2] ?? 0
    out += chars[a >> 2]
    out += chars[((a & 3) << 4) | (b >> 4)]
    out += i + 1 < bytes.length ? chars[((b & 15) << 2) | (c >> 6)] : '='
    out += i + 2 < bytes.length ? chars[c & 63] : '='
  }
  return out
}

/**
 * ⭐ 没有头像时的唯一兜底：`<image src>` / 分享卡都吃这个 data URI。
 * 同一个 id 永远同一张；空 id 用 `anon`（所有匿名用户同一张，但不会崩）。
 */
export function hashAvatarDataUri(seed: string | number | null | undefined): string {
  const key = seedKeyOf(seed)
  const hit = cache.get(key)
  if (hit) return hit
  const uri = 'data:image/png;base64,' + base64(hashAvatarPngBytes(key))
  cache.set(key, uri)
  return uri
}
