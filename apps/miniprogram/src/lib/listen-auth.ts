import { AUTH_RETRY_HINT, ensureAuthed, isAuthed } from './auth'
import { COPY } from '../copy/zh-CN'

/**
 * ⭐ 公开用户录音的**收听门禁**（2027-01-01 用户定）：
 *
 *   · 未加入（用户说「未登录」）不能收听：点击录音按钮直接弹出「需要加入后才能收听」面板，
 *     确认后由 `ensureAuthed` 统一跳加入页；取消留在原界面；
 *   · 网络问不到身份 ⇒ 只 toast 重试提示，不把老用户误送加入页；
 *   · 已加入 ⇒ 直接放行（零网络请求）。
 *
 * ⚠️ 自动播放前用 `isListenAuthed()` 静默判断：未加入**不加载、不弹窗**。
 * ⚠️ 同一时刻多处触发只共用同一个弹窗结果，避免叠多个 modal。
 */
const LISTEN_PROMPT = {
  title: COPY.messages.lib.auth.listenPromptTitle,
  content: COPY.messages.lib.auth.listenPromptContent,
  confirmText: COPY.messages.lib.auth.listenPromptConfirmText,
}

let pending: Promise<boolean> | null = null

/** 只读快照：已加入（有身份快照）才允许自动播放公开录音 */
export function isListenAuthed(): boolean {
  return isAuthed()
}

/** 点击收听前的门禁：返回 true 才允许取音 / 播放；未加入已弹面板（确认后会跳加入页） */
export function ensureCanListen(): Promise<boolean> {
  if (pending) return pending
  const task = ensureAuthed({ prompt: LISTEN_PROMPT })
    .then((auth) => {
      if (auth === 'joined') return true
      if (auth === 'unknown') {
        wx.showToast({ title: AUTH_RETRY_HINT, icon: 'none' })
      }
      return false
    })
    .catch(() => {
      wx.showToast({ title: AUTH_RETRY_HINT, icon: 'none' })
      return false
    })
    .finally(() => {
      if (pending === task) pending = null
    })
  pending = task
  return task
}
