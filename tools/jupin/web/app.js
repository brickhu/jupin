/* jupin 草稿确认页 —— 免登录；只读写本机 content/pending 的草稿，不碰句库管理台。 */
const $ = (sel, root) => (root || document).querySelector(sel)
const ENV_LABEL = { local: "本机", dev: "dev", prod: "prod" }
const state = {
  envs: [],
  pendingRecords: [],
  pendingEnvPick: {},
  busy: false,
  levelLabels: undefined,
  tagsVocabulary: [],
  instructionMax: 200,
}

async function api(path, opt) {
  const options = opt || {}
  const res = await fetch(path, {
    method: options.method || "GET",
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  let json = null
  try { json = await res.json() } catch (e) {}
  if (!res.ok || !json || json.ok !== true) {
    const err = new Error((json && json.error) || "HTTP " + res.status)
    err.status = res.status
    throw err
  }
  return json.data
}

function toast(msg, bad) {
  const node = $("#toast")
  node.textContent = msg
  node.className = bad ? "toast bad" : "toast"
  node.hidden = false
  clearTimeout(toast._t)
  toast._t = setTimeout(function () { node.hidden = true }, 3200)
}
function errBox(sel, msg) {
  const node = $(sel)
  node.textContent = msg || ""
  node.hidden = !msg
}
function fmtTime(iso) {
  if (!iso) return "—"
  const d = new Date(iso)
  if (isNaN(d.getTime())) return "—"
  const p = function (n) { return String(n).padStart(2, "0") }
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
    " " + p(d.getHours()) + ":" + p(d.getMinutes())
}
function levelLabel(v) {
  if (v === null || v === undefined || v === "") return "未定"
  if (typeof v === "string") return v
  const labels = state.levelLabels
  return (Array.isArray(labels) && labels[Number(v)]) || "未定"
}
function levelOptions() {
  return Array.isArray(state.levelLabels) ? state.levelLabels : ["A1", "A2", "B1", "B2", "C1", "C2"]
}
function tipOf(tips, kind) {
  const hit = (tips || []).filter(function (t) { return t && t.kind === kind })[0]
  return hit ? String(hit.text || "") : ""
}
function readingTipOf(tips) { return tipOf(tips, "reading") }
function grammarTipOf(tips) { return tipOf(tips, "grammar") }
function applyServerConsts(data) {
  if (data.levelLabels) state.levelLabels = data.levelLabels
  if (data.voices) state.voices = data.voices
  if (data.tagsVocabulary) state.tagsVocabulary = data.tagsVocabulary
}
async function loadEnvs() {
  const data = await api("/api/envs")
  state.envs = data.list || []
}

const COVER_W = 1280
const COVER_H = 720

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error("图片加载失败"))
    img.src = src
  })
}

/** 居中裁成 16:9 再画到目标尺寸 */
async function imageToJpeg(img, w, h) {
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext("2d")
  ctx.fillStyle = "#111"
  ctx.fillRect(0, 0, w, h)
  const sw0 = img.naturalWidth || img.width
  const sh0 = img.naturalHeight || img.height
  const target = w / h
  let sw = sw0
  let sh = sh0
  if (sw / sh > target) sw = sh * target
  else sh = sw / target
  const sx = (sw0 - sw) / 2
  const sy = (sh0 - sh) / 2
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86))
  if (!blob) throw new Error("图片转码失败")
  return blob
}



/* ============================ 待发布（jupin skill 产出） ============================ */

let pendingAudio = null

/**
 * 待发布列表来自**本机文件**（jupin skill 的 content/pending），不是当前环境的 articles。
 * 发布时才由服务端按用户勾选的环境逐个写：建草稿 → 传音频 → 传 timing → 传封面 → 置上线。
 */
async function loadPending() {
  errBox("#pending-error", "")
  try {
    if (state.envs.length === 0) await loadEnvs()
    const data = await api("/api/pending")
    applyServerConsts(data)
    if (Number(data.instructionMax)) state.instructionMax = Number(data.instructionMax)
    state.pendingRecords = data.items || []
    renderPending()
  } catch (e) {
    errBox("#pending-error", e.message)
    state.pendingRecords = []
    renderPending()
  }
}

function renderPendingEnvs() {
  const box = $("#pending-envs")
  box.textContent = ""
  const reachable = state.envs.filter(function (e) { return e.reachable })
  if (Object.keys(state.pendingEnvPick).length === 0) {
    const pick = reachable.find(function (e) { return e.mode === state.env }) || reachable[0]
    if (pick) state.pendingEnvPick[pick.mode] = true
  }
  const head = document.createElement("span")
  head.className = "muted tiny"
  head.textContent = "发布到："
  box.appendChild(head)
  state.envs.forEach(function (item) {
    const label = document.createElement("label")
    label.className = "env-check"
    const cb = document.createElement("input")
    cb.type = "checkbox"
    cb.value = item.mode
    cb.disabled = !item.reachable
    cb.checked = !!state.pendingEnvPick[item.mode] && item.reachable
    cb.addEventListener("change", function () {
      if (cb.checked) state.pendingEnvPick[item.mode] = true
      else delete state.pendingEnvPick[item.mode]
      renderPendingPublishState()
    })
    label.appendChild(cb)
    label.appendChild(document.createTextNode(" " + item.label + (item.reachable ? "" : "（不可用）")))
    box.appendChild(label)
  })
}

function renderPendingPublishState() {
  const boxes = Array.from(document.querySelectorAll("#pending-rows .pending-check"))
  const checked = boxes.filter(function (cb) { return cb.checked })
  const anyEnv = state.envs.some(function (e) { return e.reachable && state.pendingEnvPick[e.mode] })
  $("#pending-publish").disabled = !(checked.length > 0 && anyEnv)
  $("#pending-all").checked = boxes.length > 0 && checked.length === boxes.length
}

function playPendingAudio(rec, audioRec) {
  try {
    if (pendingAudio) pendingAudio.pause()
    pendingAudio = new Audio("/api/pending/" + rec.id + "/audio/" + audioRec.accent + ".mp3")
    pendingAudio.play().catch(function (e) { toast("试听失败：" + e.message, true) })
  } catch (e) {
    toast("试听失败：" + e.message, true)
  }
}

function renderPending() {
  const tbody = $("#pending-rows")
  tbody.textContent = ""
  $("#pending-count").textContent = state.pendingRecords.length + " 条"
  $("#pending-empty").hidden = state.pendingRecords.length > 0
  $("#pending-all").disabled = state.pendingRecords.length === 0
  renderPendingEnvs()

  state.pendingRecords.forEach(function (rec) {
    const tr = document.createElement("tr")
    tr.title = rec.id

    const pickTd = document.createElement("td")
    pickTd.className = "pending-pick-col"
    const cb = document.createElement("input")
    cb.type = "checkbox"
    cb.className = "pending-check"
    cb.value = rec.id
    cb.addEventListener("change", renderPendingPublishState)
    pickTd.appendChild(cb)
    tr.appendChild(pickTd)

    const coverTd = document.createElement("td")
    coverTd.className = "c-cover"
    const im = document.createElement("img")
    im.className = "row-cover"
    im.alt = "封面"
    im.loading = "lazy"
    im.src = "/api/pending/" + rec.id + "/cover.thumb.jpg?v=" + encodeURIComponent(rec.createdAt || "")
    coverTd.appendChild(im)
    tr.appendChild(coverTd)

    const sentenceTd = document.createElement("td")
    const en = document.createElement("div")
    en.className = "en"
    en.textContent = rec.text
    sentenceTd.appendChild(en)
    const zh = document.createElement("div")
    zh.className = "zh muted"
    zh.textContent = rec.translation || "—"
    sentenceTd.appendChild(zh)
    if (Array.isArray(rec.tags) && rec.tags.length) {
      const tags = document.createElement("div")
      tags.className = "muted tiny pending-note"
      tags.textContent = rec.tags.join(" / ")
      sentenceTd.appendChild(tags)
    }
    tr.appendChild(sentenceTd)
    tr.appendChild(cell(levelLabel(rec.difficulty), "c-diff nowrap"))

    const audioTd = document.createElement("td")
    const audioRow = document.createElement("div")
    audioRow.className = "pending-audio"
    ;(rec.audios || []).forEach(function (a) {
      const b = document.createElement("button")
      b.type = "button"
      b.className = "play"
      b.textContent = "▶ " + (a.accent === "uk" ? "英" : "美")
      b.title = "试听" + (a.accent === "uk" ? "英音" : "美音") + "标准音"
      b.addEventListener("click", function () { playPendingAudio(rec, a) })
      audioRow.appendChild(b)
    })
    audioTd.appendChild(audioRow)
    tr.appendChild(audioTd)

    const envTd = document.createElement("td")
    state.envs.forEach(function (item) {
      const badge = document.createElement("span")
      const at = rec.publishes && rec.publishes[item.mode]
      badge.className = "badge pending-env-badge" + (at ? " live" : "")
      badge.textContent = (ENV_LABEL[item.mode] || item.mode) + (at ? " ✓" : " —")
      if (at) badge.title = "发布于 " + fmtTime(at)
      envTd.appendChild(badge)
    })
    const born = document.createElement("div")
    born.className = "muted tiny"
    born.textContent = "生成于 " + fmtTime(rec.createdAt)
    envTd.appendChild(born)
    tr.appendChild(envTd)

    const actionTd = document.createElement("td")
    actionTd.className = "pending-actions"
    const editBtn = document.createElement("button")
    editBtn.type = "button"
    editBtn.className = "ghost"
    editBtn.textContent = "编辑"
    editBtn.title = "编辑草稿的译文 / 难度 / 标签 / 挑战宣言 / 学习建议"
    editBtn.addEventListener("click", function () { openPendingEditor(rec) })
    actionTd.appendChild(editBtn)
    const delBtn = document.createElement("button")
    delBtn.type = "button"
    delBtn.className = "ghost danger"
    delBtn.textContent = "删除草稿"
    delBtn.title = "只删本机待发布候选，不影响已发布到环境的句子"
    delBtn.addEventListener("click", function () { removePending(rec) })
    actionTd.appendChild(delBtn)
    tr.appendChild(actionTd)

    tbody.appendChild(tr)
  })
  renderPendingPublishState()
}

let editingPendingId = null
let pendingEditWords = []
let pendingEditText = ""
let pendingEditWordIndex = -1

/**
 * 打开待发布草稿的编辑对话框。
 * ⚠️ 只编辑不依赖重新生成音频的文本字段 —— 正文 / 词表 / 音频 / 封面是生成快照。
 */
function openPendingEditor(rec) {
  editingPendingId = rec.id
  pendingEditText = rec.text || ""
  pendingEditWords = JSON.parse(JSON.stringify(rec.words || []))
  $("#pe-text").value = rec.text || ""
  $("#pe-translation").value = rec.translation || ""
  const diff = $("#pe-difficulty")
  diff.textContent = ""
  levelOptions().forEach(function (lv) {
    const o = document.createElement("option")
    o.value = lv
    o.textContent = lv
    diff.appendChild(o)
  })
  diff.value = levelLabel(rec.difficulty)
  const tag = $("#pe-tag")
  tag.textContent = ""
  const vocab = state.tagsVocabulary || []
  vocab.forEach(function (t) {
    const o = document.createElement("option")
    o.value = t.name
    o.textContent = t.name
    tag.appendChild(o)
  })
  const curTag = (rec.tags || [])[0] || ""
  if (curTag && !vocab.some(function (t) { return t.name === curTag })) {
    const o = document.createElement("option")
    o.value = curTag
    o.textContent = curTag + "（旧）"
    tag.appendChild(o)
  }
  tag.value = curTag
  $("#pe-challenge").value = rec.challenge || ""
  $("#pe-reading").value = readingTipOf(rec.tips)
  $("#pe-grammar").value = grammarTipOf(rec.tips)
  const instruction = $("#pe-instruction")
  instruction.maxLength = Number(state.instructionMax) || 200
  instruction.value = rec.instruction || ""
  $("#pe-cover").src = "/api/pending/" + rec.id + "/cover.thumb.jpg?t=" + Date.now()
  $("#pe-cover-url").value = ""
  renderPendingWords()
  errBox("#pe-error", "")
  $("#pe-save").disabled = false
  $("#pe-dialog").showModal()
}

async function savePendingEditor(ev) {
  ev.preventDefault()
  if (!editingPendingId || state.busy) return
  const id = editingPendingId
  const reading = $("#pe-reading").value.trim()
  const grammar = $("#pe-grammar").value.trim()
  const tips = []
  if (reading) tips.push({ kind: "reading", text: reading })
  if (grammar) tips.push({ kind: "grammar", text: grammar })
  const tag = $("#pe-tag").value
  const textNow = $("#pe-text").value.trim()
  const payload = {
    text: textNow,
    translation: $("#pe-translation").value.trim(),
    difficulty: $("#pe-difficulty").value,
    tags: tag ? [tag] : [],
    challenge: $("#pe-challenge").value.trim(),
    tips: tips,
    instruction: $("#pe-instruction").value.trim(),
  }
  /** 词表只对同一正文有效；改了正文就让服务端按新正文重算，别把旧词表带上去 */
  if (textNow === pendingEditText) payload.words = pendingEditWords
  state.busy = true
  $("#pe-save").disabled = true
  $("#pe-save").textContent = "保存中…"
  errBox("#pe-error", "")
  try {
    await api("/api/pending/" + encodeURIComponent(id), { method: "PUT", body: payload })
    $("#pe-dialog").close()
    editingPendingId = null
    await loadPending()
    toast("已保存待发布修改")
  } catch (e) {
    errBox("#pe-error", e.message)
  } finally {
    state.busy = false
    $("#pe-save").disabled = false
    $("#pe-save").textContent = "保存修改"
  }
}

function renderPendingWords() {
  const box = $("#pe-words")
  box.textContent = ""
  if (pendingEditWords.length === 0) {
    const p = document.createElement("p")
    p.className = "muted tiny"
    p.textContent = "这条还没有词表。"
    box.appendChild(p)
    return
  }
  pendingEditWords.forEach(function (w, i) {
    const row = document.createElement("div")
    row.className = "pe-word"
    const left = document.createElement("span")
    const word = document.createElement("b")
    word.textContent = w.text || ""
    left.appendChild(word)
    const info = document.createElement("small")
    info.textContent = [w.ipa || "", Array.isArray(w.syllables) ? w.syllables.join("·") : ""]
      .filter(Boolean).join(" / ")
    left.appendChild(info)
    row.appendChild(left)
    const btn = document.createElement("button")
    btn.type = "button"
    btn.className = "ghost"
    btn.textContent = "改"
    btn.title = "改这个词的音标 / 句重音 / 音节 / 释义 / 技巧"
    btn.addEventListener("click", function () { openPendingWordDialog(i) })
    row.appendChild(btn)
    box.appendChild(row)
  })
}

function openPendingWordDialog(i) {
  const w = pendingEditWords[i]
  if (!w) return
  pendingEditWordIndex = i
  $("#pw-text").value = w.text || ""
  $("#pw-hint").textContent = "第 " + (i + 1) + " 个词（单词本身不可改；下标必须与正文一致）"
  $("#pw-ipa").value = w.ipa || ""
  $("#pw-stress").value = String(w.stress === undefined ? 0 : w.stress)
  $("#pw-syllables").value = (w.syllables || []).join(" ")
  $("#pw-meaning").value = w.meaning || ""
  $("#pw-tip").value = w.tip || ""
  errBox("#pw-error", "")
  $("#pw-dialog").showModal()
}

function savePendingWordDialog(ev) {
  ev.preventDefault()
  const i = pendingEditWordIndex
  const w = pendingEditWords[i]
  if (!w) return
  const syllables = $("#pw-syllables").value.split(/\s+/).filter(Boolean)
  if (syllables.join("") !== w.text) {
    errBox("#pw-error", "音节拼回来是「" + syllables.join("") + "」，原词是「" + w.text + "」——对不上")
    return
  }
  pendingEditWords = pendingEditWords.slice()
  pendingEditWords[i] = {
    text: w.text,
    stress: Number($("#pw-stress").value),
    syllables: syllables,
    ipa: $("#pw-ipa").value.trim(),
    meaning: $("#pw-meaning").value.trim(),
    tip: $("#pw-tip").value.trim(),
  }
  renderPendingWords()
  $("#pw-dialog").close()
}

function blobToBase64(blob) {
  return new Promise(function (resolve, reject) {
    const reader = new FileReader()
    reader.onload = function () {
      const s = String(reader.result || "")
      resolve(s.slice(s.indexOf(",") + 1))
    }
    reader.onerror = function () { reject(new Error("图片读取失败")) }
    reader.readAsDataURL(blob)
  })
}

/** 待发布封面：浏览器居中裁成 16:9 → 两档 JPEG → base64 给本地 admin 写文件 */
async function uploadPendingCover(img, meta) {
  const rec = state.pendingRecords.find(function (r) { return r.id === editingPendingId })
  if (!rec) throw new Error("待发布项不存在")
  state.busy = true
  try {
    const full = await imageToJpeg(img, COVER_W, COVER_H)
    const thumb = await imageToJpeg(img, 640, 360)
    const data = await api("/api/pending/" + encodeURIComponent(rec.id) + "/cover", {
      method: "POST",
      body: {
        full: await blobToBase64(full),
        thumb: await blobToBase64(thumb),
        meta: {
          source: "manual", width: COVER_W, height: COVER_H, color: "#111111",
          alt: meta.alt || "手工封面", pageUrl: meta.pageUrl || "",
          photographer: { name: "Manual", url: "" }, license: "manual", query: meta.query || "manual",
        },
      },
    })
    Object.assign(rec, data.item)
    $("#pe-cover").src = "/api/pending/" + rec.id + "/cover.thumb.jpg?t=" + Date.now()
    toast("封面已更新")
  } finally {
    state.busy = false
  }
}

async function autoPendingCover() {
  if (state.busy) return
  const rec = state.pendingRecords.find(function (r) { return r.id === editingPendingId })
  if (!rec) return
  state.busy = true
  try {
    toast("正在自动搜图…")
    const data = await api("/api/pending/" + encodeURIComponent(rec.id) + "/cover/auto", { method: "POST" })
    Object.assign(rec, data.item)
    $("#pe-cover").src = "/api/pending/" + rec.id + "/cover.thumb.jpg?t=" + Date.now()
    toast("封面已重抓")
  } catch (e) {
    errBox("#pe-error", e.message || "自动选图失败")
  } finally {
    state.busy = false
  }
}

/**
 * ⭐ 移除本地待发布候选 —— 只删本机 content/pending，**不是下架**。
 * 已发布到环境的文章不动；确认框里把这点写清楚，免得更谨慎的人不敢删。
 */
async function removePending(rec) {
  if (state.busy) return
  const published = (state.envs || [])
    .filter(function (e) { return rec.publishes && rec.publishes[e.mode] })
    .map(function (e) { return ENV_LABEL[e.mode] || e.mode })
  const msg = "删除这条本地草稿？\n\n" + String(rec.text || "").slice(0, 120) +
    "\n\n只删本机 content/pending 里的候选、音频和封面；" +
    (published.length
      ? "已经发布到 " + published.join(" / ") + " 的句子不会被下架或删除。"
      : "不会动任何环境。")
  if (!window.confirm(msg)) return
  state.busy = true
  errBox("#pending-error", "")
  try {
    await api("/api/pending/" + encodeURIComponent(rec.id), { method: "DELETE" })
    state.pendingRecords = state.pendingRecords.filter(function (r) { return r.id !== rec.id })
    renderPending()
    toast("已删除草稿")
  } catch (e) {
    errBox("#pending-error", e.message)
    toast(e.message, true)
  } finally {
    state.busy = false
    renderPendingPublishState()
  }
}

async function publishPendingSelected() {
  if (state.busy) return
  const ids = Array.from(document.querySelectorAll("#pending-rows .pending-check:checked"))
    .map(function (cb) { return cb.value })
  const envs = state.envs
    .filter(function (e) { return e.reachable && state.pendingEnvPick[e.mode] })
    .map(function (e) { return e.mode })
  errBox("#pending-error", "")
  if (ids.length === 0) { errBox("#pending-error", "先勾选要发布的句子"); return }
  if (envs.length === 0) { errBox("#pending-error", "先选择至少一个可用环境"); return }
  state.busy = true
  $("#pending-publish").disabled = true
  $("#pending-publish").textContent = "推送中…"
  try {
    const data = await api("/api/pending/publish", { method: "POST", body: { ids: ids, envs: envs } })
    const results = data.results || []
    await loadPending()
    showPublishResult(results)
  } catch (e) {
    errBox("#pending-error", e.message)
    toast(e.message, true)
  } finally {
    state.busy = false
    $("#pending-publish").textContent = "推送所选"
    renderPendingPublishState()
  }
}

function showPublishResult(results) {
  const box = $("#pr-list")
  box.textContent = ""
  const okCount = results.filter(function (x) { return x.ok }).length
  const summary = document.createElement("p")
  summary.className = "muted tiny"
  summary.textContent = "成功 " + okCount + " 项 · 失败 " + (results.length - okCount) + " 项"
  box.appendChild(summary)
  results.forEach(function (x) {
    const row = document.createElement("div")
    row.className = "pr-row " + (x.ok ? "ok" : "bad")
    const rec = state.pendingRecords.find(function (r) { return r.id === x.id })
    const envItem = state.envs.find(function (e) { return e.mode === x.mode })
    const envName = (envItem && envItem.label) || ENV_LABEL[x.mode] || x.mode
    row.textContent = (x.ok ? "✓ " : "✗ ") + envName + " · " +
      (rec ? String(rec.text).slice(0, 42) : x.id) +
      (x.ok ? " —— 已发布" : " —— " + (x.error || "失败"))
    box.appendChild(row)
  })
  $("#pr-dialog").showModal()
}

$("#pending-refresh").addEventListener("click", function () { loadPending() })
$("#pending-all").addEventListener("change", function (ev) {
  const want = ev.target.checked
  document.querySelectorAll("#pending-rows .pending-check").forEach(function (cb) { cb.checked = want })
  renderPendingPublishState()
})
$("#pending-publish").addEventListener("click", function () { publishPendingSelected() })
$("#pr-close").addEventListener("click", function () { $("#pr-dialog").close() })
$("#pe-cancel").addEventListener("click", function () { $("#pe-dialog").close() })
$("#pe-form").addEventListener("submit", savePendingEditor)
$("#pe-dialog").addEventListener("close", function () {
  editingPendingId = null
  pendingEditWords = []
  pendingEditText = ""
})
$("#pw-cancel").addEventListener("click", function () { $("#pw-dialog").close() })
$("#pw-form").addEventListener("submit", savePendingWordDialog)
$("#pe-cover-auto").addEventListener("click", function () { autoPendingCover() })
$("#pe-cover-upload").addEventListener("click", function () { $("#pe-cover-file").click() })
$("#pe-cover-file").addEventListener("change", async function (ev) {
  const input = ev.target
  const file = input.files && input.files[0]
  if (!file) return
  const obj = URL.createObjectURL(file)
  try {
    toast("正在处理封面…")
    const img = await loadImage(obj)
    await uploadPendingCover(img, { alt: "手工上传", query: "manual" })
  } catch (e) {
    errBox("#pe-error", e.message || "封面更新失败")
  } finally {
    URL.revokeObjectURL(obj)
    input.value = ""
  }
})
$("#pe-cover-url-btn").addEventListener("click", async function () {
  const raw = String($("#pe-cover-url").value || "").trim()
  if (!raw) return
  try {
    toast("正在拉取图片…")
    const img = await loadImage("/api/cover/proxy?url=" + encodeURIComponent(raw))
    await uploadPendingCover(img, { alt: "手工 URL", pageUrl: raw, query: "manual-url" })
  } catch (e) {
    errBox("#pe-error", e.message || "URL 图片加载失败")
  }
})

async function finishReview() {
  try {
    await api("/api/review/finish", { method: "POST" })
  } catch (e) {
    toast(e.message, true)
    return
  }
  document.body.innerHTML =
    '<div class="placeholder" style="margin:48px auto"><h2>草稿确认页已关闭</h2>' +
    '<p class="muted">这个临时服务已停止，可以关掉这个标签页了。已生成的草稿仍在 content/pending 里。</p></div>'
}
$("#review-finish").addEventListener("click", function () { finishReview() })
$("#review-cancel").addEventListener("click", function () {
  if (window.confirm("取消并关闭这个草稿确认页？已经生成的草稿会保留在本机，但这次没有推送的内容不会生效。")) finishReview()
})
$("#pr-finish").addEventListener("click", function () { finishReview() })

loadPending()
