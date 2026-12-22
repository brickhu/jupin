import type { ScoreDimensions } from '@jushuo/shared'

export type { ScoreDimensions }

/**
 * ⭐ 评分引擎接口 —— 全系统唯一与云端引擎的耦合点。
 *
 * 设计原则（AGENTS.md 原则 1）：云端只买「一个分数」，其余全部端侧实现。
 *
 * 推论：
 *  - 换引擎 = 换一个实现，业务代码不动
 *  - 将来端侧模型可用时，直接替换 score() 的实现即可
 *  - 因此接口必须极薄：total 是唯一必需字段，其余都是可选增强
 */
export interface ScoreResult {
  /** ⭐ 唯一必需：0–100 的权威分 */
  total: number
  /** 可选副产品：词级数据。有则用于精修，无则端侧兜底 */
  words?: WordScore[]
  /** 可选副产品：分句级数据（竞技场是句群，可展示"哪句稳、哪句弱"） */
  sentences?: SentenceScore[]
  /**
   * 可选副产品：句级四维得分（准确度 / 流利度 / 标准度 / 完整度）。
   * ⭐ 这四个字段 ISE 本来就返回，我们只是以前没往外取 —— 零额外成本。
   */
  dimensions?: ScoreDimensions
  /**
   * ⭐ 音节级检错率（0–1）：读过多少音节、其中多少被标了读错。
   *
   * ⚠️ 依赖 extra_ability 里的 syll_phone_err_msg；引擎没返回音节时是 undefined
   *    （**不是 0** —— 0 的含义是「一个都没错」，两件事不能混）。
   */
  syllableErrorRate?: number
  /**
   * ⭐ **引擎的原始返回**（讯飞是整份 XML）。
   *
   * ⚠️ 为什么要留它：解析只取了我们认识的字段，而"引擎到底还给了什么"
   *    每次都得重跑一遍才能知道（实测过低一次：`syll_accent` 恒为 3、
   *    `word.property` 全 0，都是看原文才发现的）。存下来才能事后复盘，
   *    也才能在解析规则改了之后重放同一份结果。
   * ⚠️ 它**不参与算分**，只落库给「全量反馈」看；非讯飞引擎（mock）没有。
   */
  raw?: string
}

export interface WordScore {
  word: string
  /**
   * 0–100；v6 修正词分：serr=0 用 syll_score，serr!=0 按本音节音素的 gwpp/dp 质量系数修正，
   * 词内按音节平均；dp != normal → 0。没有音节明细的引擎/旧数据才退回原词分。
   */
  score: number
  /** IPA（有道返回；讯飞没有） */
  ipa?: string
  /** 增漏信息：normal / omission(漏读) / insertion(增读) / repetition(回读) / mispronunciation(替换) */
  dp: 'normal' | 'omission' | 'insertion' | 'repetition' | 'mispronunciation'
  startMs: number
  endMs: number
  /**
   * ⭐ 这个词里「明显读错」的音素（音标符号，如 dh / ih）。
   *
   * ⚠️ 判据是音素级 gwpp < -4 —— 实测读对的音素多在 -0.0x，读错时会掉到 -5 ~ -7。
   *    它是**定位器**：告诉用户「哪个音不行」，不参与算分。
   *    没有读错的音素时**整个字段不出现**（不是空数组）。
   */
  badPhones?: string[]
  /**
   * ⭐ 音节明细（讯飞 `word.syll[]` 原样）。
   *
   * ⚠️ 为什么连这个也留着：结果页要回答「这个词为什么低分」，
   *    而**分数挂在音节上**（`syll_score`），不是挂在音素上。
   * ⚠️ 引擎没返回音节时整个字段不出现 —— 不要写成空数组（"没有音节" ≠ "音节都对"）。
   */
  sylls?: WordSyllable[]
  /**
   * ⭐ 音素明细（讯飞 `word.syll[].phone[]` 拍平，含读对的那些）。
   *
   * ⚠️ 与 `badPhones` 的分工：`badPhones` 是**筛选结果**（gwpp < -4），
   *    这里是**全量**（含正确的）—— 结果页要画"这个音 ✓ / 那个音 ✗"就必须有全量。
   */
  phones?: WordPhone[]
}

/** 一个音节（讯飞 syll 节点） */
export interface WordSyllable {
  /** 音节串，如 `"dh ax"` */
  text: string
  /** 0–100 音节得分 */
  score: number
  /**
   * 重读检错（讯飞 `syll_accent`）。
   * ⚠️ 实测 10 段样本**恒为 3**（连 TTS 标准音也是），不携带对错信息 ——
   *    只留档，别拿它做判断。
   */
  accent: number
  /** 音节检错：0 正确 / 1 读错 / 2048 需重读未重读 / 2049 音节+重音皆错（非零统一按音素质量修正） */
  err: number
  /** 本音节的音素明细（带 gwpp / dp；v6 打分用）。缺省 = 引擎没给本音节音素 */
  phones?: WordPhone[]
}

/** 一个音素（讯飞 phone 节点） */
export interface WordPhone {
  /** 音素符号（讯飞是内部音标；有道是 IPA） */
  text: string
  /** 讯飞音素发音质量 gwpp：实测约 -10.4~0，越负越差；<-4 仅作“明显偏弱”诊断线；有道没有 */
  gwpp?: number
  /** 增漏标记：0 正常 / 16 漏读 / 32 增读 / 64 回读 / 128 替换 */
  dp: number
  /** 有道：音素准确度 0–100 */
  score?: number
  /** 有道：这个音素对不对 */
  judge?: boolean
  /** 有道：读错时提示读成了什么 */
  calibration?: string
  /** 有道：重音强度 0–1 */
  prominence?: number
  /** 有道：参考是否该重读 */
  stressRef?: boolean
  /** 有道：实际有没有重读 */
  stressDetect?: boolean
  /** 有道：音素起止（毫秒） */
  startMs?: number
  endMs?: number
}

export interface SentenceScore {
  text: string
  total: number
  accuracy: number
  fluency: number
  standard: number
}

export interface ScoreOptions {
  /** 参考文本 */
  refText: string
  /** 音频：16k / 16bit / 单声道 PCM（无 WAV 头） */
  audio: Uint8Array
  /** 题型 */
  category?: 'read_sentence' | 'read_chapter'
}

export interface ScoreEngine {
  readonly name: string
  score(opts: ScoreOptions): Promise<ScoreResult>
}

/**
 * ⭐⭐ **引擎"答了，但判这段音频无效"**（例如讯飞的 `is_rejected`）。
 *
 * ⚠️⚠️ **必须与"没触达到引擎"分开**，因为**能量扣不扣就挂在这条分界上**：
 *    · 这个错 ⇒ 我们**真的调了引擎、也真的付了钱** ⇒ **扣**
 *    · 其它错（网络 / 解析 / 读音频失败）⇒ 这一把等于没发生 ⇒ **退回**
 *
 * ⚠️ 为什么用一个**类型**而不是匹配 reason 文案：按文案匹配的话，
 *    改一个字（比如去掉"请"）规则就**静默失效**，而且没有任何测试会发现 ——
 *    这条纪律在 services/scoring.ts 的 `fail()` 上已经为"防刷计数"写过一次，别再犯。
 */
export class EngineRejectedError extends Error {
  /**
   * ⭐ 细分原因（给端侧分流用的错误码）：
   *   · `VOICE_NOT_DETECTED` —— 讯飞 `is_rejected`（乱读 / 没声音 / 读的不是这句）
   *   · `AUDIO_QUALITY_LOW`  —— 讯飞 `except_info ≠ 0`（信噪比太低等音质问题）
   */
  readonly code: EngineInvalidCode

  constructor(message: string, code: EngineInvalidCode = 'VOICE_NOT_DETECTED') {
    super(message)
    this.name = 'EngineRejectedError'
    this.code = code
  }
}

export type EngineInvalidCode = 'VOICE_NOT_DETECTED' | 'AUDIO_QUALITY_LOW'
