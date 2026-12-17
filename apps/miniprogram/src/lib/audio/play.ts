/**
 * ⭐ 全站**共用一个**音频播放器。
 *
 * ⚠️⚠️ 为什么必须共用而不是各处 new 一个：
 *    小程序对同时存在的 InnerAudioContext 数量有限制，
 *    反复建而不 destroy，点到第七八个就会**静默不播**。
 *    共用一个、播前先 stop，天然只有一个。
 *
 * ⚠️ 这段逻辑原本写在朗读页里（playUrl）。搬到 lib 是因为
 *    「我的挑战」列表也要播自己以前的录音 —— 抄一份出去的话，
 *    两处迟早各自演化：一处的「canplay 再播」被改掉，
 *    症状就是那条路径在某些机型上「点了没反应、也不报错」。
 *
 * ⚠️⚠️ 既然是共用一个实例，**任何一次播放之前都要把上一次留下的东西清掉**。
 *    目前有两样：
 *      · 回调 —— offXxx 重挂，否则上一次的失败提示会再弹一次
 *      · 「到点停」的定时器（见 startSegment）—— 不清的话，
 *        上一次点词设的定时器会在下一次播放中途把声音**直接掐断**
 *    第二样更阴：症状出现在**另一次播放**上，而原因在上一次。
 */

import { BASE_URL } from '../../config'
import { resolveCloudFileUrl } from '../cloud-file'
import { playWebAudioCue, preloadWebAudioCues, stopWebAudioCues, webAudioAvailable } from './webaudio'

/** 拿不到 onPlay / onError 时的兜底：不能让调用方永远挂着 */
const PLAY_TIMEOUT_MS = 10_000

/** 唯一那个播放器实例 —— 模块级，跨页面复用 */
let audio: WechatMiniprogram.InnerAudioContext | null = null

/**
 * ⭐⭐ **播放代次**（⭐ 2026-10-10 加 ✓）—— ⭐ 专门治"停完又被播起来" ✓
 *
 * ## ⚠️⚠️ 为什么 `stop()` 不够
 *
 *    `playAudioUrl` 是**异步**的 ✓：它设了 `src` 之后要**等 `onCanplay` 才 `play()`** ✗
 *    （⭐ 某些机型 src 没就绪就 play 会被静默忽略 ✓ 见那个函数的说明 ✓）
 *    ⇒ ⚠️ **"正在取音、还没出声"这个窗口里，`stop()` 是停了个寂寞** ✓✓：
 *      ⭐ 播放器确实停了（⭐ 它还没开始 ✓）
 *      ⚠️ 但 `onCanplay` 回调**还挂在那个单例上** ✗
 *      ⇒ ⭐ **src 一就绪，它照样 `play()`** ✓
 *      ⇒ ⭐⭐ **用户点"开始朗读"之后，声音才从喇叭里出来** ✓✓
 *      ⇒ ⚠️ **而麦克风就在旁边 ⇒ 原样录进这一段** ✓（⭐ 用户报的正是这个 ✓）
 *
 * ## ⭐ 解法
 *
 *    ⭐ 每次 `stopAudio()` 把代次 +1 ✓
 *    ⭐ 每次 `playAudioUrl` 记住自己那一代的号 ✓
 *    ⇒ ⭐ **回调里对不上号就直接 return，不出声** ✓✓
 *
 *    ⚠️ 为什么不"把 `onCanplay` 摘掉"：⭐ 那是同一个单例上的共享回调 ✓
 *       → ⚠️ 摘掉会连带影响下一次播放的挂载时序 ✗
 *       → ⭐ 代次是纯加法，⭐ 不碰播放器的状态机 ✓
 */
let generation = 0

/**
 * ⭐ 「播到第 N 毫秒就停」的定时器 —— **模块级**，理由见文件头。
 * ⚠️ 每次播放开始前都必须清掉它。
 */
let stopTimer: ReturnType<typeof setTimeout> | null = null

function clearStopTimer(): void {
  if (stopTimer !== null) {
    clearTimeout(stopTimer)
    stopTimer = null
  }
}

/**
 * ⭐ 当前播放进度（秒）—— 底部渐变光要靠它去查响度包络。
 * ⚠️ 没在播 / 还没 canplay 时是 0（不要拿它当"播到哪了"的权威，只当参考）。
 */
/**
 * ⭐ **播放器当前装着的那条音频的地址**（已解析过的 http(s)）。
 * ⚠️ 词块高亮要用它做**身份校验**：只有"播放器里装的确实是这一句"时，
 *    才允许用它的 currentTime 决定这一句的词块样式（用户 2026-12-04 定）。
 * ⚠️ 不能拿 `article.audio.full` 比 —— 那是 `cloud://` fileID，播放器里装的是解析后的 url。
 */
/**
 * ⭐ **已缓冲到哪一秒**（`InnerAudioContext.buffered`，只读）。
 *
 * 官方语义：「仅保证当前播放时间点到此时间点内容已缓冲」。
 * ⚠️ 它是**秒**，不是字节/百分比；和 `duration` 比才知道是不是整条都下完了。
 * ⚠️ 本地文件通常一开始就等于 `duration`；**边下边播**时它才慢慢长。
 */
export function currentAudioBuffered(): number {
  const b = Number(audio?.buffered)
  return Number.isFinite(b) && b > 0 ? b : 0
}

/** ⭐ 是否整条都已缓冲（拿不到 duration 时一律认为没好，让调用方等） */
export function isFullyBuffered(): boolean {
  const d = currentAudioDuration()
  if (d <= 0) return false
  return currentAudioBuffered() >= d - 0.05
}

let bufferingHandler: ((b: boolean) => void) | null = null
/** ⭐ 订阅"正在等缓冲"这个状态（页面据此给词块加呼吸动画） */
export function setBufferingHandler(cb: (b: boolean) => void): void {
  bufferingHandler = cb
}

export function currentAudioDuration(): number {
  const d = Number(audio?.duration)
  return Number.isFinite(d) && d > 0 ? d : 0
}

/**
 * ⚠️⚠️ **不要读 `audio.src`**：那个属性在部分机型/时机读回来是空串（实测），
 *    用它做"这是哪一句"的判据会把正常播放判成"不是这一句"。
 *    ⇒ 这里自己记**我们最后一次设进去的地址**，它才是可靠的。
 */
let activeSrc = ''



export function currentAudioSrc(): string {
  return activeSrc
}

/**
 * ⭐⭐ 换源准备（单实例方案）。
 *
 * 整个小程序只有一个 InnerAudioContext（context() 首次创建后不销毁），换源只做复位：
 *   · 回调只绑一次 ⇒ onPlay / onPause / onTimeUpdate 永远不会丢；
 *   · 真正的复位放到 canplay 之后（见 playAudioUrl 的加载握手），
 *     在那之前 seek / startTime 都不可靠。
 *
 * ⚠️ 不要换成「换源即重建实例」：重建会丢回调，且真机上换本地文件会报 errCode -1
 *    （模拟器不复现）。
 * ⚠️ 顺序必须是先 stop() 再设 src：先设 src 再 stop 会把新源也停掉，
 *    不 stop 直接换 src 则会从上一句的位置起播。
 */
function prepareSrcChange(): void {
  clearStopTimer()
  const a = context()
  installHandlers(a)
  /**
   * ⚠️ 只有**确实在播过东西**（`activeSrc` 非空）时才 stop()。
   *    实例刚创建、还没设过 src 时 stop() 在部分机型会走 onError，
   *    上层会误判「原声加载失败」。
   */
  if (!activeSrc) return
  try {
    a.stop()
  } catch {
    /* 已经不在播 */
  }
}

export function playbackTime(): number {
  const t = context().currentTime
  return Number.isFinite(t) && t > 0 ? t : 0
}

/**
 * ⭐⭐ 播放进度订阅 —— 逐词高亮**只认播放器自己报的进度**。
 *
 * ⚠️ 不要用「定时器 + 墙钟估算」去猜播到哪了：会出现「声音没到高亮先跑」
 *    「出声那刻高亮往回跳」。InnerAudioContext 本身就持续抛 onTimeUpdate
 *    （带 currentTime / duration），直接用它。
 *
 * ⚠️ 只注册一次（单例实例反复 onTimeUpdate 会叠加回调）。
 * ⚠️ 页面卸载时不用反注册：回调里先看 `playingId` 是不是当前这句，不匹配就忽略。
 */
export interface AudioProgress {
  /** 秒 */
  currentTime: number
  /** 秒；canplay 之前可能为 0 */
  duration: number
}

let progressHandler: ((p: AudioProgress) => void) | null = null
let progressBound = false

/**
 * ⭐⭐ **"引擎真的开始出声了"的通知**（用户 2026-12-06）。
 *
 * 与播放器状态无关：不管声音是 `playTrack` 起的、暂停后 `resume` 起的、
 * 还是别处调 `playAudioUrl` 起的，**只有引擎自己知道"我出声了"**。
 * 界面上那些"跟随音频"的效果（逐词高亮 / 三原色）应该挂在这里，
 * 而不是等状态机的一次 emit —— 回弹、回刷这类路径状态可能不齐。
 */
let audioStartHandler: (() => void) | null = null
let startBound = false

export function setAudioStartHandler(cb: (() => void) | null): void {
  audioStartHandler = cb
  if (startBound) return
  startBound = true
  context().onPlay(() => audioStartHandler?.())
}

export function setAudioProgressHandler(cb: (p: AudioProgress) => void): void {
  progressHandler = cb
  if (progressBound) return
  progressBound = true
  bindProgress(context())
}

/**
 * ⭐ 把全局回调挂到指定实例（进度 / 出声 / 外部暂停）。
 * ⚠️ 幂等：同一个实例只挂一次。换源重建实例后必须再调一次，
 *    否则 `onPlay` 这类通知在新实例上**根本不存在**（v1 的坑）。
 */
function installHandlers(a: WechatMiniprogram.InnerAudioContext): void {
  const tagged = a as unknown as { __bound?: boolean }
  if (tagged.__bound) return
  tagged.__bound = true
  if (progressHandler) bindProgress(a)
  if (audioStartHandler) a.onPlay(() => audioStartHandler?.())
  if (externalPauseHandler) {
    a.onPause(() => {
      if (Date.now() - lastSelfActionAt < 300) return
      externalPauseHandler?.()
    })
  }
}

function bindProgress(a: WechatMiniprogram.InnerAudioContext): void {
  a.onTimeUpdate(() => {
    if (!progressHandler) return
    progressHandler({ currentTime: Number(a.currentTime) || 0, duration: Number(a.duration) || 0 })
  })
}

function context(): WechatMiniprogram.InnerAudioContext {
  if (!audio) {
    audio = wx.createInnerAudioContext()
    audio.volume = 1
  }
  return audio
}

/** 只播音频里的一段（毫秒）—— 不传就是从整条的开头播到尾 */
export interface PlaySegment {
  startMs: number
  endMs: number
}

/**
 * 播一个音频地址。
 *
 * ⚠️ 成功以 **onPlay** 为准，不是「设了 src」—— 设 src 只是告诉播放器「有这么个东西」。
 *    调用方（试听的备用音源逻辑）完全依赖「到底播出来了没有」这个事实。
 * ⚠️ 不上来就 play()：某些机型上 src 还没就绪，play() 会被静默忽略，
 *    表现是「点了没反应、也不报错」。等 canplay 再播（另有一条 300ms 的兜底）。
 *
 * @param what  出错时写进提示里的名字（「试听」「标准音」「单词发音」）
 * @param onEnded 播完的回调 —— 页面用它把「正在播」的标记清掉
 * @param segment 只播其中一段（点词听发音用）—— ⚠️ 区间播到点会自己调 onEnded
 */
export function playAudioUrl(
  src: string,
  what: string,
  onEnded?: () => void,
  segment?: PlaySegment,
): Promise<void> {
  if (!src) return Promise.reject(new Error('没有音频源'))
  /**
   * ⭐⭐ **云存储 fileID 必须先换址**：`InnerAudioContext.src` 只认 http(s)，
   *    直接把 `cloud://…` 塞进去会**静默不播**（canplay 不来、也不报错）。
   *    ⚠️ 换址是异步的 ⇒ 先把这条链路走完，再进正常播放流程。
   */
  if (/^cloud:\/\//.test(src)) {
    return resolveCloudFileUrl(src).then((url) => {
      if (!url) throw new Error('音频地址获取失败')
      return playAudioUrl(url, what, onEnded, segment)
    })
  }
  /**
   * ⚠️⚠️ 相对路径（本机模式服务端回的 `/media/recording/:id`）必须补上 API 基地址：
   *    `InnerAudioContext` 会把它当成**本地文件**去读，报 `readFile:fail no such file`。
   */
  if (src.startsWith('/')) {
    const base = String(BASE_URL || '').replace(/\/+$/, '')
    if (base) src = base + src
  }
  /**
   * ⭐ **整条播放且来源换了 ⇒ 复位（不换实例）**，见 `resetForNewSrc` 的说明。
   * ⚠️ 区间播放（点词）沿用当前实例：它刚播完同一个文件，位置还在里面。
   */
  /** ⭐ 换源（单实例）：只准备复位，真正的 seek 在 canplay 之后做 */
  const srcChanged = !segment && activeSrc !== src
  if (srcChanged) prepareSrcChange()
  const a = context()
  // ⚠️ 先清上一次的「到点停」（见文件头：不清会掐断**这次**播放）
  clearStopTimer()
  /**
   * ⭐⭐ **记下这次播放属于哪一代** ✗（⭐ 2026-10-10 加 ✓）
   *    ⚠️ 只要中途有人调过 `stopAudio()`（⭐ 比如用户点了"开始朗读"✓）
   *    ⇒ ⭐ **下面每个回调都会对不上号 ⇒ 直接不出声** ✓✓
   */
  const myGen = ++generation

  return new Promise<void>((resolve, reject) => {
    let settled = false
    /** ⚠️ 兜底确认定时器：不论哪条路先 settle，都必须停掉它 */
    let confirmTimer: ReturnType<typeof setInterval> | null = null
    const settle = (fn: () => void) => {
      if (settled) return
      settled = true
      if (confirmTimer !== null) {
        clearInterval(confirmTimer)
        confirmTimer = null
      }
      fn()
    }

    // ⚠️ 每次播放都重挂：这些回调捕获的是**这一次**的状态，
    //    不换掉的话上一次的闭包还会继续跑（表现为「上一次的失败提示又弹出来」）
    a.offCanplay?.()
    a.offPlay?.()
    a.offError?.()
    a.offEnded?.()

    /**
     * ⚠️⚠️ **同一次播放只允许起播一次**。
     *
     * 部分基础库/短音频上 `a.play()` 会同步再抛一次 `canplay` ——
     * 不加守卫就是 `onCanplay → play() → onCanplay → …`，
     * 栈直接爆（用户 2026-12-14 点词典小喇叭报的 Maximum call stack）。
     */
    let startRequested = false
    const start = () => {
      if (startRequested || myGen !== generation) return
      startRequested = true
      /** 统一走 startWhenBuffered：本地文件立即播、远端流等缓冲完 */
      startWhenBuffered(a, () => myGen === generation, /^https?:/i.test(src))
    }

    /** 同一次播放的 canplay 也只处理第一发（第二发直接忽略） */
    let canplayHandled = false
    a.onCanplay(() => {
      /* ⚠️⚠️ **对不上号就别出声**（2026-10-10 加）：
       *    取音期间用户点了录音 ⇒ stopAudio 把代次 +1 ⇒ 这里必须直接 return */
      if (myGen !== generation) return
      if (canplayHandled) return
      canplayHandled = true
      /**
       * ⚠️ **canplay 时不做 seek**（用户 2026-12-07 实测）：
       *    播放未开始时的 seek 会被忽略，还可能触发引擎错误；
       *    位置复位已经在设 src 时做过（见下面 `a.currentTime = 0`）。
       *    ⚠️ 也不要在 canplay 里写 `currentTime`：短音频上它会再次触发 canplay，
       *    配合 play() 就是上面那个栈溢出。
       */
      if (!segment) a.startTime = 0
      start()
    })
    a.onPlay(() => {
      /** ⭐ 已经出声：之后与 seek 相关的引擎报错不能当成"加载失败"（见 onError） */
      startedPlaying = true
      // ⭐ 真的出声了 —— 区间播放从这里开始计时
      if (segment) startSegment(a, segment, onEnded)
      /**
       * ⭐⭐ **起播之后再复位一次**（用户 2026-12-07：新句仍从上一句的 0.5s 处开始播）。
       *
       * 实测：`canplay` 之后（播放尚未开始）的 `seek(0)` 会被忽略，
       * 位置照样带过来；真正生效的时机是**已经出声之后**。
       * ⇒ 真正生效的时机是**已经出声之后**：`play()` 一响就 `seek(0)`，
       *    把位置拉回开头（最多听到几十毫秒的旧位置，用户感知上是"从头开始"）。
       * ⚠️ 只对"整条播放且换了源"做，且每次播放只做一次。
       */
      /**
       * ⚠️⚠️ **这里不再做复位**（用户 2026-12-07 指出：error 是我自己制造的）。
       *    在 `onPlay`（引擎刚进入播放状态）里给 `currentTime` 赋值/seek，
       *    原生层会偶发返回 `operateAudio:fail`（就是那条"标准音失败（-1）"）。
       *    复位已经在 **播放之前** 做过（设好 src 时 + canplay 时各一次），
       *    出声之后只回报事件，不再碰引擎。
       */
      settle(() => {
        resolve()
      })
    })
    /** ⭐ 本次播放是否已经出声（`operateAudio:fail` 只在出声后才会由 seek 引起） */
    let startedPlaying = false
    a.onError((err) => {
      clearStopTimer()
      /**
       * ⚠️⚠️ **出声之后的 `operateAudio:fail` 不是"加载失败"**（用户 2026-12-07 截图：
       *    「标准音失败（-1）：operateAudio:fail audio…」）。
       *
       * 它来自我们在 `onPlay` 里做的 `seek(0)`（让新句从 0 开始播）——
       * 那一瞬引擎内部还在起播流程里，seek 偶发失败，走的就是这条 `onError`。
       * 文件本身是好的、声音也已经在响 ⇒ 不能把它当致命错误：
       * 否则界面弹出"原声加载失败 · 重试"，而实际上正在播。
       * ⇒ 已出声 + `operateAudio` ⇒ **忽略这次错误**（继续播，位置由播放器墙钟兜底）。
       */
      if (startedPlaying && /operateAudio/i.test(String(err?.errMsg || ''))) {
        console.warn('[audio] 起播后的引擎操作抖动，忽略：' + err.errMsg)
        return
      }
      /**
       * ⚠️ **失败时也要把"缓冲中"关掉**：`startWhenBuffered` 打开过呼吸提示，
       *    失败就再没人关 ⇒ 页面永远停在「句子正在加载中」（用户 2026-12-05 截图）。
       */
      bufferingHandler?.(false)
      settle(() => {
        // ⚠️ 把 errCode 也带上 —— errMsg 有时很含糊，errCode 才分得清
        //    是「文件不存在」「格式不支持」还是「解码失败」
        console.error('[audio] ' + what + ' 播放失败', err)
        reject(new Error(what + '失败（' + err.errCode + '）：' + err.errMsg))
      })
    })
    a.onEnded(() => {
      clearStopTimer()
      onEnded?.()
    })

    a.stop()
    /**
     * ⚠️ 区间播放的起点用 **startTime**，不是「先播再 seek」：
     *    先播的话会**先响一下句子开头**再跳过去 ——
     *    点中间那个词时能听到一段明显的前缀（"She sells…" 里点 "shells" 会先听到 She）。
     * ⚠️ 不播时也要复位成 0，否则会沿用上一次的起点。
     */
    /**
     * ⚠️ **顺序按文档来**：`stop()`（复位到 0）→ `startTime = 0` → `src` → `play()`
     *    ⚠️ 不在 canplay 之前调 `seek()`：文档里 `seek` 是"跳到指定位置"，
     *      在音频还没就绪时调，真机上会让这首**播不出来**（返回上一句就失效）。
     */
    a.startTime = segment ? segment.startMs / 1000 : 0
    /**
     * ⚠️⚠️ **src 没变就不要重新赋值**（社区实测的官方 Bug：
     *    播放中把**相同的 src** 再赋一次，会让 `onTimeUpdate` 停止触发 ——
     *    「声音在放、进度回调不再来」）。
     *    同一句重播/回刷时会命中这种情况 ⇒ 只复位位置，不动 src。
     * 文档：https://developers.weixin.qq.com/miniprogram/dev/api/media/audio/InnerAudioContext.html
     */
    if (activeSrc !== src) a.src = src
    /**
     * ⭐ **设好 src 就复位一次**（官方文档：`currentTime` 在 src 合法时可读可写，
     *    赋值等同 `seek`；基础库 2.26.2+，本项目 3.18.2）。
     * ⚠️ 只在播放**之前**做 —— 出声后再动引擎会偶发 `operateAudio:fail`。
     */
    if (!segment) {
      try {
        a.currentTime = 0
      } catch {
        /* 不行就等 canplay 那一次 */
      }
    }
    /** ⭐ 只有标准音这一个播放器维护 activeSrc；提示音是另一套实例，绝不能写它 */
    activeSrc = src
    // ⚠️ 兜底：部分机型不触发 canplay（start 自带"只起播一次"守卫）
    setTimeout(start, 300)
    /**
     * ⚠️ **兜底确认"真的在播"**：`onPlay` 在部分机型（尤其是**同一条重播**、
     *    返回上一句再播）不会触发 ⇒ 调用方一直 await，`playingId` 与逐词高亮都不会启动。
     * ⇒ 轮询两个文档字段：`paused === false` 且 `currentTime > 0` 也算播起来了。
     */
    confirmTimer = setInterval(() => {
      let playingNow = false
      try {
        playingNow = a.paused === false && Number(a.currentTime) > 0
      } catch {
        /* 读不到就继续等 */
      }
      if (!playingNow) return
      settle(() => resolve())
    }, 100)
    // ⚠️ 兜底：万一 onPlay / onError 都不来，别让调用方永远挂着
    setTimeout(() => settle(resolve), PLAY_TIMEOUT_MS)

  })
}

/**
 * ⭐⭐ **远端流：整条缓冲完再播；本地文件：立即播**（用户 2026-12-04 定）。
 *
 * 官方语义：`buffered` = 「仅保证当前播放时间点到此时间点内容已缓冲」。
 *
 * ⚠️⚠️ **只对远端 url 做这个判断**：
 *    标准音在播之前已经被 `ensureLocalAudio` 落到本地临时文件，
 *    而**本地文件的 `buffered` 在真机上经常读回 0 / 永远小于 duration** ⇒
 *    拿它当闸门会把每一句都挡在这里（表现为"一直呼吸、几分钟不出声"）。
 *    本地文件本来就是完整的，没有任何等待的必要。
 *
 * ⚠️ 上限 4s，且**无论哪条分支退出都要把呼吸清掉** —— 不能让页面停在动画里。
 * ⚠️ `alive()` 判断这一路还需不需要播（换页/停播时代次已变 ⇒ 放弃）。
 */
function startWhenBuffered(
  a: WechatMiniprogram.InnerAudioContext,
  alive: () => boolean,
  gate: boolean,
): void {
  /**
   * ⚠️⚠️ **`buffered` 读不到（<= 0）时不阻断**：这个字段在本地文件和部分机型上恒为 0，
   *    拿它当闸门只会把播放卡死。**只有它明确小于 duration 时才值得等**。
   */
  if (!gate || currentAudioBuffered() <= 0) {
    bufferingHandler?.(false)
    try {
      a.play()
    } catch {
      /* 交给调用方的超时兜底 */
    }
    return
  }
  let waited = 0
  const tick = (): void => {
    if (!alive()) {
      bufferingHandler?.(false)
      return
    }
    if (isFullyBuffered() || waited >= 4000) {
      bufferingHandler?.(false)
      try {
        a.play()
      } catch {
        /* 交给调用方的超时兜底 */
      }
      return
    }
    bufferingHandler?.(true)
    waited += 100
    setTimeout(tick, 100)
  }
  tick()
}

/**
 * ⭐ 区间播放：确认真的从 startMs 起来了，并定好到 endMs 就停。
 *
 * ⚠️ startTime 万一被某个机型忽略，这里会**再补一次 seek** ——
 *    不补的话听到的是**句子开头**而不是那个词。那是「错的」，比「不准」更糟。
 * ⚠️ 到点用 stop() 而不是 pause()：stop 会把位置复位。
 *    ⚠️⚠️ 但 stop() **不会触发 onEnded**，所以这里必须自己把 onEnded 调一次 ——
 *       否则界面上「正在播这个词」的高亮永远清不掉。
 */
function startSegment(
  a: WechatMiniprogram.InnerAudioContext,
  seg: PlaySegment,
  onEnded?: () => void,
): void {
  const fromSec = seg.startMs / 1000
  // ⚠️ 至少给 20ms：区间算成 0 的话 setTimeout(fn, 0) 会立刻停，等于没播
  const holdMs = Math.max(20, seg.endMs - seg.startMs)
  try {
    if (Math.abs(a.currentTime - fromSec) > 0.05) a.seek(fromSec)
  } catch {
    /* 不认 seek 就按 startTime 走 */
  }
  clearStopTimer()
  stopTimer = setTimeout(() => {
    stopTimer = null
    try {
      a.stop()
    } catch {
      /* 已经不在播了 */
    }
    onEnded?.()
  }, holdMs)
}

/**
 * ⭐⭐ **停掉所有音效**（⭐ 2026-10-10 加 ✓）
 *
 *    ⚠️ `stopAudio()` 停的是**标准音**那个单例 ✗ ——
 *    ⭐ 而提示音走的是另一套播放器（⭐ `cues`，每路一个 ✓ 见下面那条注释的来历 ✓）
 *    ⇒ ⚠️ 于是"把正在响的全停掉"这句话**一直是不成立的** ✓✓：
 *      ⭐ 用户点了"开始朗读"，⭐ **"嘟"照样在响**（⭐ 它是刚点出来的一声 ✓）
 *      ⚠️ 而更实际的场景：⭐ **上一轮结束的"叮"还没播完就又开了下一轮** ✓
 *
 *    ⚠️ 提示音只有 0.13–0.26 秒 ✗ ⇒ ⚠️ 它**不是**"录进去一大段别人说话"那种事故 ✓
 *    ⭐ 但既然叫 `stopAllAudio`，⭐ **就该真的全停** ✓
 */
export function stopCues(): void {
  /** ⭐ 默认路径：WebAudio 音效（与标准音同一个 context）—— 停掉正在响的 cue source */
  try {
    stopWebAudioCues()
  } catch {
    /* 没建过 context 时忽略 */
  }
  /** 兜底路径：WebAudio 不可用 / 回退 InnerAudioContext 时建的那些实例 */
  for (const a of cues.values()) {
    try {
      a.stop()
    } catch {
      /* 没在播时 stop 也可能抛，忽略 */
    }
  }
}

/**
 * ⭐ **暂停**（保留播放位置）—— 再次 `resumeAudio()` 会从暂停处继续。
 * ⚠️ 不动 `generation`：这一路播放仍然是"当前这一代"，回调不会失效。
 */
export function pauseAudio(): void {
  /**
   * ⚠️ 记下"这次暂停是我们自己发起的"（见下方 onPause 的判定）：
   *    `InnerAudioContext` 的 onPause 回调**不区分**是谁按的，
   *    没有这个时间戳就会把"我们自己的暂停"当成"被系统打断"。
   */
  markSelfAction()
  try {
    audio?.pause()
  } catch {
    /* 没在播时 pause 也可能抛，忽略 */
  }
}

/* ── "被外部暂停"的通知（唯一的判断依据是 onPause 回调） ───────────── */

let lastSelfActionAt = 0
let externalPauseHandler: (() => void) | null = null
let pauseHookBound = false

/** 记录"这一次停/暂停是我们自己发起的" */
function markSelfAction(): void {
  lastSelfActionAt = Date.now()
}

/**
 * ⭐⭐ **音频被"外部"暂停时通知调用方**（用户 2026-12-06：来电/别的 App 抢音频后静音空转）。
 *
 * ⚠️ 判定依据只有一条：`onPause` 在**我们自己的 pause/stop 之后 300ms 以外**才来
 *    ⇒ 一定是系统/平台停的（来电、音频会话被打断、锁屏…）。窗口内的一律当我们自己。
 * ⚠️ 这里只发通知，**不碰播放器的状态** —— 谁关心谁自己处理（见 lib/playback-guard）。
 */
export function setExternalPauseHandler(cb: (() => void) | null): void {
  externalPauseHandler = cb
  if (pauseHookBound) return
  pauseHookBound = true
  context().onPause(() => {
    if (Date.now() - lastSelfActionAt < 300) return
    externalPauseHandler?.()
  })
}

/** ⭐ 播放器当前是否在出声（被外部 stop 之后，暂停/播放状态都要据此复位） */
export function isAudioPlaying(): boolean {
  return !!audio && audio.paused === false
}

/** ⭐ 从暂停处继续播放 */
export function resumeAudio(): void {
  try {
    audio?.play()
  } catch {
    /* 没有可继续的音频时忽略 */
  }
}

/**
 * ⭐⭐ **翻屏时用：停掉前一句，并把 url 与 currentTime 一起重置**（用户 2026-12-04 定）。
 *
 * ⚠️ 为什么不能只调 `stopAudio()`：`stop()` 在部分机型 + **暂停态**下不会把
 *    `currentTime` 归零 —— 于是下一句会从上一句停下的位置起播（实测 0.05s）。
 *    ⇒ 这里显式 `seek(0)` + `startTime = 0`，再把回调代次 +1（旧的一路彻底作废）。
 * ⚠️ 不在这里赋新 src：新的一句由 `playAudioUrl` 设（它自己会再归零一次），
 *    这里只保证"播放器里不留上一句的播放位置"。
 */
export function stopAndResetAudio(): void {
  clearStopTimer()
  activeSrc = ''
  bufferingHandler?.(false)
  generation++
  const a = audio
  if (!a) return
  try {
    a.stop()
  } catch {
    /* 没在播时 stop 也可能抛 */
  }
  try {
    /** 文档：`stop()` 会把播放位置复位到 0，不需要再 seek */
    a.startTime = 0
  } catch {
    /* 个别版本会抛，忽略 */
  }
}

/**
 * 停下当前播放。
 *
 * ⚠️ 页面 onHide / onUnload 要调：不调的话用户翻到下一页，上一段还在响。
 * ⚠️ 不 destroy 实例：留着下次直接复用（反复 create 正是上面说的那个坑）。
 * ⚠️ 顺手清掉「到点停」的定时器 —— 不然它等会儿还会来 stop 一次。
 */
export function stopAudio(): void {
  markSelfAction()
  clearStopTimer()
  activeSrc = ''
  bufferingHandler?.(false)
  /**
   * ⭐⭐ **先把代次 +1** ✗（⭐ 2026-10-10 加 ✓）——
   *    ⚠️ 顺序要紧：⭐ 必须**在 `stop()` 之前** ✓
   *    ⇒ ⭐ 否则"刚 +1、那边已经 play 了"的窗口还在 ✓
   */
  generation++
  try {
    audio?.stop()
  } catch {
    /* 没在播时 stop 也可能抛，忽略 */
  }
}

/**
 * ⭐⭐ **两个提示音：录音开始「嘟」/ 录音结束「叮」**（⭐ 用户 2026-10-09 要的 ✓）
 *
 * ⚠️⚠️ **刻意不复用上面那个 `audio`** ✗：
 *    那个是**标准音**的播放器（⭐ 点词听发音、播放整句都走它 ✓）——
 *    ⚠️ 提示音会**抢先 `stop()` 它** ⇒ ⭐ 用户正在试听时会被打断 ✗
 *    ⚠️ 也不能改它的 `src` ✗ —— 两条用途会互相踩 ✓
 * ⚠️ 多一个 `InnerAudioContext` 的代价可接受（⭐ 小程序的上限远大于 2 ✓）
 *
 * ⚠️ 音源是**包内资源**（⭐ `src/assets/*.wav` ✓ 各 10KB 左右 ✓ 纯脚本合成 ✓）：
 *    ⭐ 不走网络 ⇒ ⭐ 零延迟、零失败面 ✓（⭐ 提示音就是要"立刻"✓）
 *
 * ⚠️ 全链路 try/catch：⭐ **提示音失败绝不能影响录音流程** ✓
 *    （⭐ 它只是听觉确认 ✓ 而录音是这个页面的命 ✓）
 *
 * ⚠️ ⚠️ 一个已知的小副作用：⭐ 「嘟」会被**录进去**（⭐ 它在录音开始那一瞬响 ✓）
 *    长度 0.13s ✓ ⇒ ⚠️ 顶多让 VAD 以为说了 0.13s ✓
 *    而自动结束的门槛是"词数 × 400 × 0.85"（⭐ 11 个词 = 3740ms ✓）
 *    ⇒ ⭐ 影响可以忽略 ✓（⚠️ 真机上若发现它被当成语音，再说 ✓）
 */
/**
 * ⚠️ 每个音效各有一个自己的播放器，不要共用一个改 src。
 *
 * 共用一个实例时，换完 src 立刻 play() 往往什么都不发生（context 还在加载新文件，
 * play 已经过去了）—— 症状是第一个音（嘟）响，后面的（嗖）永远没声音。
 * 一个音一个播放器：src 只设一次，之后只 play()。
 * 代价是多两个 InnerAudioContext（小程序上限远大于 3，可接受）。
 */
const cues = new Map<string, WechatMiniprogram.InnerAudioContext>()
/**
 * ⭐ **每个提示音自己的音量**（⭐ 别用一个全局值 ✗）
 *
 * ⚠️ 三个音的**听感响度本来就不一样** ✗ —— 即使素材峰值相同：
 *    · 「嗖」是**扫频 + 噪声**，跨频段宽 ⇒ ⭐ 明显比单音更"冲"✓
 *      （⭐ 用户 2026-10-09 就是先说它太大 ✓）
 *    · 「嘟」「叮」是窄带单音 ⇒ ⭐ 同样的峰值听起来温和得多 ✓
 *    ⇒ ⭐ 所以音量必须分开定 ✓ 一处一个数，好调 ✓
 */
const CUE_VOLUME: Record<string, number> = {
  '/assets/beep.wav': 0.7,
  '/assets/ding.wav': 0.7,
  '/assets/whoosh.wav': 0.35,
  /** 闪屏离场「收起」：柔和下行收拢音，像小物件被收起来（不是扫频噪声 whoosh） */
  '/assets/collapse.wav': 0.32,
  /**
   * 火柴划着 + 火苗腾起（1.05s，自合成）：前 80ms 是划擦，300ms 附近是火苗腾起。
   * ⚠️ 噪声成分比单音宽 ⇒ 峰值相同也更"冲"，所以比 beep/ding 低。
   */
  '/assets/match.wav': 0.5,
  /** 饼干到账：G5→C6 轻木琴双音 + 小气泡起音，峰值 .62 / 22050Hz；比低频闷响更轻快不吵 */
  '/assets/cookie-land.wav': 0.65,
  /** 生词复习：答对（上行钟声）/ 答错（下行低音） */
  '/assets/correct.wav': 0.6,
  '/assets/wrong.wav': 0.5,
  /** 按钮点击的短促确认音（2026-12-16） */
  '/assets/click.wav': 0.45,
  /** 出分确认页固定人声反馈（Selene / drama-3）—— 9 条完整句子，不是短提示音 */
  '/assets/voice-feedback/first-standard.mp3': 0.75,
  '/assets/voice-feedback/first-accuracy.mp3': 0.75,
  '/assets/voice-feedback/first-fluency.mp3': 0.75,
  '/assets/voice-feedback/newhigh-standard.mp3': 0.75,
  '/assets/voice-feedback/newhigh-accuracy.mp3': 0.75,
  '/assets/voice-feedback/newhigh-fluency.mp3': 0.75,
  '/assets/voice-feedback/keep-standard.mp3': 0.75,
  '/assets/voice-feedback/keep-accuracy.mp3': 0.75,
  '/assets/voice-feedback/keep-fluency.mp3': 0.75,
  /** 奖杯出现：上行四音铃 + 高频闪烁（1.12s，自合成），峰值略低避免盖过后续文案 */
  '/assets/trophy.wav': 0.55,
}
/**
 * ⭐ 播放一个提示音
 * ⚠️ 换音源时才重设 `src` ✓ —— 见上面那段（⭐ 这条是修"没声音"的关键 ✓）
 */
/** 提示音播完的兜底等待（音频回调不来 / 被系统掐了也要能往下走） */
const CUE_FALLBACK_MS = 350

/**
 * 回退路径：包内 wav 用独立的 InnerAudioContext 播（每个音一个实例）。
 * ⚠️ 只在 WebAudio 不可用 / 音效解码失败时走这里 —— 默认路径见下面的 playCue。
 */
function playInnerCue(src: string): Promise<void> {
  return new Promise<void>((resolve) => {
    let a: WechatMiniprogram.InnerAudioContext | undefined
    try {
      a = cues.get(src)
      if (!a) {
        a = wx.createInnerAudioContext()
        a.volume = CUE_VOLUME[src] ?? 0.7
        a.src = src
        a.onError((err) => {
          console.warn('[play] 提示音播放失败（' + src + '）：' + JSON.stringify(err ?? null).slice(0, 120))
        })
        cues.set(src, a)
      }
      const ctx = a
      let settled = false
      const finish = (): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        try {
          ctx.offEnded(finish)
        } catch {
          /* 摘不掉也不影响结果 */
        }
        resolve()
      }
      const timer = setTimeout(finish, CUE_FALLBACK_MS)
      try {
        ctx.offEnded()
      } catch {
        /* noop */
      }
      ctx.onEnded(finish)
      // ⚠️ 连续触发时（⭐ 比如"叮"刚响完用户又点了开始 ✓）要重头播，不要叠加
      ctx.stop()
      ctx.play()
    } catch (err) {
      console.warn('[play] 提示音起不来：' + JSON.stringify(err ?? null).slice(0, 120))
      resolve()
    }
  })
}

/** 解码 / 起播失败过的音效：记住并直接走 InnerAudioContext 兜底，避免每次先失败再回退 */
const innerCueForced = new Set<string>()

/**
 * ⭐ 播一条提示音，**返回一个在它播完时 resolve 的 Promise**。
 * ⚠️ 录音开始前必须等它响完再开麦 —— 否则"嘟"会被录进用户的录音里
 *    （麦克风就在旁边，这不是"有点吵"，是直接污染录音）。
 *
 * ⭐ 默认走**同一个 WebAudioContext**（webaudio.playWebAudioCue）：
 *    与标准音天然混播，不申请/切换系统音频会话 —— 不会把首页 player 的 WebAudio 挂起。
 *    ⚠️ InnerAudioContext 只作兜底：WebAudio 不可用（老基础库）或该音效解码失败时才用。
 */
function playCue(src: string): Promise<void> {
  const volume = CUE_VOLUME[src] ?? 0.7
  if (webAudioAvailable() && !innerCueForced.has(src)) {
    return playWebAudioCue(src, { volume }).catch((err) => {
      innerCueForced.add(src)
      console.warn(
        '[play] WebAudio 音效失败，回退 InnerAudioContext（' +
          src +
          '）：' +
          String((err && (err as Error).message) || err).slice(0, 120),
      )
      return playInnerCue(src)
    })
  }
  return playInnerCue(src)
}

/** 所有短音效（与 CUE_VOLUME 一一对应；WebAudio 预热 / 不支持时建 InnerAudioContext 兜底） */
const CUE_SRCS = [
  '/assets/beep.wav',
  '/assets/ding.wav',
  '/assets/whoosh.wav',
  '/assets/match.wav',
  '/assets/cookie-land.wav',
  '/assets/correct.wav',
  '/assets/wrong.wav',
  '/assets/trophy.wav',
  '/assets/click.wav',
  '/assets/voice-feedback/first-standard.mp3',
  '/assets/voice-feedback/first-accuracy.mp3',
  '/assets/voice-feedback/first-fluency.mp3',
  '/assets/voice-feedback/newhigh-standard.mp3',
  '/assets/voice-feedback/newhigh-accuracy.mp3',
  '/assets/voice-feedback/newhigh-fluency.mp3',
  '/assets/voice-feedback/keep-standard.mp3',
  '/assets/voice-feedback/keep-accuracy.mp3',
  '/assets/voice-feedback/keep-fluency.mp3',
] as const

/**
 * ⭐ **预热提示音**：
 *    · 默认路径（有 WebAudio）：预读 + 预解码包内 wav 到 WebAudio 缓存（第一次「嘟」不用等解码），
 *      **不创建 InnerAudioContext**（避免它参与音频会话）；
 *    · 兜底路径（老基础库没有 WebAudio）：仍先把 InnerAudioContext 建好（创建 + 设 src 在真机上
 *      要一两百毫秒），否则第一次「嘟」会晚于点击 —— 录音跟着它晚起，用户就等于被截掉开头。
 *    ⚠️ 只预热、不播。
 */
export function warmCues(): void {
  if (webAudioAvailable()) {
    preloadWebAudioCues(CUE_SRCS)
    return
  }
  for (const src of CUE_SRCS) {
    try {
      if (cues.has(src)) continue
      const a = wx.createInnerAudioContext()
      a.volume = CUE_VOLUME[src] ?? 0.7
      a.src = src
      a.onError((err) => {
        console.warn('[play] 提示音预热失败（' + src + '）：' + JSON.stringify(err ?? null).slice(0, 120))
      })
      cues.set(src, a)
    } catch {
      /* 建不出来就算了，播放时再建 */
    }
  }
}

/** ⭐ 录音**开始**：「嘟」（⭐ 低沉、短促 ⇒ 像"麦克风开了"✓）—— resolve 时它已经响完 */
export function playBeep(): Promise<void> {
  return playCue('/assets/beep.wav')
}
/** ⭐ 录音**结束**：「叮」（⭐ 清脆、带泛音 ⇒ 像"收到了"✓） */
export function playDing(): void {
  playCue('/assets/ding.wav')
}
/** ⭐ 按钮点击的短促确认音（例如「提交检测口语」）；不是录音开始/结束的提示音 */
export function playButtonClick(): void {
  void playCue('/assets/click.wav')
}
/**
 * ⭐ **「嗖」—— 「重新挑战」的听觉回应**（⭐ 用户 2026-10-09 要的 ✓）
 *
 * ⚠️ 素材是 **1900Hz → 380Hz 的下滑扫频 + 一点噪声**（⭐ 0.26s / 11.5KB ✓）：
 *    下滑听感是"**清掉、重来**"✓ —— ⚠️ 比一声"嘟"更贴合"重置"这个动作 ✓
 */
export function playWhoosh(): void {
  playCue('/assets/whoosh.wav')
}

/**
 * ⭐ 生词复习答题反馈音：对 = 上行清脆钟声；错 = 下行低音。
 * ⚠️ 用独立提示音上下文（`playCue`），不和题目发音共用播放器 —— 选完先 stopAudio()。
 */
export function playFeedbackSound(correct: boolean): void {
  playCue(correct ? '/assets/correct.wav' : '/assets/wrong.wav')
}

/** ⭐ 通用提示音（组件配置了 sound 时用；路径必须在 assets 里） */
export function playSound(src: string): void {
  const s = String(src ?? '').trim()
  if (s) void playCue(s)
}
