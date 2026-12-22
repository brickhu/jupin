import crypto from 'node:crypto'
import WebSocket from 'ws'
import { XMLParser } from 'fast-xml-parser'
import { correctedWordScore } from '@jushuo/shared'
/** ⚠️ 必须**值导入**（它是 class，不能走 import type） */
import { EngineRejectedError } from './types'
import type { ScoreDimensions, ScoreEngine, ScoreOptions, ScoreResult, WordScore } from './types'

const HOST = 'ise-api.xfyun.cn'
const PATH = '/v2/open-ise'
/**
 * ⭐ **闲置超时**：多久没收到讯飞的任何一帧才算卡住（不是"这次评测最多跑多久"）。
 *
 * ⚠️⚠️ 这个区分是必须的：帧是**一次灌完**的（见 audioFrames），所以整条链路的时间
 *    只跟"音频有多长"弱相关（引擎处理 8.46s 音频实测 0.7 秒），而**跟网络是否卡住**强相关。
 *    写成"总时长上限"就会误杀：原来 30 秒 + 按实时节奏喂帧 ⇒
 *    **任何超过约 29.5 秒的录音必然超时**（而录音上限是 60 秒），
 *    症状是那一行被判 `infra` 删掉、端侧却还在轮询（见 scoring.ts 的失败分流）。
 * ⚠️ 它同时也是**兜底**：讯飞每收一帧回一帧，只要还在说话就一定有人重置它。
 */
const TIMEOUT_MS = 30_000
const FRAME_BYTES = 1280          // 40ms @16k/16bit/mono（官方推荐的分帧大小）

/**
 * 科大讯飞 语音评测（流式版）
 *
 * ⚠️⚠️ 两个必须记住的坑（详见 docs/research/ise-probe-report.md）：
 *
 *  1. 【分制】必须传 ise_unite: '1' 才是百分制。
 *     默认 ise_unite=0 → 返回 0–5 分制（total_score 形如 4.795611），
 *     所有阈值判断都会失效。这是 v1 项目能力分恒为 0 的根因。
 *
 *  2. 【文档】网上易搜到的《语音评测 API 文档》是**普通版**（已下线），
 *     其示例分制与流式版不同。照它写代码会踩坑。
 *
 * ⚠️ 已知限制：实测**没有任何中间结果**（116 帧全空），
 *    status=2 时才一次性返回完整 XML。"流式"指的是流式上传，不是流式返回。
 */
export class XfyunEngine implements ScoreEngine {
  readonly name = 'xfyun'

  constructor(
    private readonly cfg: { appId: string; apiKey: string; apiSecret: string },
  ) {}

  async score({ refText, audio, category = 'read_sentence' }: ScoreOptions): Promise<ScoreResult> {
    const xml = await this.rawScore({ refText, audio, category })
    // ⭐ 原始 XML 跟着结果一起回去（落库给"全量反馈"，见 ScoreResult.raw 的说明）
    return { ...this.parse(xml), raw: xml }
  }

  /**
   * ⭐ 只跑评测、**原样返回 XML**，不做任何解析。
   *
   * ⚠️ 为什么值得单独暴露出来：讯飞返回的字段远多于我们当前用到的，
   *    而**字段到底挂在哪一级节点上**（rec_paper / sentence / word）光看文档说不准 ——
   *    文档本身还有普通版/流式版之分（见本文件顶部的坑 2）。
   *    想新接一个维度，正确做法是先把它 dump 出来看一眼，而不是照着文档猜。
   *    脚本：apps/server/scripts/dump-ise-xml.ts
   */
  async rawScore({ refText, audio, category = 'read_sentence' }: ScoreOptions): Promise<string> {
    return this.request(refText, audio, category)
  }

  /** 建立 WebSocket 会话，流式上传音频，等待 status=2 的完整结果 */
  private request(refText: string, audio: Uint8Array, category: string): Promise<string> {
    const url = this.buildAuthUrl()

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url)
      let acc = ''
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined

      const done = (err?: Error, result?: string): void => {
        if (settled) return
        settled = true
        if (timer) clearTimeout(timer)
        try { ws.close() } catch { /* ignore */ }
        err ? reject(err) : resolve(result as string)
      }

      /** ⭐ 每收到一帧就重置闲置计时（见 TIMEOUT_MS 的说明） */
      const arm = (): void => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => done(new Error('讯飞 ISE 超时：30 秒没有收到任何回应')), TIMEOUT_MS)
      }
      // ⚠️ 握手阶段也要计时：不然连不上时会一直挂着，而 TIMEOUT_MS 形同虚设
      arm()

      ws.on('open', () => {
        // 首帧：参数上传（cmd=ssb）
        ws.send(JSON.stringify({
          common: { app_id: this.cfg.appId },
          business: buildBusinessParams(category, refText),
          data: { status: 0 },
        }))

        /**
         * ⭐⭐ **一次把音频灌完，不按实时节奏等**。
         *
         * ⚠️⚠️ 原来这里是"每 40ms 发 1280 字节"（正好 40ms 音频）—— 那等于把上传耗时
         *    钉成**音频多长就传多久**，而讯飞其实**只要求 `aus` 的语义正确**
         *    （首帧 1 / 中间 2 / 末帧 4），不要求我们陪着它实时走。
         *
         *    本机实测（2026-10-16，同一份 8.46s / 16k 单声道 PCM）：
         *      · 按实时节奏：**9.00 秒**（其中 8.4 秒花在"等待发送"上）
         *      · 一次灌完：  **1.13 秒**
         *    两次返回的 XML **逐字节相同**（`diff` 0 行，含逐词分数与各检错字段）；
         *    另一条 6.56s 的样本同样如此 ⇒ 没有"发太快导致乱读/被拒"这回事。
         *
         * ⚠️ 别把 40ms 加回来"以防万一"：它买到的是 0，代价是每个用户每次多等一个音频时长，
         *    并且让超过约 29.5 秒的录音**永远打不出分**（见 TIMEOUT_MS）。
         */
        for (const frame of audioFrames(audio, this.cfg.appId)) ws.send(JSON.stringify(frame))

        // 结束帧
        ws.send(JSON.stringify({
          common: { app_id: this.cfg.appId },
          business: { aus: 4, cmd: 'auw', aue: 'raw' },
          data: { status: 2, data: '' },
        }))
      })

      ws.on('message', (raw: Buffer) => {
        arm()
        const msg = JSON.parse(raw.toString('utf8'))
        if (msg.code !== 0) {
          done(new Error(`讯飞 ISE 错误 ${msg.code}: ${msg.message}`))
          return
        }
        if (msg.data?.data) {
          acc += Buffer.from(msg.data.data, 'base64').toString('utf8')
        }
        if (msg.data?.status === 2) done(undefined, acc)
      })

      ws.on('error', (err) => done(new Error(`讯飞 ISE 连接错误: ${err.message}`)))
      ws.on('close', (code) => {
        if (!settled) done(new Error(`讯飞 ISE 连接关闭 (code=${code})`))
      })
    })
  }

  /** HMAC-SHA256 鉴权 URL */
  private buildAuthUrl(): string {
    const date = new Date().toUTCString()
    const origin = `host: ${HOST}\ndate: ${date}\nGET ${PATH} HTTP/1.1`
    const signature = crypto
      .createHmac('sha256', this.cfg.apiSecret)
      .update(origin, 'utf8')
      .digest('base64')
    const authorization =
      `api_key="${this.cfg.apiKey}", algorithm="hmac-sha256", ` +
      `headers="host date request-line", signature="${signature}"`
    const authB64 = encodeURIComponent(Buffer.from(authorization, 'utf8').toString('base64'))
    return `wss://${HOST}${PATH}?authorization=${authB64}&date=${encodeURIComponent(date)}&host=${HOST}`
  }

  /** 解析 XML 结果 */
  private parse(xml: string): ScoreResult {
    return parseIseXml(xml)
  }
}

/**
 * ⭐ ISE 首帧（参数上传）的 business 段。
 *
 * ⚠️ 单独抽成函数，唯一目的是**能被单测钉住** —— 这里每一个值都对应一次踩过的坑，
 *    而且全是「少传一个、分数就悄悄变样、但一声不吭」的类型：
 *
 *   · `ise_unite: '1'`    默认是 0 → 返回 0–5 分制（形如 4.795611）。
 *     这是 v1 项目「能力分恒为 0」的根因。
 *     ⚠️ 实测确认：**0–100 的区间断言拦不住它** —— 4.79 本身就落在 0–100 内。
 *        所以真正的防线只有「参数必须传对」，也就是下面这几条测试。
 *   · `extra_ability`     不传 → 不返回准确度/流利度/标准度/完整度四维分
 *   · `aue`/`auf`         不符 → 被判「乱读」，且分值不可参考
 *   · `text` 的 BOM + [content]  read_sentence 必需
 */
export function buildBusinessParams(category: string, refText: string) {
  return {
    aue: 'raw',
    auf: 'audio/L16;rate=16000',
    category,
    cmd: 'ssb',
    ent: 'en_vip',
    sub: 'ise',
    tte: 'utf-8',
    rstcd: 'utf8',
    ttp_skip: true,
    // ⭐ 百分制必需（配合 extra_ability）
    ise_unite: '1',
    /**
     * ⭐ 四维得分必需；后两项是**白拿的细粒度数据**（实测：同一次请求就能回，不多花钱）：
     *    · syll_phone_err_msg —— 音节级检错（syll.serr_msg）
     *    · pitch              —— 逐帧音高（word.pitch / pitch_beg / pitch_end）
     * ⚠️ 实测对比：只传 multi_dimension 时，这两个字段**根本不出现**
     *    （曾误以为是 ise_unite 的锅，见 docs/research/ise-response-fields.md 的更正）。
     */
    extra_ability: 'multi_dimension,syll_phone_err_msg,pitch',
    // ⚠️ read_sentence 需要带 BOM + [content] 标签
    text: category === 'read_sentence' ? `\uFEFF[content]${refText}\n` : `\uFEFF${refText}`,
  }
}

/**
 * ⭐ 把 PCM 切成讯飞的数据帧（纯函数 —— 能被单测钉住，不必连网）。
 *
 * `aus` 的语义是**协议要求**：首帧 = 1、中间帧 = 2（末帧的 `aus: 4` 由结束帧自己带，
 * 见 request() 里那条 `data.status = 2`）。
 *
 * ⚠️ 这里**只管切、不管节奏**：帧一次交出去（理由见 request() 里那段实测）。
 * ⚠️ 空音频（0 字节）返回空数组 —— 调用方会只发结束帧，讯飞据此回 `is_rejected`。
 */
export function audioFrames(audio: Uint8Array, appId: string): Array<Record<string, unknown>> {
  const frames: Array<Record<string, unknown>> = []
  for (let offset = 0; offset < audio.length; offset += FRAME_BYTES) {
    const end = Math.min(offset + FRAME_BYTES, audio.length)
    frames.push({
      common: { app_id: appId },
      business: { aus: offset === 0 ? 1 : 2, cmd: 'auw', aue: 'raw' },
      data: { status: 1, data: Buffer.from(audio.subarray(offset, end)).toString('base64') },
    })
  }
  return frames
}

/**
 * 解析讯飞 ISE 返回的 XML。
 *
 * ⚠️ 刻意做成模块级**纯函数**（不碰 WebSocket、密钥、环境）——
 *    这样才能拿一段**真实返回的 XML** 做回归测试（见 xfyun.test.ts）。
 *    本文件里所有「字段挂在哪一级节点」的结论都来自实测，
 *    而实测结论必须能被测试钉住，否则下次改动会静默漂移。
 */
export function parseIseXml(xml: string): ScoreResult {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: true,
    parseTagValue: true,
    isArray: (name) => ['word', 'syll', 'phone', 'sentence'].includes(name),
  })
  const obj = parser.parse(xml)
  const root = obj?.xml_result ?? obj
  const sentence = root?.read_sentence ?? root?.read_chapter
  const paper = sentence?.rec_paper?.read_chapter ?? sentence?.rec_paper?.read_sentence
  if (!paper) throw new Error('讯飞 ISE 返回格式异常：缺少 rec_paper')

  /**
   * ⭐⭐ **两类"引擎判无效"都要拦在这里**（2026-12-04 定：无效不出分、不进成绩）：
   *
   *   · `is_rejected = true` —— 讯飞判「乱读」（完全读的不是这句 / 没读出话）
   *   · `except_info ≠ 0`   —— 音质问题。实测码表：
   *       28680 = 信噪比 < 1.7（环境太吵）
   *       28709 = 信噪比 < 0.7（吵到没法评）
   *
   * ⚠️ 两者都**不是**低分，是"这次不算" —— 端侧按 code 给不同的提示。
   * ⚠️ 用**类型**而不是普通 Error：它决定这一次的失败性质（见 EngineRejectedError）。
   */
  const isRejected = String(paper['@_is_rejected']) === 'true'
  if (isRejected) throw new EngineRejectedError('未检测到有效朗读', 'VOICE_NOT_DETECTED')

  const exceptInfo = String(paper['@_except_info'] ?? '0')
  if (exceptInfo !== '0') {
    throw new EngineRejectedError('环境太吵，换个安静的地方再读', 'AUDIO_QUALITY_LOW')
  }

  const total = Number(paper['@_total_score'])

  // ⚠️ 区间断言只能兜住「明显越界」，**兜不住 0–5 分制** ——
  //    4.79 本身就落在 0–100 里（实测确认）。真正防住 v1 那个 bug 的是
  //    buildBusinessParams() 的 ise_unite，由 xfyun.test.ts 钉住。
  if (!Number.isFinite(total) || total < 0 || total > 100) {
    throw new Error(`讯飞 ISE 分制异常: ${paper['@_total_score']}（应为 0–100，检查 ise_unite 是否为 '1'）`)
  }

  // ⚠️ 必须**把所有分句的词拼起来**，不能只取第一句 ——
  //    read_chapter（篇章题）下 paper.sentence 有多个元素，
  //    只取 [0] 会把第一句之后的词**静默丢掉**（竞技场现在是单句所以没暴露）。
  const allSentences = (Array.isArray(paper.sentence) ? paper.sentence : [paper.sentence]).filter(
    Boolean,
  )
  const rawWords = allSentences.flatMap((s: any) =>
    Array.isArray(s?.word) ? s.word : s?.word ? [s.word] : [],
  )

  const DP_MAP: Record<number, WordScore['dp']> = {
    0: 'normal',
    16: 'omission',
    32: 'insertion',
    64: 'repetition',
    128: 'mispronunciation',
  }

  // 音节级检错的累计器 —— 依赖 extra_ability 里的 syll_phone_err_msg
  let syllableTotal = 0
  let syllableErrors = 0

  const words: WordScore[] = rawWords
    .map((w: any) => {
      const startFrame = Number(w['@_beg_pos'] ?? 0)
      const endFrame = Number(w['@_end_pos'] ?? 0)
      /**
       * ⭐ 音节级检错：syll.serr_msg 非 0 就是这个音节读错了。
       *
       * ⚠️ 它依赖 extra_ability 带 syll_phone_err_msg；不带的话这个字段
       *    **根本不会出现** —— 那不等于「没有错误」。所以要区分
       *    「一个音节都没读到」和「读了 10 个音节全对」：前者让整项为 undefined，
       *    调用方据此忽略这一项，而不是把它当成 0 错误率。
       */
      const sylls = Array.isArray(w.syll) ? w.syll : w.syll ? [w.syll] : []
      syllableTotal += sylls.length
      syllableErrors += sylls.filter((s: any) => Number(s['@_serr_msg'] ?? 0) !== 0).length
      /**
       * ⭐ 这个词里「明显读错」的音素。
       *
       * ⚠️ 阈值 -4 是实测出来的：读对的音素 gwpp 多在 -0.0x ~ -0.6，
       *    而「读成另一个词」时会掉到 -5 ~ -7（见 docs/research/ise-response-fields.md）。
       *    ⚠️ 整句的 gwpp 中位数**没有区分度**（各样本都差不多），
       *    所以只在**音素级、带阈值**用它 —— 它是定位器，不是打分项。
       */
      const badPhones = sylls
        .flatMap((s: any) => (Array.isArray(s.phone) ? s.phone : s.phone ? [s.phone] : []))
        .filter((p: any) => Number(p['@_gwpp']) < -4)
        .map((p: any) => String(p['@_content'] ?? ''))
        .filter(Boolean)
      /**
       * ⭐ 音节 / 音素的**全量**明细（含正确的那些）。
       *
       * ⚠️ 与 `badPhones` 不是重复：那个是"筛出来的错音"，这里是"结果页要画的那张表"。
       *    只留 badPhones 的话，前端画不出"哪个音 ✓、哪个音 ✗" ——
       *    它只知道错的那几个，连正确音的顺序都没有。
       */
      const syllDetails = sylls.map((s: any) => ({
        text: String(s['@_content'] ?? ''),
        score: Number(s['@_syll_score'] ?? 0),
        accent: Number(s['@_syll_accent'] ?? 0),
        err: Number(s['@_serr_msg'] ?? 0),
      }))
      const phoneDetails = sylls
        .flatMap((s: any) => (Array.isArray(s.phone) ? s.phone : s.phone ? [s.phone] : []))
        .map((p: any) => ({
          text: String(p['@_content'] ?? ''),
          gwpp: Number(p['@_gwpp'] ?? 0),
          dp: Number(p['@_dp_message'] ?? 0),
        }))
        .filter((p: { text: string }) => p.text !== '')
      const dp = DP_MAP[Number(w['@_dp_message'] ?? 0)] ?? 'normal'
      return {
        word: String(w['@_content'] ?? ''),
        /**
         * ⭐ v5 词分：不再用讯飞宽松的 word.total_score 当词分。
         * 有音节明细就按 serr_msg 修正（见 correctedWordScore）；
         * 无音节明细的老格式 / mock 退回引擎词分。
         * 原始 XML 仍然完整保存在 raw 里（含 total_score）。
         */
        score: correctedWordScore({ score: Number(w['@_total_score'] ?? 0), dp, sylls: syllDetails }),
        dp,
        // ⚠️ beg_pos/end_pos 单位是帧，每帧 10ms
        startMs: startFrame * 10,
        endMs: endFrame * 10,
        ...(badPhones.length ? { badPhones } : {}),
        ...(syllDetails.length ? { sylls: syllDetails } : {}),
        ...(phoneDetails.length ? { phones: phoneDetails } : {}),
      }
    })
    // ⚠️ ISE 会把静音 / 噪音也造成占位"词"：sil / silv 是静音，fil 是噪音。
    //    它们不是用户读的词，留着会**打乱「第 n 个词 ↔ 第 n 个评分」的按位对应**，
    //    还会被当成 0 分词混进词均（尤其 fil 没有 total_score）——必须一并剔除。
    .filter((w: WordScore) => !['sil', 'silv', 'fil'].includes(w.word.toLowerCase()))

  const sentences = allSentences.map((s: any) => ({
    text: String(s['@_content'] ?? ''),
    total: Number(s['@_total_score'] ?? 0),
    accuracy: Number(s['@_accuracy_score'] ?? 0),
    fluency: Number(s['@_fluency_score'] ?? 0),
    standard: Number(s['@_standard_score'] ?? 0),
  }))

  /**
   * ⭐ 音节级检错率（0–1）。
   * ⚠️ 「一个音节都没读到」时给 undefined，而不是 0 —— 0 会被当成「全对」。
   */
  const syllableErrorRate = syllableTotal > 0 ? syllableErrors / syllableTotal : undefined

  return { total, words, sentences, dimensions: readDimensions(paper), syllableErrorRate }
}

/** 转成有限数字；拿不到就是 NaN（不要用 0 冒充「真实得了 0 分」） */
function finiteNumber(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : Number.NaN
}

/**
 * 读句级四维得分。
 *
 * ⭐ 字段位置是**实测**出来的，不是照文档写的 —— 四个维度都挂在
 *    `rec_paper` 下的 `<read_chapter>` 节点上，**即使题型是 read_sentence，节点名也叫 read_chapter**。
 *    实测结构见 apps/server/scripts/dump-ise-xml.ts。
 *
 * ⚠️ 四个必须**齐了**才返回：缺任何一个都说明返回结构不是我们预期的样子，
 *    这时候宁可界面上不显示，也不能把 0 当成真实分数画出去 ——
 *    「完整度 0」是会被用户当成「我一个词都没读」的。
 */
function readDimensions(node: any): ScoreDimensions | undefined {
  const accuracy = finiteNumber(node?.['@_accuracy_score'])
  const fluency = finiteNumber(node?.['@_fluency_score'])
  const standard = finiteNumber(node?.['@_standard_score'])
  const integrity = finiteNumber(node?.['@_integrity_score'])
  if (![accuracy, fluency, standard, integrity].every((v) => Number.isFinite(v))) return undefined
  const r = (v: number): number => Math.round(v * 10) / 10
  return { accuracy: r(accuracy), fluency: r(fluency), standard: r(standard), integrity: r(integrity) }
}
