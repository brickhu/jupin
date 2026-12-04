#!/usr/bin/env node
/**
 * 火山方舟「决策评估（System One）」口语评测探针
 *
 * 目的：验证「一段录音 + 自己写的 N 个评测维度 → 概率/评分」这条路能不能给句拼用。
 * 它跟讯飞 ISE 的本质差别是：ISE 是**对齐**（词/音素命中率），这个是**判官**（整段给人的印象）。
 * 所以这个探针量的不是"分准不准"，而是两件事：
 *   A. 它能不能把**母语者与学习者**拉开（对照 scoring-standard.md 里讯飞 standard 差 48.4 那张表）
 *   B. 它给出的分，跟我们自己算的分**排不排得出同样的次序**
 *
 * ⚠️ 这不是生产代码。它只做一件事：把本机现成的录音发出去、把差距算出来。
 *
 * 用法（API Key 放 .env.local 的 ARK_API_KEY）：
 *   node docs/probes/probe-ark-decision.mjs            # 母语锚点用库里的标准音
 *   node docs/probes/probe-ark-decision.mjs --tts      # 母语锚点用 macOS say 现造（样本更全）
 *   node docs/probes/probe-ark-decision.mjs --dry      # 只打印请求形状，不花钱
 *
 * 结果写 /tmp/ark-decision-probe.json（原始响应逐条留档，便于复算）。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadEnv, ROOT } from '../../tools/env.mjs'

/**
 * ⭐ 两种方法论，用 `--pairwise` 切换：
 *
 *   v1（默认）：**只给原文**，让它给一个绝对分。
 *     结果：所有母语锚点的"准确"都是 74–75，退化成常数。
 *     原因不是模型不行，是**没给参照**——判官无法做音素比对，只能凭"听不听得懂"给中间档。
 *
 *   v2（--pairwise）：**把标准朗读当第一段一起喂进去**，问"第二段相对第一段如何"，
 *     再补一个成对选择（哪段是母语者），并用**正反两种顺序**各问一次，
 *     用来把「真的分得开」与「只是偏爱第一段」区分开。
 */

// ---- 参数 ------------------------------------------------------------------

const argv = process.argv.slice(2)
const flag = (name, fallback = undefined) => {
  const i = argv.indexOf('--' + name)
  return i === -1 ? fallback : (argv[i + 1] ?? true)
}
const DRY = argv.includes('--dry')
const USE_TTS = argv.includes('--tts')
const PAIRWISE = argv.includes('--pairwise')
const LIMIT = Number(flag('limit', Infinity))
/** 方舟的模型 ID 都带版本号；后台换版本时用 --model 覆盖，不必改代码 */
const MODEL = String(flag('model', process.env.ARK_MODEL || 'doubao-seed-2-1-lite-260915'))
const ENDPOINT = process.env.ARK_ENDPOINT || 'https://ark.cn-beijing.volces.com/api/v1/systemone'
const SAY_VOICE = process.env.ARK_PROBE_VOICE || 'Samantha'
const OUT = '/tmp/ark-decision-probe.json'
const TMP = '/tmp/ark-decision-probe'

loadEnv('local')

// ---- 六个维度 --------------------------------------------------------------
//
// ⚠️ 前三个是**我们已有的**（能跟 scoreParts 里的 accuracy / fluency / prosody 对照），
//    后三个是**讯飞给不了的**（这才是"多维度"要证明的东西）。
//    score 的 criteria 必须**从低到高**（官方约定），返回的 score 是等级索引的期望值。

const DIMENSIONS = {
  accuracy: {
    type: 'score',
    label: '方舟准确',
    instructions:
      '朗读这段英文时，单词与音素的发音有多准确？只评发音本身（元音辅音是否正确、词重音是否放对），不要评流利度或语调。',
    criteria: [
      '大量单词读错，很难听懂',
      '多处明显读错，但大体听得懂',
      '偶有单词读错，不影响理解',
      '几乎不读错，个别音不准',
      '与母语者无异，音素与重音都准确',
    ],
  },
  fluency: {
    type: 'score',
    label: '方舟流利',
    instructions: '朗读是否顺畅？关注停顿、迟疑、重复、不自然的拖长与语速。',
    criteria: [
      '频繁卡顿与重复，几乎不成句',
      '停顿明显，节奏被打断多次',
      '基本顺畅，有几处迟疑',
      '顺畅，几乎无迟疑',
      '自然流畅，节奏与母语者一致',
    ],
  },
  prosody: {
    type: 'score',
    label: '方舟韵律',
    instructions:
      '这段朗读的韵律有多自然？关注句重音落在哪个词、连读是否自然、语调是否有起伏（而不是一条直线）。⚠️ 这一维**不要**看音读得对不对。',
    criteria: [
      '语调平直、重音全错，像在念字母',
      '几乎没有重音与起伏，逐词蹦出',
      '有轻微起伏，但重音位置常不对',
      '重音与起伏基本合理，个别地方生硬',
      '重音、连读、语调都自然，像本族语者在朗读',
    ],
  },
  native_like: {
    type: 'noul',
    label: '方舟母语感',
    instructions: '如果只听录音、不知道说话人是谁，你会认为这位说话人是英语母语者吗？',
  },
  chinese_accent: {
    type: 'noul',
    label: '方舟口音',
    instructions: '这段朗读是否带有明显可辨的中文母语口音（不是轻微，是交谈中容易被听出来）？',
  },
  word_clarity: {
    type: 'noul',
    label: '方舟清晰',
    instructions: '不参考原文的情况下，这段朗读里的每一个词是否都能听清楚？',
  },
}

// ---- v2：成对比较 / 相对评分 ------------------------------------------------
//
// 三条修正，逐条对应 v1 的错：
//   ① **给了参照音频**（第一段 = 同句的标准朗读），判官才能做逐词比对；
//   ② 量表的端点改成「与这段参照无法区分」，而不是「与母语者无异」——
//      TTS 锚点天然到不了"母语者"档，端点定错会把所有母语样本压到中间档；
//   ③ 问法从「准确度有多高」改成**相对参照**，再加一个 `choice`：判官真正强的就是成对比较。

const PAIRWISE_CHOICE = {
  which_native: {
    instructions: '这两段录音朗读的是同一句话。哪一段的说话人是英语母语者？',
    criteria: { 第一段: '第一段录音', 第二段: '第二段录音' },
  },
}

/** ⚠️ 只在「第一段 = 参照、第二段 = 待评」的顺序下问，语义才不会翻转 */
const PAIRWISE_SCORE = {
  accuracy_vs_ref: {
    type: 'score',
    label: '相对准确',
    instructions:
      '以第一段（同句的标准朗读）为参照。第二段的**发音准确度**如何？只评发音本身（元音辅音是否正确、词重音是否放对），不要评流利度，也不要评语调。',
    criteria: [
      '几乎听不出是同一句话，发音基本不对',
      '能听出是同一句，但多数词的发音明显偏离参照',
      '大部分词接近参照，少数词偏',
      '基本与参照一致，只有细微差异',
      '与参照无法区分',
    ],
  },
  prosody_vs_ref: {
    type: 'score',
    label: '相对韵律',
    instructions:
      '以第一段为参照。第二段的**韵律自然度**（句重音落在哪个词、连读、语调起伏）如何？不要评发音准确度。',
    criteria: [
      '语调平直、重音全错，像在念字母',
      '几乎没有重音与起伏，逐词蹦出',
      '有起伏，但重音位置常不对',
      '重音与起伏基本合理，个别地方生硬',
      '与参照的自然度无法区分',
    ],
  },
}

const PAIRWISE_NOUL = {
  synthetic: {
    label: '像合成音',
    instructions: '第二段是否像是机器合成的语音（TTS），而不是真人在朗读？',
  },
}

function buildPairwise({ text, refUrl, testUrl, swapped }) {
  const first = swapped ? testUrl : refUrl
  const second = swapped ? refUrl : testUrl
  const questions = {
    which_native: { type: 'choice', ...PAIRWISE_CHOICE.which_native },
  }
  // 相对分只在「第一段=参照」时问；反序那一趟只问 choice，专门查位置偏差
  if (!swapped) {
    for (const [id, d] of Object.entries(PAIRWISE_SCORE)) {
      questions[id] = { type: 'score', instructions: d.instructions, criteria: d.criteria }
    }
    for (const [id, d] of Object.entries(PAIRWISE_NOUL)) {
      questions[id] = { type: 'noul', instructions: d.instructions }
    }
  }
  return {
    model: MODEL,
    state: [
      { type: 'text', text: `两段录音朗读的是同一句话：\n${text}` },
      { type: 'text', text: '第一段：' },
      { type: 'audio', audio_url: first },
      { type: 'text', text: '第二段：' },
      { type: 'audio', audio_url: second },
    ],
    questions,
  }
}

// ---- 小工具 ----------------------------------------------------------------

const sh = (cmd, args) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

const b64 = (path) => execFileSync('base64', ['-i', path], { encoding: 'utf8' }).replace(/\s+/g, '')

const mysql = (sql) =>
  sh('docker', ['exec', 'jushuo-db', 'mysql', '-ujushuo', '-pdev', '-N', '-B', 'jushuo', '-e', sql])

/** 句子正文 + 我们给它打的分（正文与分数的真相都在库里） */
function loadTruth(articleIds) {
  const list = articleIds.map((id) => `'${id}'`).join(',')
  const rows = mysql(`SELECT id, text FROM articles WHERE id IN (${list});`)
  const texts = Object.fromEntries(rows.split('\n').filter(Boolean).map((l) => l.split('\t')))

  // audio_key 与磁盘路径一一对应（`audio/<articleId>/<userId>/<hash>.mp3`），按它 join 我们自己的分
  const subs = mysql(
    `SELECT audio_key, score, score_parts FROM submissions WHERE audio_key IS NOT NULL AND score IS NOT NULL;`,
  )
  const ours = {}
  for (const line of subs.split('\n').filter(Boolean)) {
    const [key, score, partsRaw] = line.split('\t')
    let parts = null
    try {
      parts = JSON.parse(partsRaw)
    } catch {}
    ours[key] = { score: Number(score), parts }
  }
  return { texts, ours }
}

/** 统一转成 16k 单声道 mp3 —— 麦克风原始文件是 WebM，方舟那边按 mp3 传最稳 */
function toMp3(src, tag) {
  const dst = join(TMP, `${tag}.mp3`)
  if (!existsSync(dst)) {
    // ⚠️⚠️ 不能用低码率！实测同一段真人录音：16k/32k mp3 → 判官 97% 认为"像机器合成"，
    //      44.1k/128k → 只有 6%。码率不影响 token（6.25 tok/s 按秒算），压它只会毁掉信号。
    //      格式白名单：mp3 / wav / aac / flac（**不收 webm**，麦克风原始文件必须转）。
    sh('ffmpeg', ['-v', 'error', '-y', '-i', src, '-ac', '2', '-ar', '44100', '-b:a', '128k', dst])
  }
  const seconds = Number(
    sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst]),
  )
  return { path: dst, seconds }
}

/** macOS say 现造一个母语级锚点（与 docs/research/scoring-standard.md 的校准方法一致） */
function ttsAnchor(text, tag) {
  const dst = join(TMP, `${tag}.mp3`)
  if (!existsSync(dst)) {
    const aiff = join(TMP, `${tag}.aiff`)
    sh('say', ['-v', SAY_VOICE, '-o', aiff, text])
    sh('ffmpeg', ['-v', 'error', '-y', '-i', aiff, '-ac', '2', '-ar', '44100', '-b:a', '128k', dst])
  }
  const seconds = Number(
    sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dst]),
  )
  return { path: dst, seconds }
}

/**
 * 一次请求带上全部维度。
 *
 * ⭐ 音频只出现在 state 里一次 ⇒ **音频 token 只付一次**，多出来的只有题目文本。
 *    这就是「加维度几乎不增加成本」的来源；拆成 N 次请求就是 N 倍钱。
 */
function buildRequest({ text, audioUrl }) {
  return {
    model: MODEL,
    state: [
      { type: 'text', text: `这段录音是朗读下面这句话（原文，可能含标点）：\n${text}` },
      { type: 'audio', audio_url: audioUrl },
    ],
    questions: Object.fromEntries(
      Object.entries(DIMENSIONS).map(([id, d]) => [
        id,
        d.type === 'score'
          ? { type: d.type, instructions: d.instructions, criteria: d.criteria }
          : { type: d.type, instructions: d.instructions },
      ]),
    ),
  }
}

async function ask(body) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.ARK_API_KEY}`,
      'Content-Type': 'application/json',
      // ⚠️ System One 还是 beta，这个头是**必选**的
      'ark-beta-systemone-api': 'true',
    },
    body: JSON.stringify(body),
  })
  const raw = await res.text()
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} ${raw.slice(0, 400)}`)
    err.body = raw
    err.status = res.status
    throw err
  }
  return JSON.parse(raw)
}

/** score → 0–100（等级索引的期望值 / 最大索引）；noul → P(yes)×100 */
function normalize(answer, dim) {
  if (!answer) return null
  if (dim.type === 'score') {
    const max = dim.criteria.length - 1
    return { value: (answer.score / max) * 100, raw: answer.score, confidence: answer.confidence }
  }
  return { value: answer.noul * 100, raw: answer.noul }
}

// ---- 采集样本 --------------------------------------------------------------

function discover() {
  const audioDir = resolve(ROOT, '.uploads/audio')
  const stdDir = resolve(ROOT, '.uploads/content/audio')
  if (!existsSync(audioDir)) return []

  const groups = []
  for (const articleId of readdirSync(audioDir)) {
    const dir = join(audioDir, articleId)
    const learners = []
    for (const sub of readdirSync(dir, { withFileTypes: true })) {
      if (!sub.isDirectory()) continue
      for (const f of readdirSync(join(dir, sub.name))) {
        if (!/\.(mp3|wav|webm|m4a)$/i.test(f)) continue
        const abs = join(dir, sub.name, f)
        learners.push({ abs, key: `audio/${articleId}/${sub.name}/${f}` })
      }
    }
    if (!learners.length) continue
    const standard = join(stdDir, `${articleId}.mp3`)
    if (!USE_TTS && !existsSync(standard)) continue // 没有母语锚点就没法比
    groups.push({ articleId, standard: existsSync(standard) ? standard : null, learners })
  }
  return groups.slice(0, Number.isFinite(LIMIT) ? LIMIT : undefined)
}

// ---- 主流程 ----------------------------------------------------------------

const pct = (v) => (v == null ? '   -  ' : v.toFixed(0).padStart(4) + '%')
const pad = (s, n) => {
  // 中文字符按 2 宽度算，表格才对得齐
  const width = [...String(s)].reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 2 : 1), 0)
  return String(s) + ' '.repeat(Math.max(0, n - width))
}

// ---- v2 主流程：每个学习者 × 正反两种顺序 --------------------------------

async function mainPairwise() {
  mkdirSync(TMP, { recursive: true })
  const groups = discover()
  if (!groups.length) {
    console.error('✗ 没找到可比的样本（需要 .uploads/audio/<articleId>/<userId>/*.mp3）')
    process.exit(1)
  }

  const { texts, ours } = loadTruth(groups.map((g) => g.articleId))
  const rows = []
  let totalTokens = 0

  for (const group of groups) {
    const text = texts[group.articleId]
    if (!text) continue
    const anchor = USE_TTS
      ? ttsAnchor(text, `tts-${group.articleId}`)
      : toMp3(group.standard, `std-${group.articleId}`)
    const refUrl = `data:audio/mpeg;base64,${b64(anchor.path)}`

    for (const clip of group.learners) {
      const { path, seconds } = toMp3(clip.abs, `lrn-${clip.key.slice(-28).replace(/\.\w+$/, '')}`)
      const testUrl = `data:audio/mpeg;base64,${b64(path)}`
      const tag = `${group.articleId.slice(0, 8)} ${seconds.toFixed(1)}s`
      const row = {
        tag, articleId: group.articleId, key: clip.key, seconds, text,
        ours: ours[clip.key] ?? null, runs: {},
      }

      for (const swapped of [false, true]) {
        const body = buildPairwise({ text, refUrl, testUrl, swapped })
        if (DRY) {
          console.log(`[dry] ${tag} swapped=${swapped} 问题=${Object.keys(body.questions).length}`)
          continue
        }
        const res = await ask(body)
        totalTokens += res.usage?.input_tokens ?? 0
        const a = res.answers ?? {}
        // ⚠️ 反序时参照是「第二段」—— 判对了就该选"第二段"
        const expect = swapped ? '第二段' : '第一段'
        row.runs[swapped ? 'reverse' : 'forward'] = {
          choice: a.which_native?.choice ?? null,
          correct: a.which_native?.choice === expect,
          choiceP: a.which_native?.probabilities ?? null,
          accuracy: a.accuracy_vs_ref ? normalize(a.accuracy_vs_ref, PAIRWISE_SCORE.accuracy_vs_ref) : null,
          prosody: a.prosody_vs_ref ? normalize(a.prosody_vs_ref, PAIRWISE_SCORE.prosody_vs_ref) : null,
          synthetic: a.synthetic?.noul ?? null,
          usage: res.usage,
        }
      }
      if (!DRY) {
        const f = row.runs.forward
        const r = row.runs.reverse
        console.log(
          `✓ ${tag}  正序=${f?.choice ?? '-'}${f?.correct ? '✓' : '✗'}  反序=${r?.choice ?? '-'}${r?.correct ? '✓' : '✗'}`,
        )
      }
      rows.push(row)
    }
  }

  if (!DRY) printPairwiseReport(rows, totalTokens)
  writeFileSync(OUT, JSON.stringify({ model: MODEL, method: 'pairwise', results: rows }, null, 2))
  console.log(`\n原始响应：${OUT}`)
}

function printPairwiseReport(rows, totalTokens) {
  const ok = rows.filter((r) => r.runs.forward?.choice)
  const pct = (v) => (v == null ? '-' : v.toFixed(0))
  const fixed = (v) => (v == null ? '-' : v.toFixed(1))

  console.log('\n' + '='.repeat(124))
  console.log('【v2】成对比较：把标准朗读当参照一起喂进去，再问「哪段是母语者」')
  console.log('='.repeat(124))
  console.log(
    pad('样本', 22) + pad('正序(参照在前)', 16) + pad('反序(参照在后)', 16) + pad('两次都对', 10) +
      pad('相对准确', 10) + pad('相对韵律', 12) + pad('像合成音', 10) + '我们总分',
  )
  for (const r of ok) {
    const f = r.runs.forward
    const b = r.runs.reverse
    console.log(
      pad(r.tag, 22) +
        pad(`${f.choice}${f.correct ? ' ✓' : ' ✗'}`, 16) +
        pad(`${b?.choice ?? '-'}${b?.correct ? ' ✓' : ' ✗'}`, 16) +
        pad(f.correct && b?.correct ? '是' : '否', 10) +
        pad(fixed(f.accuracy?.value), 10) +
        pad(fixed(f.prosody?.value), 12) +
        pad(pct((f.synthetic ?? 0) * 100) + '%', 10) +
        (r.ours ? r.ours.score.toFixed(1) : '-'),
    )
  }

  const bothRight = ok.filter((r) => r.runs.forward.correct && r.runs.reverse?.correct).length
  const anyRight = ok.filter((r) => r.runs.forward.correct || r.runs.reverse?.correct).length
  console.log(
    `\n位置偏差检查：${ok.length} 条里，**两次都选对** ${bothRight} 条；至少一次选对 ${anyRight} 条。`,
  )
  if (bothRight === 0 && anyRight === ok.length) {
    console.log('⚠️ 每次都选中"参照那一段"⇒ 它只是偏爱第一段/参照，不是真在比人。')
  }

  const acc = ok.map((r) => r.runs.forward.accuracy?.value).filter((v) => v != null)
  if (acc.length) {
    const min = Math.min(...acc)
    const max = Math.max(...acc)
    const mean = acc.reduce((a, b) => a + b, 0) / acc.length
    console.log(
      `\n相对准确：${acc.length} 条，范围 ${min.toFixed(0)}–${max.toFixed(0)}（跨度 ${(max - min).toFixed(0)}），均值 ${mean.toFixed(1)}`,
    )
    console.log('对照 v1：4 条母语锚点的"绝对准确"是 74/75/75/75，跨度只有 1。')
  }

  const matched = ok.filter((r) => r.ours)
  if (matched.length >= 3) {
    const rank = (vals) => vals.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i)
    const mine = matched.map((r) => r.ours.score)
    const ark = matched.map((r) => r.runs.forward.accuracy?.value ?? 0)
    const same = JSON.stringify(rank(mine)) === JSON.stringify(rank(ark))
    console.log(
      `\n排序（我们 vs 方舟相对准确）：我们 ${rank(mine).join(' < ')}　方舟 ${rank(ark).join(' < ')}　→ ${same ? '一致 ✓' : '不一致 ✗'}`,
    )
  }

  const audioTokens = ok.reduce((s, r) => s + (r.runs.forward?.usage?.input_tokens_details?.audio_tokens ?? 0), 0) * 2
  console.log(`\n输入 token 合计 ${totalTokens}（音频约 ${audioTokens}，含正反两趟）`)
  console.log(`估算成本：¥${((audioTokens * 12 + Math.max(0, totalTokens - audioTokens) * 0.8) / 1e6).toFixed(4)}`)
}

async function main() {
  if (PAIRWISE) return mainPairwise()

  if (!DRY && !process.env.ARK_API_KEY) {
    console.error(
      [
        '✗ 没有 ARK_API_KEY（放仓库根 .env.local，加一行 ARK_API_KEY=你的key）。',
        '  key 在 https://console.volcengine.com/ark 的 API Key 管理里创建。',
        '  只看请求形状：node docs/probes/probe-ark-decision.mjs --dry',
      ].join('\n'),
    )
    process.exit(1)
  }

  mkdirSync(TMP, { recursive: true })

  const groups = discover()
  if (!groups.length) {
    console.error('✗ 没找到可比的样本（需要 .uploads/audio/<articleId>/<userId>/*.mp3）')
    process.exit(1)
  }

  const { texts, ours } = loadTruth(groups.map((g) => g.articleId))
  const results = []
  let totalTokens = 0
  let totalAudioSeconds = 0

  for (const group of groups) {
    const text = texts[group.articleId]
    if (!text) {
      console.warn(`跳过 ${group.articleId}：库里没有这句正文`)
      continue
    }

    const jobs = [
      ...(USE_TTS
        ? [['native', null, () => ttsAnchor(text, `tts-${group.articleId}`)]]
        : [['native', group.standard, () => toMp3(group.standard, `std-${group.articleId}`)]]),
      ...group.learners.map((c) => [
        'learner',
        c.key,
        () => toMp3(c.abs, `lrn-${c.key.slice(-28).replace(/\.\w+$/, '')}`),
      ]),
    ]

    for (const [kind, key, prep] of jobs) {
      const { path, seconds } = prep()
      const audioUrl = `data:audio/mpeg;base64,${b64(path)}`
      const body = buildRequest({ text, audioUrl })
      const tag = `${group.articleId.slice(0, 8)} ${kind === 'native' ? 'native ' : 'learner'} ${seconds.toFixed(1)}s`

      if (DRY) {
        console.log(`[dry] ${tag}  问题=${Object.keys(body.questions).length}  audio=${path}`)
        results.push({ tag, kind, articleId: group.articleId, dry: true })
        continue
      }

      try {
        const res = await ask(body)
        totalAudioSeconds += seconds
        totalTokens += res.usage?.input_tokens ?? 0
        const row = {
          tag, kind, key, articleId: group.articleId, seconds, text,
          ours: key ? ours[key] ?? null : null,
          usage: res.usage, latencyMs: res.latency_ms, raw: res,
        }
        for (const [id, dim] of Object.entries(DIMENSIONS)) row[id] = normalize(res.answers?.[id], dim)
        results.push(row)
        console.log(`✓ ${tag}  ${row.latencyMs ?? '?'}ms`)
      } catch (err) {
        // ⚠️ 账号没开通模型时停止整轮 —— 继续发只会把 404 刷七遍
        if (String(err.body ?? '').includes('ModelNotOpen')) {
          console.error(
            [
              '',
              '✗ 账号还没开通这个模型（API Key 是好的，是「模型服务」没开通）。',
              '',
              `  到方舟控制台开通 ${MODEL}：`,
              '    https://console.volcengine.com/ark  → 左侧「模型广场」/「在线推理」',
              '    → 搜 doubao-seed-2-1-lite → 「开通模型服务」（或「同意并开通」）',
              '',
              '  开通后原样重跑即可。这个探针只花几分钱。',
            ].join('\n'),
          )
          process.exit(2)
        }
        console.error(`✗ ${tag}  ${err.message}`)
        results.push({ tag, kind, articleId: group.articleId, error: err.message })
      }
    }
  }

  if (!DRY) printReport(results, totalTokens, totalAudioSeconds)
  writeFileSync(OUT, JSON.stringify({ model: MODEL, quote: DIMENSIONS, results }, null, 2))
  console.log(`\n原始响应：${OUT}`)
}

// ---- 报告 ------------------------------------------------------------------

function printReport(results, totalTokens, totalAudioSeconds) {
  const ok = results.filter((r) => !r.error)
  const ids = Object.keys(DIMENSIONS)
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)

  console.log('\n' + '='.repeat(120))
  console.log('【A】母语锚点 vs 学习者 —— 方舟自己能不能拉开')
  console.log('='.repeat(120))
  console.log(pad('样本', 30) + pad('我们总分', 10) + ids.map((id) => pad(DIMENSIONS[id].label, 14)).join(''))
  for (const r of ok) {
    console.log(
      pad(r.tag, 30) +
        pad(r.ours ? r.ours.score.toFixed(1) : '-', 10) +
        ids.map((id) => pad(pct(r[id]?.value), 14)).join(''),
    )
  }

  console.log('\n' + '-'.repeat(120))
  console.log(pad('维度', 22) + pad('母语均值', 12) + pad('学习者均值', 12) + '差距（越大越能区分人）')
  console.log('-'.repeat(120))
  for (const id of ids) {
    const n = mean(ok.filter((r) => r.kind === 'native').map((r) => r[id]?.value).filter((v) => v != null))
    const l = mean(ok.filter((r) => r.kind === 'learner').map((r) => r[id]?.value).filter((v) => v != null))
    console.log(
      pad(DIMENSIONS[id].label, 22) +
        pad(n?.toFixed(1) ?? '-', 12) +
        pad(l?.toFixed(1) ?? '-', 12) +
        (n != null && l != null ? (n - l).toFixed(1) : '-'),
    )
  }

  const matched = ok.filter((r) => r.kind === 'learner' && r.ours)
  if (matched.length) {
    console.log('\n' + '='.repeat(120))
    console.log(`【B】我们 vs 方舟 —— 只看还在盘上、且我们有分的 ${matched.length} 条`)
    console.log('='.repeat(120))
    console.log(
      pad('样本', 30) + pad('我们总分', 10) + pad('我们韵律', 10) + pad('我们准确', 10) +
        pad('方舟韵律', 10) + pad('方舟准确', 10) + '方舟母语感',
    )
    for (const r of matched) {
      const p = r.ours.parts ?? {}
      console.log(
        pad(r.tag, 30) +
          pad(r.ours.score.toFixed(1), 10) +
          pad(p.prosody?.toFixed(1) ?? '-', 10) +
          pad(p.accuracy?.toFixed(1) ?? '-', 10) +
          pad(r.prosody?.value.toFixed(1) ?? '-', 10) +
          pad(r.accuracy?.value.toFixed(1) ?? '-', 10) +
          (r.native_like?.value.toFixed(1) ?? '-'),
      )
    }
    const rank = (arr) => arr.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i)
    const a = matched.map((r) => r.ours.score)
    const b = matched.map((r) => r.prosody?.value ?? 0)
    if (matched.length >= 3) {
      const same = JSON.stringify(rank(a)) === JSON.stringify(rank(b))
      console.log(`\n排序：我们 ${rank(a).join(' < ')}　方舟韵律 ${rank(b).join(' < ')}　→ ${same ? '一致' : '不一致'}`)
      console.log('⚠️ 三条样本只能看方向，不能算相关系数。要下结论得有几十条。')
    }
  }

  const learnerCount = ok.filter((r) => r.kind === 'learner').length
  const nativeCount = ok.filter((r) => r.kind === 'native').length
  console.log(
    `\n样本：母语 ${nativeCount} 条 / 学习者 ${learnerCount} 条　音频 ${totalAudioSeconds.toFixed(1)}s　输入 token ${totalTokens}`,
  )
  // ⚠️ 单价来自方舟模型价格页（doubao-seed-2.1-lite：音频输入 12 元/M、文本 0.8 元/M，输出免费）
  const audioTokens = totalAudioSeconds * 6.25
  const cost = (audioTokens * 12 + Math.max(0, totalTokens - audioTokens) * 0.8) / 1e6
  console.log(`估算成本：¥${cost.toFixed(4)}`)
}

main().catch((err) => {
  console.error('✗ 探针失败：' + err.message)
  process.exit(1)
})
