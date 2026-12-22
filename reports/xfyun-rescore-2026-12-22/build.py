import json, html, os, datetime, re

ROOT = os.path.dirname(os.path.abspath(__file__))
NOISE = {'sil', 'silv', 'fil'}
r1 = lambda x: round(x + 1e-9, 1)
r2 = lambda x: round(x + 1e-9, 2)

snap = json.load(open(os.path.join(ROOT, 'data/participation-snapshot.json')))
article = json.load(open(os.path.join(ROOT, 'data/article.json')))['data']
ref_tokens = re.findall(r"[a-z0-9']+", article['text'].lower())
participants = []

for old in snap['participants']:
    rank = old['rank']
    rec = json.load(open(os.path.join(ROOT, f'data/participant-{rank}.json')))
    res = rec['result']
    d = res['dimensions']
    pitch = rec['pitch']['score']
    repair_path = os.path.join(ROOT, f'data/omission-repair-participant-{rank}.json')
    repair = json.load(open(repair_path)) if os.path.exists(repair_path) else None
    fixed = {int(f['index']) for f in (repair or {}).get('fixed', [])}
    words = [(wi, w) for wi, w in enumerate(res['words'])
             if w.get('word') and w['word'].lower() not in NOISE]
    stats_words = [(wi, w) for wi, w in words if wi not in fixed]
    syllables = [s for _, w in stats_words for s in w.get('sylls', [])]

    def classify(w):
        se = [s for s in w.get('sylls', []) if s.get('err') in (1, 2049)]
        if w['dp'] == 'omission':
            return 'omission', se
        if w['dp'] in ('insertion', 'repetition'):
            return 'extra', se
        if w['dp'] == 'mispronunciation' or se:
            return 'wrong', se
        if w.get('badPhones'):
            return 'suspect', se
        return 'clean', se

    wrong, omissions, extras, suspects, clean = [], [], [], [], []
    repaired_items = []
    err_sylls = []
    word_strip = []
    for wi, w in words:
        if wi in fixed:
            word_strip.append({
                'word': w['word'], 'status': 'repaired', 'rawScore': round(w['score'], 1),
                'effectiveScore': None, 'badPhones': [],
            })
            repaired_items.append({
                'word': w['word'], 'rawScore': round(w['score'], 1),
                'startMs': w['startMs'], 'endMs': w['endMs'],
            })
            continue
        status, se = classify(w)
        gwpp_map = {p['text']: p.get('gwpp') for p in w.get('phones', [])}
        bad = [{'text': t, 'gwpp': round(gwpp_map.get(t, 0), 2)} for t in (w.get('badPhones') or [])]
        eff = 0 if status in ('omission', 'extra', 'wrong') else w['score']
        word_strip.append({
            'word': w['word'], 'status': status, 'rawScore': round(w['score'], 1),
            'effectiveScore': round(eff, 1), 'badPhones': bad,
        })
        if status == 'wrong':
            err_sylls += se
            wrong.append({
                'word': w['word'], 'rawScore': round(w['score'], 1),
                'sylls': [{'text': s['text'], 'score': round(s['score'], 1), 'err': s['err']} for s in se],
                'badPhones': [b for b in bad if b['text']],
            })
        elif status == 'omission':
            omissions.append({'word': w['word'], 'dp': w['dp']})
        elif status == 'extra':
            extras.append({'word': w['word'], 'dp': w['dp']})
        elif status == 'suspect':
            suspects.append({
                'word': w['word'], 'rawScore': round(w['score'], 1),
                'sylls': [{'text': s['text'], 'score': round(s['score'], 1)} for s in w.get('sylls', [])],
                'badPhones': [b for b in bad if b['text']],
            })
        else:
            clean.append(w['word'])

    ordered = [w for _, w in words]
    long_gaps = []
    for i in range(1, len(ordered)):
        gap = ordered[i]['startMs'] - ordered[i - 1]['endMs']
        if gap > 400:
            long_gaps.append({'after': ordered[i - 1]['word'], 'before': ordered[i]['word'], 'gapMs': gap})

    total_syllables = len(syllables)
    err_count = len(err_sylls)
    err_rate = err_count / total_syllables if total_syllables else 0.0
    standard, accuracy, fluency, integrity = d['standard'], d['accuracy'], d['fluency'], d['integrity']
    base_raw = 0.5 * standard + 0.25 * accuracy + 0.25 * fluency
    accuracy_penalty = 0.25 * 100 * err_rate
    pitch_penalty = 0.5 * 0.02 * (100 - pitch)
    # 线上口径：85–99 的 0 时长 omission 先由 System One 复核。
    # 判「读了」⇒ 剔除该词/音节并恢复完整度；>99 按 100（同 shared/scoreSentence）。
    effective_integrity = repair['integrity'] if repair else integrity
    completeness = 100 if effective_integrity > 99 else effective_integrity
    completeness_penalty = 100 - completeness
    new_score = base_raw - accuracy_penalty - pitch_penalty - completeness_penalty
    std_adj = standard - 0.02 * (100 - pitch)
    acc_adj = accuracy - err_rate * 100
    if repair:
        v4_score = (base_raw
                    - 0.02 * (100 - repair['wordMean'])
                    - 0.01 * (100 - repair['syllableMean'])
                    - 0.01 * (100 - pitch)
                    - completeness_penalty)
    else:
        v4_score = rec['v4']['score']
    asr_raw = json.load(open(os.path.join(ROOT, f'data/qwen-asr-participant-{rank}.json')))
    asr_tokens = re.findall(r"[a-z0-9']+", asr_raw.get('text', '').lower())
    asr = {
        'model': asr_raw.get('model'),
        'text': asr_raw.get('text'),
        'seconds': asr_raw.get('seconds'),
        'requestId': asr_raw.get('id'),
        'language': ((asr_raw.get('content') or {}).get('annotations') or [{}])[0].get('language'),
        'sameWords': asr_tokens == ref_tokens,
        'asrWordCount': len(asr_tokens),
        'referenceWordCount': len(ref_tokens),
        'matchedWords': sum(1 for a, b in zip(asr_tokens, ref_tokens) if a == b),
    }
    participants.append({
        'oldRank': rank, 'nickname': old['nickname'], 'pid': old['pid'], 'sid': old['sid'],
        'audioFile': old['audioFile'], 'durationMs': rec['audioDurationMs'],
        'devScore': old['devScore'],
        'v4Score': v4_score,
        'v4BeforeRepair': rec['v4']['score'],
        'newScore': new_score,
        'dims': {'standard': standard, 'accuracy': accuracy, 'fluency': fluency, 'integrity': integrity},
        'integrityRaw': integrity,
        'pitch': pitch, 'pitchDetail': rec['pitch'],
        'adjusted': {'standard': std_adj, 'accuracy': acc_adj, 'fluency': fluency, 'integrity': completeness},
        'baseRaw': base_raw,
        'accuracyPenalty': accuracy_penalty, 'pitchPenalty': pitch_penalty,
        'completenessPenalty': completeness_penalty,
        'errSyllableCount': err_count, 'totalSyllableCount': total_syllables, 'errRate': err_rate,
        'wrongWords': wrong, 'omissions': omissions, 'extras': extras, 'suspects': suspects,
        'repaired': repaired_items,
        'counts': {'words': len(words), 'wrong': len(wrong), 'omission': len(omissions), 'extra': len(extras), 'suspect': len(suspects), 'clean': len(clean), 'repaired': len(repaired_items)},
        'wordStrip': word_strip, 'longGaps': long_gaps,
        'asr': asr,
        'engineError': rec.get('error'),
    })

# new ranking = newScore desc; stable by old rank
by_new = sorted(participants, key=lambda p: (-p['newScore'], p['oldRank']))
for i, p in enumerate(by_new):
    p['newRank'] = i + 1

out = {
    'generatedAt': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
    'article': {'id': article['id'], 'text': article['text'], 'wordCount': len(article['words'])},
    'sample': {'articlesChecked': 105, 'participants': len(participants), 'maxParticipants': 5},
    'participants': participants,
    'byNew': by_new,
}
json.dump(out, open(os.path.join(ROOT, 'data/result.json'), 'w'), ensure_ascii=False, indent=2)
summary = [{
    'newRank': p['newRank'], 'oldRank': p['oldRank'], 'nickname': p['nickname'], 'pid': p['pid'],
    'newScore': round(p['newScore'], 2), 'v4Score': round(p['v4Score'], 2), 'devScore': p['devScore'],
    'dims': p['dims'], 'pitch': p['pitch'], 'adjusted': p['adjusted'],
    'errSyllableCount': p['errSyllableCount'], 'totalSyllableCount': p['totalSyllableCount'],
    'counts': p['counts'], 'wrongWords': p['wrongWords'], 'omissions': p['omissions'], 'repaired': p['repaired'],
    'suspects': p['suspects'], 'longGaps': p['longGaps'], 'asr': p['asr'],
} for p in participants]
json.dump(summary, open(os.path.join(ROOT, 'data/summary.json'), 'w'), ensure_ascii=False, indent=2)

# ---------------- HTML ----------------
e = html.escape

def fmt_penalty(x):
    return ('%.2f' % x).rstrip('0').rstrip('.')

def word_chip(w):
    word = e(w['word'])
    if w['status'] == 'repaired':
        return f'<span class="wchip repaired" title="System One 复核：读了（撤销假漏读）；该词及音节已从准确度分母剔除">{word}<b>—</b><i>复核已读</i></span>'
    if w['status'] == 'wrong':
        return f'<span class="wchip wrong" title="读错；讯飞原始词分 {w["rawScore"]}，有效词分 0">{word}<b>0</b><i>读错</i></span>'
    if w['status'] == 'omission':
        return f'<span class="wchip wrong" title="漏读；有效词分 0">{word}<b>0</b><i>漏读</i></span>'
    if w['status'] == 'extra':
        return f'<span class="wchip wrong">{word}<b>0</b><i>多读</i></span>'
    if w['status'] == 'suspect':
        return f'<span class="wchip suspect" title="疑似错音：{"、".join(b["text"] for b in w["badPhones"])}；未计分">{word}<b>{w["rawScore"]:g}</b><i>疑似</i></span>'
    return f'<span class="wchip">{word}<b>{w["rawScore"]:g}</b></span>'

def errors_html(p):
    bits = []
    if p.get('repaired'):
        items = ''.join(
            f'<tr><td><b>{e(w["word"])}</b></td><td>假漏读 · 已撤销</td><td>讯飞：<code>dp_message=omission</code>，<code>beg=end</code>（{w["startMs"]}→{w["endMs"]}ms，0 时长）</td><td class="num">System One：<b>读了</b></td></tr>'
            for w in p['repaired'])
        bits.append('<div class="errgroup fix"><h4>复核撤销的假漏读（不计错）</h4><table class="small">' + items + '</table></div>')
    if p['wrongWords']:
        items = []
        for w in p['wrongWords']:
            se = '；'.join(f'<code>{e(s["text"])}</code> {s["score"]:g} 分 <span class="errflag">err=1</span>' for s in w['sylls'])
            bp = ''
            if w['badPhones']:
                bp = ' · 错音 ' + '、'.join(f'<code>{e(b["text"])}</code> {b["gwpp"]:g}' for b in w['badPhones'])
            items.append(f'<tr><td><b>{e(w["word"])}</b></td><td>读错</td><td>{se}{bp}</td><td class="num">{w["rawScore"]:g} → <b class="zero">0</b></td></tr>')
        bits.append('<div class="errgroup"><h4>读错 → 准确度</h4><table class="small">' + ''.join(items) + '</table></div>')
    if p['omissions']:
        items = ''.join(f'<tr><td><b>{e(w["word"])}</b></td><td>漏读</td><td>word.dp_message = omission</td><td class="num">{p["dims"]["integrity"]:g} 完整度 → 扣 {p["completenessPenalty"]:g}</td></tr>' for w in p['omissions'])
        bits.append('<div class="errgroup"><h4>漏读 → 完整度</h4><table class="small">' + items + '</table></div>')
    if p['extras']:
        bits.append('<div class="errgroup"><h4>增读 / 回读 → 流利度</h4><p>' + '、'.join(e(w['word']) + '(' + e(w['dp']) + ')' for w in p['extras']) + '</p></div>')
    if p['suspects']:
        items = ''.join('<tr><td><b>' + e(w['word']) + '</b></td><td>疑似错音</td><td>' + '、'.join(f'<code>{e(b["text"])}</code> gwpp {b["gwpp"]:g}' for b in w['badPhones']) + '（&lt; -4）</td><td class="num">保留 ' + f'{w["rawScore"]:g}' + ' · <span class="muted">未计分</span></td></tr>' for w in p['suspects'])
        bits.append('<div class="errgroup"><h4>疑似错音 → 准确度（软，待验证）</h4><table class="small">' + items + '</table></div>')
    if p['longGaps']:
        bits.append('<div class="errgroup"><h4>长停顿 → 流利度（待定系数）</h4><p>' + '、'.join(f'「{e(g["after"])}」后停 {g["gapMs"]}ms' for g in p['longGaps']) + ' — <span class="muted">k停未定，本表不扣</span></p></div>')
    if not bits:
        bits.append('<p class="muted">没有发现硬错误。</p>')
    return ''.join(bits)

def equation(p):
    d = p['dims']; a = p['adjusted']
    parts = []
    if p['accuracyPenalty'] > 0:
        parts.append(f'− 准确度惩罚 <b>{fmt_penalty(p["accuracyPenalty"])}</b>')
    if p['pitchPenalty'] > 0:
        parts.append(f'− 语调并入标准度 <b>{fmt_penalty(p["pitchPenalty"])}</b>')
    if p['completenessPenalty'] > 0:
        parts.append(f'− 完整度缺口 <b>{fmt_penalty(p["completenessPenalty"])}</b>')
    return f'基础分 <b>{fmt_penalty(p["baseRaw"])}</b> ' + (' '.join(parts) if parts else '') + f' = <b class="resultnum">{p["newScore"]:.2f}</b>'

def card(p):
    d = p['dims']; a = p['adjusted']
    repaired_note = (f'System One 复核：{ "、".join(e(w["word"]) for w in p["repaired"]) } 读了 → 撤销漏读；{d["integrity"]:g} → {a["integrity"]:g}'
                     if p.get('repaired') else f'缺口 {p["completenessPenalty"]:g} 分直接从总分扣')
    dim_rows = f'''
      <div class="dimgrid">
        <div class="dim"><label>标准度 <small>× 50%</small></label><div class="flow"><span>{d["standard"]:g}</span><span class="arrow">→</span><span class="adj">{a["standard"]:.2f}</span></div><div class="why">pitch {p["pitch"]:g}，折入 −0.02×(100−pitch)</div></div>
        <div class="dim"><label>准确度 <small>× 25%</small></label><div class="flow"><span>{d["accuracy"]:g}</span><span class="arrow">→</span><span class="adj">{a["accuracy"]:.2f}</span></div><div class="why">读错音节 {p["errSyllableCount"]}/{p["totalSyllableCount"]} = {p["errRate"]*100:.1f}%，−{p["errRate"]*100:.1f} 分</div></div>
        <div class="dim"><label>流利度 <small>× 25%</small></label><div class="flow"><span>{d["fluency"]:g}</span><span class="arrow">→</span><span class="adj">{a["fluency"]:.2f}</span></div><div class="why">本次无增读 / 回读；未改</div></div>
        <div class="dim"><label>完整度 <small>单独扣</small></label><div class="flow"><span>{d["integrity"]:g}</span><span class="arrow">→</span><span class="adj">{a["integrity"]:g}</span></div><div class="why">{repaired_note}</div></div>
      </div>'''
    gapnote = f'<p class="note">长停顿：{len(p["longGaps"])} 次（{ "、".join(f"{g['gapMs']}ms" for g in p["longGaps"]) }）· 系数未定未计入</p>' if p['longGaps'] else ''
    return f'''
    <article class="card" id="p-{p['oldRank']}">
      <header class="cardhead">
        <div class="who">
          <span class="newrank">#{p['newRank']}</span>
          <div>
            <h3>{e(p['nickname'])} <span class="chips"><span class="pill">原榜 #{p['oldRank']}</span><span class="pill ghost">{p['durationMs']/1000:.2f}s · {p['counts']['words']} 词</span></span></h3>
            <div class="sub">原 dev 榜分 <b>{p['devScore']:.2f}</b> · 同份讯飞新评按 v4 为 {p['v4Score']:.2f}</div>
          </div>
        </div>
        <div class="scorebig"><div class="label">新口径</div><div class="num">{p['newScore']:.2f}</div></div>
      </header>
      <audio controls preload="metadata" src="{p['audioFile']}"></audio>
      <div class="audionote">被采纳录音（dev 公开点听）· <a href="{p['audioFile']}" target="_blank">单独打开</a></div>
      <div class="asrinline"><span class="asrlabel">Qwen3-ASR</span>“{e(p['asr']['text'])}” <span class="asrstat">{p['asr']['matchedWords']}/{p['asr']['referenceWordCount']} 词一致</span></div>
      {dim_rows}
      <p class="eq">{equation(p)}</p>
      <div class="wordlegend">词级有效分 <span class="muted">（硬错 → 0；干净词保留讯飞词分；疑似错音只标记不扣）</span></div>
      <div class="wordstrip">{''.join(word_chip(w) for w in p['wordStrip'])}</div>
      <details class="errdetails" open>
        <summary>错误明细（{p['counts']['wrong']} 读错 · {p['counts']['omission']} 漏读 · {p['counts']['extra']} 增读/回读 · {p['counts']['suspect']} 疑似错音 · {p['counts']['repaired']} 复核撤销）</summary>
        {errors_html(p)}
      </details>
      {gapnote}
      <p class="rawlinks"><a href="data/participant-{p['oldRank']}.json" target="_blank">本次讯飞原始返回 JSON</a></p>
    </article>'''

rows = ''.join(
    f'''<tr>
      <td class="rankcell">{p['newRank']}</td>
      <td><a href="#p-{p['oldRank']}"><b>{e(p['nickname'])}</b></a></td>
      <td class="num muted">{p['oldRank']} · {p['devScore']:.2f}</td>
      <td class="num muted">{p['v4Score']:.2f}</td>
      <td class="num strong">{p['newScore']:.2f}</td>
      <td class="num delta">−{p['v4Score']-p['newScore']:.2f}</td>
      <td><span class="tag tag-wrong">读错 {p['counts']['wrong']}</span> <span class="tag tag-omit">漏读 {p['counts']['omission']}</span> <span class="tag tag-suspect">疑似 {p['counts']['suspect']}</span>{f' <span class="tag tag-fix">复核已读 {p["counts"]["repaired"]}</span>' if p['counts']['repaired'] else ''}</td>
    </tr>''' for p in by_new)

cards = ''.join(card(p) for p in by_new)
asr_cards = ''.join(
    f'''<div class="asrcard">
      <div class="asrwho"><span class="asrrank">#{p['newRank']}</span><b>{e(p['nickname'])}</b><span class="pill ghost">{p['durationMs']/1000:.2f}s</span></div>
      <div class="asrquote">“{e(p['asr']['text'])}”</div>
      <div class="asrmeta"><span class="tag tag-asr">qwen3-asr-flash</span><span class="asrstat">{p['asr']['matchedWords']}/{p['asr']['referenceWordCount']} 词一致{'' if p['asr']['sameWords'] else ' · 有差异'}</span><span class="muted">API {p['asr']['seconds']:.2f}s</span></div>
    </div>''' for p in by_new)

HTML = f'''<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>讯飞错误项并入维度 · dev 重算报告</title>
<style>
  :root {{ --bg:#f6f3ed; --card:#fffdf8; --ink:#1f2b2a; --muted:#68736f; --line:#e5ddce; --teal:#0f766e; --teal-2:#0b5e58; --red:#ab2f20; --redbg:#fbe9e4; --amber:#995c0a; --amberbg:#fdf0d9; --green:#2f6a45; }}
  * {{ box-sizing:border-box; }}
  html {{ scroll-behavior:smooth; }}
  body {{ margin:0; background:var(--bg); color:var(--ink); font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; line-height:1.6; font-size:15px; }}
  .page {{ max-width:1060px; margin:0 auto; padding:32px 20px 80px; }}
  .eyebrow {{ font-size:12px; letter-spacing:.14em; text-transform:uppercase; color:var(--teal); font-weight:700; margin:0 0 8px; }}
  h1 {{ font-size:32px; line-height:1.25; letter-spacing:-.02em; margin:0 0 14px; font-weight:800; }}
  .lede {{ color:#43504d; font-size:16px; max-width:840px; margin:0 0 22px; }}
  .quote {{ background:var(--card); border:1px solid var(--line); border-left:4px solid var(--teal); border-radius:4px; padding:18px 20px; margin:0 0 16px; font-family:Georgia, "Times New Roman", serif; font-size:21px; line-height:1.45; }}
  .metarow {{ display:flex; gap:8px; flex-wrap:wrap; margin-bottom:28px; }}
  .pill {{ display:inline-block; background:#eef3f0; border:1px solid #d9e3dd; border-radius:999px; padding:2px 10px; font-size:12px; color:#34524c; white-space:nowrap; }}
  .pill.ghost {{ background:transparent; border-color:var(--line); color:var(--muted); }}
  .card {{ background:var(--card); border:1px solid var(--line); border-radius:12px; padding:22px 24px 20px; margin:20px 0; box-shadow:0 1px 0 rgba(0,0,0,.02); }}
  .cardhead {{ display:flex; justify-content:space-between; gap:16px; align-items:flex-start; }}
  .who {{ display:flex; gap:14px; align-items:flex-start; min-width:0; }}
  .newrank {{ font-size:22px; font-weight:800; color:var(--teal); min-width:46px; padding-top:2px; font-variant-numeric:tabular-nums; }}
  h3 {{ margin:0 0 4px; font-size:20px; line-height:1.35; }}
  .chips {{ font-weight:400; }}
  .sub {{ color:var(--muted); font-size:13px; }}
  .scorebig {{ text-align:right; flex:0 0 auto; }}
  .scorebig .label {{ font-size:12px; color:var(--teal); letter-spacing:.08em; }}
  .scorebig .num {{ font-size:40px; line-height:1.1; font-weight:800; color:var(--ink); font-variant-numeric:tabular-nums; letter-spacing:-.02em; }}
  audio {{ width:100%; margin:18px 0 2px; height:36px; }}
  .audionote {{ font-size:12px; color:var(--muted); margin-bottom:14px; }}
  a {{ color:var(--teal); }}
  .dimgrid, .dimgrid {{ display:grid; grid-template-columns:repeat(4,1fr); gap:10px; }}
  .dim {{ background:#f7f5ef; border:1px solid #eee8db; border-radius:8px; padding:10px 12px; min-width:0; }}
  .dim label {{ display:block; font-size:12px; color:var(--muted); }}
  .dim label small {{ margin-left:4px; }}
  .flow {{ display:flex; gap:8px; align-items:baseline; font-variant-numeric:tabular-nums; margin:3px 0; }}
  .flow > span:first-child {{ color:#8a8f88; font-size:14px; }}
  .arrow {{ color:#b9b2a2; font-size:12px; }}
  .flow .adj {{ font-size:23px; font-weight:750; letter-spacing:-.01em; }}
  .why {{ font-size:11.5px; color:var(--muted); line-height:1.45; }}
  .eq {{ margin:14px 0 8px; padding:10px 12px; background:#f0f6f3; border-radius:8px; font-size:13.5px; font-variant-numeric:tabular-nums; }}
  .resultnum {{ color:var(--teal); font-size:16px; }}
  .wordlegend {{ font-size:12px; color:var(--muted); margin:12px 0 6px; }}
  .wordstrip {{ display:flex; flex-wrap:wrap; gap:7px; }}
  .wchip {{ display:inline-flex; flex-direction:column; align-items:center; justify-content:center; min-width:62px; padding:5px 10px 4px; border:1px solid #e5dfd1; border-radius:7px; background:#fffdf9; font-size:12px; line-height:1.25; }}
  .wchip b {{ font-size:16px; font-weight:750; font-variant-numeric:tabular-nums; }}
  .wchip i {{ font-style:normal; font-size:10px; color:var(--red); }}
  .wchip.wrong {{ background:var(--redbg); border-color:#edcdc4; color:var(--red); }}
  .wchip.wrong b {{ color:var(--red); }}
  .wchip.suspect {{ background:var(--amberbg); border-color:#efd6a3; color:var(--amber); }}
  .wchip.suspect i {{ color:var(--amber); }}
  .wchip.repaired {{ background:#eaf4f2; border-color:#b9dcd4; color:var(--teal); }}
  .wchip.repaired i {{ color:var(--teal); }}
  details {{ margin-top:14px; }}
  summary {{ cursor:pointer; font-size:13px; font-weight:650; }}
  .errdetails {{ border-top:1px dashed var(--line); padding-top:10px; }}
  .errgroup {{ margin-top:10px; }}
  .errgroup h4 {{ margin:0 0 6px; font-size:13px; }}
  table.small {{ border-collapse:collapse; width:100%; font-size:12.5px; }}
  table.small td {{ vertical-align:top; border-top:1px solid #efe9dc; padding:6px 8px; }}
  table.small td:first-child {{ white-space:nowrap; }}
  code {{ background:#f1ede4; border-radius:4px; padding:1px 4px; font-size:12px; }}
  .errflag {{ color:var(--red); }}
  .zero {{ color:var(--red); }}
  .muted {{ color:var(--muted); }}
  .note {{ font-size:12px; color:var(--amber); margin:10px 0 0; }}
  .rawlinks {{ margin:8px 0 0; font-size:12px; }}
  h2 {{ font-size:22px; margin:38px 0 12px; letter-spacing:-.01em; }}
  .tablewrap {{ overflow-x:auto; background:var(--card); border:1px solid var(--line); border-radius:12px; }}
  table.big {{ border-collapse:collapse; width:100%; min-width:760px; font-size:13.5px; }}
  table.big th {{ text-align:left; font-size:12px; color:var(--muted); padding:11px 12px; border-bottom:1px solid var(--line); font-weight:600; white-space:nowrap; }}
  table.big td {{ padding:11px 12px; border-bottom:1px solid #f0eadd; vertical-align:middle; }}
  table.big tr:last-child td {{ border-bottom:0; }}
  .rankcell {{ font-size:24px; font-weight:800; color:var(--teal); }}
  .num {{ text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }}
  .strong {{ font-size:20px; font-weight:800; }}
  .delta {{ color:var(--red); }}
  .tag {{ display:inline-block; font-size:11.5px; border-radius:5px; padding:1px 6px; margin:1px 2px 1px 0; white-space:nowrap; }}
  .tag-wrong {{ background:var(--redbg); color:var(--red); }}
  .tag-omit {{ background:#f2e8fa; color:#6a3d86; }}
  .tag-suspect {{ background:var(--amberbg); color:var(--amber); }}
  .tag-fix {{ background:#eaf4f2; color:var(--teal); }}
  .correction {{ background:#eaf4f2; border:1px solid #b9dcd4; border-radius:10px; padding:14px 18px; margin:0 0 22px; font-size:13.5px; }}
  .correction b {{ color:var(--teal); }}
  .asrgrid {{ display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }}
  .asrcard {{ background:var(--card); border:1px solid var(--line); border-radius:10px; padding:12px 16px 11px; }}
  .asrwho {{ display:flex; gap:8px; align-items:baseline; font-size:14px; }}
  .asrrank {{ color:var(--teal); font-weight:800; font-size:16px; }}
  .asrquote {{ font-family:Georgia, "Times New Roman", serif; font-size:17px; line-height:1.45; margin:8px 0 8px; }}
  .asrmeta {{ display:flex; gap:8px; flex-wrap:wrap; align-items:center; font-size:11.5px; }}
  .asrstat {{ color:var(--teal); font-size:11.5px; font-weight:650; white-space:nowrap; }}
  .tag-asr {{ background:#edf2fb; color:#34558a; }}
  .asrcaution {{ background:#fff9e9; border:1px solid #f0dfab; border-radius:10px; padding:14px 18px; margin:14px 0 4px; font-size:13px; }}
  .asrcaution b {{ color:#8a5a06; }}
  .asrinline {{ font-size:12px; color:var(--muted); margin:0 0 14px; padding:7px 10px; background:#f7f4ed; border-radius:6px; }}
  .asrlabel {{ display:inline-block; background:#edf2fb; color:#34558a; border-radius:4px; padding:0 5px; font-size:10.5px; font-weight:700; margin-right:6px; }}
  .asrinline .asrstat {{ margin-left:5px; }}
  .methodbox {{ background:var(--card); border:1px solid var(--line); border-radius:12px; padding:20px 24px; }}
  .methodbox p, .methodbox li {{ font-size:13.5px; }}
  .methodbox code {{ font-size:12.5px; }}
  .formin {{ display:block; white-space:pre-wrap; background:#f4f0e6; border-radius:8px; padding:12px 14px; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12.5px; line-height:1.65; margin:10px 0 14px; }}
  .methodbox ul {{ padding-left:20px; margin:8px 0; }}
  .footnote {{ color:var(--muted); font-size:12px; margin-top:26px; }}
  @media(max-width:800px) {{
    .dimgrid {{ grid-template-columns:repeat(2,1fr); }}
    .asrgrid {{ grid-template-columns:1fr; }}
    h1 {{ font-size:26px; }}
    .page {{ padding:22px 14px 60px; }}
    .card {{ padding:18px 16px; }}
    .scorebig .num {{ font-size:32px; }}
    .newrank {{ min-width:40px; font-size:18px; }}
  }}
  @media(max-width:460px) {{
    .dimgrid {{ grid-template-columns:1fr 1fr; }}
    .who {{ gap:8px; }}
    .pill {{ font-size:11px; }}
  }}
</style>
</head>
<body>
<main class="page">
  <p class="eyebrow">DEV · 2026-12-22 · 重算报告 · v2 修正</p>
  <h1>把讯飞错误项并入维度之后</h1>
  <p class="lede">在 dev 环境 105 篇句子里，参与者最多的是这一句（5 人）。五段被采纳录音统一用讯飞重评，再把读错、漏读等信号并入对应维度，按上一轮定的公式重算。本页的 v2 修正了初版没跑「假漏读复核」的失误。</p>
  <blockquote class="quote">“Figure out what you like. Try to become the best in the world of it.”</blockquote>
  <div class="metarow">
    <span class="pill">article {e(article['id'])}</span>
    <span class="pill">{len(article['words'])} 词</span>
    <span class="pill">5 位参与者 · 全部有录音</span>
    <span class="pill">Qwen3-ASR：5 段全量听写</span>
    <span class="pill ghost">105 篇逐一核对：本篇 5 人最多，其余最多 4 人</span>
    <span class="pill ghost">时间 {e(out['generatedAt'])}</span>
  </div>
  <div class="correction"><b>v2 修正：</b>初版把 fei 的 <code>out</code> 当成漏读、完整度扣 6.7 分（新口径 63.82，第 5）。补跑线上已有的 <code>repairOmissions</code>（System One 复核）后，整句音频里的 <code>out</code> 被判「读了」：<b>撤销假漏读</b>、完整度恢复 100，并按既有修复器口径把该词及音节从分母剔除。fei 的新口径变为 <b>70.06</b>（新第 4、原榜第 1）；卡米街顺延到第 5。独立音频听写也听到 “Figure out what…” 中的 out。</div>

  <h2>新口径排名</h2>
  <div class="tablewrap">
  <table class="big">
    <thead><tr><th>新名次</th><th>参与者</th><th class="num">原 dev 榜</th><th class="num">同一份讯飞 v4</th><th class="num">新口径</th><th class="num">比 v4</th><th>错误项</th></tr></thead>
    <tbody>{rows}</tbody>
  </table>
  </div>
  <p class="footnote">「原 dev 榜」是库里现存成绩，排名第 1 的 fei 是旧有道引擎数据（standard=0，无音节明细），其余几位是早期讯飞口径；它们不是同一把尺，不能拿来直接判断公式好坏。第四列「同一份讯飞 v4」是把本次重新评出的数据（含假漏读复核）套现行 v4 公式的结果；第五列才是本轮新口径。</p>

  <h2>Qwen ASR 听写对照</h2>
  <p class="lede">直接调用 <code>qwen3-asr-flash</code>（DashScope 的 OpenAI 兼容接口）：输入只有这 5 段 mp3 音频，<b>不喂原文、不喂提示词</b>，只通知它是英文。每段返回一条独立听写。</p>
  <div class="asrgrid">{asr_cards}</div>
  <div class="asrcaution">
    <b>结果：</b>5 段 ASR 转写都完整包含原句 <b>15/15 个词</b>，没有漏词或多词；与讯飞修复后的结果在“词都在不在”上一致。最明显的是 fei：ASR 转写里有 <code>Figure <b>out</b> what you like…</code>，独立旁证了讯飞的 <code>out</code>“漏读”是误判（原先的假漏读已撤销）。
    <br><b>但它不能判「读音准不准」：</b>讯飞在这 5 段里标了 16 个错读音节（fei 已剔除假漏读），Qwen ASR 的 5 段文本却一字不差地转成了原句。例如 <code>like</code> 被讯飞判 <code>l ay k</code> 39 分 / err=1，ASR 依然输出 like。<code>qwen3-asr-flash</code> 返回的只有文本，没有逐词时间戳、置信度或发音分；它会把含糊、带口音的词按语境补成目标词。所以它适合当漏词/多词的旁证，不能替代对「发音对错」的判断。
  </div>

  <h2>逐人结果与录音</h2>
  {cards}

  <h2>本次实际用的公式</h2>
  <div class="methodbox">
    <p>按上一轮的口径，错误先归到各自维度，最后只加权一次。本报告只启用<b>已定系数</b>，未定的不拍脑袋：</p>
    <div class="formin">基础分 = 0.50×标准度' + 0.25×准确度' + 0.25×流利度' − (100 − 完整度')

准确度' = clamp(accuracy − 1.0 × 读错音节率 × 100, 0, 100)
        读错音节率 = 读错词里的 err 音节数 ÷ 总音节数
        （漏读词下的音节不重复计入准确度）

标准度' = clamp(standard − 0.02 × (100 − pitch), 0, 100)
流利度' = fluency（本批无增读/回读；长停顿系数未定，不计）
完整度' = 经复核后的完整度（fei 原始 93.3，out 复核已读 ⇒ 99.97 ⇒ 按 100；扣 0）</div>
    <ul>
      <li><b>归因优先级</b>：漏读 → 完整度；增读/回读 → 流利度；<code>word.dp=mispronunciation</code> 或任一 <code>syll.serr_msg ∈ {{1, 2049}}</code> → 读错 → 准确度；<code>phone.gwpp &lt; -4</code> 但没有硬错 → 疑似错音，<b>只标记、不进总分</b>。</li>
      <li><b>假漏读复核（线上已有）</b>：完整度 85–99 且 <code>word.dp=omission</code> 的节点 <code>start==end</code>（0 时长）→ 拿整句音频 + 原文 + 第几个词问 System One「读了 / 漏读」。fei 的 <code>out</code>：<code>beg=end=2260ms</code>、原始分 0、完整度 93.3；复核判「读了」⇒ 标记 <code>fixed</code>，完整度 + 1/15 → 99.97（&gt;99 按 100），该词及音节从分母剔除；词级不再显示「漏读 0 分」。</li>
      <li><b>避免重复扣</b>：同一个词只归一个错类。删掉假漏读的 <code>out</code> 后，fei 的读错音节为 5 个、分母 16 个（31.25%）；漏读词下带 <code>serr_msg=1</code> 的音节不计入准确度。</li>
      <li><b>词级展示</b>：硬错（漏读/增读/回读/读错）的有效词分显示 0；干净词保留讯飞 <code>word.total_score</code>；疑似错音显示原分 + 黄色标记。词均/音节均两个旧平均扣分项已从总分公式中退掉。</li>
      <li><b>没启用的</b>：<code>gwpp &lt; -4</code> 的软信号（上面已标出）、<code>k停</code>（卡米街有 1 次 460ms 长停顿）、<code>serr_msg=2048</code>（只没重读，官方标注优化中）、<code>syll_accent</code>（不是错误，只表示该音节需要重读）。</li>
      <li><b>数据清理</b>：<code>sil / silv / fil</code> 不是单词，已从词级和音节统计中剔除；<code>fil</code> 0 分词以前混进词均的问题不在新公式里。</li>
      <li><b>为什么重评</b>：dev 榜上第 1 名 fei 的存分来自有道旧引擎，没有音节的 <code>serr_msg</code>，也没有可用的 <code>standard</code>（0）。为了把 5 人放在同一把尺上，五段被采纳录音全部重新调用讯飞 ISE（生产同参数：16k PCM、<code>ise_unite=1</code>、<code>extra_ability=multi_dimension,syll_phone_err_msg,pitch</code>）。</li>
      <li><b>pitch</b>：本地 F0 对比同一篇标准音（<a href="audio/reference.mp3">audio/reference.mp3</a>）得到；未调用讯飞。</li>
    </ul>
  </div>
  <p class="footnote">文件：<a href="data/result.json">data/result.json</a> · <a href="data/summary.json">data/summary.json</a> · <a href="data/qwen-asr.json">Qwen ASR 原始响应</a> · <a href="data/omission-repair-participant-1.json">System One 复核结果</a> · <a href="data/participation-snapshot.json">五人的参与记录快照</a> · <a href="data/article.json">句子原文</a>。音来源：dev 公开接口 <code>GET /api/participation/{{id}}/audio</code>（该条被采纳录音）。</p>
</main>
</body>
</html>'''

open(os.path.join(ROOT, 'index.html'), 'w').write(HTML)
print('wrote result.json & index.html')
for p in by_new:
    print(f"#{p['newRank']} (old #{p['oldRank']}) {p['nickname']} new={p['newScore']:.2f} v4={p['v4Score']:.2f} dev={p['devScore']:.2f} errSyll={p['errSyllableCount']}/{p['totalSyllableCount']} wrong={p['counts']['wrong']} om={p['counts']['omission']} sus={p['counts']['suspect']} pitch={p['pitch']}")
