/**
 * ⭐ 文本 → 语音 —— 走**微信同声传译插件**（WechatSI）。
 *
 * ⚠️⚠️ 为什么是它（用户 2026-09 的决定："点词播放这个问题你不用纠结，直接微信TTS"）：
 *    **免费**、**不占外网域名白名单**、不依赖我们自己的服务端；代价是合成质量一般、
 *    且是**异步回调**（第一次点一个词要等 ~1s）。听到的是**词典式的孤立读音**，
 *    不是句中的连读/弱读形 —— 这是刻意的取舍：
 *      整句 → 我们自己灌的标准音（"这句话怎么念"）；
 *      点词 → 这里的 TTS（"这个词怎么念"）。
 *
 * ⚠️⚠️ **前置条件不在代码里，在微信公众平台**：
 *    设置 → 第三方设置 → 插件管理 → 添加插件 → 搜「微信同声传译」。
 *    ⚠️ 没加过的话 requirePlugin 会抛错 / 开发者工具报插件不存在 ——
 *      这是**一次性配置**，也是最常见的"代码明明写了却没声音"的原因，
 *      所以下面的错误话术必须把它写出来（别只报"失败"）。
 *    ⚠️ app.json 里的 version / provider 也要和平台上的一致（见 app.json 的 plugins）。
 *
 * ⚠️ 缓存放**模块级**，不放页面 data：data 必须可序列化（Map 不适合）。
 *    缓存的是插件给的**临时文件路径** —— 小程序重启就失效，那是插件的行为，
 *    我们不能把它复制进自己的目录（临时文件的生命周期由插件管）。
 */

import { getPlugin, PLUGIN_HINT } from './wechatsi'
import { COPY } from '../../copy/zh-CN'

/** 插件的方法签名 —— 只声明我们真正用到的那一个（多声明就会跟着对方的版本漂） */
interface TtsPlugin {
  textToSpeech: (o: {
    lang: string
    tts: boolean
    content: string
    success: (res: { filename?: string }) => void
    fail: (err: { retcode?: number; msg?: string }) => void
  }) => void
}

/**
 * ⚠️ 插件名 / 话术 / **取插件的方式**都只有一份，在 `./wechatsi`（asr.ts 也用同一个插件）。
 *    这里只做**转出**，让老的 `import { PLUGIN_HINT } from './tts'` 继续可用。
 */
export { PLUGIN_HINT } from './wechatsi'

/**
 * 词 → 插件给出的音频地址 + 拿到它的时刻。
 *
 * ⚠️⚠️ **必须带时间戳**：官方文档写明合成返回的 `filename` **只有 3 小时有效**
 *    （`expired_time`）。原来只存地址不过期，于是**挂了三小时之后点词会静默不播** ——
 *    看起来像"插件坏了"，其实是缓存里那条链接已经失效。
 */
const cache = new Map<string, { file: string; at: number }>()
/** 缓存有效期：官方 3 小时，这里留半小时余量 */
const TTS_TTL_MS = 2.5 * 60 * 60 * 1000

/**
 * ⚠️ 送进插件前**剥掉首尾的非字母**：插件会把标点念出来
 *    （"count." 会读成 "count period"、"Don't," 的逗号也会）。
 *    ⚠️ 只剥首尾：词**内部**的 ' 和 - 是词的一部分（don't / well-known）。
 */
export function stripToSpoken(text: string): string {
  return String(text ?? '').replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')
}

/** 插件此刻能不能用 —— 界面可以用它决定要不要渲染发音入口 */
export function isTtsAvailable(): boolean {
  return getPlugin<TtsPlugin>() !== null
}

/**
 * 合成一段文本，返回**可播的本地路径**（同一段文本第二次直接命中缓存，不再请求）。
 *
 * ⚠️ 失败一律 reject 且 message 是**给人看的**（页面直接弹它）——
 *    插件自己的 fail 回调里只有 retcode/msg，直接展示用户看不懂。
 */
export function speak(text: string): Promise<string> {
  const clean = stripToSpoken(text)
  if (clean === '') return Promise.reject(new Error(COPY.messages.lib.audioTts.speak))

  const hit = cache.get(clean)
  if (hit && Date.now() - hit.at < TTS_TTL_MS) return Promise.resolve(hit.file)
  if (hit) cache.delete(clean)

  const p = getPlugin<TtsPlugin>()
  if (!p) return Promise.reject(new Error(PLUGIN_HINT))

  return new Promise<string>(function (resolve, reject) {
    /**
     * ⚠️ 传英文文本 + lang: 'en_US'：插件**默认是中文**，不指定语言会把单词按中文念
     *    （"count" 读成"康特"），而且不报错 —— 只能靠人听出来。
     */
    p.textToSpeech({
      lang: 'en_US',
      tts: true,
      content: clean,
      success: function (res) {
        const file = res && res.filename
        if (!file) {
          reject(new Error(COPY.messages.lib.audioTts.success))
          return
        }
        cache.set(clean, { file, at: Date.now() })
        resolve(file)
      },
      fail: function (err) {
        // ⚠️ 把 retcode 打进日志：光看 errMsg 分不清是配额、参数还是网络
        console.error('[tts] 合成失败', err)
        reject(new Error(ttsErrorText(err && err.retcode)))
      },
    })
  })
}

/**
 * 插件错误码 → 给用户的一句话（官方文档第六节的配额说明）。
 *
 * ⚠️ 原来所有失败都拼一句「插件没生效」—— 而 -40001 明明是**配额**用完了，
 *    让人去改插件配置只会白费功夫。
 */
export function ttsErrorText(retcode?: number): string {
  switch (retcode) {
    /** 频率/每日配额（官方：语音合成 100 次/分钟、2w 次/天） */
    case -40001:
      return COPY.messages.lib.audioTts.ttsErrorText
    /** 网络 */
    case -20005:
      return COPY.messages.lib.audioTts.ttsErrorText2
    case -20001:
      return COPY.messages.lib.audioTts.ttsErrorText3
    case -20002:
      return COPY.messages.lib.audioTts.ttsErrorText4
    case -20003:
      return COPY.messages.lib.audioTts.ttsErrorText5
    default:
      return COPY.messages.lib.audioTts.ttsErrorText6 + PLUGIN_HINT
  }
}
