/* 司会手配管理：Phorbs の資料を取り込むボタン（Chrome のブックマークから読み込まれる）
 *  ・Phorbs にログインした人の Chrome の中で動く。Phorbs のログインの仕組みには触れない
 *  ・3会場の受注から、司会手配管理の案件（施行日と両家の姓が一致）を探し、まだ取り込んでいない添付だけを司会手配管理へ送る
 *  ・合言葉はブックマークの中（このファイルの URL の # の後ろ）にだけあり、このファイルには入れない */
(function () {
  'use strict';
  var API = 'https://script.google.com/macros/s/AKfycbyiACh4gsJmPKVPcUcoQzSHxm6DJ7JIDmunf00mj4zVeuMu5NyEVpvp_UM4GOBVnEe3tg/exec';
  var me = document.currentScript || Array.prototype.slice.call(document.scripts).filter(function (s) { return /\/phorbs\.js/.test(s.src); }).pop();
  var TOKEN = ((me && me.src || '').match(/#t=([A-Za-z0-9]+)/) || [])[1] || '';
  var MAX = +(((me && me.src || '').match(/[#&]n=(\d+)/) || [])[1] || 0);   // 試すときだけ：受注を何件までにするか（ふだんは付けない）
  if (window.__mcPhorbsRunning) return; window.__mcPhorbsRunning = true;

  /* ---- 画面の右上に出す小さなパネル ---- */
  var old = document.getElementById('mc-ph'); if (old) old.remove();
  var box = document.createElement('div'); box.id = 'mc-ph';
  box.setAttribute('style', 'position:fixed;top:16px;right:16px;z-index:2147483647;width:340px;max-width:calc(100vw - 32px);background:#fff;color:#1D1D1F;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.18),0 0 0 .5px rgba(0,0,0,.08);font:14px/1.55 -apple-system,BlinkMacSystemFont,"Hiragino Sans","Yu Gothic UI",Meiryo,sans-serif;padding:16px 18px 14px;');
  box.innerHTML = '<div style="display:flex;align-items:center;gap:8px"><b style="font-size:15px;flex:1">司会の資料を取り込み</b><button id="mc-ph-x" style="border:0;background:rgba(118,118,128,.12);width:26px;height:26px;border-radius:13px;cursor:pointer;font-size:15px;line-height:26px;color:#63636A" aria-label="閉じる">×</button></div>'
    + '<div id="mc-ph-st" style="margin-top:8px;color:#63636A">準備しています…</div>'
    + '<div style="margin-top:10px;height:4px;border-radius:2px;background:rgba(118,118,128,.16);overflow:hidden"><div id="mc-ph-bar" style="height:100%;width:4%;background:#0071E3;border-radius:2px;transition:width .3s"></div></div>'
    + '<div id="mc-ph-list" style="margin-top:10px;max-height:220px;overflow:auto;font-size:12.5px;color:#63636A"></div>';
  document.body.appendChild(box);
  var done = false, info = '', diag = [];
  document.getElementById('mc-ph-x').onclick = function () { box.remove(); window.__mcPhorbsRunning = false; };
  function st(t) { document.getElementById('mc-ph-st').textContent = t; }
  function bar(r) { document.getElementById('mc-ph-bar').style.width = Math.max(4, Math.min(100, Math.round(r * 100))) + '%'; }
  function line(t, strong) { var d = document.createElement('div'); d.style.cssText = 'padding:3px 0;border-top:1px solid rgba(60,60,67,.1)' + (strong ? ';color:#1D1D1F' : ''); d.textContent = t; document.getElementById('mc-ph-list').appendChild(d); }
  function finish(t, bad) { done = true; st(t); document.getElementById('mc-ph-st').style.color = bad ? '#C8001E' : '#067A3A'; document.getElementById('mc-ph-st').style.fontWeight = '600'; bar(1); document.getElementById('mc-ph-bar').style.background = bad ? '#C8001E' : '#048039'; window.__mcPhorbsRunning = false; window.__mcPh = { done: true, ok: !bad, msg: t, info: info, diag: diag }; }   // 自動実行（GitHub）が結果を読むための印

  var nfkc = function (s) { return String(s || '').normalize('NFKC').replace(/\s+/g, ''); };
  var parse = function (html) { return new DOMParser().parseFromString(html, 'text/html'); };
  var lastUrl = '', W = window;   // W：受注一覧の画面（Phorbs は、受注の検索をこの画面から送られたものしか受け付けない）
  var get = function (u) { return W.fetch(u, { credentials: 'include', cache: 'no-store' }).then(function (r) { lastUrl = r.url; if (!r.ok) throw new Error('Phorbs ' + r.status); return r.text(); }); };
  var loggedOut = function (doc) { return !!doc.querySelector('input[name="Pcomw010s[password]"]'); };
  var ymd = function (s) { var m = String(s || '').match(/(20\d\d)[\/\-年.](\d{1,2})[\/\-月.](\d{1,2})/); return m ? m[1] + '/' + ('0' + m[2]).slice(-2) + '/' + ('0' + m[3]).slice(-2) : ''; };

  /* 受注の検索画面の項目を、画面にある値のまま組み立て、施行日の範囲だけ入れる */
  function searchBody(form, from, to, dash) {
    var body = new URLSearchParams();
    Array.prototype.forEach.call(form.elements, function (e) {
      if (!e.name || e.disabled) return;
      var t = (e.type || '').toLowerCase();
      if ((t === 'checkbox' || t === 'radio') && !e.checked) return;
      if (t === 'submit' || t === 'button' || t === 'reset' || t === 'file') return;
      if (e.tagName === 'SELECT') { Array.prototype.forEach.call(e.options, function (o) { if (o.selected) body.append(e.name, o.value); }); return; }
      body.append(e.name, e.value || '');
    });
    var fmt = function (d) { return dash ? d.replace(/\//g, '-') : d; };
    body.set('enforcement_date_from', fmt(from)); body.set('enforcement_date_to', fmt(to));
    var dep = form.querySelector('select[name="department"]');
    if (dep && Array.prototype.some.call(dep.options, function (o) { return o.value === 'Bridal'; })) body.set('department', 'Bridal');
    return body;
  }
  /* 一覧の表から受注を読む（列は見出しの文字で探す） */
  function readRows(doc) {
    var out = [];
    Array.prototype.forEach.call(doc.querySelectorAll('table'), function (tb) {
      var heads = Array.prototype.map.call(tb.querySelectorAll('tr:first-child th, thead th'), function (th) { return nfkc(th.textContent); });
      var col = function (w) { for (var i = 0; i < heads.length; i++) if (heads[i].indexOf(w) >= 0) return i; return -1; };
      var cDate = col('施行日'), cStore = col('店舗'), cName = col('案件名');
      Array.prototype.forEach.call(tb.querySelectorAll('tr'), function (tr) {
        var a = tr.querySelector('a[href*="pptrw040s/"]'); if (!a) return;
        var id = (a.getAttribute('href').match(/pptrw040s\/(\d+)/) || [])[1]; if (!id) return;
        var tds = tr.querySelectorAll('td'), cell = function (i) { return i >= 0 && tds[i] ? tds[i].textContent : ''; };
        var txt = tr.textContent, dates = (txt.match(/20\d\d\/\d{1,2}\/\d{1,2}/g) || []);
        out.push({ id: id, date: ymd(cell(cDate)) || ymd(dates[dates.length - 1]), store: nfkc(cell(cStore)), names: nfkc(cell(cName) || txt) });
      });
    });
    return out;
  }
  /* 見えない枠の中に受注一覧の画面を開いて、その画面から検索する */
  function searchWindow() {
    return new Promise(function (ok, ng) {
      var old = document.getElementById('mc-ph-frame'); if (old) old.remove();
      var f = document.createElement('iframe'); f.id = 'mc-ph-frame'; f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
      f.style.cssText = 'position:fixed;left:-9999px;top:0;width:1200px;height:800px;border:0;visibility:hidden';
      var t = setTimeout(function () { ng(new Error('Phorbs の受注一覧を開けませんでした')); }, 30000);
      f.onload = function () { clearTimeout(t); try { f.contentWindow.document; ok(f.contentWindow); } catch (e) { ng(new Error('Phorbs の受注一覧を開けませんでした')); } };
      f.src = '/phorbs/pptrw020s'; document.body.appendChild(f);
    });
  }
  /* 受注一覧の画面の準備（担当者などの選択肢の読み込み）が終わるまで待つ。最長10秒 */
  function settle(win) {
    return new Promise(function (ok) {
      var last = -1, same = 0, n = 0;
      var iv = setInterval(function () {
        var d = win.document, c = d.querySelectorAll('select option').length, busy = d.readyState !== 'complete' || (win.jQuery && win.jQuery.active > 0);
        if (c === last && !busy) same++; else same = 0; last = c;
        if ((same >= 5 && n >= 5) || ++n > 33) { clearInterval(iv); ok(c); }
      }, 300);
    });
  }
  /* 画面の検索ボタンを押して検索する（人が操作するのと同じ送り方）。結果の画面を返す */
  function submitInFrame(win, form, from, to) {
    return new Promise(function (ok, ng) {
      var fr = win.frameElement, set = function (n, v) { var e = form.querySelector('[name="' + n + '"]'); if (e) e.value = v; };
      set('enforcement_date_from', from); set('enforcement_date_to', to);
      var t = setTimeout(function () { ng(new Error('Phorbs の検索結果を開けませんでした')); }, 40000);
      fr.onload = function () { clearTimeout(t); ok(fr.contentWindow.document); };
      var b = form.querySelector('#search-action-button') || Array.prototype.filter.call(form.querySelectorAll('input[type="submit"], button[type="submit"]'), function (x) { return nfkc(x.value || x.textContent) === '検索'; })[0];
      if (b) b.click(); else form.submit();
    });
  }
  /* 一覧のページ送り（?page=2 など）を番号ごとに集める */
  function pageLinks(doc) {
    var m = {};
    Array.prototype.forEach.call(doc.querySelectorAll('a[href*="page="]'), function (a) {
      var h = a.getAttribute('href'), x = h.match(/pptrw020s\/search\?(?:[^#]*&)?page=(\d+)/);
      if (x) m[+x[1]] = new URL(h, location.origin + '/phorbs/pptrw020s').href;
    });
    return m;
  }
  function nextLink(doc) {
    var a = Array.prototype.filter.call(doc.querySelectorAll('a'), function (x) { return /次へ|次のページ|›|»/.test(x.textContent) && x.getAttribute('href') && !/^#|javascript:/i.test(x.getAttribute('href')); })[0];
    return a ? new URL(a.getAttribute('href'), location.href).href : '';
  }
  function toB64(blob) { return new Promise(function (ok, ng) { var r = new FileReader(); r.onload = function () { ok(String(r.result).replace(/^data:[^,]*,/, '')); }; r.onerror = ng; r.readAsDataURL(blob); }); }

  /* 受注が1件も読めなかったときに、画面の作り（項目名・見出し・リンクの形）だけを控える。両家名など中身は入れない */
  function pathOf(u) { try { var x = new URL(u, location.href); return x.pathname.replace(/\/\d+(?=\/|$)/g, '/N').replace(/\d{5,}/g, 'N') + (x.search ? '（項目名：' + Array.from(new URLSearchParams(x.search).keys()).join('・') + '）' : ''); } catch (e) { return ''; } }
  function shape(label, doc, url) {
    diag.push('【' + label + '】' + pathOf(url || '') + '　題：' + nfkc(doc.title).slice(0, 30) + '　文字数：' + (doc.body ? doc.body.textContent.length : 0));
    Array.prototype.forEach.call(doc.forms, function (f, i) {
      var names = Array.prototype.map.call(f.elements, function (e) {
        if (!e.name) return '';
        var t = e.tagName === 'SELECT' ? 'select' + e.options.length : (e.type || e.tagName).toLowerCase();
        var opt = e.tagName === 'SELECT' && /depart|store|shop|status|kind|type/i.test(e.name) && e.options.length <= 12 ? '〔' + Array.prototype.map.call(e.options, function (o) { return (o.value || '空') + '（' + nfkc(o.textContent).slice(0, 10) + '）'; }).join('・') + '〕' : '';
        return e.name + '（' + t + '）' + opt;
      }).filter(Boolean);
      diag.push('　フォーム' + (i + 1) + '：' + (f.getAttribute('method') || 'get') + ' ' + pathOf(f.getAttribute('action') || '') + '　項目 ' + names.length + '個：' + names.slice(0, 45).join('、'));
    });
    Array.prototype.forEach.call(doc.querySelectorAll('table'), function (tb, i) {
      if (i > 5) return;
      var heads = Array.prototype.map.call(tb.querySelectorAll('tr:first-child th, thead th'), function (th) { return nfkc(th.textContent).slice(0, 12); });
      var tr = tb.querySelectorAll('tr'), row = Array.prototype.filter.call(tr, function (r) { return r.querySelectorAll('td').length; })[0];
      var cells = row ? Array.prototype.map.call(row.querySelectorAll('td'), function (td) { var t = nfkc(td.textContent), a = td.querySelector('a[href]'); return (ymd(t) ? '日付' : /^\d+$/.test(t) ? '数字' : t ? '文字' + t.length : '空') + (a ? '→' + pathOf(a.getAttribute('href')) : ''); }) : [];
      diag.push('　表' + (i + 1) + '：' + tr.length + '行　見出し：' + heads.slice(0, 20).join('、') + (cells.length ? '　1行目の形：' + cells.slice(0, 20).join('、') : ''));
    });
    var cnt = {};
    Array.prototype.forEach.call(doc.querySelectorAll('a[href]'), function (a) { var h = a.getAttribute('href'); if (/^#|^javascript:/i.test(h)) return; var k = pathOf(h); if (/phorbs/.test(k)) cnt[k] = (cnt[k] || 0) + 1; });
    var ks = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; }).slice(0, 25);
    if (ks.length) diag.push('　リンク：' + ks.map(function (k) { return k + '×' + cnt[k]; }).join('、'));
    var inl = Array.prototype.map.call(doc.querySelectorAll('script:not([src])'), function (x) { return x.textContent; }).join('\n');
    var paths = {}; (inl.match(/["'](\/?phorbs\/[A-Za-z0-9_\/\-]+)/g) || []).forEach(function (x) { paths[x.slice(1).replace(/\/\d+(?=\/|$)/g, '/N').replace(/\d{5,}/g, 'N')] = 1; });
    var hint = [/DataTable/.test(inl) ? 'DataTable' : '', /\$\.ajax|\$\.post|\$\.get/.test(inl) ? 'ajax' : '', /fetch\(/.test(inl) ? 'fetch' : ''].filter(Boolean);
    if (Object.keys(paths).length || hint.length) diag.push('　画面内の処理：' + hint.join('・') + '　' + Object.keys(paths).slice(0, 25).join('、'));
    var al = Array.prototype.map.call(doc.querySelectorAll('.alert, .error, .errorMessage, .message'), function (x) { return nfkc(x.textContent).slice(0, 60); }).filter(Boolean);
    if (al.length) diag.push('　表示：' + al.slice(0, 3).join('／'));
  }

  /* 受注情報の画面を、見えない枠の中に実際に表示する。資料の一覧は、画面を開いたあとに Phorbs が組み立てるため、文面を読むだけでは出てこない */
  var detFrame = null;
  function showDetail(id) {
    return new Promise(function (ok, ng) {
      if (!detFrame) {
        detFrame = document.createElement('iframe'); detFrame.setAttribute('aria-hidden', 'true'); detFrame.tabIndex = -1;
        detFrame.style.cssText = 'position:fixed;left:-9999px;top:0;width:1300px;height:900px;border:0;visibility:hidden';
        document.body.appendChild(detFrame);
      }
      var t = setTimeout(function () { ng(new Error('Phorbs の受注情報を開けませんでした')); }, 40000);
      detFrame.onload = function () { clearTimeout(t); settle(detFrame.contentWindow).then(function () { setTimeout(function () { ok(detFrame.contentWindow); }, 500); }); };
      detFrame.src = '/phorbs/pptrw040s/' + id;
    });
  }
  /* 会場が付けた資料のリンクだけを拾う（こちらから付ける添付の枠や、ファイル名のないリンクは除く） */
  function fileLinks(doc) {
    var pick = function (sel) { return Array.prototype.filter.call(doc.querySelectorAll(sel), function (a) { return a.getAttribute('href'); }); };
    var a = pick('.js-file-list a[href*="showImage"], a.append-file[href*="showImage"]');
    if (a.length) return a;
    return pick('a[href*="showImage"]').filter(function (x) { var fn = ''; try { fn = new URL(x.href).searchParams.get('filename') || ''; } catch (e) { fn = ''; } return nfkc(x.textContent) && /\.[A-Za-z0-9]{2,5}$/.test(fn); });
  }
  /* 一時的な確認：受注情報の画面を実際に表示して、資料がどこにどう出ているか（形だけ）を控える。両家名・ファイル名などの中身は入れない */
  function openFrame(url) {
    return new Promise(function (ok, ng) {
      var f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
      f.style.cssText = 'position:fixed;left:-9999px;top:0;width:1300px;height:900px;border:0;visibility:hidden';
      var t = setTimeout(function () { ng(new Error('画面を開けませんでした')); }, 40000);
      f.onload = function () { clearTimeout(t); ok(f); };
      f.src = url; document.body.appendChild(f);
    });
  }
  async function probeDetail(id) {
    var say = function (t) { diag.push(String(t)); };
    var cut = function (arr, head) { for (var i = 0; i < arr.length; i += 12) say(head + (i ? '（続き）' : '') + '：' + arr.slice(i, i + 12).join('、')); };
    var f = await openFrame('/phorbs/pptrw040s/' + id), w = f.contentWindow; await settle(w);
    await new Promise(function (r) { setTimeout(r, 2500); });
    var d = w.document, q = function (sel) { return Array.prototype.slice.call(d.querySelectorAll(sel)); };
    var vis = function (e) { return e.offsetParent ? '表示' : '非表示'; };
    var tagOf = function (e) { return e ? e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') : ''; };
    say('【表示した受注情報】題：' + nfkc(d.title).slice(0, 30) + '　base ' + (d.querySelector('base') ? 'あり' : 'なし') + '　iframe ' + q('iframe, embed, object').length + '個');
    var imgs = q('a[href*="showImage"], a[onclick*="showImage"], [src*="showImage"]');
    say('資料リンク（showImage）：' + imgs.length + '個');
    imgs.slice(0, 6).forEach(function (a, i) {
      var raw = a.getAttribute('href') || a.getAttribute('src') || '', fn = '';
      try { fn = new URL(a.href || a.src, d.baseURI).searchParams.get('filename') || ''; } catch (e) { fn = ''; }
      var head = /^https?:/.test(raw) ? '完全なURL' : raw.charAt(0) === '/' ? '/から' : raw.slice(0, 3) === '../' ? '../から' : '相対';
      say('　' + (i + 1) + '）' + tagOf(a) + '・書き方 ' + head + '・行き先 ' + pathOf(a.href || a.src || raw) + '・filename の長さ ' + fn.length + '・拡張子 ' + ((fn.match(/\.([A-Za-z0-9]{2,5})$/) || [])[1] || 'なし') + '・/ を含む ' + (/\//.test(fn) ? 'はい' : 'いいえ') + '・文字の長さ ' + nfkc(a.textContent).length + '・' + vis(a) + (a.getAttribute('onclick') ? '・onclickあり' : '') + (a.getAttribute('target') ? '・target ' + a.getAttribute('target') : '') + '・親 ' + tagOf(a.parentElement) + ' ＜ ' + tagOf(a.parentElement && a.parentElement.parentElement));
    });
    var fl = q('[id*="file" i], [class*="file" i], [name*="file" i], [id*="append" i], [name*="append" i], [id*="attach" i], [class*="attach" i], [id*="upload" i], [class*="upload" i], [id*="document" i], [class*="document" i]');
    cut(fl.slice(0, 36).map(function (e) { return tagOf(e) + (e.name ? '[' + e.name + ']' : '') + (e.type ? '（' + e.type + '）' : '') + '・値 ' + String(e.value == null ? '' : e.value).length + '字・子 ' + e.children.length + '・' + vis(e); }), 'file／append などを含む部品 ' + fl.length + '個');
    var lab = {}, words = /添付|ファイル|資料|書類|ダウンロード|進行|席次|共有|アップロード|PDF/i;
    q('th, label, legend, h1, h2, h3, h4, h5, dt, button, a.btn, li > a, .title, span, div').forEach(function (e) { if (e.children.length) return; var t = nfkc(e.textContent); if (t && t.length <= 16 && words.test(t)) lab[e.tagName.toLowerCase() + '「' + t + '」' + (e.offsetParent ? '' : '（非表示）')] = 1; });
    cut(Object.keys(lab).slice(0, 36), '画面の見出し・ボタン（添付・資料など）');
    var nav = {}; q('a[href]').forEach(function (a) { var h = a.getAttribute('href'); if (/^#|^javascript:/i.test(h)) return; var k = pathOf(a.href); if (/\/phorbs\/p[a-z]+w\d+s\/N/.test(k)) nav[k + '「' + nfkc(a.textContent).slice(0, 10) + '」'] = 1; });
    cut(Object.keys(nav).slice(0, 24), '受注ごとの別画面へのリンク');
    var oc = {}; q('[onclick]').forEach(function (e) { var m = String(e.getAttribute('onclick')).match(/^\s*([A-Za-z_$][\w$.]*)\s*\(/); var k = (m ? m[1] : 'その他') + '（' + e.tagName.toLowerCase() + '「' + nfkc(e.textContent || e.value).slice(0, 8) + '」）'; oc[k] = (oc[k] || 0) + 1; });
    cut(Object.keys(oc).slice(0, 24), 'onclick のある部品');
    var res = {}; (w.performance.getEntriesByType('resource') || []).forEach(function (r) { if (!/xmlhttprequest|fetch|iframe/.test(r.initiatorType)) return; var k = r.initiatorType + ' ' + pathOf(r.name); res[k] = (res[k] || 0) + 1; });
    cut(Object.keys(res).slice(0, 24).map(function (k) { return k + ' ×' + res[k]; }), '表示のあとに画面が読み込んだもの');
    var inl = q('script:not([src])').map(function (x) { return x.textContent; }).join('\n');
    var paths = {}; (inl.match(/["'](\/?phorbs\/[A-Za-z0-9_\/\-]+)/g) || []).forEach(function (x) { paths[x.slice(1).replace(/\/\d+(?=\/|$)/g, '/N').replace(/\d{5,}/g, 'N')] = 1; });
    say('画面内の処理に出てくる行き先：' + Object.keys(paths).slice(0, 30).join('、') + '　／ showImage ' + (inl.split('showImage').length - 1) + '回・append_file ' + (inl.split('append_file').length - 1) + '回');
    var ext = q('script[src]').map(function (x) { return (x.getAttribute('src') || '').split('?')[0].split('/').pop(); }).filter(function (n) { return /^P[A-Z]{3,5}\d+|file|upload|attach/i.test(n); });
    say('この画面用のスクリプト：' + ext.slice(0, 12).join('、'));
    var good = imgs.filter(function (a) { try { return (new URL(a.href || a.src, d.baseURI).searchParams.get('filename') || '').length > 0; } catch (e) { return false; } })[0];
    if (good) { var r = await w.fetch(good.href || good.src, { credentials: 'include' }); var b = await r.blob(); say('資料リンクを1つ開いた結果：' + r.status + '・種類 ' + (b.type || 'なし') + '・' + b.size + 'バイト'); }
    var subs = {}; q('a[href]').forEach(function (a) { var m = a.href.match(/\/phorbs\/(p[a-z]+w\d+s)\/\d+$/); if (m && m[1] !== 'pptrw040s') subs[m[1]] = a.href; });
    var ks = Object.keys(subs).slice(0, 4);
    for (var i = 0; i < ks.length; i++) {
      try {
        var hr = await w.fetch(subs[ks[i]], { credentials: 'include' }), ht = await hr.text(), sd = parse(ht), sl = {};
        Array.prototype.forEach.call(sd.querySelectorAll('th, label, legend, h1, h2, h3, h4, dt'), function (e) { var t = nfkc(e.textContent); if (t && t.length <= 14) sl[t] = 1; });
        say('別画面 ' + ks[i] + '：' + hr.status + '・題 ' + nfkc(sd.title).slice(0, 30) + '・showImage ' + sd.querySelectorAll('a[href*="showImage"]').length + '個・見出し ' + Object.keys(sl).slice(0, 40).join('、'));
      } catch (e) { say('別画面 ' + ks[i] + '：開けません'); }
    }
    f.remove();
  }

  async function run() {
    if (!/phorbs\.com$/.test(location.hostname)) return finish('Phorbs の画面を開いてから押してください。', true);
    if (!TOKEN) return finish('ボタンの中身が足りません。司会手配管理の設定から、ボタンを入れ直してください。', true);
    st('司会手配管理から、取りに行く案件を受け取っています…');
    var plan = await fetch(API + '?api=phplan&t=' + encodeURIComponent(TOKEN) + '&_=' + Date.now(), { credentials: 'omit', cache: 'no-store' }).then(function (r) { return r.json(); });
    if (!plan.ok) return finish(plan.error || '司会手配管理につながりませんでした。', true);
    if (!plan.targets.length) return finish('いま取りに行く案件はありません（3会場・前日〜90日先）。');
    var seen = {}; plan.seen.forEach(function (k) { seen[k] = 1; });
    var venues = new RegExp(plan.venues, 'i');
    bar(.08); st('Phorbs の受注を探しています…');
    W = await searchWindow();
    var opts = await settle(W);
    var top = W.document, topUrl = W.location.href;
    if (loggedOut(top)) return finish('Phorbs のログインが切れています。ログインしてから、もう一度押してください。', true);
    var form = Array.prototype.filter.call(top.forms, function (f) { return /pptrw020s/.test(f.getAttribute('action') || '') || f.querySelector('[name="enforcement_date_from"]'); })[0];
    if (!form) { shape('いまの画面', document, location.href); shape('受注の検索画面', top, topUrl); return finish('Phorbs の受注の検索画面が見つかりませんでした。', true); }
    var act = new URL(form.getAttribute('action') || '/phorbs/pptrw020s/search', location.href).href, orders = [], firstRes = null, firstUrl = '';
    for (var attempt = 0; attempt < 2 && !orders.length; attempt++) {
      var res;
      if (attempt === 0) {
        var sb = searchBody(form, plan.from, plan.to, false);
        res = parse(await W.fetch(act, { method: 'POST', credentials: 'include', body: sb }).then(function (r) { lastUrl = r.url; diag.push('検索の応答：' + r.status + (r.redirected ? '（転送あり）' : '') + '　送った項目 ' + Array.from(sb.keys()).length + '個・選択肢 ' + opts + '個'); return r.text(); }));
      } else {
        res = await submitInFrame(W, form, plan.from, plan.to); lastUrl = W.location.href;
        diag.push('画面の検索ボタンで検索し直し：題 ' + nfkc(res.title).slice(0, 30));
      }
      if (!firstRes) { firstRes = res; firstUrl = lastUrl; }
      if (loggedOut(res)) return finish('Phorbs のログインが切れています。ログインしてから、もう一度押してください。', true);
      var pg = 0, pages = {}, went = { 1: 1 };
      for (;;) {
        var rows = readRows(res), before = orders.length; rows.forEach(function (o) { if (!orders.some(function (x) { return x.id === o.id; })) orders.push(o); });
        var found = pageLinks(res); Object.keys(found).forEach(function (k) { pages[k] = found[k]; });
        var no = Object.keys(pages).map(Number).filter(function (n) { return !went[n]; }).sort(function (a, b) { return a - b; })[0];
        var nx = no ? pages[no] : nextLink(res); if (no) went[no] = 1;
        if (!nx || !rows.length || (pg && orders.length === before) || ++pg > 40) break;
        st('Phorbs の受注を探しています…（' + orders.length + '件）'); res = parse(await get(nx));
      }
    }
    if (orders.length) diag.length = 0;
    if (!orders.length) { diag.push('期間：' + plan.from + '〜' + plan.to); shape('いまの画面', document, location.href); shape('受注の検索画面', top, topUrl); shape('検索の結果', firstRes, firstUrl); }
    var ours = orders.filter(function (o) { return venues.test(o.store) || !o.store; });
    bar(.2);
    var hits = [];
    plan.targets.forEach(function (c) {
      var o = ours.filter(function (x) { return x.date === c.date && c.sn.every(function (s) { return x.names.indexOf(s) >= 0; }); })[0];
      if (o) hits.push({ c: c, o: o });
    });
    info = '受注 ' + orders.length + '件（3会場 ' + ours.length + '件）・司会手配管理の案件 ' + plan.targets.length + '件のうち一致 ' + hits.length + '件';
    line('受注 ' + orders.length + '件（3会場 ' + ours.length + '件）・司会手配管理の案件と一致 ' + hits.length + '件');
    if (!hits.length) return finish('一致する受注はありませんでした。');
    var got = 0, dup = 0, fail = 0, att = 0, why = {}, firstDet = null, firstAtt = '', stage = '';
    var note = function (k) { k = String(k).slice(0, 90); why[k] = (why[k] || 0) + 1; };
    hits.sort(function (a, b) { return a.c.date < b.c.date ? -1 : a.c.date > b.c.date ? 1 : 0; });   // 施行日の近い順
    var t0 = Date.now(), rest = 0;
    if (MAX && hits.length > MAX) { rest = hits.length - MAX; hits = hits.slice(0, MAX); }
    for (var i = 0; i < hits.length; i++) {
      if (Date.now() - t0 > 6 * 60 * 1000) { rest += hits.length - i; break; }   // 1回は6分まで。続きは次の回に（取り込み済みは飛ばすので、重複しない）
      var h = hits[i]; bar(.2 + .8 * i / hits.length); st('資料を確かめています（' + (i + 1) + '／' + hits.length + '）…');
      var dw = await showDetail(h.o.id), det = dw.document; if (!firstDet) firstDet = det;
      if (loggedOut(det)) return finish('Phorbs のログインが切れています。ログインしてから、もう一度押してください。', true);
      var links = fileLinks(det);
      var uniq = {}; att += links.length;
      for (var j = 0; j < links.length; j++) {
        var a = links[j], href = a.href;
        var fid = (href.match(/[?&]id=(\d+)/) || [])[1] || String(j);
        var name = (a.textContent || '').trim() || decodeURIComponent((href.match(/filename=([^&]+)/) || [])[1] || '資料');
        var key = 'PH:' + h.o.id + ':' + fid + ':' + name;
        if (/[?&]filename=(&|$)/.test(href)) { att--; continue; }   // ファイル名が空のリンクは、資料がないときの空の枠
        if (uniq[key]) continue; uniq[key] = 1;
        if (seen[key]) { dup++; continue; }
        try {
          stage = '添付の取得';
          var blob = await dw.fetch(href, { credentials: 'include' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); });
          var ext = (name.match(/\.([A-Za-z0-9]{2,5})$/) || [])[1] || ((blob.type.split('/')[1] || '').replace('jpeg', 'jpg').slice(0, 5));
          if (!firstAtt) firstAtt = '添付の形：' + pathOf(href) + '・種類 ' + (blob.type || 'なし') + '・' + blob.size + 'バイト・拡張子 ' + (ext || 'なし');
          stage = '司会手配管理への送信';
          var r = await fetch(API, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ kind: 'phdoc', t: TOKEN, caseId: h.c.id, key: key, title: name.replace(/\.[A-Za-z0-9]{2,5}$/, ''), ext: ext, mime: blob.type || 'application/octet-stream', b64: await toB64(blob) }) }).then(function (x) { return x.json(); });
          if (r.ok) { if (r.dup) dup++; else { got++; seen[key] = 1; line(h.c.date + '　' + name, true); } } else { fail++; note('司会手配管理の返事：' + (r.error || '理由なし')); line('送れませんでした：' + name + '（' + (r.error || '') + '）'); }
        } catch (e) { fail++; note(stage + '：' + (e && e.message || e)); line('送れませんでした：' + name); }
      }
    }
    info += '・添付 ' + att + '件（取り込み済み ' + dup + '件）';
    if (fail || !att) { try { await probeDetail(hits[0].o.id); } catch (e) { diag.push('受注情報の確認で止まりました：' + (e && e.message || e)); } }
    if (fail) { diag.push('送れなかった理由：' + Object.keys(why).map(function (k) { return k + ' ×' + why[k]; }).join('／')); if (firstAtt) diag.push(firstAtt); if (firstDet) shape('受注の詳細', firstDet, '/phorbs/pptrw040s/0'); }
    if (rest) info += '・次の回に回した受注 ' + rest + '件';
    finish(got ? got + '件を取り込みました。15分以内に、司会者あての資料送付の下書きができます。' + (fail ? '（' + fail + '件は送れませんでした）' : '') + (rest ? '（続きは次の回に取り込みます）' : '')
      : fail ? fail + '件を送れませんでした。少しおいて、もう一度押してください。' : '新しい資料はありませんでした。', !got && !!fail);
  }
  run().catch(function (e) { finish('止まりました：' + (e && e.message || e) + '。もう一度押してください。', true); });
})();
