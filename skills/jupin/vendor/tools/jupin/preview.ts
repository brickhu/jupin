/**
 * ⭐ 单次对话的「草稿静态预览页」—— 只读，无 JS、无服务端。
 *
 * 由 `.jupin/pending/**` 的 JSON + 本地文件生成一份 `.jupin/preview.html`。
 * 用户看这一页；要改哪条、推哪些环境，都在 DSH 对话里说，skill 改 JSON 后重出这一页。
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import { ROOT } from '../env.mjs'
import type { PendingRecord } from '../pipeline/src/lib/pending-store'
import {
  GRAMMAR_MODIFIER_LABELS,
  GRAMMAR_PART_LABELS,
  LEXIS_KIND_LABELS,
  READING_SOUND_LABELS,
  SENTENCE_PATTERN_LABELS,
  isArticleKnowledge,
} from '../../packages/shared/src/knowledge'
import type { ArticleStudy } from '../../packages/shared/src/study'
import type { ArticleTips, ArticleWordItem, StudyTip } from '../../packages/shared/src/types/content'

export const PREVIEW_PATH = resolve(ROOT, '.jupin', 'preview.html')

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderLegacyTips(tips: StudyTip[]): string {
  return (
    '<ul>' +
    tips
      .map((t) => `<li><span class="tag">${esc(t.kind === 'reading' ? '朗读' : '语法')}</span>${esc(t.text)}</li>`)
      .join('') +
    '</ul>'
  )
}

function renderAdviceText(text: string): string {
  return `<div style="white-space:pre-wrap">${esc(text)}</div>`
}

/** 读法直接从 words 的 stress / after / pauseAfter 渲染 —— 不再有 reading 字符串 */
function renderWordReading(words: ArticleWordItem[]): string {
  return words
    .map((w) => {
      let h = esc(w.text)
      if (w.stress === 1) h = `<strong class="stress">${h}</strong>`
      else if (w.stress === -1) h = `<span class="weak">${h}</span>`
      if (w.after) {
        const label = w.after.type === 'link' ? '‿' : (READING_SOUND_LABELS[w.after.type] ?? w.after.type)
        h += `<span class="soundmark">${esc(label)}</span>`
      }
      if (w.pauseAfter) h += `<span class="pause"> / </span>`
      return h
    })
    .join(' ')
}

/** 知识点 v2：words 上的读法 + pronunciation + grammar + lexis */
function renderStudy(study: ArticleStudy, words: ArticleWordItem[]): string {
  const reading = `<p class="reading">${renderWordReading(words)}</p>`
  const pronunciation = study.pronunciation.trim()
    ? `<p><b>朗读技巧</b></p><div class="advice">${esc(study.pronunciation)}</div>`
    : ''
  const grammar = study.grammar.length
    ? '<p><b>语法</b></p><ol>' +
      study.grammar
        .map(
          (g) =>
            `<li><b>${esc(g.text)}</b> <span class="tag">${esc(g.pattern)} ${esc(SENTENCE_PATTERN_LABELS[g.pattern] ?? '')}</span>` +
            (g.quote ? `<div class="quote">“${esc(g.quote)}”</div>` : '') +
            `<div>${esc(g.note)}</div></li>`,
        )
        .join('') +
      '</ol>'
    : ''
  const lexis = study.lexis.length
    ? '<p><b>重点词汇与短语</b></p><ol>' +
      study.lexis
        .map(
          (l) =>
            `<li><span class="tag">${esc(LEXIS_KIND_LABELS[l.kind] ?? l.kind)}</span><b>${esc(l.text)}</b>` +
            (l.quote ? `<span class="quote">“${esc(l.quote)}”</span>` : '') +
            `<div>${esc(l.note)}</div></li>`,
        )
        .join('') +
      '</ol>'
    : ''
  return `<div class="study">${reading}${pronunciation}${grammar}${lexis}</div>`
}

function renderKnowledge(k: Extract<ArticleTips, { schemaVersion: 1 }>): string {
  const grammar = k.grammar.clauses
    .map(
      (c) =>
        `<li><span class="tag">${esc(SENTENCE_PATTERN_LABELS[c.pattern])}（${esc(c.pattern)}）</span>${esc(c.text)}` +
        (c.connector ? ` <span class="tag">连接 ${esc(c.connector)}</span>` : '') +
        '<ul>' +
        c.parts
          .map(
            (p) =>
              `<li>${esc(GRAMMAR_PART_LABELS[p.role])}（${esc(p.role)}）：${esc(p.text)} <span class="tag">关键词 ${esc(p.keyword)}</span><br>${esc(p.note)}</li>`,
          )
          .join('') +
        c.modifiers
          .map(
            (m) =>
              `<li>${esc(GRAMMAR_MODIFIER_LABELS[m.role])}：${esc(m.text)}（修饰 ${esc(m.modifies)}）<br>${esc(m.note)}</li>`,
          )
          .join('') +
        '</ul></li>',
    )
    .join('')
  const reading = k.reading.chunks
    .map((chunk, i) => {
      const notes: string[] = []
      if (chunk.stress.length) notes.push('重读：' + chunk.stress.join('、'))
      if (chunk.weak.length) notes.push('弱读：' + chunk.weak.map((w) => `${w.text} ${w.say}`).join('；'))
      for (const s of chunk.sound) {
        notes.push(
          `${READING_SOUND_LABELS[s.type]}：${s.between[0]}‿${s.between[1]}，${s.say}${s.note ? `（${s.note}）` : ''}`,
        )
      }
      notes.push(i === k.reading.chunks.length - 1 ? '句尾降调收住' : '读完停一拍')
      return `<li><b>${esc(chunk.text)}</b>${chunk.meaning ? `<br>${esc(chunk.meaning)}` : ''}<br>${notes.map((n) => esc(n)).join('<br>')}</li>`
    })
    .join('')
  const lexis = k.lexis
    .map(
      (item) =>
        `<li><span class="tag">${esc(LEXIS_KIND_LABELS[item.kind])}</span><b>${esc(item.text)}</b>：${esc(item.meaning)}<br>${esc(item.usage)}${item.pattern ? `<br>结构：${esc(item.pattern)}` : ''}</li>`,
    )
    .join('')
  return (
    (grammar ? `<p><b>句型拆解</b></p><ul>${grammar}</ul>` : '') +
    (reading ? `<p><b>朗读拆解</b></p><ul>${reading}</ul>` : '') +
    (lexis ? `<p><b>词汇与短语</b></p><ul>${lexis}</ul>` : '')
  )
}

function renderTips(tips: ArticleTips | undefined): string {
  if (!tips) return ''
  if (typeof tips === 'string') return renderAdviceText(tips)
  if (Array.isArray(tips)) return renderLegacyTips(tips)
  return isArticleKnowledge(tips) ? renderKnowledge(tips) : ''
}

function renderWords(rec: PendingRecord): string {
  if (!rec.words.length) return '<p class="muted">（还没有词表）</p>'
  if (rec.study) {
    const rows = rec.words
      .map(
        (w, i) =>
          `<tr><td>${i + 1}</td><td><b>${esc(w.text)}</b><div class="mono">${esc(w.ipa)}</div></td>` +
          `<td>${esc(w.syllables.join(' · '))}</td><td>${esc(w.meaning)}</td></tr>`,
      )
      .join('')
    return `<table class="words"><thead><tr><th>#</th><th>词 / 音标</th><th>音节</th><th>句中义</th></tr></thead><tbody>${rows}</tbody></table>`
  }
  const rows = rec.words
    .map((w, i) => {
      const link = rec.links?.[i] ? `<div class="link">‿ ${esc(rec.links[i])}</div>` : ''
      return (
        `<tr><td>${i + 1}</td><td><b>${esc(w.text)}</b><div class="mono">${esc(w.ipa)}</div></td>` +
        `<td>${esc(w.stress === 1 ? '重读' : w.stress === -1 ? '弱读' : '普通')}</td>` +
        `<td>${esc(w.syllables.join(' · '))}</td><td>${esc(w.meaning)}</td><td>${esc(w.tip)}</td></tr>${link}`
      )
    })
    .join('')
  return `<table class="words"><thead><tr><th>#</th><th>词 / 音标</th><th>句重音</th><th>音节</th><th>句中义</th><th>发音技巧</th></tr></thead><tbody>${rows}</tbody></table>`
}

/**
 * 文件卡片 / srcdoc 之类只给源码、不按 `preview.html` 所在目录取相对路径的查看方式里，
 * 同目录的封面和音频会 404 —— 所以写盘时把资产内嵌成 data URL，预览页单文件自包含。
 */
type InlineAssets = ReadonlyMap<string, string>

function assetSrc(rel: string, inline: InlineAssets): string {
  return esc(inline.get(rel) ?? rel)
}

function renderDraft(rec: PendingRecord, index: number, inline: InlineAssets): string {
  const cover = `pending/${rec.id}/cover.thumb.jpg`
  const audios = rec.audios
    .map(
      (a) => {
        const rel = `pending/${rec.id}/${a.file}`
        return `<div class="audio"><span>${esc(a.voice)}</span><audio controls preload="none" src="${assetSrc(rel, inline)}"></audio></div>`
      },
    )
    .join('')
  const pushed = Object.entries(rec.publishes || {})
    .map(([mode, at]) => `${esc(mode)} @ ${esc(at)}`)
    .join(' · ')
  const tips = rec.study ? renderStudy(rec.study, rec.words) : renderTips(rec.tips)
  return `
  <article class="draft" id="${esc(rec.id)}">
    <div class="top"><span class="num">#${index}</span><code>${esc(rec.id)}</code>${pushed ? `<span class="badge">已推送：${pushed}</span>` : ''}</div>
    <div class="grid">
      <img class="cover" src="${assetSrc(cover, inline)}" alt="封面" />
      <div>
        <h2>${esc(rec.text)}</h2>
        ${rec.author ? `<p class="author">— ${esc(rec.author)}</p>` : ''}
        <p class="zh">${esc(rec.translation)}</p>
        <p><span class="badge">${esc(rec.difficulty ?? '未定')}</span> ${esc((rec.tags || []).join(' / '))}</p>
        <p><b>念法</b> <span class="mono">${esc(rec.instruction || '（中性）')}</span></p>
        ${tips}
        ${audios}
      </div>
    </div>
    <details><summary>词表（${rec.words.length} 词）</summary>${renderWords(rec)}</details>
  </article>`
}

export function renderPreview(
  records: PendingRecord[],
  title = 'jupin · 待确认草稿',
  inline: InlineAssets = new Map(),
): string {
  const body = records.length
    ? records.map((r, i) => renderDraft(r, i + 1, inline)).join('\n')
    : '<p class="empty">没有待确认的草稿。</p>'
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; background: #0e1016; color: #e7e9ef; font: 15px/1.65 system-ui, -apple-system, "PingFang SC", sans-serif; }
  header { max-width: 1040px; margin: 0 auto 18px; }
  h1 { font-size: 22px; margin: 0 0 6px; }
  header p { color: #8b93a7; margin: 4px 0; }
  main { max-width: 1040px; margin: 0 auto; }
  .draft { background: #161a22; border: 1px solid #262c38; border-radius: 14px; padding: 18px 20px; margin: 0 0 18px; }
  .top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: #8b93a7; font-size: 12px; margin-bottom: 10px; }
  .num { background: #2a1c3d; color: #c7c9ff; border-radius: 999px; padding: 1px 9px; font-weight: 600; }
  .badge { border: 1px solid #3b2c58; background: #21182e; color: #c7c9ff; border-radius: 999px; padding: 1px 8px; font-size: 12px; margin-right: 4px; }
  .grid { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
  .cover { width: 160px; height: 160px; object-fit: cover; border-radius: 8px; background: #111; flex: none; }
  .grid > div { min-width: 260px; flex: 1; }
  h2 { font-size: 21px; margin: 0 0 4px; line-height: 1.4; }
  .author { color: #c7c9ff; font-size: 14px; margin: 0 0 4px; }
  .zh { color: #aeb5c4; margin: 0 0 8px; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #9eb0c8; }
  .audio { display: flex; align-items: center; gap: 8px; margin: 4px 0; font-size: 12px; color: #8b93a7; }
  audio { height: 30px; }
  ul { margin: 6px 0; padding-left: 18px; }
  .tag { color: #8b93a7; margin-right: 6px; font-size: 12px; }
  .study { margin-top: 8px; }
  .reading { font-size: 20px; line-height: 1.95; letter-spacing: .2px; margin: 6px 0 12px; }
  .reading .weak { color: #8b93a7; text-decoration: line-through; }
  .reading .soundmark { color: #c7c9ff; font-size: 12px; margin: 0 2px; vertical-align: super; }
  .reading .pause { color: #ffd479; font-weight: 700; }
  .advice { white-space: pre-wrap; }
  .quote { color: #9eb0c8; font-style: italic; }
  ol { margin: 6px 0 12px; padding-left: 22px; }
  details { margin-top: 10px; }
  summary { cursor: pointer; color: #8b93a7; }
  table.words { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
  .words th, .words td { border-bottom: 1px solid #262c38; text-align: left; padding: 6px 8px; vertical-align: top; }
  .link { color: #c7c9ff; padding: 2px 8px 6px 24px; font-size: 12px; }
  .empty { color: #8b93a7; text-align: center; padding: 48px 0; }
  footer { max-width: 1040px; margin: 24px auto 0; color: #8b93a7; font-size: 12px; }
</style></head>
<body>
<header>
  <h1>jupin · 待确认草稿</h1>
  <p>静态预览（不看服务、免登录）。要改字段 / 推送环境，请在对话里告诉 jupin；比如「把第 2 条译文改成…」「推送 1、3 到 dev」。</p>
  <p>推送成功后远程是<strong>草稿</strong>，编辑人员去 admin 的句库里发布上架。本次推送完成会清理 .jupin 临时文件。</p>
</header>
<main>${body}</main>
<footer>生成时间：${esc(new Date().toISOString())} · 共 ${records.length} 条草稿</footer>
</body></html>`
}

export async function writePreview(records: PendingRecord[], outPath: string = PREVIEW_PATH): Promise<string> {
  await mkdir(dirname(outPath), { recursive: true })
  const dir = dirname(outPath)
  const inline = new Map<string, string>()
  for (const rec of records) {
    const files = [
      { rel: `pending/${rec.id}/cover.thumb.jpg`, mime: 'image/jpeg' },
      ...rec.audios.map((a) => ({ rel: `pending/${rec.id}/${a.file}`, mime: 'audio/mpeg' })),
    ]
    for (const { rel, mime } of files) {
      try {
        const buf = await readFile(resolve(dir, rel))
        inline.set(rel, `data:${mime};base64,${buf.toString('base64')}`)
      } catch {
        // 资产缺了（比如草稿没生成完）就退回相对路径，让页面自己显示破图 / 不可播。
      }
    }
  }
  await writeFile(outPath, renderPreview(records, undefined, inline), 'utf8')
  return outPath
}
