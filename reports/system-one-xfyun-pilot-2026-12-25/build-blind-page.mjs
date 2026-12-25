#!/usr/bin/env node
/** 从 manifest.json 生成盲听打分页：只放编号 / 原文 / 音频，不放任何引擎分或用户名。 */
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
<title>盲听评分 · System One × 讯飞 pilot</title>
<style>
  :root { color-scheme: dark; --bg:#0b0f14; --card:#121a24; --muted:#8b98a8; --text:#e7eef7; --line:#263241; --accent:#ffd166; --accent2:#60a5fa; }
  * { box-sizing: border-box; }
  html,body { margin:0; padding:0; background:var(--bg); color:var(--text); font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif; }
  .wrap { max-width:760px; margin:0 auto; padding:32px 20px 64px; }
  h1 { font-size:28px; line-height:1.25; margin:0 0 8px; letter-spacing:-.02em; }
  .sub { color:var(--muted); margin:0 0 24px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:22px; }
  .hint { color:var(--muted); font-size:14px; }
  .row { display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
  input[type=text] { background:#0b1119; color:var(--text); border:1px solid var(--line); border-radius:10px; padding:10px 12px; font:inherit; min-width:180px; }
  button { font:inherit; border:1px solid var(--line); background:#1a2633; color:var(--text); border-radius:10px; padding:10px 18px; cursor:pointer; }
  button:hover:not(:disabled) { border-color:#51657c; }
  button:disabled { opacity:.35; cursor:not-allowed; }
  button.primary { background:var(--accent); border-color:var(--accent); color:#1b1400; font-weight:700; }
  .topline { display:flex; justify-content:space-between; align-items:center; color:var(--muted); font-size:14px; }
  .bar { height:5px; border-radius:99px; background:#1b2634; overflow:hidden; margin:8px 0 20px; }
  .bar > i { display:block; height:100%; width:0; background:linear-gradient(90deg,var(--accent2),var(--accent)); transition:width .25s; }
  .ref { font-size:22px; line-height:1.45; letter-spacing:-.01em; margin:0 0 16px; }
  audio { width:100%; margin:4px 0 20px; }
  .q { font-weight:700; margin:0 0 8px; }
  .scale { display:grid; grid-template-columns:repeat(10,1fr); gap:6px; }
  .scale button { padding:12px 0; text-align:center; font-variant-numeric:tabular-nums; }
  .scale button.on { background:var(--accent); color:#1b1400; border-color:var(--accent); font-weight:800; }
  .legend { display:flex; justify-content:space-between; color:var(--muted); font-size:13px; margin:8px 0 20px; }
  .nav { display:flex; justify-content:space-between; gap:12px; }
  .kv { color:var(--muted); font-size:14px; }
  .export { width:100%; min-height:160px; background:#0b1119; color:var(--text); border:1px solid var(--line); border-radius:10px; padding:12px; font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace; }
  a { color:var(--accent2); }
  [hidden] { display:none !important; }
  .warn { border-left:3px solid var(--accent); padding:8px 12px; background:#1a1b12; color:#d7d0b0; border-radius:0 8px 8px 0; font-size:14px; }
</style>
</head>
<body>
<div class="wrap">
  <h1>盲听：给这些朗读打分</h1>
  <p class="sub">System One × 讯飞 · 口语评分替换 pilot · 24 段 · 约 5 分钟</p>

  <section id="start" class="card">
    <p>每段录音只问一件事：<b>这段朗读整体读得怎么样？</b>按 1–10 打分。</p>
    <div class="legend"><span>1 · 最差，几乎读不下来</span><span>10 · 像母语者一样自然</span></div>
    <p class="hint">评分只看读音准不准、顺不顺、节奏语调自然不自然；不因说话人身份或口音本身扣分，也忽略录音里的轻微底噪。可以重听，按第一印象打分即可。</p>
    <div class="warn">盲评：这个页面里没有讯飞分、System One 分，也没有说话人名字。请不要去翻 manifest.json 或结果文件。</div>
    <div class="row" style="margin-top:20px">
      <label for="rater">评审代号</label>
      <input id="rater" type="text" value="rater-1" autocomplete="off">
      <button id="startBtn" class="primary">开始 / 继续</button>
    </div>
    <p id="savedHint" class="hint"></p>
  </section>

  <section id="task" class="card" hidden>
    <div class="topline"><span id="count">1 / 24</span><span id="rated">已评 0 / 24</span></div>
    <div class="bar"><i id="barFill"></i></div>
    <p class="ref" id="ref"></p>
    <audio id="audio" controls preload="metadata"></audio>
    <p class="q">这段朗读整体读得怎么样？</p>
    <div id="scale" class="scale"></div>
    <div class="legend"><span>1 · 几乎读不下来</span><span>5 · 能听懂，问题明显</span><span>10 · 母语感</span></div>
    <div class="nav">
      <button id="prev">上一段</button>
      <button id="next" class="primary">下一段</button>
    </div>
  </section>

  <section id="done" class="card" hidden>
    <h2>打分完成 🎉</h2>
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
const LS_PREFIX = 'system-one-xfyun-pilot-2026-12-25.';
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
  if (!storageOk) {
    $('savedHint').textContent = '这个浏览环境不许页面本地存储：刷新会丢分。先把 24 段打完，点“下载结果 JSON”/复制结果；最好换 Chrome 或 Safari 打开。';
  }
}
function load() {
  try { return JSON.parse(lsGet(lsKey()) || 'null') || {}; } catch { return {}; }
}
function save() {
  lsSet(lsKey(), JSON.stringify(ratings));
  lsSet('system-one-xfyun-pilot.last-rater', rater);
  showStorageState();
}
function ratedCount() { return Object.keys(ratings).filter(k => Number.isFinite(ratings[k] && ratings[k].rating)).length; }
function render() {
  const it = ITEMS[i];
  $('count').textContent = (i + 1) + ' / ' + ITEMS.length;
  $('rated').textContent = '已评 ' + ratedCount() + ' / ' + ITEMS.length;
  $('barFill').style.width = (ratedCount() / ITEMS.length * 100) + '%';
  $('ref').textContent = it.text;
  $('audio').src = it.audio;
  const r = ratings[it.id] && ratings[it.id].rating;
  [...$('scale').children].forEach(b => b.classList.toggle('on', Number(b.dataset.v) === r));
  $('next').textContent = i === ITEMS.length - 1 ? '完成' : '下一段';
  $('next').disabled = !Number.isFinite(r);
  $('prev').disabled = i === 0;
  $('audio').load();
}
function showTask() {
  $('start').hidden = true; $('done').hidden = true; $('task').hidden = false;
  render();
}
function showDone() {
  $('task').hidden = true; $('start').hidden = true; $('done').hidden = false;
  $('out').value = JSON.stringify(exported(), null, 2);
}
function exported() {
  return { name: 'system-one-xfyun-pilot-2026-12-25', rater, exportedAt: new Date().toISOString(), ratings };
}
for (let v = 1; v <= 10; v++) {
  const b = document.createElement('button');
  b.textContent = String(v); b.dataset.v = String(v); b.type = 'button';
  b.onclick = () => {
    const id = ITEMS[i].id;
    ratings[id] = { rating: v, updatedAt: new Date().toISOString() };
    save(); render();
  };
  $('scale').append(b);
}
$('startBtn').onclick = () => {
  try {
    rater = ($('rater').value || '').trim() || 'rater-1';
    lsSet('system-one-xfyun-pilot.last-rater', rater);
    ratings = load();
    i = ITEMS.findIndex(it => !ratings[it.id] || !Number.isFinite(ratings[it.id].rating));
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
  a.download = 'ratings-' + rater + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
document.addEventListener('keydown', (e) => {
  if ($('task').hidden || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (e.key >= '1' && e.key <= '9') { const b = [...$('scale').children].find(x => x.dataset.v === e.key); if (b) b.click(); }
  if (e.key === '0') { const b = [...$('scale').children].find(x => x.dataset.v === '10'); if (b) b.click(); }
  if (e.key === 'ArrowRight' && !$('next').disabled) $('next').click();
  if (e.key === 'ArrowLeft' && !$('prev').disabled) $('prev').click();
});
{ const last = lsGet('system-one-xfyun-pilot.last-rater'); if (last) $('rater').value = last; }
</script>
</body>
</html>
`

writeFileSync(join(dir, 'blind-listen.html'), html)
console.log('wrote blind-listen.html,', items.length, 'items')
