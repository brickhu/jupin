#!/usr/bin/env node
/** 从 manifest.json 生成三维度盲评页：标准度 / 精准度 / 流利度，各 1–10 分。 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
const items = manifest.items.map((it) => ({
  n: it.index,
  id: it.submissionId,
  text: it.referenceText,
  audio: it.audioFile,
}))
const data = JSON.stringify(items).replace(/</g, '\\u003c')

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>盲听三维度 · System One × 讯飞 pilot</title>
<style>
  :root { color-scheme: dark; --bg:#0b0f14; --card:#121a24; --muted:#8b98a8; --text:#e7eef7; --line:#263241; --accent:#ffd166; --accent2:#60a5fa; --good:#86efac; }
  * { box-sizing: border-box; }
  html,body { margin:0; padding:0; background:var(--bg); color:var(--text); font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif; }
  .wrap { max-width:820px; margin:0 auto; padding:32px 20px 64px; }
  h1 { font-size:28px; line-height:1.25; margin:0 0 8px; letter-spacing:-.02em; }
  .sub { color:var(--muted); margin:0 0 24px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:22px; }
  .hint { color:var(--muted); font-size:14px; }
  .row { display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
  input[type=text] { background:#0b1119; color:var(--text); border:1px solid var(--line); border-radius:10px; padding:10px 12px; font:inherit; min-width:180px; }
  button { font:inherit; border:1px solid var(--line); background:#1a2633; color:var(--text); border-radius:10px; padding:9px 16px; cursor:pointer; }
  button:hover:not(:disabled) { border-color:#51657c; }
  button:disabled { opacity:.35; cursor:not-allowed; }
  button.primary { background:var(--accent); border-color:var(--accent); color:#1b1400; font-weight:700; }
  .topline { display:flex; justify-content:space-between; align-items:center; color:var(--muted); font-size:14px; }
  .bar { height:5px; border-radius:99px; background:#1b2634; overflow:hidden; margin:8px 0 20px; }
  .bar > i { display:block; height:100%; width:0; background:linear-gradient(90deg,var(--accent2),var(--accent)); transition:width .25s; }
  .ref { font-size:22px; line-height:1.45; letter-spacing:-.01em; margin:0 0 12px; }
  audio { width:100%; margin:2px 0 16px; }
  .dims { display:flex; flex-direction:column; gap:16px; }
  .dim { border-top:1px solid var(--line); padding-top:14px; }
  .dim-head { display:flex; align-items:baseline; gap:10px; flex-wrap:wrap; }
  .dim-name { font-size:20px; font-weight:800; letter-spacing:.01em; }
  .dim-hint { color:var(--muted); font-size:14px; }
  .scale { display:grid; grid-template-columns:repeat(10,1fr); gap:6px; margin-top:10px; }
  .scale button { padding:10px 0; text-align:center; font-variant-numeric:tabular-nums; }
  .scale button.on { background:var(--accent); color:#1b1400; border-color:var(--accent); font-weight:800; }
  .dim-ends { display:flex; justify-content:space-between; color:var(--muted); font-size:12px; margin-top:4px; }
  .nav { display:flex; justify-content:space-between; gap:12px; margin-top:22px; }
  .defs { display:grid; grid-template-columns:1fr 1fr 1fr; gap:10px; margin:18px 0; }
  .def { background:#0b1119; border:1px solid var(--line); border-radius:12px; padding:12px; }
  .def b { display:block; font-size:17px; margin-bottom:2px; }
  .def span { color:var(--muted); font-size:13px; line-height:1.5; display:block; }
  .legend { display:flex; justify-content:space-between; color:var(--muted); font-size:13px; margin:8px 0 20px; }
  .export { width:100%; min-height:160px; background:#0b1119; color:var(--text); border:1px solid var(--line); border-radius:10px; padding:12px; font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace; }
  [hidden] { display:none !important; }
  .warn { border-left:3px solid var(--accent); padding:8px 12px; background:#1a1b12; color:#d7d0b0; border-radius:0 8px 8px 0; font-size:14px; }
  .need { color:var(--muted); font-size:13px; margin:10px 0 0; }
  @media (max-width:640px) { .defs { grid-template-columns:1fr; } .scale { gap:4px; } .scale button { padding:9px 0; font-size:14px; } }
</style>
</head>
<body>
<div class="wrap">
  <h1>盲听：三个维度分开打分</h1>
  <p class="sub">System One × 讯飞 · 口语评分替换 pilot · 24 段 × 3 维 · 约 8–10 分钟</p>

  <section id="start" class="card">
    <p style="margin-top:0">每段录音打三个<b>独立</b>的 1–10 分。不要把它们合成一个印象分；哪一维只看哪一维。</p>
    <div class="defs">
      <div class="def"><b>标准度</b><span>这段声音和母语者的标准发音差距有多大。看口音、元音辅音质感、重音、语调、节奏。</span></div>
      <div class="def"><b>精准度</b><span>每一个单词的发音是否精确。看每个词的音有没有发对、词重音有没有读对。</span></div>
      <div class="def"><b>流利度</b><span>有没有结巴、卡顿、重来、犹豫。只看顺不顺，不管发音准不准。</span></div>
    </div>
    <div class="legend"><span>每维 1 · 最差</span><span>10 · 最好</span></div>
    <p class="hint">口音本身不要扣精准度，读错词也不要扣流利度。可以重听、回看，按第一印象独立打三个分即可。</p>
    <div class="warn">盲评：这个页面里没有讯飞分、System One 分，也没有说话人名字。请不要去翻 manifest.json 或结果文件。</div>
    <div class="row" style="margin-top:20px">
      <label for="rater">评审代号</label>
      <input id="rater" type="text" value="rater-1" autocomplete="off">
      <button id="startBtn" class="primary">开始 / 继续</button>
    </div>
    <p id="savedHint" class="hint"></p>
  </section>

  <section id="task" class="card" hidden>
    <div class="topline"><span id="count">1 / 24</span><span id="rated">三维已评 0 / 24</span></div>
    <div class="bar"><i id="barFill"></i></div>
    <p class="ref" id="ref"></p>
    <audio id="audio" controls preload="metadata"></audio>
    <div class="dims">
      <div class="dim" data-dim="standard">
        <div class="dim-head"><span class="dim-name">标准度</span><span class="dim-hint">和母语者标准发音的差距</span></div>
        <div class="scale" id="scale-standard"></div>
        <div class="dim-ends"><span>1 · 完全不像</span><span>10 · 和母语者一样</span></div>
      </div>
      <div class="dim" data-dim="accuracy">
        <div class="dim-head"><span class="dim-name">精准度</span><span class="dim-hint">每个单词的发音是否精确</span></div>
        <div class="scale" id="scale-accuracy"></div>
        <div class="dim-ends"><span>1 · 很多词读错</span><span>10 · 每个词都读准</span></div>
      </div>
      <div class="dim" data-dim="fluency">
        <div class="dim-head"><span class="dim-name">流利度</span><span class="dim-hint">有没有结巴、卡顿、重来</span></div>
        <div class="scale" id="scale-fluency"></div>
        <div class="dim-ends"><span>1 · 几乎读不下去</span><span>10 · 完全顺畅</span></div>
      </div>
    </div>
    <p id="need" class="need"></p>
    <div class="nav">
      <button id="prev">上一段</button>
      <button id="next" class="primary">下一段</button>
    </div>
  </section>

  <section id="done" class="card" hidden>
    <h2>三维打分完成 🎉</h2>
    <p class="hint">把下面的结果保存为文件（下载或复制都可以），交给评测脚本汇总。</p>
    <div class="row" style="margin:14px 0">
      <button id="download" class="primary">下载结果 JSON</button>
      <button id="toggleOut">显示 / 复制 JSON</button>
      <button id="back">回到打分</button>
    </div>
    <textarea id="out" class="export" hidden readonly></textarea>
  </section>
</div>
<script>
const ITEMS = ${data};
const DIMS = ['standard', 'accuracy', 'fluency'];
const DIM_LABEL = { standard: '标准度', accuracy: '精准度', fluency: '流利度' };
const LS_PREFIX = 'system-one-xfyun-pilot-2026-12-25.dims.';
const LAST_RATER = 'system-one-xfyun-pilot.dims.last-rater';
const $ = (id) => document.getElementById(id);
let rater = '';
let i = 0;
let ratings = {};
let storageOk = true;
const memoryStore = {};

function lsKey() { return LS_PREFIX + rater; }
function lsGet(k) {
  try { return window.localStorage.getItem(k); } catch { storageOk = false; return memoryStore[k] ?? null; }
}
function lsSet(k, v) {
  memoryStore[k] = v;
  try { window.localStorage.setItem(k, v); } catch { storageOk = false; }
}
function showStorageState() {
  if (!storageOk) $('savedHint').textContent = '这个浏览环境不许页面本地存储：刷新会丢分。先把 24 段打完，点“下载结果 JSON”保存；最好换 Chrome 或 Safari 打开。';
}
function load() {
  try { return JSON.parse(lsGet(lsKey()) || 'null') || {}; } catch { return {}; }
}
function save() {
  lsSet(lsKey(), JSON.stringify(ratings));
  lsSet(LAST_RATER, rater);
  showStorageState();
}
function complete(id) {
  const r = ratings[id];
  return !!r && DIMS.every((d) => Number.isFinite(r[d]));
}
function ratedCount() { return ITEMS.filter((it) => complete(it.id)).length; }
function render() {
  const it = ITEMS[i];
  $('count').textContent = (i + 1) + ' / ' + ITEMS.length;
  $('rated').textContent = '三维已评 ' + ratedCount() + ' / ' + ITEMS.length;
  $('barFill').style.width = (ratedCount() / ITEMS.length * 100) + '%';
  $('ref').textContent = it.text;
  $('audio').src = it.audio;
  for (const d of DIMS) {
    const cur = ratings[it.id] && ratings[it.id][d];
    [...$('scale-' + d).children].forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === cur));
  }
  $('next').disabled = !complete(it.id);
  $('next').textContent = i === ITEMS.length - 1 ? '完成' : '下一段';
  $('prev').disabled = i === 0;
  $('need').textContent = complete(it.id) ? '' : '还没选完：' + DIMS.filter((d) => !(ratings[it.id] && Number.isFinite(ratings[it.id][d]))).map((d) => DIM_LABEL[d]).join(' / ');
  $('audio').load();
}
function showTask() { $('start').hidden = true; $('done').hidden = true; $('task').hidden = false; render(); }
function showDone() {
  $('task').hidden = true; $('start').hidden = true; $('done').hidden = false;
  $('out').value = JSON.stringify(exported(), null, 2);
}
function exported() {
  return { kind: 'dimensions-v2', name: 'system-one-xfyun-pilot-2026-12-25', rater, exportedAt: new Date().toISOString(), ratings };
}
for (const d of DIMS) {
  for (let v = 1; v <= 10; v++) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = String(v); b.dataset.v = String(v);
    b.onclick = () => {
      const id = ITEMS[i].id;
      ratings[id] = ratings[id] || {};
      ratings[id][d] = v;
      ratings[id].updatedAt = new Date().toISOString();
      save(); render();
    };
    $('scale-' + d).append(b);
  }
}
$('startBtn').onclick = () => {
  try {
    rater = ($('rater').value || '').trim() || 'rater-1';
    lsSet(LAST_RATER, rater);
    ratings = load();
    i = ITEMS.findIndex((it) => !complete(it.id));
    if (i < 0) i = 0;
    showStorageState();
    showTask();
  } catch (err) {
    $('savedHint').textContent = '页面脚本出错：' + (err && err.message ? err.message : err) + '。请换 Chrome/Safari 打开，或把这个错误告诉我。';
  }
};
$('prev').onclick = () => { if (i > 0) { i--; $('audio').pause(); render(); } };
$('next').onclick = () => {
  if (i < ITEMS.length - 1) { i++; $('audio').pause(); render(); }
  else showDone();
};
$('back').onclick = () => showTask();
$('toggleOut').onclick = () => { $('out').hidden = !$('out').hidden; if (!$('out').hidden) $('out').select(); };
$('download').onclick = () => {
  $('out').value = JSON.stringify(exported(), null, 2);
  const blob = new Blob([$('out').value], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'ratings-dims-' + rater + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
{ const last = lsGet(LAST_RATER); if (last) $('rater').value = last; }
</script>
</body>
</html>
`

writeFileSync(join(dir, 'blind-listen-3d.html'), html)
console.log('wrote blind-listen-3d.html,', items.length, 'items ×', 3, 'dimensions')
