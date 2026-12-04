/**
 * ⭐⭐ **一次"参与"的端侧缓存**（prd §7.2，用户 2026-10 定）。
 *
 * ## 为什么必须落盘，而不是只放内存
 *
 * 五态里有两态**只能从端侧恢复**：
 *
 * | 态 | 为什么在端侧 |
 * |---|---|
 * | `recoded`（有未提交的录音） | 那段录音还没提交，**服务端根本不知道它存在** |
 * | `checking` / `scored` | 判据是"**我这一把**的 submissionId" —— 服务端接口是按 id 寻址的，不给"我最近一把是哪个" |
 *
 * ⚠️⚠️ 而"出分那一刻用户可能**不在这个页面上**"（甚至关掉小程序）——
 *    那时 `scored` 必须还在（prd：**永不确认 ⇒ 永远停在 scored**）。
 *    所以 submissionId 与录音一样，**必须跟着句子存在本地**。
 *
 * ⚠️ 一个句子一份（键里带 articleId）：同一句可以反复挑战，
 *    而"我在这句上还没结清的那一把"永远只有一把。
 */
const KEY_PREFIX = 'jushuo.participate.v1.'

export interface ParticipateCache {
  /** 未提交的录音（本地临时文件路径）—— `recoded` 态靠它 */
  audioPath: string
  /** 那段录音的时长 */
  durationMs: number
  /**
   * ⭐ 这一把的**幂等键**（32 hex）。
   * ⚠️ 重试必须复用同一个值（见 lib/api/upload.ts 的 newAttemptId）：
   *    它同时是存储路径的一段与服务端的幂等键，换了就等于"又提交了一次"。
   */
  attemptId: string
  /** 已经提交出去的那一把（`checking` / `scored` 靠它去轮询） */
  submissionId: string
  /** 服务端说的"这一把确认了吗" —— ⚠️ 缓存一份只为**离线时**别把界面画错，**不作判据** */
  confirmed: boolean
  /**
   * ⭐⭐ **这段录音已经被服务端判过非法**（2026-12-04 定）。
   *
   * 判非法的错误码（`VOICE_NOT_DETECTED` / `AUDIO_QUALITY_LOW` / `CONTENT_MISMATCH`）
   * 来自**同步提交**的 400 —— 那时服务端**一行都没写**。
   * 录音本身仍然留着（用户可能想听一遍自己读成什么样），但**同一条不许再提交**：
   * 再点 ✓ 直接本地拦下，不再请求服务端（否则就是同一段音频反复烧讯飞的钱）。
   *
   * ⚠️ 它跟着 `attemptId` 走：**新录一把会重建整个 cache**，标记自然失效。
   */
  invalidCode?: string
  /** 判非法时服务端给的那句话（原样展示，不在端侧再写一份文案表） */
  invalidMessage?: string
}

function keyOf(articleId: string): string {
  return KEY_PREFIX + articleId
}

/**
 * 读出来。
 * ⚠️ **绝不对着坏数据猜**：解析失败当作"没有缓存"（返回 null），
 *    而不是回一个半截对象 —— 那会让界面出现"有录音但没有路径"这种自相矛盾的状态。
 */
export function loadParticipate(articleId: string): ParticipateCache | null {
  try {
    const raw = wx.getStorageSync(keyOf(articleId)) as Partial<ParticipateCache> | string | undefined
    if (!raw) return null
    const v = typeof raw === 'string' ? (JSON.parse(raw) as Partial<ParticipateCache>) : raw
    if (typeof v.audioPath !== 'string' || v.audioPath === '') return null
    return {
      audioPath: v.audioPath,
      durationMs: typeof v.durationMs === 'number' ? v.durationMs : 0,
      attemptId: typeof v.attemptId === 'string' ? v.attemptId : '',
      submissionId: typeof v.submissionId === 'string' ? v.submissionId : '',
      confirmed: v.confirmed === true,
      ...(typeof v.invalidCode === 'string' && v.invalidCode ? { invalidCode: v.invalidCode } : {}),
      ...(typeof v.invalidMessage === 'string' && v.invalidMessage
        ? { invalidMessage: v.invalidMessage }
        : {}),
    }
  } catch {
    return null
  }
}

export function saveParticipate(articleId: string, v: ParticipateCache): void {
  try {
    wx.setStorageSync(keyOf(articleId), v)
  } catch {
    /** ⚠️ 存不下也不抛：缓存只是"下次进来还能捡回来"，不是这一步能不能成功的前提 */
  }
}

/**
 * 清掉这一句的缓存。
 *
 * ⚠️⚠️ **只在"确认"之后调**（prd §7.2：确认才是唯一真正的结算）——
 *    提前清掉的话，用户下次进来会以为那一把从没发生过，
 *    而服务端那边它其实还在（未确认 ⇒ 永不清理）。
 */
export function clearParticipate(articleId: string): void {
  try {
    wx.removeStorageSync(keyOf(articleId))
  } catch {
    /* 同上：清不掉不影响功能 */
  }
}

/**
 * ⭐ **启动时清掉"还没提交"的录音缓存**（用户 2026-12-01 定）。
 *
 * 录音中 / 录完但没提交 ⇒ 这段录音、这个状态**都不该跨启动保留**：
 * 下次打开小程序必须回到默认的句子展示，而不是「已录」。
 *
 * ⚠️ 只清没有 `submissionId` 的：已提交/正在评测/已出分的那一把在服务端，
 *    必须留着，用户回来才能继续确认战绩。
 * ⚠️ 放在 app.onLaunch：页面 onUnload 只在正常退出时跑，强杀/崩溃不会触发。
 */
export function clearUnsubmittedParticipates(): void {
  try {
    const { keys } = wx.getStorageInfoSync()
    for (const key of keys) {
      if (!key.startsWith(KEY_PREFIX)) continue
      let v: Partial<ParticipateCache> | null = null
      try {
        const raw = wx.getStorageSync(key) as Partial<ParticipateCache> | string
        v = typeof raw === 'string' ? (JSON.parse(raw) as Partial<ParticipateCache>) : raw
      } catch {
        v = null
      }
      if (!v || (typeof v.submissionId === 'string' && v.submissionId !== '')) continue
      if (typeof v.audioPath === 'string' && v.audioPath !== '') {
        try {
          wx.getFileSystemManager().unlink({ filePath: v.audioPath, fail: () => {} })
        } catch {
          /* 文件可能已经不在了 */
        }
      }
      try {
        wx.removeStorageSync(key)
      } catch {
        /* 删不掉也不影响：下面 flow 不会把无 submissionId 的当已录 */
      }
    }
  } catch {
    /* storage 读不到就跳过（不阻断启动） */
  }
}
