/* 句拼 admin 前端 —— 浏览器直接跑 ES module，**没有构建步骤**。
   ⚠️ 为什么不做打包：这个台子和 tools/admin/server.ts 一起改、一起跑，
      中间夹一层构建只会让「我明明改了」变成日常。

   路由（history API，服务端对没有扩展名的路径回退到 index.html）：
     /articles       句库列表（/ 也归到这里）
     /article/<id>   句子详情（点「详情」进，详情页里「编辑」弹抽屉）
     /energy         能量（占位）
     /account        管理员账号
   环境不在这里切：它在**登录页**选定，header 只显示一个标识。 */

const $ = (sel, root) => (root || document).querySelector(sel)
/**
 * ⭐ 档位 → 中文标签。**前端不硬编码这份映射** —— 服务端随列表下发 levelLabels
 *    （唯一来源是 shared/level.ts 的 LEVEL_LABEL，见 /api/articles）。
 *    （这里原来硬编码了一份 DIFF，与 shared 各写一遍 —— 同一事实两个来源。）
 */
function levelLabel(v) {
  if (v === null || v === undefined || v === "") return "未定"
  // 新口径：难度就是标签字符串（A1..C2）；老数据可能还是数字，按 levelLabels 下标映射
  if (typeof v === "string") return v
  const labels = state.levelLabels
  return (Array.isArray(labels) && labels[Number(v)]) || "未定"
}

/** 合法档位（服务端下发；前端不自己抄一份） */
function levelOptions() {
  return Array.isArray(state.levelLabels) ? state.levelLabels : ["A1", "A2", "B1", "B2", "C1", "C2"]
}

/**
 * ⭐ 共鸣标签选择器：只能从服务端下发的词表里选（不许手打）。
 *    primary / secondary 两个下拉；空 = 没有。
 */
function tagSelect(value, allowEmpty) {
  const sel = document.createElement("select")
  if (allowEmpty) {
    const none = document.createElement("option")
    none.value = ""
    none.textContent = "— 无 —"
    sel.appendChild(none)
  }
  ;(state.tagsVocabulary || []).forEach(function (t) {
    const o = document.createElement("option")
    o.value = t.name
    o.textContent = t.name
    sel.appendChild(o)
  })
  const cur = value === undefined || value === null ? "" : String(value)
  const known = (state.tagsVocabulary || []).some(function (t) { return t.name === cur })
  /**
   * ⭐ 老标签（不在 12 个里）也要能选中：存量是「增量追加」，
   *    编辑时不显示它就会被静默丢掉。
   */
  if (cur && !known) {
    const legacy = document.createElement("option")
    legacy.value = cur
    legacy.textContent = cur + "（旧）"
    sel.appendChild(legacy)
  }
  sel.value = cur
  return sel
}

function tagPickers(selected) {
  const wrap = document.createElement("span")
  wrap.className = "tag-pickers"
  const list = Array.isArray(selected) ? selected : []
  const a = tagSelect(list[0], true)
  a.className = "tag-pick1"
  wrap.appendChild(a)
  return wrap
}

function pickedTags(el) {
  const a = el.querySelector(".tag-pick1")
  return a && a.value ? [a.value] : []
}

function levelSelect(value) {
  const sel = document.createElement("select")
  const cur = levelLabel(value)
  levelOptions().forEach(function (lv) {
    const o = document.createElement("option")
    o.value = lv
    o.textContent = lv
    if (lv === cur) o.selected = true
    sel.appendChild(o)
  })
  return sel
}

const ENV_LABEL = { local: "本机", dev: "dev", prod: "prod" }

const state = {
  authed: false,
  user: null,
  env: "local",
  envs: [],
  pickedEnv: "local",
  list: [],
  /** jupin skill 的待发布候选（与详情页的 pending 草稿是两回事） */
  pendingRecords: [],
  /** 待发布页勾选的目标环境：{ local: true, ... } */
  pendingEnvPick: {},
  detail: null,
  detailWords: [],
  edit: null,
  editWords: [],
  /** 详情页里「改了但还没提交」的字段（也会写进 localStorage 草稿） */
  pending: {},
  /** ⭐ 念法指令的长度上限（服务端下发，前端不硬编码） */
  instructionMax: 100,
  editorMode: "create",
  playingId: null,
  busy: false,
}

/* ============================ 基础 ============================ */

async function api(path, opt) {
  const options = opt || {}
  const res = await fetch(path, {
    method: options.method || "GET",
    headers: options.body ? { "Content-Type": "application/json" } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  let json = null
  try { json = await res.json() } catch (e) { /* 可能是纯文本的 403/404 */ }
  if (!res.ok || !json || json.ok !== true) {
    if (res.status === 401 && state.authed) { state.authed = false; renderAuth() }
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

const sleep = (ms) => new Promise(function (r) { setTimeout(r, ms) })

function errBox(sel, msg) {
  const node = $(sel)
  node.textContent = msg || ""
  node.hidden = !msg
}

/** 库里的时间是 UTC 的 Date，显示成本地时间 —— 运营看的是「我什么时候发的」 */
function fmtTime(iso) {
  if (!iso) return "—"
  const d = new Date(iso)
  if (isNaN(d.getTime())) return "—"
  const p = function (n) { return String(n).padStart(2, "0") }
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
    " " + p(d.getHours()) + ":" + p(d.getMinutes())
}

/* ============================ 登录（含环境选择） ============================ */

function renderAuth() {
  $("#login-view").hidden = state.authed
  $("#shell").hidden = !state.authed
  if (state.authed) {
    renderEnvBadge()
    $("#acc-user").textContent = state.user || "—"
    $("#acc-env").textContent = (ENV_LABEL[state.env] || state.env)
  } else {
    setTimeout(function () { $('#login-form [name="password"]').focus() }, 0)
  }
}

function renderEnvBadge() {
  const node = $("#env-badge")
  node.textContent = ENV_LABEL[state.env] || state.env
  node.className = "env-badge" + (state.env === "local" ? "" : " " + state.env)
  node.title = "这次会话写的是「" + (ENV_LABEL[state.env] || state.env) + "」的库（换环境要退出后重新登录）"
}

/**
 * 登录页的环境选择。
 * ⚠️ 不可用的环境**列出来但禁掉**、并把原因写在旁边 —— 直接隐藏的话，
 *    「dev 怎么没了」会变成一个需要翻代码才能回答的问题。
 */
/**
 * 登录页的环境选择 —— **下拉框**（原先是三个单选按钮，用户 2026-09 要求改成下拉）。
 *
 * ⚠️ 不可用的环境**照样列在下拉里但禁掉**（`option.disabled`）、原因写在旁边 ——
 *    直接隐藏的话，「dev 怎么没了」会变成一个需要翻代码才能回答的问题。
 * ⚠️ 探测要过一次网（约几秒），所以先禁用下拉并显示「正在探测…」；
 *    这段空窗期里提交也不会错：`state.pickedEnv` 的初值是 local（**最安全**的默认，
 *    不会把内容写进云环境）。
 */
async function loadLoginEnvs() {
  const sel = $("#login-env")
  const note = $("#login-env-note")
  sel.disabled = true
  sel.innerHTML = '<option value="">正在探测各环境…</option>'

  try {
    const data = await api("/api/envs")
    state.envs = data.list

    // 默认选中：保持上次的环境；它不可用就退到第一个可用的
    let pick = data.current
    const cur = data.list.find(function (e) { return e.mode === pick })
    if (!cur || !cur.reachable) {
      const first = data.list.find(function (e) { return e.reachable })
      pick = first ? first.mode : ""
    }
    state.pickedEnv = pick

    sel.textContent = ""
    data.list.forEach(function (e) {
      const opt = document.createElement("option")
      opt.value = e.mode
      // ⚠️ 不可用的**标在选项文字里**（下拉里的 option 没有独立的位置放原因）
      opt.textContent = e.label + (e.reachable ? "" : "（不可用：" + (e.note || "未知原因") + "）")
      opt.disabled = !e.reachable
      opt.selected = e.mode === pick
      sel.appendChild(opt)
    })
    sel.disabled = false

    const dead = data.list.filter(function (e) { return !e.reachable })
    note.textContent = dead.length
      ? dead.length + " 个环境不可用（原因见下拉里那一项）。通常是没部署 —— 跑一次 deploy-cloud.mjs 即可。"
      : "这次会话写哪个环境（换环境要退出后重新登录）"
  } catch (e) {
    sel.innerHTML = '<option value="">环境列表读不到</option>'
    note.textContent = "读不到环境列表：" + e.message
  }
}

/**
 * ⚠️ 下拉框的选中要同步进 `state.pickedEnv`（提交时读的是它，不是 DOM）。
 *    原来是三个 radio 各自挂 change，现在只有这一个控件。
 */
/**
 * ⭐ 详情页的删除（与列表页**同一个** `removeArticle`，只是删完要离开这一页）。
 * ⚠️ 详情页的 id 从 `state.detail.id` 取（服务端返回的那份），不从 URL 猜。
 */
$("#dt-delete").addEventListener("click", async function () {
  const d = state.detail
  if (!d) return
  const gone = await removeArticle({ id: d.id, text: d.text })
  // ⚠️ 只有真删掉才回列表：被 409 拦住时要留在这一页（人还得接着下架）
  if (gone) {
    state.detail = null
    navigate("/articles")
    await loadList()
  }
})

$("#login-env").addEventListener("change", function (ev) {
  state.pickedEnv = ev.target.value
})

$("#login-form").addEventListener("submit", async function (ev) {
  ev.preventDefault()
  errBox("#login-error", "")
  const user = ev.target.user.value.trim()
  const password = ev.target.password.value
  try {
    const data = await api("/api/login", {
      method: "POST",
      body: { user: user, password: password, env: state.pickedEnv },
    })
    state.authed = true
    state.user = data.user
    state.env = data.env
    renderAuth()
    await afterLogin()
  } catch (e) {
    errBox("#login-error", e.message)
  }
})

$("#logout").addEventListener("click", async function () {
  await api("/api/logout", { method: "POST" }).catch(function () {})
  state.authed = false
  state.pendingEnvPick = {}
  closeEditor()
  history.replaceState({}, "", "/articles")
  renderAuth()
  await loadLoginEnvs()
})

async function afterLogin() {
  await loadEnvs().catch(function (e) { toast("环境列表读不到：" + e.message, true) })
  render()
}

/** 已登录后的环境列表：只用来在「管理员账号」页展示状态，**不提供切换** */
async function loadEnvs() {
  const data = await api("/api/envs")
  state.envs = data.list
  renderEnvStatus()
}

function renderEnvStatus() {
  const box = $("#acc-envs")
  box.textContent = ""
  state.envs.forEach(function (item) {
    const line = document.createElement("div")
    line.className = "env-line" + (item.reachable ? "" : " bad")
    line.textContent = (item.mode === state.env ? "● " : "○ ") + item.label +
      (item.reachable ? "（可用）" : "：" + (item.note || "不可用"))
    box.appendChild(line)
  })
}

/* ============================ 路由 ============================ */

function parseRoute(path) {
  if (path.indexOf("/article/") === 0) {
    const id = path.slice("/article/".length)
    return id ? { view: "detail", id: id } : { view: "library" }
  }
  if (path === "/energy") return { view: "energy" }
  if (path === "/pending") return { view: "pending" }
  if (path === "/account") return { view: "account" }
  return { view: "library" }
}

function navigate(path) {
  if (path !== location.pathname) history.pushState({}, "", path)
  render()
}

function showView(name) {
  ["library", "detail", "pending", "energy", "account"].forEach(function (v) {
    const node = document.getElementById("view-" + v)
    if (node) node.hidden = v !== name
  })
  // 详情页也属于「句库」，导航高亮要跟着
  const active = name === "detail" ? "library" : name
  document.querySelectorAll(".menu .nav[data-view]").forEach(function (b) {
    b.classList.toggle("active", b.getAttribute("data-view") === active)
  })
}

function render() {
  if (!state.authed) return
  const route = parseRoute(location.pathname)
  showView(route.view)
  if (route.view === "library") loadList()
  else if (route.view === "detail") loadDetail(route.id)
  else if (route.view === "pending") loadPending()
  else if (route.view === "account") renderAccount()
}

document.querySelectorAll(".nav[data-view]").forEach(function (b) {
  b.addEventListener("click", function () {
    const v = b.getAttribute("data-view")
    navigate(v === "library" ? "/articles" : "/" + v)
  })
})

window.addEventListener("popstate", render)

$("#back-link").addEventListener("click", function (ev) {
  ev.preventDefault()
  navigate("/articles")
})

/* ============================ 句库列表 ============================ */

let qTimer = 0
$("#q").addEventListener("input", function () {
  clearTimeout(qTimer)
  qTimer = setTimeout(loadList, 250)
})

async function loadList() {
  errBox("#list-error", "")
  try {
    const data = await api("/api/articles?q=" + encodeURIComponent($("#q").value.trim()))
    state.list = data.list
    applyServerConsts(data)
    renderList()
  } catch (e) {
    errBox("#list-error", e.message)
    state.list = []
    renderList()
  }
}

/**
 * ⭐ **删除一条句子**（走服务端接口 `DELETE /api/admin/articles/:id`）。
 *
 * ⚠️⚠️ 服务端**有用户数据就拒绝**（409 + 引用数）—— 这句历史里有成绩/参与/收藏。
 *    这里把那句话说清楚，并**引导去下架**（那才是日常该用的动作：留历史、不进首页）。
 * ⚠️ 二次确认是必须的：删除不可逆，而这个台子上大部分人是在生产库上操作。
 */
async function removeArticle(row) {
  const label = String(row.text || row.id).slice(0, 40)
  if (!window.confirm("确定删除这一句？\n\n" + label + "\n\n删除不可逆；要只是让它不再出现，请用「下架」。")) return false
  try {
    await api("/api/articles/" + encodeURIComponent(row.id), { method: "DELETE" })
    toast("已删除")
    await loadList()
    return true
  } catch (e) {
    /**
     * ⚠️ 409 = "有用户数据，不能删"（不是出错）。把服务端的说法原样给出，
     *    并把引用数摊开 —— 让人知道有多少条历史挂在这句上。
     */
    if (e.status === 409) {
      const r = (e.data && e.data.refs) || {}
      toast(
        e.message + "（成绩 " + (r.submissions || 0) + " / 参与 " + (r.participations || 0) +
          " / 收藏 " + (r.favorites || 0) + "）",
        true,
      )
      return false
    }
    toast(e.message, true)
    return false
  }
}


function renderList() {
  const tbody = $("#rows")
  tbody.textContent = ""
  $("#count").textContent = state.list.length + " 条"
  $("#empty").hidden = state.list.length > 0
  state.list.forEach(function (row) {
    const tr = document.createElement("tr")

    // 试听：列表里唯一「一行只做一件事」的控件
    const playTd = document.createElement("td")
    playTd.className = "c-play"
    const play = document.createElement("button")
    play.type = "button"
    play.className = "play"
    play.dataset.id = row.id
    play.textContent = "▶"
    play.title = "试听标准音"
    play.addEventListener("click", function () { toggleRowPlay(row.id) })
    playTd.appendChild(play)
    tr.appendChild(playTd)

    // ⭐ 封面缩略图（没有就一个 —；点详情看大图）
    const coverTd = document.createElement("td")
    coverTd.className = "c-cover"
    if (row.cover && row.cover.key) {
      const im = document.createElement("img")
      im.className = "row-cover"
      im.alt = "封面"
      im.loading = "lazy"
      im.src = "/api/cover/" + row.id + ".thumb.jpg?v=" + encodeURIComponent(row.cover.key)
      coverTd.appendChild(im)
    } else {
      coverTd.textContent = "—"
    }
    tr.appendChild(coverTd)

    tr.appendChild(cell(row.text || row.id.slice(0, 12) + "…", "en"))
    tr.appendChild(cell(row.translation || "—", "zh"))
    // ⭐ 一个档位 + 它的加权分（三个判据分只在详情 / 候选里展开）
    tr.appendChild(cell(levelLabel(row.difficulty), "c-diff nowrap"))
    tr.appendChild(cell(fmtTime(row.publishedAt), "c-time nowrap"))

    const stTd = document.createElement("td")
    stTd.className = "c-state nowrap"
    const badge = document.createElement("span")
    const live = row.isActive === true || row.isActive === 1
    badge.className = "badge " + (live ? "live" : "draft")
    badge.textContent = live ? "已发布" : "草稿"
    stTd.appendChild(badge)
    tr.appendChild(stTd)

    const actTd = document.createElement("td")
    actTd.className = "c-act act"
    const detailBtn = document.createElement("button")
    detailBtn.type = "button"
    detailBtn.className = "ghost"
    detailBtn.textContent = "详情"
    detailBtn.addEventListener("click", function () { navigate("/article/" + row.id) })
    actTd.appendChild(detailBtn)
      /**
       * ⚠️ 删除**只放在详情页**（用户 2026-09 明确要求：列表里去掉）。
       *    理由与「危险动作要隔开」一致：列表是一排排的，删除按钮挨着「详情」，
       *    手快点错就是不可逆的事；而详情页是"先看清这一句、再决定"。
       */
    tr.appendChild(actTd)

    tbody.appendChild(tr)
  })
  renderPlayState()
}

function cell(text, cls) {
  const td = document.createElement("td")
  if (cls) td.className = cls
  td.textContent = text
  return td
}

/* ---- 列表试听（一个共用 audio，避免同时放好几条） ---- */

function toggleRowPlay(id) {
  const a = $("#row-audio")
  if (state.playingId === id) { stopRowPlay(); return }
  stopRowPlay()
  a.src = "/api/audio/" + id + ".mp3?t=" + Date.now()
  const p = a.play()
  if (p && p.catch) {
    p.catch(function () { toast("这条还没有标准音，或音频读不到", true); stopRowPlay() })
  }
  state.playingId = id
  renderPlayState()
}

function stopRowPlay() {
  const a = $("#row-audio")
  a.pause()
  state.playingId = null
  renderPlayState()
}

function renderPlayState() {
  document.querySelectorAll("#rows button.play").forEach(function (b) {
    const on = b.dataset.id === state.playingId
    b.classList.toggle("on", on)
    b.textContent = on ? "⏸" : "▶"
    b.title = on ? "停止" : "试听标准音"
  })
}

$("#row-audio").addEventListener("ended", stopRowPlay)

/* ============================ 句子详情页 ============================ */

/* ---- 本地草稿：改了但**没提交**的东西必须活过刷新 ---- */

/**
 * ⭐ 为什么用 localStorage，而不是「留在内存里就行」：
 *    详情页现在是「改几处 → 点更新」的节奏，中间只要刷新一次，
 *    没提交的改动就没了 —— 而人一旦被这样坑过，就再也不敢先改后提交。
 *
 * ⚠️ 按 **env + id** 存：同一个 id 在 local 和 dev 是两条不同的记录
 *    （内容文件同一份，但库不同、发布时间不同），混着用会串味。
 * ⚠️ localStorage 可能被禁用/写满 —— 所有访问都包 try/catch：
 *    存不下顶多丢草稿，**不能**让整个页面崩掉。
 */
const DRAFT_KEY = "jushuo_admin_detail_draft_v1"

function draftKeyOf(id) {
  return state.env + ":" + id
}

function readDraft(id) {
  try {
    const all = JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}")
    const one = all[draftKeyOf(id)]
    return one && typeof one === "object" ? one : null
  } catch (e) {
    return null
  }
}

function writeDraft(id, patch) {
  try {
    const all = JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}")
    const k = draftKeyOf(id)
    if (patch === null) delete all[k]
    else all[k] = Object.assign({}, all[k], patch)
    localStorage.setItem(DRAFT_KEY, JSON.stringify(all))
  } catch (e) {
    /* 存不下就算了，不影响主流程 */
  }
}

function clearDraft(id) {
  writeDraft(id, null)
}

/**
 * ⭐ 把服务端随响应下发的**常量**收进 state：档位标签映射 + 难度公式（权重 / 切分点）。
 *
 * ⚠️⚠️ 列表与详情**都要调**：只让列表接口下发时，直接打开 / 刷新一个详情页
 *    （链接分享、书签、F5）会因为 state 里没有这些常量而把档位显示成「未定」——
 *    页面上看起来完全正常，只是难度那一栏一直空着（用户 2026-09 实测撞到）。
 * ⚠️ 前端不自己抄一份映射与阈值：调了 shared/level.ts 就该跟着变，否则页面开始说谎。
 */
function applyServerConsts(data) {
  if (data.levelLabels) state.levelLabels = data.levelLabels
  if (data.voices) state.voices = data.voices
  if (data.tagsVocabulary) state.tagsVocabulary = data.tagsVocabulary
}

async function loadDetail(id) {
  errBox("#detail-error", "")
  $("#detail-body").hidden = true
  stopDetailAudio()
  try {
    const d = await api("/api/articles/" + id)
    applyServerConsts(d)
    state.detail = d
    fillDetail(d)
  } catch (e) {
    // ⚠️ 顺带把栈留在 data 属性里：本地工具没人开控制台，但排查时要看得到
    console.error("[admin] 详情渲染失败", e)
    errBox("#detail-error", e.message + "（栈见该节点的 data-stack）")
    $("#detail-error").dataset.stack = String((e && e.stack) || "")
  }
}

/** 取值：**未提交的改动优先于服务端** —— 刷新后看起来还是你改过的样子 */
function pick(field, serverValue) {
  return Object.prototype.hasOwnProperty.call(state.pending, field) ? state.pending[field] : serverValue
}

/** 当前生效的难度（编辑中的优先；认不出 = null） */
function curDifficulty() {
  const v = pick("difficulty", state.detail && state.detail.difficulty)
  return v === null || v === undefined || v === "" ? null : String(v)
}

/** 当前生效的学习建议（编辑中的优先） */
function curTips() {
  const t = pick("tips", state.detail && state.detail.tips)
  return Array.isArray(t) ? t : []
}

/** 取某一种学习建议（reading / grammar） */
function tipOf(tips, kind) {
  const hit = (tips || []).filter(function (t) { return t && t.kind === kind })[0]
  return hit ? String(hit.text || "") : ""
}
/** 换某一种学习建议（其余 kind 原样保留；空文本 = 删掉这一条） */
function withTip(tips, kind, text) {
  const rest = (tips || []).filter(function (t) { return t && t.kind !== kind })
  return text ? [{ kind: kind, text: text }].concat(rest) : rest
}
function readingTipOf(tips) { return tipOf(tips, "reading") }
function withReadingTip(tips, text) { return withTip(tips, "reading", text) }
function grammarTipOf(tips) { return tipOf(tips, "grammar") }
function withGrammarTip(tips, text) { return withTip(tips, "grammar", text) }

function fillDetail(d) {
  $("#detail-body").hidden = false

  /**
   * ⭐ 朗读卡用**内容主题**的配色（浅底 + 深字，shared/theme.ts 的确定性配色）。
   * ⚠️ 服务端已经把 null 解析成 themeFromHash(id) 了 —— 浏览器端拿不到 @jushuo/shared
   *    （那是 TS），配色算法只允许一份实现，所以不许在这里重算。
   */
  const theme = d.theme || {}
  const card = $("#dt-card")
  card.style.background = theme.background || ""
  card.style.color = theme.foreground || ""

  $("#dt-text").textContent = d.text || "（本机仓库里没有这条正文）"
  $("#dt-id").textContent = d.id

  // ⭐ 先把本地草稿摊进 state.pending，再按「草稿优先」渲染（刷新不丢改动）
  state.pending = {}
  const draft = readDraft(d.id)
  if (draft) {
    Object.keys(draft).forEach(function (k) { state.pending[k] = draft[k] })
  }
  renderDetailValues(d)

  document.querySelectorAll("audio[data-audio]").forEach(function (a) {
    const suffix = a.getAttribute("data-audio") === "uk" ? ".uk.mp3" : ".mp3"
    a.src = "/api/audio/" + d.id + suffix + "?t=" + Date.now()
    a.load()
  })
  renderDetailPlay()
  renderUpdateButton()

  const tip = $("#dt-draft-tip")
  tip.hidden = !draft
  tip.textContent = draft
    ? "⚠️ 这条有未提交的改动（存在这台机器的 localStorage 里，刷新不会丢）—— 点「更新」提交，或「恢复」回到线上那份。"
    : ""
}

/**
 * 只重画「值」，不重建整页 —— 行内编辑提交后靠它回显。
 * ⚠️ 取值一律走 pick()：未提交的改动要盖过服务端返回的值。
 */
function renderDetailValues(d) {
  $("#dt-translation").textContent = pick("translation", d.translation) || "（还没有译文）"

  const live = pick("isActive", d.isActive === true || d.isActive === 1)
  const st = $("#dt-status")
  st.className = "badge " + (live ? "live" : "draft")
  st.textContent = live ? "已发布" : "草稿"

  /** ⭐ 难度：标签本身就是值（A1..C2），编辑中的优先 */
  $("#dt-diff").textContent = levelLabel(curDifficulty())
  /**
   * ⭐ 词表也走同一份「待提交」（对话框改完立刻回显）。
   *    ⚠️ 必须在这里重画：saveWordDialog 只改 state.detailWords + setPending，
   *       而 setPending 走的就是 renderDetailValues —— 不在这里画，用户要刷新页面才看得到改动。
   */
  const words = pick("words", d.words)
  state.detailWords = Array.isArray(words) ? words : []
  renderWordInfo($("#dt-words"), $("#dt-wordcount"), state.detailWords, d.links)

  /** ⭐ 给用户看的「朗读建议及收益」—— 运营就是照它审的（"读者读了会不会想张嘴"） */
  $("#dt-challenge").textContent = pick("challenge", d.challenge) || "—"
  $("#dt-advice").textContent = readingTipOf(curTips()) || "—"
  $("#dt-grammar").textContent = grammarTipOf(curTips()) || "—"
  /**
   * ⭐ 念法（一句自然语言指令）—— **只影响标准音**，不改文案。
   *    ⚠️ 空 = 中性朗读（老内容就是这样），显示成一个可看懂的词，而不是空白。
   */
  const ins = pick("instruction", d.instruction)
  $("#dt-instruction").textContent = ins ? String(ins) : "（未设置 · 中性朗读）"
  /** ⭐ 封面：没有就留空；有就显示原图（管理台只读预览，换图走 covers:fetch --force） */
  const coverImg = $("#dt-cover")
  const coverMeta = $("#dt-cover-meta")
  if (d.cover && d.cover.key) {
    coverImg.src = "/api/cover/" + d.id + ".jpg?v=" + encodeURIComponent(d.cover.key)
    coverImg.hidden = false
    coverMeta.textContent = [d.cover.query, d.cover.photographer && d.cover.photographer.name].filter(Boolean).join(" · ")
  } else {
    coverImg.hidden = true
    coverMeta.textContent = "没有封面（pnpm covers:fetch --id " + d.id + " --apply）"
  }

  $("#dt-published").textContent = fmtTime(pick("publishedAt", d.publishedAt))

  /**
   * ⚠️⚠️ 先把数组取出来再遍历，**不要**写成
   *      tags.textContent = ""
   *      (tagList || []).forEach(...)
   *    —— 上一行以空字符串结尾、下一行以 `(` 开头时，ASI **不会**补分号，
   *    整句被解析成 `""(tagList || [])`：把空字符串当函数调用，
   *    报 `TypeError: "" is not a function`，而栈指向那个 `(` 所在的行。
   *    更坑的是它会让**后面所有语句都不执行**（按钮没挂上 handler）。
   */
  const tags = $("#dt-tags")
  const tagList = pick("tags", d.tags) || []
  tags.textContent = ""
  tagList.forEach(function (t) {
    const c = document.createElement("span")
    c.className = "chip"
    c.textContent = t
    tags.appendChild(c)
  })
}

/* ---- 行内编辑 + 一个统一的「更新」按钮 ---- */

function setPending(field, value) {
  state.pending[field] = value
  if (state.detail) {
    writeDraft(state.detail.id, { [field]: value })
    renderDetailValues(state.detail)
  }
  renderUpdateButton()
}

/** 有改动 → 亮起来；没改动 → 禁用（用户要的就是「一个按钮、有更新才亮」） */
function renderUpdateButton() {
  const n = Object.keys(state.pending).length
  const btn = $("#dt-update")
  btn.disabled = n === 0
  btn.textContent = n === 0 ? "更新" : "更新（" + n + " 项）"
  $("#dt-restore").hidden = n === 0
}

/**
 * 把值元素就地换成输入控件：回车/blur 提交，Esc 取消。
 *
 * ⚠️ 不 replaceWith 掉原元素（那样提交后就没东西可以回显了），
 *    而是**隐藏原元素 + 在它旁边插入输入框**，结束后把输入框删掉再显示原元素。
 * ⚠️ read() 返回 null = 「这个值不接受」—— 取消这次编辑并让调用方去 toast 说明原因。
 */
function startInlineEdit(valueEl, input, read, commit) {
  if (valueEl.__editing) return
  valueEl.__editing = true
  input.classList.add("inline-input")
  valueEl.hidden = true
  valueEl.parentElement.insertBefore(input, valueEl.nextSibling)

  /**
   * ⭐ 输入框后面只跟一个 **yes**。
   *
   * ⚠️ 为什么不需要 no：**失焦本身就是取消**（点输入框外面 / 点别处控件都会失焦），
   *    再放一个 no 是多余的第二条路（用户 2026-09 的决定）。
   *    回车 = yes；Esc / 失焦 = 取消。三条出口，各有各的自然触发方式。
   * ⚠️ yes 必须 **mousedown preventDefault**：否则点它会先让输入框失焦 →
   *    直接走「取消」分支，yes 永远点不生效（经典坑）。
   */
  const yes = document.createElement("button")
  yes.type = "button"
  yes.className = "inline-ok"
  yes.textContent = "yes"
  yes.title = "确定（回车）；点输入框外面 = 取消"
  yes.addEventListener("mousedown", function (e) { e.preventDefault() })

  let done = false
  const finish = function (ok) {
    if (done) return
    done = true
    valueEl.__editing = false
    if (ok) {
      const v = read(input)
      if (v !== null) commit(v)
    }
    input.remove()
    yes.remove()
    valueEl.hidden = false
  }
  yes.addEventListener("click", function () { finish(true) })
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); finish(true) }
    else if (e.key === "Escape") { e.preventDefault(); finish(false) }
  })
  /**
   * ⚠️ 用 focusout 而不是 blur：标签编辑是一个**容器**（两个下拉），
   *    焦点在两个下拉之间移动时不能算取消；只有焦点离开整个容器才取消。
   */
  input.addEventListener("focusout", function (e) {
    if (input.contains && input.contains(e.relatedTarget)) return
    finish(false)
  })
  // 提示挂到输入框上（没有 no 按钮了，得让人知道「点别处 = 取消」）
  input.title = (input.title ? input.title + " · " : "") + "回车确定，点别处取消"
  input.insertAdjacentElement("afterend", yes)
  const focusable = input.matches && input.matches("input,select,textarea")
    ? input
    : input.querySelector && input.querySelector("select,input,textarea")
  if (focusable) focusable.focus()
  if (input.select) input.select()
}

function textInput(value, opt) {
  const i = document.createElement("input")
  i.type = "text"
  i.value = value
  if (opt && opt.placeholder) i.placeholder = opt.placeholder
  if (opt && opt.maxLength) i.maxLength = opt.maxLength
  return i
}

function selectInput(options, value) {
  const s = document.createElement("select")
  options.forEach(function (o) {
    const opt = document.createElement("option")
    opt.value = o.v
    opt.textContent = o.t
    s.appendChild(opt)
  })
  s.value = String(value)
  return s
}

function openInlineEditor(field) {
  const d = state.detail
  if (!d || state.busy) return

  if (field === "translation") {
    const t = document.createElement("textarea")
    t.rows = 2
    t.value = pick("translation", d.translation) || ""
    startInlineEdit($("#dt-translation"), t, function (el) {
      const v = el.value.trim()
      if (!v) { toast("译文不能为空", true); return null }
      return v
    }, function (v) { setPending("translation", v) })
    return
  }

  if (field === "tags") {
    startInlineEdit(
      $("#dt-tags"),
      tagPickers(pick("tags", d.tags) || []),
      function (el) { return pickedTags(el) },
      function (v) { setPending("tags", v) },
    )
    return
  }

  /**
   * ⭐ 难度：一个下拉（A1..C2）。选项由服务端下发，前端不写死一份。
   * ⚠️ 不再有"三个判据分"—— 档位由 LLM 直接给（2026-12-08）。
   */
  if (field === "difficulty") {
    startInlineEdit(
      $("#dt-diff"),
      levelSelect(curDifficulty()),
      function (el) { return levelLabel(el.value) },
      function (v) { setPending("difficulty", v) },
    )
    return
  }

  if (field === "challenge") {
    // ⚠️ 挑战宣言还要当**分享卡标题**（客户端拼「朗读挑战:」）⇒ 运营改的时候要盯着字数
    startInlineEdit(
      $("#dt-challenge"),
      textInput(pick("challenge", d.challenge) || ""),
      function (el) { return el.value.trim() },
      function (v) { setPending("challenge", v) },
    )
    return
  }

  if (field === "advice") {
    // ⚠️ 朗读建议是**产品文案**（tips 里 kind=reading 的那一条），运营可以直接改
    startInlineEdit(
      $("#dt-advice"),
      textInput(readingTipOf(curTips())),
      function (el) { return el.value.trim() },
      function (v) { setPending("tips", withReadingTip(curTips(), v)) },
    )
    return
  }

  if (field === "grammar") {
    // ⚠️ 语法建议（tips 里 kind=grammar 的那一条），运营可直接改
    startInlineEdit(
      $("#dt-grammar"),
      textInput(grammarTipOf(curTips())),
      function (el) { return el.value.trim() },
      function (v) { setPending("tips", withGrammarTip(curTips(), v)) },
    )
    return
  }

  if (field === "instruction") {
    /**
     * ⭐ 念法 = 一句自然语言指令（≤100 字符）。
     *    ⚠️ 长度上限来自服务端（d.instructionMax），前端不硬编码。
     *    ⚠️ 改完**不会自动换声音**：要点右边的 🔊 重新生成（省得改着玩也花钱）。
     *    ⚠️ 留空 = 中性朗读，不是错误。
     */
    const max = Number(d.instructionMax) || 100
    const inp = textInput(pick("instruction", d.instruction) || "", {
      placeholder: "如：Calm and warm, slight pause after 'days,', stress 'count'.",
      maxLength: max,
    })
    startInlineEdit(
      $("#dt-instruction"),
      inp,
      function (el) { return el.value.trim() || null },
      function (v) { setPending("instruction", v) },
    )
    return
  }

  if (field === "isActive") {
    const live = pick("isActive", d.isActive === true || d.isActive === 1)
    startInlineEdit(
      $("#dt-status"),
      selectInput([{ v: "1", t: "已发布" }, { v: "0", t: "草稿" }], live ? "1" : "0"),
      function (el) { return el.value === "1" },
      function (v) { setPending("isActive", v) },
    )
    return
  }

  /**
   * ⚠️ 发布时间**故意不做成可编辑**（用户 2026-09 的决定）：
   *    它答的是「这条是什么时候上的线」，只该由**草稿 → 发布**那一刻产生。
   *    能手改的话它就不再有这个含义了（而「最后一次编辑」是另一件事，
   *    真需要那个信息应该另加一列，不该复用这一列）。
   *    服务端也拒收 publishedAt（见 PUT 处理），所以这里连入口都不给。
   */
}

document.querySelectorAll("#view-detail .edit-icon").forEach(function (btn) {
  const field = btn.getAttribute("data-field")
  if (!field) return
  btn.addEventListener("click", function () { openInlineEditor(field) })
})

/**
 * ⭐ 按**当前库里**的念法重新生成这一句的标准音。
 *
 * ⚠️ 为什么不自动触发：TTS 是唯一按量花钱的一步（每次都要真调引擎）。
 * ⚠️ 必须**先保存**再点：接口读的是库里那一行（不是页面上还没提交的草稿）。
 */
const regenBtn = $("#dt-regen-audio")
if (regenBtn) {
  regenBtn.addEventListener("click", async function () {
    const d = state.detail
    if (!d || state.busy) return
    if (Object.prototype.hasOwnProperty.call(state.pending, "instruction")) {
      toast("先把念法保存（点底部「更新」）再重新生成", true)
      return
    }
    if (!confirm("按当前念法重新生成《" + (d.text || "").slice(0, 24) + "…》的标准音？\n会真的调用一次 TTS（计费）。")) return
    state.busy = true
    regenBtn.disabled = true
    try {
      const r = await api("/api/articles/" + d.id + "/audio", { method: "POST" })
      toast("已重新生成" + (r.durationMs ? "（" + (r.durationMs / 1000).toFixed(1) + "s）" : ""))
      await loadDetail(d.id)
      loadList()
    } catch (e) {
      toast(e.message, true)
    } finally {
      state.busy = false
      regenBtn.disabled = false
    }
  })
}



/**
 * 把所有**改过的**字段合成**一个** PUT。
 *
 * ⚠️ 只带改过的字段：不带 publish 就不动发布状态（服务端是三态），
 *    不带 words 就不动流水线产出的时间戳，不带 publishedAt 就走「草稿→发布才写」。
 * ⚠️ 服务端会校验（译文非空 / 区间条数与每项合法 / 时间合法），失败时
 *    **一个字段都不会写**，并原样报错 —— 所以这里不需要自己再拼一份校验。
 */
async function updateArticle() {
  const d = state.detail
  const p = state.pending
  if (!d || state.busy) return
  const keys = Object.keys(p)
  if (!keys.length) return
  if (Object.prototype.hasOwnProperty.call(p, "translation") && !String(p.translation).trim()) {
    toast("译文不能为空", true)
    return
  }
  state.busy = true
  errBox("#detail-error", "")
  const has = function (k) { return Object.prototype.hasOwnProperty.call(p, k) }
  const body = {}
  if (has("translation")) body.translation = p.translation
  if (has("difficulty")) body.difficulty = p.difficulty
  if (has("challenge")) body.challenge = p.challenge
  if (has("tips")) body.tips = p.tips
  if (has("tags")) body.tags = p.tags
  if (has("instruction")) body.instruction = p.instruction
  if (has("isActive")) body.publish = p.isActive
  if (has("words")) body.words = p.words
  try {
    await api("/api/articles/" + d.id, { method: "PUT", body: body })
    clearDraft(d.id)
    state.pending = {}
    toast("已更新 " + keys.length + " 项")
    await loadDetail(d.id)
    loadList()
  } catch (e) {
    errBox("#detail-error", e.message)
    toast(e.message, true)
  } finally {
    state.busy = false
  }
}

/** 恢复 = 丢掉攒下的改动，回到服务端当前的值（连本地草稿一起清掉） */
function restoreArticle() {
  const d = state.detail
  if (!d) return
  clearDraft(d.id)
  state.pending = {}
  toast("已恢复")
  loadDetail(d.id)
}

$("#dt-update").addEventListener("click", function () { updateArticle() })
$("#dt-restore").addEventListener("click", function () { restoreArticle() })

/* ---- 朗读卡里的整句播放：美音 / 英音并列 ---- */

function fmtSec(s) {
  if (!isFinite(s) || s < 0) s = 0
  return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0")
}

function audioOf(accent) {
  return document.querySelector('audio[data-audio="' + accent + '"]')
}

function renderDetailPlay() {
  document.querySelectorAll("[data-audio-play]").forEach(function (btn) {
    const accent = btn.getAttribute("data-audio-play")
    const a = audioOf(accent)
    btn.textContent = a && !a.paused ? "⏸ 暂停" : "▶ 播放"
  })
}

function renderDetailTime(accent) {
  const a = audioOf(accent)
  const el = document.querySelector('[data-audio-time="' + accent + '"]')
  if (a && el) el.textContent = fmtSec(a.currentTime) + " / " + fmtSec(a.duration)
}

async function toggleDetailPlay(accent) {
  const a = audioOf(accent)
  if (!a || !a.getAttribute("src")) return
  if (!a.paused) { a.pause(); return }
  document.querySelectorAll("audio[data-audio]").forEach(function (other) {
    if (other !== a) other.pause()
  })
  try {
    await a.play()
  } catch (e) {
    toast("这条还没有标准音，或音频读不到", true)
  }
  renderDetailPlay()
}

document.querySelectorAll("[data-audio-play]").forEach(function (btn) {
  btn.addEventListener("click", function () { toggleDetailPlay(btn.getAttribute("data-audio-play")) })
})

document.querySelectorAll("audio[data-audio]").forEach(function (a) {
  const accent = a.getAttribute("data-audio")
  a.addEventListener("play", renderDetailPlay)
  a.addEventListener("pause", renderDetailPlay)
  a.addEventListener("ended", function () { renderDetailPlay(); renderDetailTime(accent) })
  a.addEventListener("timeupdate", function () { renderDetailTime(accent) })
  a.addEventListener("loadedmetadata", function () { renderDetailTime(accent) })
})

/**
 * ⭐ 手工换封面：默认由 covers:fetch 选一张，编辑不满意时可上传或贴 URL。
 * 浏览器统一**居中裁成 16:9**（1280×720 / 640×360），服务端只负责存储。
 */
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

async function uploadManualCover(img, meta) {
  const full = await imageToJpeg(img, COVER_W, COVER_H)
  const thumb = await imageToJpeg(img, 640, 360)
  const form = new FormData()
  form.append("full", full, "full.jpg")
  form.append("thumb", thumb, "thumb.jpg")
  form.append("meta", JSON.stringify({
    source: "manual",
    width: COVER_W,
    height: COVER_H,
    color: "#111111",
    alt: meta.alt || "手工封面",
    pageUrl: meta.pageUrl || "",
    photographer: { name: "Manual", url: "" },
    license: "manual",
    query: meta.query || "manual",
  }))
  const res = await fetch("/api/articles/" + state.detail.id + "/cover", { method: "POST", body: form })
  const data = await res.json()
  if (!res.ok || !data.ok) throw new Error(data.error || "上传失败")
  toast("封面已更新")
  await loadDetail(state.detail.id)
}

const coverFile = $("#dt-cover-file")
$("#dt-cover-edit").addEventListener("click", function () { coverFile.click() })
coverFile.addEventListener("change", async function () {
  const file = coverFile.files && coverFile.files[0]
  coverFile.value = ""
  if (!file || !state.detail) return
  const obj = URL.createObjectURL(file)
  try {
    toast("正在处理封面…")
    const img = await loadImage(obj)
    await uploadManualCover(img, { alt: "手工上传", query: "manual" })
  } catch (e) {
    toast(e.message || "封面更新失败", true)
  } finally {
    URL.revokeObjectURL(obj)
  }
})

$("#dt-cover-auto").addEventListener("click", async function () {
  if (!state.detail) return
  try {
    toast("正在自动搜图…")
    const res = await fetch("/api/articles/" + state.detail.id + "/cover/auto", { method: "POST" })
    const data = await res.json()
    if (!res.ok || !data.ok) throw new Error(data.error || "自动选图失败")
    toast("封面已更新")
    await loadDetail(state.detail.id)
  } catch (e) {
    toast(e.message || "自动选图失败", true)
  }
})

$("#dt-cover-url-btn").addEventListener("click", async function () {
  const raw = String($("#dt-cover-url").value || "").trim()
  if (!raw || !state.detail) return
  try {
    toast("正在拉取图片…")
    const proxied = "/api/cover/proxy?url=" + encodeURIComponent(raw)
    const img = await loadImage(proxied)
    await uploadManualCover(img, { alt: "手工 URL", pageUrl: raw, query: "manual-url" })
  } catch (e) {
    toast(e.message || "URL 图片加载失败", true)
  }
})

function stopDetailAudio() {
  document.querySelectorAll("audio[data-audio]").forEach(function (a) { a.pause() })
  renderDetailPlay()
  renderDetailTime()
}


/* ============================ 词表（只读） ============================ */

/**
 * ⭐ 渲染**词表**：一行一个词 —— 词（含句重音）｜ 音节 ｜ 音标 ｜ 句中义 ｜ 发音技巧，
 *    并在两行之间显示该词界的**连读技巧**。
 *
 * ⚠️⚠️ 这里以前是一张「逐词播放区间」表（每行两个可点改的时间戳 + 试听按钮）。
 *    随「点词播放改走微信 TTS」一起换掉了（2026-09）：正文里不再有时间戳、
 *    逐词音频也不存在，那张表没有数据可渲染了。
 * ⚠️ 词表是**派生数据**（由流水线按正文算出），这个台子**只展示、不改**：
 *    要改就改提示词/规则再整库重跑（pnpm content:regrade --apply）。
 */
function renderWordInfo(box, countEl, words, links) {
  if (countEl) countEl.textContent = String((words || []).length)
  box.textContent = ""
  if (!words || !words.length) {
    const li = document.createElement("li")
    li.className = "word-row muted tiny"
    li.textContent = "这条还没有词表（重新生成 / 重判一次就有了）。"
    box.appendChild(li)
    return
  }
  const STRESS = { 1: "重读", 0: "普通", "-1": "弱读" }
  words.forEach(function (w, i) {
    const li = document.createElement("li")
    li.className = "word-row"
    li.dataset.i = String(i)

    // 左列：单词 + 音标（音节单独一行，方便核对分拍对不对）
    const left = document.createElement("div")
    left.className = "wi-left"
    const text = document.createElement("b")
    text.className = "wi-text"
    text.textContent = w.text || ""
    left.appendChild(text)
    if (w.ipa) {
      const ipa = document.createElement("span")
      ipa.className = "wi-ipa"
      ipa.textContent = w.ipa
      left.appendChild(ipa)
    }
    if (Array.isArray(w.syllables) && w.syllables.length > 1) {
      const syl = document.createElement("span")
      syl.className = "wi-syl muted tiny"
      syl.textContent = w.syllables.join(" · ")
      left.appendChild(syl)
    }
    li.appendChild(left)

    // 中列：弱读 / 普通 / 重读
    const mid = document.createElement("div")
    mid.className = "wi-mid"
    const st = document.createElement("span")
    st.className = "wi-stress s" + String(w.stress)
    st.textContent = STRESS[String(w.stress)] || "?"
    mid.appendChild(st)
    li.appendChild(mid)

    // 右列：技巧（靠右）+ 编辑
    const right = document.createElement("div")
    right.className = "wi-right"
    const tip = document.createElement("span")
    tip.className = "wi-tip muted tiny"
    tip.textContent = [w.meaning ? "释义：" + w.meaning : "", w.tip || ""].filter(Boolean).join("；") || "—"
    right.appendChild(tip)
    const edit = document.createElement("button")
    edit.type = "button"
    edit.className = "edit-icon"
    edit.textContent = "✎"
    edit.title = "改这个词的音标 / 句重音 / 音节 / 释义 / 技巧"
    edit.addEventListener("click", function () { openWordDialog(i) })
    right.appendChild(edit)
    li.appendChild(right)

    box.appendChild(li)

    // ⭐ 连读技巧画在**两行之间** —— 它是两个词之间的关系，不是某一个词的属性
    const l = (links || [])[i]
    if (l) {
      const link = document.createElement("li")
      link.className = "link-row"
      link.textContent = "‿ " + l
      box.appendChild(link)
    }
  })
}

/* ============================ 改一个词的对话框 ============================ */

/**
 * ⭐ 打开「改这个词」对话框。
 *
 * ⚠️⚠️ 词表是流水线算出来的**派生数据**（音节/音标/句重音/技巧），但模型与规则都会出错 ——
 *    这是运营唯一能纠正它们的入口。改完和译文/难度一样：先攒进待提交，点底部「更新」才写盘。
 * ⚠️ `单词` 只读：它必须与正文切出来的那个词**一字不差**（下标要对齐评分引擎的逐词分数），
 *    改它就不是"改这个词的信息"而是"改正文"了（正文一改 id 就变）。
 */
function openWordDialog(i) {
  const w = state.detailWords[i]
  if (!w) return
  state.editWordIndex = i
  errBox("#wd-error", "")
  /**
   * ⚠️ 空字段**必须看起来是空的**：以前占位符写的是示例文案（"精致、考究（此句指格调）"），
   *    结果空值看起来像已经有值 —— 用户 2026-09 就是这么被误导的。
   *    现在占位符统一是「（空）」，字段含义写在标签旁边。
   */
  const weak = w.stress === -1
  $("#wd-hint").textContent =
    "第 " + (i + 1) + " 个词（下标必须与正文一致，所以单词本身不可改）" +
    (weak ? "；它是弱读的功能词，释义与技巧通常不必填" : "")
  $("#wd-text").value = w.text || ""
  $("#wd-ipa").value = w.ipa || ""
  $("#wd-stress").value = String(w.stress === undefined ? 0 : w.stress)
  $("#wd-syllables").value = (w.syllables || []).join(" ")
  $("#wd-meaning").value = w.meaning || ""
  $("#wd-tip").value = w.tip || ""
  $("#wd-dialog").showModal()
}

function saveWordDialog() {
  const i = state.editWordIndex
  const w = state.detailWords[i]
  if (!w) return
  const syllables = $("#wd-syllables").value.split(/\s+/).filter(Boolean)
  /**
   * ⚠️ 音节拼回来必须等于原词 —— 这是**不变量**（词表校验与 CI 都查它）。
   *    在这里就挡住，比存进文件再让 pnpm test 变红好：那时没人记得是谁改的。
   */
  if (syllables.join("") !== w.text) {
    errBox("#wd-error", "音节拼回来是「" + syllables.join("") + "」，原词是「" + w.text + "」——对不上")
    return
  }
  const next = state.detailWords.slice()
  next[i] = {
    text: w.text,
    stress: Number($("#wd-stress").value),
    syllables: syllables,
    ipa: $("#wd-ipa").value.trim(),
    meaning: $("#wd-meaning").value.trim(),
    tip: $("#wd-tip").value.trim(),
  }
  state.detailWords = next
  // ⭐ 与译文/难度共用一个「更新」按钮：词表也进待提交
  setPending("words", next)
  $("#wd-dialog").close()
  toast("已改「" + w.text + "」（点底部「更新」提交）")
}

$("#wd-cancel").addEventListener("click", function () { $("#wd-dialog").close() })
$("#wd-form").addEventListener("submit", function (e) { e.preventDefault(); saveWordDialog() })

/* ============================ 内容编辑抽屉 ============================ */

$("#ed-close").addEventListener("click", function () { closeEditor() })
$("#ed-split").addEventListener("click", function () { runSplit() })
$("#ed-ingest").addEventListener("click", function () { runIngest() })
$("#ed-publish").addEventListener("click", function () { publishSelected() })
$("#ed-toggle-all").addEventListener("click", function () { toggleAll("#ed-candidates") })
$("#ed-toggle-done").addEventListener("click", function () { toggleAll("#ed-ingested") })

/** 全选 / 全不选：只要还有没勾的就全勾上，否则全取消 */
function toggleAll(sel) {
  const boxes = [].slice.call(document.querySelectorAll(sel + " input[type=checkbox]:not(:disabled)"))
  const want = boxes.some(function (b) { return !b.checked })
  boxes.forEach(function (b) { b.checked = want })
}

/**
 * 云环境的提醒。
 *
 * ⚠️⚠️ 说清楚「哪些改动能生效」，因为**不生效的改动看起来完全正常**：
 *    2026-09 起**句子的真相在服务端的 `articles` 表**（拆成列，见 plan C13）——
 *    所以这里改的任何东西都是**立即生效**的，不再有"改了会被部署覆盖回去"这回事。
 *    ⚠️ 这条警告因此只在"连的是哪个环境"这个意义上还留着：确认你改的不是生产库。
 */
function renderEnvWarn() {
  const node = $("#ed-env-warn")
  if (state.env === "local") { node.hidden = true; return }
  node.hidden = false
  node.textContent =
    "⚠️ 当前是 " + state.env + "：这里的改动会**立刻写进那个环境的库**（句子的真相就在库里）。" +
    "改之前确认这是你要动的环境 —— 生产库没有撤销按钮。"
}

/** 只负责「把抽屉打开」；内容由 openCreate 准备（抽屉只用于新增） */
function openEditorShell() {
  $("#editor").hidden = false
  errBox("#ed-error", "")
  renderEnvWarn()
}

function closeEditor() {
  $("#editor").hidden = true
}

/**
 * ⭐ 抽屉是**批量入库**的三步：① 拆分 → ② 勾选/手改后生成 → ③ 勾选后发布。
 *
 * ⚠️ 三步刻意分开，不在一条龙里跑完：**TTS 是唯一按量花钱的一步**，
 *    要放在人看过「拆得对不对」之后（理由见 spec.md 第九节）。
 */
function openCreate() {
  state.editorMode = "create"
  $("#ed-title").textContent = "新增句子（批量）"
  $("#ed-text").value = ""
  $("#ed-log").textContent = ""
  $("#ed-log").hidden = true
  $("#ed-candidates").textContent = ""
  $("#ed-ingested").textContent = ""
  $("#ed-step2").hidden = true
  $("#ed-step3").hidden = true
  $("#ed-split").disabled = false
  openEditorShell()
  $("#ed-text").focus()
}

/**
 * ⚠️ 抽屉**只服务「新增句子」**（用户 2026-09 的决定）：
 *    编辑已经全部挪到句子详情页的行内编辑 + 一个「更新」按钮上，
 *    所以这里没有 openEdit。
 */

function parseTags(raw) {
  return String(raw || "")
    .split(/[,，、\s]+/)
    .map(function (s) { return s.trim() })
    .filter(Boolean)
    .slice(0, 8)
}

/**
 * ⚠️⚠️ 这里**曾经有一段"为什么排期不做在详情里"的说明** —— 2026-09 整段删掉了，
 *    因为**排期这个概念本身已经被删除**（用户定：删掉 schedules 表与接口，
 *    统一用 `/api/articles/today?uid=` 的 24 小时窗口 + 用户难度档推荐）。
 *    ⇒ 现在句子详情就是"这一句内容本身"，没有第二个层面的运营动作要解释。
 */


function logLine(msg) {
  const node = $("#ed-log")
  node.hidden = false
  node.textContent += (node.textContent ? "\n" : "") + msg
  node.scrollTop = node.scrollHeight
}

/** 轮询一个后台任务，把新增的日志打进面板；返回结束时的 job */
async function pollJob(jobId) {
  let seen = 0
  let lastStep = ""
  for (;;) {
    const job = await api("/api/jobs/" + jobId)
    if (Array.isArray(job.log)) {
      job.log.slice(seen).forEach(function (l) { logLine(l) })
      seen = job.log.length
    }
    if (job.status === "done") { logLine("✅ " + job.step); return job }
    if (job.status === "error") throw new Error(job.error || "任务失败")
    if (job.step && job.step !== lastStep) { logLine("… " + job.step); lastStep = job.step }
    await sleep(900)
  }
}

/** ⭐ ① 拆分 + 纠错（只调 LLM，不生成音频、不落盘） */
async function runSplit() {
  if (state.busy) return
  const text = $("#ed-text").value.trim()
  if (!text) { errBox("#ed-error", "先贴英文"); return }
  state.busy = true
  errBox("#ed-error", "")
  $("#ed-split").disabled = true
  $("#ed-log").textContent = ""
  $("#ed-log").hidden = false
  $("#ed-step2").hidden = true
  $("#ed-step3").hidden = true
  try {
    const start = await api("/api/split", { method: "POST", body: { text: text } })
    logLine("任务 " + start.jobId.slice(0, 8) + " 已开跑…")
    const job = await pollJob(start.jobId)
    renderCandidates(job.result)
  } catch (e) {
    errBox("#ed-error", e.message)
    logLine("❌ " + e.message)
  } finally {
    state.busy = false
    $("#ed-split").disabled = false
  }
}

/** 一条候选：勾选 + 正文（可改）+ 译文 + 三个判据分（档位实时算）+ 标签 + 那句话 */
function candidateRow(it) {
  const li = document.createElement("li")
  li.className = "cand"

  const head = document.createElement("div")
  head.className = "cand-head"
  const cb = document.createElement("input")
  cb.type = "checkbox"
  cb.className = "cand-check"
  // ⚠️ 已存在的默认**不勾**：它本来就会被跳过，勾上没有意义
  cb.checked = !it.exists
  head.appendChild(cb)
  const a = document.createElement("a")
  a.href = "/article/" + it.id
  a.className = "mono tiny"
  a.textContent = it.id
  head.appendChild(a)
  if (it.exists) {
    const b = document.createElement("span")
    b.className = "badge"
    b.textContent = "已存在 · 生成时跳过"
    head.appendChild(b)
  }
  /** ⭐ 不符合标准（没有共鸣标签 / 标签越界）：不可勾选、不生成 */
  if (it.rejected) {
    cb.checked = false
    cb.disabled = true
    const b = document.createElement("span")
    b.className = "badge"
    b.textContent = "不符合标准：" + (it.rejectReason || "没有共鸣点")
    head.appendChild(b)
  }
  li.appendChild(head)

  const text = document.createElement("textarea")
  text.rows = 2
  text.className = "cand-text"
  text.value = it.text
  li.appendChild(text)

  const tr = document.createElement("textarea")
  tr.rows = 2
  tr.className = "cand-tr"
  tr.value = it.translation || ""
  li.appendChild(tr)

  const row = document.createElement("div")
  row.className = "row"
  const mk = function (label, el) {
    const lb = document.createElement("label")
    lb.className = "block"
    lb.textContent = label
    lb.appendChild(el)
    return lb
  }
  /**
   * ⭐ 难度：一个下拉（A1..C2），由 LLM 直接给；界面上可改。
   *    ⚠️ 不再有"三个判据分"（2026-12-08 删除）。
   */
  const diffSel = levelSelect(it.difficulty || "B1")
  diffSel.className = "cand-diff"
  row.appendChild(mk("难度", diffSel))
  const tags = tagPickers(it.tags || [])
  row.appendChild(mk("标签", tags))
  /**
   * ⭐ 念法：一句自然语言指令（≤100 字符），英音/美音两个版本共用。
   *    ⚠️ 长度上限来自服务端（`/api/split` 的 instructionMax）。
   */
  const ins = document.createElement("input")
  ins.type = "text"
  ins.className = "cand-instruction"
  ins.maxLength = Number(state.instructionMax) || 100
  ins.value = it.instruction || ""
  ins.placeholder = "念法指令（≤100 字符）：Calm and warm, slight pause after 'days,'…"
  row.appendChild(mk("念法", ins))
  li.appendChild(row)

  const challenge = document.createElement("input")
  challenge.type = "text"
  challenge.className = "cand-challenge"
  // ⚠️ 18 字是**分享卡标题**的硬约束（拼上「朗读挑战:」后两行约 25 字）—— 界面上要看得见
  challenge.maxLength = 24
  challenge.value = it.challenge || ""
  challenge.placeholder = "挑战宣言（≤18 字，兼分享卡标题）：这句是真硬，母语者都读不顺"
  li.appendChild(challenge)

  const advice = document.createElement("input")
  advice.type = "text"
  advice.className = "cand-advice"
  // ⭐ 学习建议里的「朗读建议」那一条（tips[].kind === "reading"）
  const rt = (it.tips || []).filter(function (t) { return t && t.kind === "reading" })[0]
  advice.value = rt ? rt.text : ""
  advice.placeholder = "朗读建议（把挑战框小）：真难的就三点…攻下就一气呵成"
  li.appendChild(advice)

  const grammar = document.createElement("input")
  grammar.type = "text"
  grammar.className = "cand-grammar"
  // ⭐ 学习建议里的「语法建议」那一条（tips[].kind === "grammar"）
  const gt = (it.tips || []).filter(function (t) { return t && t.kind === "grammar" })[0]
  grammar.value = gt ? gt.text : ""
  grammar.placeholder = "语法建议（≤60 字）：Not only 放句首 ⇒ 主句倒装…"
  li.appendChild(grammar)

  /**
   * ⚠️⚠️ 候选整条挂回 DOM 节点上 —— 因为 **meanings 是模型给的、界面上不可编辑**，
   *    collectCandidates 读不回来（它只读 input 的 value）。
   *    以前那里写的是自由变量 `it`：**ReferenceError**，一点「生成」就炸
   *    （隐藏得深，因为不勾任何候选时根本走不到那行）。
   */
  li.candidate = it

  return li
}

function renderCandidates(result) {
  const items = (result && result.items) || []
  if (result && Number(result.instructionMax)) state.instructionMax = Number(result.instructionMax)
  const box = $("#ed-candidates")
  box.textContent = ""
  items.forEach(function (it) { box.appendChild(candidateRow(it)) })
  $("#ed-cand-count").textContent = String(items.length)
  const skip = items.filter(function (it) { return it.exists }).length
  $("#ed-skip-note").textContent = skip ? "其中 " + skip + " 条已存在，生成时会跳过（不花钱）" : ""
  $("#ed-step2").hidden = items.length === 0
  if (items.length === 0) errBox("#ed-error", "没拆出任何句子 —— 输入是英文吗？")
  else logLine("拆出 " + items.length + " 条，默认已勾选" + (skip ? "（" + skip + " 条已存在）" : ""))
}

/** 收集勾选的候选 —— **以界面上的文本为准**（人可能改过；服务端还会按 text 重算 id） */
function collectCandidates() {
  const out = []
  ;[].slice.call(document.querySelectorAll("#ed-candidates .cand")).forEach(function (li) {
    if (!li.querySelector(".cand-check").checked) return
    out.push({
      text: li.querySelector(".cand-text").value.trim(),
      translation: li.querySelector(".cand-tr").value.trim(),
      difficulty: li.querySelector(".cand-diff").value,
      tags: pickedTags(li),
      instruction: li.querySelector(".cand-instruction").value.trim() || null,
      challenge: li.querySelector(".cand-challenge").value.trim(),
      tips: (function (reading, grammar) {
        const out = []
        if (reading.trim()) out.push({ kind: "reading", text: reading.trim() })
        if (grammar.trim()) out.push({ kind: "grammar", text: grammar.trim() })
        return out
      })(li.querySelector(".cand-advice").value, li.querySelector(".cand-grammar").value),
      /**
       * ⭐ 句中释义**原样带回**：词表（音节/音标/重音/连读）由服务端按**最终正文**重算，
       *    只有释义是模型给的、重算不出来。少带它不会报错，但新句子会没有释义。
       */
      meanings: (li.candidate && li.candidate.meanings) || [],
    })
  })
  return out.filter(function (it) { return it.text !== "" })
}

/** ⭐ ② 生成入库（草稿）—— 服务端按「先落正文 → 再批量 TTS → 最后入库」跑 */
async function runIngest() {
  if (state.busy) return
  const items = collectCandidates()
  if (items.length === 0) { errBox("#ed-error", "先勾选至少一条"); return }
  state.busy = true
  errBox("#ed-error", "")
  $("#ed-ingest").disabled = true
  try {
    const start = await api("/api/ingest", { method: "POST", body: { items: items } })
    logLine("任务 " + start.jobId.slice(0, 8) + " 已开跑…")
    const job = await pollJob(start.jobId)
    renderIngested(job.result)
  } catch (e) {
    errBox("#ed-error", e.message)
    logLine("❌ " + e.message)
  } finally {
    state.busy = false
    $("#ed-ingest").disabled = false
  }
}

function ingestedRow(it) {
  const li = document.createElement("li")
  li.className = "done"
  li.setAttribute("data-id", it.id)
  const cb = document.createElement("input")
  cb.type = "checkbox"
  cb.className = "done-check"
  // ⚠️ 只有真入库的才能勾（跳过 / 失败的没什么可发布）
  cb.disabled = it.status !== "done"
  cb.checked = it.status === "done"
  li.appendChild(cb)
  const a = document.createElement("a")
  a.href = "/article/" + it.id
  a.className = "mono tiny"
  a.textContent = it.id
  li.appendChild(a)
  const st = document.createElement("span")
  st.className = "badge " + (it.status === "done" ? "draft" : "")
  st.textContent = it.status === "done" ? "草稿"
    : it.status === "skipped" ? "已存在 · 跳过" : "失败：" + (it.error || "未知")
  li.appendChild(st)
  const t = document.createElement("div")
  t.className = "en tiny"
  t.textContent = it.text
  li.appendChild(t)
  return li
}

function renderIngested(result) {
  const items = (result && result.items) || []
  const box = $("#ed-ingested")
  box.textContent = ""
  items.forEach(function (it) { box.appendChild(ingestedRow(it)) })
  const done = items.filter(function (x) { return x.status === "done" }).length
  $("#ed-done-count").textContent = String(done)
  $("#ed-step3").hidden = items.length === 0
  logLine("本次：" + done + " 条入库 · 跳过 " + (result.skipped || 0) +     " 条（已存在，省了生成）· 失败 " + (result.failed || 0) + " 条")
  loadList()
}

/** ⭐ ③ 批量发布（只改库里的发布位） */
async function publishSelected() {
  if (state.busy) return
  const ids = []
  ;[].slice.call(document.querySelectorAll("#ed-ingested .done")).forEach(function (li) {
    if (li.querySelector(".done-check").checked) ids.push(li.getAttribute("data-id"))
  })
  if (ids.length === 0) { errBox("#ed-error", "先勾选要发布的条目"); return }
  state.busy = true
  errBox("#ed-error", "")
  try {
    const r = await api("/api/publish", { method: "POST", body: { ids: ids } })
    const okList = r.results.filter(function (x) { return x.ok })
    const bad = r.results.filter(function (x) { return !x.ok })
    okList.forEach(function (x) {
      const li = document.querySelector('#ed-ingested .done[data-id="' + x.id + '"]')
      if (!li) return
      const st = li.querySelector(".badge")
      st.className = "badge live"
      st.textContent = "已发布"
      li.querySelector(".done-check").checked = false
    })
    logLine("发布：" + okList.length + " 条成功" + (bad.length ? "，" + bad.length + " 条失败：" +
      bad.map(function (b) { return b.id + "(" + b.error + ")" }).join("、") : ""))
    toast("已发布 " + okList.length + " 条")
    loadList()
  } catch (e) {
    errBox("#ed-error", e.message)
  } finally {
    state.busy = false
  }
}





/**
 * ⚠️⚠️ 这里**曾经有 redoAudio()**（详情页那个「重做标准音」按钮 →
 *    POST /api/articles/:id/audio）—— 用户 2026-09 要求去掉：
 *    那个动作当年是为了**修逐词切片的坏区间**才需要的，而逐词音频已经不存在了
 *    （点词走微信 TTS）；整句音频坏了，重跑 `pnpm content:audio` 或直接重新生成更干净。
 *    服务端那个接口（runRegenerateAudio）也一起删了。
 */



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
    delBtn.textContent = "移除"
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
  const msg = "移除这条本地待发布候选？\n\n" + String(rec.text || "").slice(0, 120) +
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
    toast("已移除本地待发布")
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
  try {
    const data = await api("/api/pending/publish", { method: "POST", body: { ids: ids, envs: envs } })
    const results = data.results || []
    const okList = results.filter(function (x) { return x.ok })
    const bad = results.filter(function (x) { return !x.ok })
    if (bad.length) {
      errBox("#pending-error", "部分失败：" + bad.map(function (x) {
        return x.id + " → " + x.mode + "：" + (x.error || "未知")
      }).join("；"))
      toast("发布完成：成功 " + okList.length + "，失败 " + bad.length, true)
    } else {
      toast("已发布 " + okList.length + " 项")
    }
    await loadPending()
  } catch (e) {
    errBox("#pending-error", e.message)
  } finally {
    state.busy = false
    renderPendingPublishState()
  }
}

$("#pending-refresh").addEventListener("click", function () { loadPending() })
$("#pending-all").addEventListener("change", function (ev) {
  const want = ev.target.checked
  document.querySelectorAll("#pending-rows .pending-check").forEach(function (cb) { cb.checked = want })
  renderPendingPublishState()
})
$("#pending-publish").addEventListener("click", function () { publishPendingSelected() })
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

/* ============================ 管理员账号 ============================ */

function renderAccount() {
  $("#acc-user").textContent = state.user || "—"
  $("#acc-env").textContent = ENV_LABEL[state.env] || state.env
  renderEnvStatus()
}

/* ============================ 启动 ============================ */

async function boot() {
  let s = null
  try { s = await api("/api/session") } catch (e) { s = null }
  if (s && s.authed) {
    state.authed = true
    state.user = s.user
    state.env = s.env
    // 归一化：/ 也当 /articles（列表是首页）
    if (location.pathname === "/") history.replaceState({}, "", "/articles")
    renderAuth()
    await afterLogin()
  } else {
    renderAuth()
    await loadLoginEnvs()
  }
}

boot()
