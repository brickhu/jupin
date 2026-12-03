/**
 * ⭐ **自托管的 API 文档页**（`GET /api/docs`）。
 *
 * ⚠️ 为什么不用 Swagger UI：它把 css/js 全指到 `cdn.jsdelivr.net`，
 *    国内网络经常打不开 ⇒ 页面白屏，等于没有文档。
 *    这里把页面、样式、脚本全部内联，只依赖同域的 `/api/openapi.json`。
 */
export function apiDocsHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>句拼 API</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.6 -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
         background: #f7f7f8; color: #1d1d1f; }
  header { position: sticky; top: 0; z-index: 2; display: flex; gap: 16px; align-items: center;
           padding: 14px 20px; background: rgba(247,247,248,.92); backdrop-filter: blur(8px);
           border-bottom: 1px solid #e6e6e8; }
  h1 { font-size: 16px; margin: 0; white-space: nowrap; }
  h1 small { font-weight: 400; color: #8a8a8e; margin-left: 8px; }
  #q { flex: 1; max-width: 420px; padding: 8px 12px; border: 1px solid #dcdce0;
       border-radius: 10px; font-size: 13px; background: #fff; color: inherit; }
  main { padding: 20px; max-width: 980px; margin: 0 auto; }
  section { margin-bottom: 26px; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #8a8a8e; margin: 0 0 8px; }
  .op { background: #fff; border: 1px solid #e6e6e8; border-radius: 12px; margin-bottom: 8px; }
  .op > summary { display: flex; gap: 10px; align-items: baseline; padding: 10px 14px; cursor: pointer; list-style: none; }
  .op > summary::-webkit-details-marker { display: none; }
  .m { font: 600 11px/1 ui-monospace, Menlo, monospace; padding: 4px 6px; border-radius: 6px;
       color: #fff; min-width: 52px; text-align: center; }
  .GET { background: #2f7cf6; } .POST { background: #18a058; } .PUT { background: #d97706; }
  .DELETE { background: #dc2626; } .PATCH { background: #7c3aed; }
  .p { font: 13px/1.5 ui-monospace, Menlo, monospace; word-break: break-all; }
  .s { margin-left: auto; color: #8a8a8e; font-size: 12px; text-align: right; }
  .body { border-top: 1px solid #f0f0f2; padding: 10px 14px 14px; }
  .body h3 { font-size: 12px; color: #8a8a8e; margin: 10px 0 4px; }
  pre { margin: 0; padding: 10px; background: #f2f2f5; border-radius: 8px; overflow: auto;
        font: 12px/1.5 ui-monospace, Menlo, monospace; max-height: 320px; }
  code { font: 12px ui-monospace, Menlo, monospace; }
  .none { color: #8a8a8e; }
  @media (prefers-color-scheme: dark) {
    body { background: #141416; color: #ececef; }
    header { background: rgba(20,20,22,.92); border-bottom-color: #2a2a2e; }
    #q { background: #1c1c1f; border-color: #2f2f34; }
    .op { background: #1c1c1f; border-color: #2a2a2e; }
    pre { background: #232327; }
  }
</style>
</head>
<body>
<header>
  <h1>句拼 API <small>OpenAPI</small></h1>
  <input id="q" placeholder="过滤：路径 / 摘要 / 方法" />
</header>
<main id="list"><p class="none">加载中…</p></main>
<script>
(function () {
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var fmt = function (v) { return v == null ? '' : JSON.stringify(v, null, 2); };

  fetch('/api/openapi.json')
    .then(function (r) { return r.json(); })
    .then(function (spec) {
      var groups = {};
      var order = [];
      Object.keys(spec.paths || {}).forEach(function (path) {
        Object.keys(spec.paths[path]).forEach(function (method) {
          var op = spec.paths[path][method];
          if (!op || typeof op !== 'object') return;
          var tag = (op.tags && op.tags[0]) || '未分组';
          if (!groups[tag]) { groups[tag] = []; order.push(tag); }
          groups[tag].push({ path: path, method: method.toUpperCase(), op: op });
        });
      });

      var list = document.getElementById('list');
      var q = document.getElementById('q');
      var lastQuery = null;  // ⚠️ 初值不能是 ''：首次 render() 会因"查询没变"直接 return

      function bodyOf(op) {
        var parts = [];
        var params = op.parameters || [];
        if (params.length) {
          parts.push('<h3>参数</h3><pre>' + esc(fmt(params.map(function (p) {
            return { name: p.name, in: p.in, required: !!p.required, description: p.description || '', schema: p.schema };
          }))) + '</pre>');
        }
        var rb = op.requestBody;
        if (rb && rb.content) {
          parts.push('<h3>请求体</h3><pre>' + esc(fmt(rb.content)) + '</pre>');
        }
        var resp = op.responses || {};
        parts.push('<h3>响应</h3><pre>' + esc(fmt(resp)) + '</pre>');
        return parts.join('');
      }

      function render() {
        var query = (q.value || '').trim().toLowerCase();
        if (query === lastQuery) return;
        lastQuery = query;
        var html = '';
        order.forEach(function (tag) {
          var ops = groups[tag].filter(function (o) {
            if (!query) return true;
            return (o.path + ' ' + o.method + ' ' + (o.op.summary || '') + ' ' + (o.op.description || ''))
              .toLowerCase().indexOf(query) >= 0;
          });
          if (!ops.length) return;
          html += '<section><h2>' + esc(tag) + '</h2>';
          ops.forEach(function (o) {
            html += '<details class="op"><summary>' +
              '<span class="m ' + o.method + '">' + o.method + '</span>' +
              '<span class="p">' + esc(o.path) + '</span>' +
              '<span class="s">' + esc(o.op.summary || '') + '</span>' +
              '</summary><div class="body">' +
              (o.op.description ? '<p>' + esc(o.op.description) + '</p>' : '') +
              bodyOf(o.op) +
              '</div></details>';
          });
          html += '</section>';
        });
        list.innerHTML = html || '<p class="none">没有匹配的接口</p>';
      }

      q.addEventListener('input', render);
      render();
    })
    .catch(function (err) {
      document.getElementById('list').innerHTML =
        '<p class="none">文档加载失败：' + esc(err && err.message ? err.message : String(err)) + '</p>';
    });
})();
</script>
</body>
</html>
`
}
