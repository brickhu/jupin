/** 运行环境标记：值 = local / dev / prod；不随清理删除。 */
const ENV_KEY = 'jushuo.runtimeEnv.v1'

export function envScopeChanged(env: string): boolean {
  try {
    return String(wx.getStorageSync(ENV_KEY) || '') !== env
  } catch {
    return true
  }
}

/**
 * 清空应用的全部本地 storage，然后写入当前环境标记。
 * ⚠️ 只在环境切换时调用：token、用户资料、参与状态、未确认录音、队列、词典/封面缓存
 *    都没有环境前缀，不能从 dev 带到 prod，也不能从旧 prod 带到新 prod。
 */
export function resetStorageForEnv(env: string): void {
  try {
    const info = wx.getStorageInfoSync?.()
    const keys = Array.isArray(info?.keys) ? info.keys : []
    for (const key of keys) {
      try {
        wx.removeStorageSync(key)
      } catch {
        /* 单个 key 清不掉继续清其余的 */
      }
    }
    wx.setStorageSync(ENV_KEY, env)
  } catch {
    /* 存储不可用时不阻塞启动；下次启动会再尝试 */
  }
}
