import json, html, os, re, difflib, datetime, base64
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.abspath(__file__))
man = json.load(open(os.path.join(ROOT, 'data/manifest.json')))['items']
asr_by_index = {x['index']: x for x in json.load(open(os.path.join(ROOT, 'data/qwen-asr.json')))}
TOKEN_RE = re.compile(r"[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*")


def tok_spans(s):
    return [(m.group(0).lower().replace('’', "'"), m.span()) for m in TOKEN_RE.finditer(s)]


def compare(ref, hyp):
    rt = [t for t, _ in tok_spans(ref)]
    ht = [t for t, _ in tok_spans(hyp)]
    sm = difflib.SequenceMatcher(None, rt, ht)
    ops = []
    bad = [False] * len(ht)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == 'equal':
            continue
        for k in range(j1, j2):
            bad[k] = True
        ops.append({'tag': tag, 'ref': rt[i1:i2], 'asr': ht[j1:j2]})
    return ops, bad, len(rt), len(ht)


def mark_asr(hyp, bad):
    spans = tok_spans(hyp)
    out = []
    pos = 0
    for k, (_, (a, b)) in enumerate(spans):
        out.append(html.escape(hyp[pos:a]))
        piece = html.escape(hyp[a:b])
        out.append(f'<mark>{piece}</mark>' if bad[k] else piece)
        pos = b
    out.append(html.escape(hyp[pos:]))
    return ''.join(out)


def fmt_time(iso):
    d = datetime.datetime.fromisoformat(iso.replace('Z', '+00:00')).astimezone(ZoneInfo('Asia/Shanghai'))
    return d.strftime('%Y-%m-%d %H:%M')


def fmt_op(o):
    if o['tag'] == 'replace':
        return f'<span class="op replace">原文 “{html.escape(" ".join(o["ref"]))}” → ASR “{html.escape(" ".join(o["asr"]))}”</span>'
    if o['tag'] == 'insert':
        return f'<span class="op insert">ASR 多出 “{html.escape(" ".join(o["asr"]))}”</span>'
    if o['tag'] == 'delete':
        return f'<span class="op delete">原文 “{html.escape(" ".join(o["ref"]))}” 没有出现在转写里</span>'
    return ''


items = []
for it in man:
    i = it['index']
    a = asr_by_index[i]
    ops, bad, nref, nhyp = compare(it['text'], a['text'])
    items.append({**it, 'asr': a['text'], 'requestSeconds': a['requestSeconds'], 'ops': ops, 'bad': bad,
                  'nref': nref, 'nhyp': nhyp, 'diffCount': len(ops), 'same': len(ops) == 0})
n_same = sum(1 for x in items if x['same'])
n_diff = len(items) - n_same
total_ms = sum(x['bestDurationMs'] for x in items)
avg_req = sum(x['requestSeconds'] for x in items) / len(items)

cards = []
for x in items:
    i = x['index']
    diff_block = ''
    if x['same']:
        diff_block = '<div class="okline">词级一致 <span class="muted">（忽略大小写 / 标点）</span></div>'
    else:
        diff_block = '<div class="difflist"><b>词级差异</b>' + ''.join(fmt_op(o) for o in x['ops']) + '</div>'
    score = x['bestScore']
    audio_uri = 'data:audio/mpeg;base64,' + base64.b64encode(open(os.path.join(ROOT, x['audioFile']), 'rb').read()).decode()
    card_cls = 'card diffcard' if not x['same'] else 'card'
    cards.append(f'''
    <article class="{card_cls}" id="item-{i}">
      <header class="cardhead">
        <div class="num">{i:02d}</div>
        <div class="headmain">
          <div class="meta"><span>{fmt_time(x['lastAt'])}</span><span>dev 原分 <b>{score:.2f}</b></span><span>{x['attempts']} 次尝试 · 取最佳</span><span>{x['bestDurationMs']/1000:.2f}s</span></div>
          <h2>{html.escape(x['text'])}</h2>
        </div>
        <div class="badge {'badge-same' if x['same'] else 'badge-diff'}">{'一致' if x['same'] else f'{x["diffCount"]} 处差异'}</div>
      </header>
      <audio controls preload="auto" src="{audio_uri}"></audio>
      <div class="audionote">音频已内嵌在本页，可直接点播放 · dev 被采纳录音 · article <span class="mono">{x['articleId']}</span></div>
      <div class="twocol">
        <div class="col"><div class="label">原文</div><div class="reftext">{html.escape(x['text'])}</div></div>
        <div class="col"><div class="label">Qwen3-ASR 听写</div><div class="asrtext">{mark_asr(x['asr'], x['bad'])}</div></div>
      </div>
      {diff_block}
    </article>''')

card_html = ''.join(cards)

css = '''
:root{--bg:#f6f3ed;--card:#fffdf8;--ink:#1f2b2a;--muted:#68736f;--line:#e5ddce;--teal:#0f766e;--red:#ab2f20;--amber:#995c0a}
*{box-sizing:border-box} body{margin:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;line-height:1.6;font-size:15px}
.page{max-width:1080px;margin:0 auto;padding:32px 20px 80px}
.eyebrow{font-size:12px;letter-spacing:.14em;color:var(--teal);font-weight:700;margin:0 0 8px}
h1{font-size:31px;line-height:1.25;margin:0 0 12px;letter-spacing:-.02em}
h2{font-size:17px;line-height:1.5;margin:4px 0 0;font-weight:650}
.lede{color:#43504d;font-size:15px;max-width:880px;margin:0 0 18px}
.metarow{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:22px}
.pill{display:inline-block;background:#eef3f0;border:1px solid #d9e3dd;border-radius:999px;padding:2px 11px;font-size:12px;color:#34524c}
.pill.amber{background:#fff6e3;border-color:#f0dfab;color:#8a5a06}
.summary{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 18px;margin:0 0 24px;font-size:13.5px}
.summary b{color:var(--teal)}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:18px 22px 16px;margin:16px 0}
.card.diffcard{border-color:#e0cfa6}
.cardhead{display:flex;gap:14px;align-items:flex-start}
.num{font-size:26px;font-weight:800;color:var(--teal);line-height:1.1;min-width:44px;font-variant-numeric:tabular-nums}
.headmain{min-width:0;flex:1}
.meta{display:flex;flex-wrap:wrap;gap:12px;font-size:12.5px;color:var(--muted);margin:0 0 3px}
.meta b{color:var(--ink)}
.badge{flex:0 0 auto;font-size:12px;border-radius:999px;padding:2px 10px;font-weight:650}
.badge-same{background:#e9f3ee;color:#2f6a45}
.badge-diff{background:#fff0dc;color:#8a5a06}
audio{width:100%;height:36px;margin:12px 0 2px}
.audionote{font-size:12px;color:var(--muted);margin-bottom:12px}
a{color:var(--teal)}
.twocol{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.col{background:#f7f4ed;border:1px solid #ece5d7;border-radius:8px;padding:10px 12px}
.label{font-size:11px;letter-spacing:.08em;color:var(--muted);margin-bottom:3px}
.reftext,.asrtext{font-family:Georgia,"Times New Roman",serif;font-size:19px;line-height:1.5}
.asrtext mark{background:#fbe2d2;color:#9a3d16;padding:0 3px;border-radius:3px}
.okline{margin-top:9px;font-size:12.5px;color:#2f6a45;font-weight:650}
.difflist{margin-top:10px;padding-top:8px;border-top:1px dashed var(--line);font-size:12.5px;display:flex;flex-wrap:wrap;gap:6px;align-items:baseline}
.difflist b{flex:0 0 auto;color:#8a5a06}
.op{display:inline-block;border-radius:5px;padding:1px 7px;margin:1px 0;background:#fff0dc;color:#8a4f00}
.op.insert{background:#fbe9e4;color:#9a3d16}
.op.delete{background:#fbe9e4;color:#9a3d16}
.note{background:#f1f6f3;border:1px solid #d7e6de;border-radius:10px;padding:14px 18px;font-size:13px;margin:18px 0 0}
.note b{color:var(--teal)}
.note p{margin:4px 0}
.muted{color:var(--muted)} .mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px}
.foot{font-size:12px;color:var(--muted);margin-top:22px}
@media(max-width:760px){.page{padding:22px 14px 60px}h1{font-size:25px}.twocol{grid-template-columns:1fr}.card{padding:16px 14px}.num{font-size:22px;min-width:37px}.reftext,.asrtext{font-size:17.5px}}
'''
htmlpage = f'''<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>fei · dev 10 条语音 · Qwen3-ASR 听写</title><style>{css}</style></head>
<body><main class="page">
<p class="eyebrow">DEV · fei · 2026-12-22 · Qwen3-ASR 听写</p>
<h1>fei 的 10 条语音，原声 + Qwen3-ASR 听写</h1>
<p class="lede">按 fei 在 dev 的参与记录（<span class="mono">GET /api/user/participations</span>）按最新参与时间倒序，取最近 10 篇；每篇用当前被采纳（最高分）的那一条录音。10 段音频只交给 <code>qwen3-asr-flash</code> 听写（mp3 + language=en，不喂原文、不喂提示词），下面把原声和听写结果放在一起。</p>
<div class="metarow"><span class="pill">fei · dev userId 1</span><span class="pill">最近 10 篇参与</span><span class="pill">10 段最佳录音 · 共 {total_ms/1000:.1f}s</span><span class="pill">qwen3-asr-flash · 每次 {min(x['requestSeconds'] for x in items):.2f}–{max(x['requestSeconds'] for x in items):.2f}s</span></div>
<div class="summary"><b>{n_same}/10 段</b>的词级转写与原句一致（忽略大小写/标点）；<b>{n_diff} 段有词级差异</b>（第 {', '.join(str(x['index']) for x in items if not x['same'])} 条，下面用橙色标出）。这 10 条是按“最近参与”选的，不是随机抽样；dev 原分只用于标注这段录音当时得的成绩。</div>
{card_html}
<div class="note">
<p><b>读法：</b>“词级差异”是把 ASR 转写和原文做逐词对齐后的差异（原文 → ASR），不是“用户读错了”。例如 #4 的 <code>Yet → Yes</code> 很可能是 ASR 自己听错；#1、#8 的整段听写偏差也可能是 ASR 受口音/语速影响，或确实有发音问题，需要回听原声才能确认。</p>
<p><b>反过来也不成立：</b>转写文本与原文一致，只能说明 ASR 最后写对了词，不代表每个音素都读得准。要判“读得准不准”，应回到音素/音节级评测或人工盲听。</p>
</div>
<p class="foot">本页音频全部以 data URI 内嵌，不依赖旁边的音频文件。逐条数据：<a href="data/manifest.json">data/manifest.json</a>（选中录音与原文）· <a href="data/qwen-asr.json">data/qwen-asr.json</a>（Qwen3-ASR 原始响应）· 每条 <span class="mono">data/qwen-asr-XX.json</span> 也有单独响应。生成时间 {datetime.datetime.now().astimezone().isoformat(timespec='seconds')}。</p>
</main></body></html>'''
open(os.path.join(ROOT, 'index.html'), 'w').write(htmlpage)
print('wrote', len(htmlpage), 'bytes;', n_same, 'same,', n_diff, 'diff; total_s', total_ms/1000, 'avg req', round(avg_req,2))
for x in items:
    print(f"#{x['index']:02d} score={x['bestScore']:.2f} dur={x['bestDurationMs']} diff={x['diffCount']} {x['ops']}")
