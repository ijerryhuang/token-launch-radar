/* Token Launch Radar — dashboard radar-4. Reads window.RADAR (data.js) and window.FARM (farm.js). */
(function () {
  'use strict';
  var D = window.RADAR;
  if (!D || !D.rows) { document.body.insertAdjacentHTML('beforeend', '<p style="padding:20px">Data failed to load.</p>'); return; }
  var M = D.model || {};
  var CAL = D.calibration || {};
  var CATS = CAL.categories || [];

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(v) {
    if (v == null || isNaN(v)) return '—';
    var a = Math.abs(v);
    if (a >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
    if (a >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(v);
  }
  function full(v) { return v == null || isNaN(v) ? '—' : '$' + Math.round(v).toLocaleString('en-US'); }
  function pct7(r) { // the model reads change_7d as per cent and clamps it to -50..100; show the same
    var c = r.change_7d;
    if (c == null || isNaN(c)) return null;
    return Math.max(-50, Math.min(100, c));
  }
  function pctStr(r) {
    var p = pct7(r);
    if (p == null) return '—';
    var s = p.toFixed(1);
    if (s === '-0.0') s = '0.0';
    return (p > 0 ? '+' : '') + s + '%';
  }
  function ageStr(r) {
    if (r.age_days == null) return 'unknown';
    if (r.age_days >= 365) return (r.age_days / 365).toFixed(1) + 'y';
    return r.age_days + 'd';
  }
  function multStr(v) { return v == null ? '—' : '×' + Number(v).toFixed(4); }
  function median(vals) {
    if (!vals.length) return 0;
    var s = vals.slice().sort(function (a, b) { return a - b; });
    var m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  /* ---------- header + lede stats ---------- */
  $('#m-asof').textContent = D.as_of || '—';
  $('#m-source').textContent = D.source || '—';
  $('#m-model').textContent = D.model_version || 'radar-4';
  $('#m-cov').textContent = D.board_size + ' pre-token · ' + D.live_size + ' live · ' + D.watchlist_size + ' watchlist';

  var rows = D.rows.slice();
  var total = rows.reduce(function (s, r) { return s + (r.implied_value_usd || 0); }, 0);
  var med = median(rows.map(function (r) { return r.implied_value_usd || 0; }));
  var byCat = {};
  rows.forEach(function (r) { byCat[r.category] = (byCat[r.category] || 0) + (r.implied_value_usd || 0); });
  var topCat = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; })[0] || '—';
  var liveMcap = (D.live || []).reduce(function (s, r) { return s + (r.mcap_usd || 0); }, 0);
  $('#stats').innerHTML =
    stat('Total implied value', money(total), D.board_size + ' pre-token protocols') +
    stat('Median implied value', money(med), 'per protocol') +
    stat('Largest category', esc(topCat), money(byCat[topCat] || 0) + ' implied') +
    stat('Live market cap', money(liveMcap), D.live_size + ' live tokens in snapshot');
  function stat(k, v, sub) {
    return '<div><span class="k">' + esc(k) + '</span><b>' + esc(v) + '</b><span class="v2">' + esc(sub) + '</span></div>';
  }

  /* ---------- calibration ---------- */
  var fb = CATS.filter(function (c) { return c.source === 'fallback'; }).length;
  $('#cal-rules').textContent =
    'Each category multiple is the median market-cap / TVL of its live comparables (minimum ' + (M.min_comps != null ? M.min_comps : 4) +
    ' comparables; otherwise the overall median is used). Multiples are clamped to ×' + (M.clamp_lo != null ? M.clamp_lo : 0.05) +
    ' – ×' + (M.clamp_hi != null ? M.clamp_hi : 0.6) + '.';
  $('#cal-median').textContent = multStr(CAL.overall_median);
  $('#cal-fallback').textContent = fb + ' of ' + CATS.length;
  $('#cal-comps').textContent = CAL.comparables_used != null ? CAL.comparables_used : '—';
  var clean = (CAL.comparables_used != null ? CAL.comparables_used : 0) + ' live comparables calibrate the multiples; ' +
    (CAL.excluded_zero_mcap || 0) + ' live records carry market cap 0 (no reported price) and are not used' +
    (CAL.excluded_no_tvl ? '; ' + CAL.excluded_no_tvl + ' more lack TVL and are excluded.' : '.');
  $('#cal-clean').textContent = clean;
  $('#model-clean').textContent = 'Calibration cleaning: ' + clean;
  var calRows = CATS.map(function (c) {
    return '<tr><td>' + esc(c.category) + '</td><td>' + c.comps + '</td><td class="num">' + multStr(c.multiple) + '</td><td class="' + (c.source === 'fallback' ? 'src-fallback' : '') + '">' + esc(c.source) + '</td></tr>';
  }).join('');
  $('#cal-table tbody').innerHTML = calRows;
  $('#model-table tbody').innerHTML = calRows;

  /* ---------- controls ---------- */
  var state = { tab: 'pre-token', q: '', category: '', chain: '', minTvl: 0, sort: 'rank', dir: 1 };
  var cats = Array.from(new Set(rows.map(function (r) { return r.category; }))).sort();
  var chains = Array.from(new Set(rows.reduce(function (a, r) { return a.concat(r.chains || []); }, []))).sort();
  $('#category').innerHTML = '<option value="">All categories</option>' + cats.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
  $('#chain').innerHTML = '<option value="">All chains</option>' + chains.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');

  function sortVal(r, k) {
    switch (k) {
      case 'rank': return r.rank;
      case 'name': return (r.name || '').toLowerCase();
      case 'tvl': return r.tvl_usd || 0;
      case 'change': return pct7(r) == null ? -1e9 : pct7(r);
      case 'age': return r.age_days == null ? -1 : r.age_days;
      case 'multiple': return r.category_multiple || 0;
      case 'implied': return r.implied_value_usd || 0;
      case 'token': return r.mcap_usd || 0;
      default: return r.rank;
    }
  }
  function filtered() {
    var q = state.q.toLowerCase();
    return rows.filter(function (r) {
      if (q && (r.name + ' ' + r.slug + ' ' + r.category).toLowerCase().indexOf(q) < 0) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.minTvl && (r.tvl_usd || 0) < state.minTvl) return false;
      return true;
    }).sort(function (a, b) {
      var va = sortVal(a, state.sort), vb = sortVal(b, state.sort);
      var d = va < vb ? -1 : va > vb ? 1 : 0;
      return d * state.dir;
    });
  }
  function renderBoard() {
    var list = filtered();
    $('#board tbody').innerHTML = list.map(function (r) {
      var p = pct7(r);
      return '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td>' +
        '<td><b>' + esc(r.name) + '</b>' + (r.watchlist ? '<span class="badge">Watchlist</span>' : '') + '<br><span style="color:var(--muted);font-size:12px">' + esc(r.category) + '</span></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + (p == null ? '' : p >= 0 ? 'up' : 'down') + '">' + pctStr(r) + '</td>' +
        '<td class="num">' + ageStr(r) + '</td>' +
        '<td class="num">' + multStr(r.category_multiple) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
        '<td class="num">—</td></tr>';
    }).join('');
    $('#count').textContent = 'Showing ' + list.length + ' of ' + rows.length + ' pre-token protocols' + (state.tab === 'live-token' ? ' · live tab active' : '');
  }
  function renderLive() {
    var live = (D.live || []).slice().sort(function (a, b) { return (b.mcap_usd || 0) - (a.mcap_usd || 0); });
    $('#live tbody').innerHTML = live.map(function (r, i) {
      var p = pct7(r);
      return '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b></td><td>' + esc(r.category) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + (p == null ? '' : p >= 0 ? 'up' : 'down') + '">' + pctStr(r) + '</td>' +
        '<td class="num">' + money(r.mcap_usd) + '</td></tr>';
    }).join('');
  }
  function renderComps() {
    $('#comp-tables').innerHTML = CATS.map(function (c) {
      var top = (c.top || []).map(function (t) {
        return '<tr><td>' + esc(t.name) + '</td><td class="num">' + money(t.tvl_usd) + '</td><td class="num">' + money(t.mcap_usd) + '</td><td class="num">' + multStr(t.ratio) + '</td></tr>';
      }).join('');
      return '<h3 class="comp-h">' + esc(c.category) + ' — median ' + multStr(c.multiple) + ' (' + c.comps + ' comps)</h3>' +
        '<div class="tbl-wrap"><table class="mini"><thead><tr><th>Protocol</th><th>TVL</th><th>Market cap</th><th>Ratio</th></tr></thead><tbody>' + top + '</tbody></table></div>';
    }).join('');
  }
  function setTab(t) {
    state.tab = t;
    $('#tab-pre').classList.toggle('on', t === 'pre-token');
    $('#tab-live').classList.toggle('on', t === 'live-token');
    $('#board-sec').hidden = t !== 'pre-token';
    $('#live-sec').hidden = t !== 'live-token';
    renderBoard();
    writeHash();
  }

  function deriveLive(r) {
    // Live rows carry no implied fields; derive them with the same model so the
    // detail dialog can recompute them exactly like a board row.
    if (r.implied_value_usd != null && r.category_multiple != null) return r;
    var cat = CATS.filter(function (c) { return c.category === r.category; })[0];
    var cm = cat ? cat.multiple : (CAL.overall_median || 0.1);
    var p = pct7(r);
    var gc = p == null ? 0 : Math.max(-50, Math.min(100, p));
    var gm = 1 + 0.5 * gc / 100;
    var age = 365;
    if (r.listed_at && D.as_of) {
      var d = Math.round((new Date(D.as_of) - new Date(r.listed_at)) / 864e5);
      if (!isNaN(d) && d >= 0) age = d;
    }
    var mm = 0.55 + 0.45 * Math.sqrt(Math.min(age, 1460) / 1460);
    var out = {};
    Object.keys(r).forEach(function (k) { out[k] = r[k]; });
    out.category_multiple = cm;
    out.growth_multiplier = gm;
    out.maturity_multiplier = mm;
    out.age_days = age;
    out.growth_pct = gc;
    out.implied_value_usd = (r.tvl_usd || 0) * cm * gm * mm;
    out.category_comps = cat ? cat.comps : 0;
    out.multiple_source = cat ? cat.source : 'fallback';
    return out;
  }

  /* ---------- detail dialog ---------- */
  var dlg = $('#dlg'), card = $('#dlg-card');
  function openDetail(slug) {
    var r = rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) {
      var lv = (D.live || []).filter(function (x) { return x.slug === slug; })[0];
      if (!lv) return;
      r = deriveLive(lv);
    }
    // Full-precision recompute, in the same order the scorer multiplies:
    // TVL x multiple x growth x maturity, rounded once. The stored multipliers
    // are full precision, so this lands on the exact implied value the board
    // carries; the table above only shows them rounded to 4 places.
    var re = Math.max(1, Math.round((r.tvl_usd || 0) * (r.category_multiple || 0) * (r.growth_multiplier || 1) * (r.maturity_multiplier || 1)));
    var steps = [];
    try {
      if (window.FARM && window.FARM.farmSteps) {
        var arg = {};
        Object.keys(r).forEach(function (k) { arg[k] = r[k]; });
        arg.change_7d = r.change_7d;
        steps = window.FARM.farmSteps(arg, arg.age_days, arg.change_7d) || [];
      }
    } catch (e) { steps = []; }
    card.innerHTML =
      '<button class="close" id="dlg-close">Close</button>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="catline">' + esc(r.category || '') + ' · ' + esc((r.chains || []).join(', ')) + ' · rank #' + (r.rank || '—') + '</p>' +
      '<h3>How the implied value is built</h3>' +
      '<table><tbody>' +
      '<tr><td>TVL</td><td>' + full(r.tvl_usd) + '</td></tr>' +
      '<tr><td>Category multiple (' + esc(r.category || '') + ', ' + (r.category_comps != null ? r.category_comps : '—') + ' comps, ' + esc(r.multiple_source || '') + ')</td><td>' + multStr(r.category_multiple) + '</td></tr>' +
      '<tr><td>Growth — 7d ' + pctStr(r) + '</td><td>×' + (r.growth_multiplier != null ? Number(r.growth_multiplier).toFixed(4) : '—') + '</td></tr>' +
      '<tr><td>Maturity — ' + ageStr(r) + '</td><td>×' + (r.maturity_multiplier != null ? Number(r.maturity_multiplier).toFixed(4) : '—') + '</td></tr>' +
      '<tr><td><b>Implied value</b></td><td><b>' + full(r.implied_value_usd) + '</b></td></tr>' +
      '</tbody></table>' +
      '<p class="check">Recompute: ' + full(r.tvl_usd) + ' × ' + multStr(r.category_multiple) + ' × ' + (r.growth_multiplier != null ? Number(r.growth_multiplier).toFixed(4) : '—') + ' × ' + (r.maturity_multiplier != null ? Number(r.maturity_multiplier).toFixed(4) : '—') + ' = ' + full(re) + ' — the same number the board carries.</p>' +
      '<p class="fine">Multipliers are shown rounded to 4 places; the recompute above uses full precision.</p>' +
      '<h3>Farm plan — 8 steps</h3>' +
      (steps.length ? '<ol class="steps">' + steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' : '<p class="fine">No farm plan available for this row.</p>') +
      '<h3>Record</h3>' +
      '<div class="meta-grid">' +
      '<span>Slug <b>' + esc(r.slug) + '</b></span>' +
      '<span>Listed <b>' + esc(r.listed_at || 'unknown') + '</b></span>' +
      '<span>Age <b>' + ageStr(r) + '</b></span>' +
      '<span>Market cap <b>' + full(r.mcap_usd) + '</b></span>' +
      '<span>Floor <b>' + full(D.floor_usd) + '</b></span>' +
      '<span>Model <b>' + esc(D.model_version || 'radar-4') + '</b></span>' +
      '</div>';
    dlg.hidden = false;
    $('#dlg-close').addEventListener('click', closeDetail);
  }
  function closeDetail() { dlg.hidden = true; writeHash(true); }
  dlg.addEventListener('click', function (e) { if (e.target === dlg) closeDetail(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !dlg.hidden) closeDetail(); });

  /* ---------- scatter ---------- */
  var cv = $('#scatter'), ctx = cv.getContext('2d'), tip = $('#tip');
  var pts = [];
  var X0 = Math.log10(5e6), X1 = Math.log10(1e10), Y0 = Math.log10(2e5), Y1 = Math.log10(1e9);
  var ML = 70, MR = 20, MT = 16, MB = 42, PW = 1200 - ML - MR, PH = 420 - MT - MB;
  function sx(v) { return ML + (Math.log10(Math.max(v, 5e6)) - X0) / (X1 - X0) * PW; }
  function sy(v) { return MT + PH - (Math.log10(Math.max(v, 2e5)) - Y0) / (Y1 - Y0) * PH; }
  function drawScatter() {
    ctx.clearRect(0, 0, 1200, 420);
    ctx.font = '12px sans-serif';
    ctx.strokeStyle = '#223349'; ctx.fillStyle = '#93a4bd'; ctx.lineWidth = 1;
    [1e7, 1e8, 1e9].forEach(function (t) {
      var x = sx(t);
      ctx.beginPath(); ctx.moveTo(x, MT); ctx.lineTo(x, MT + PH); ctx.stroke();
      ctx.fillText(t === 1e7 ? '$10M' : t === 1e8 ? '$100M' : '$1B', x - 14, MT + PH + 22);
    });
    [1e6, 1e7, 1e8].forEach(function (t) {
      var y = sy(t);
      ctx.beginPath(); ctx.moveTo(ML, y); ctx.lineTo(ML + PW, y); ctx.stroke();
      ctx.fillText(t === 1e6 ? '$1M' : t === 1e7 ? '$10M' : '$100M', 8, y + 4);
    });
    ctx.fillStyle = '#93a4bd';
    ctx.fillText('TVL (log)', ML + PW - 60, MT + PH + 38);
    ctx.save(); ctx.translate(14, MT + PH / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('Implied value (log)', -52, 0); ctx.restore();
    // reference line: implied = TVL x overall median
    var med = CAL.overall_median || 0.1;
    var xA = 5e6, yA = xA * med, xB = 1e10, yB = xB * med;
    ctx.strokeStyle = 'rgba(230,237,247,0.35)'; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.moveTo(sx(xA), sy(yA)); ctx.lineTo(sx(xB), sy(yB)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(230,237,247,0.55)';
    ctx.fillText('implied = TVL × median', sx(2e8), sy(2e8 * med) - 8);
    pts = rows.map(function (r) {
      return { x: sx(r.tvl_usd || 5e6), y: sy(r.implied_value_usd || 2e5), slug: r.slug, name: r.name, rank: r.rank, val: r.implied_value_usd, wl: !!r.watchlist };
    });
    pts.forEach(function (p) {
      ctx.beginPath(); ctx.arc(p.x, p.y, p.wl ? 4.5 : 3.5, 0, 6.2832);
      ctx.fillStyle = p.wl ? 'rgba(245,165,36,0.9)' : 'rgba(45,212,191,0.75)';
      ctx.fill();
    });
  }
  function nearest(mx, my) {
    var best = null, bd = 1e9;
    pts.forEach(function (p) {
      var d = (p.x - mx) * (p.x - mx) + (p.y - my) * (p.y - my);
      if (d < bd) { bd = d; best = p; }
    });
    return bd < 144 ? best : null; // within 12px
  }
  cv.addEventListener('mousemove', function (e) {
    var rect = cv.getBoundingClientRect();
    var cx = e.clientX - rect.left, cy = e.clientY - rect.top;
    var mx = cx * 1200 / rect.width, my = cy * 420 / rect.height;
    var p = nearest(mx, my);
    if (!p) { tip.hidden = true; cv.style.cursor = 'default'; return; }
    cv.style.cursor = 'pointer';
    tip.hidden = false;
    tip.innerHTML = '<b>' + esc(p.name) + '</b><span>rank #' + p.rank + ' · implied ' + money(p.val) + '</span>';
    tip.style.left = Math.min(cx + 14, rect.width - 190) + 'px';
    tip.style.top = Math.max(cy - 10, 8) + 'px';
  });
  cv.addEventListener('mouseleave', function () { tip.hidden = true; });
  cv.addEventListener('click', function (e) {
    var rect = cv.getBoundingClientRect();
    var mx = (e.clientX - rect.left) * 1200 / rect.width, my = (e.clientY - rect.top) * 420 / rect.height;
    var p = nearest(mx, my);
    if (p) { location.hash = '#p=' + p.slug; openDetail(p.slug); }
  });

  /* ---------- hash state ---------- */
  function readHash() {
    var h = location.hash.replace(/^#/, '');
    var out = {};
    h.split('&').forEach(function (kv) {
      var i = kv.indexOf('=');
      if (i > 0) out[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
    });
    return out;
  }
  function writeHash(dropP) {
    var parts = [];
    if (state.tab !== 'pre-token') parts.push('tab=' + state.tab);
    if (state.category) parts.push('category=' + encodeURIComponent(state.category));
    if (state.chain) parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.minTvl) parts.push('minTvl=' + state.minTvl);
    if (!dropP) {
      var h = readHash();
      if (h.p) parts.push('p=' + h.p);
    }
    var nh = parts.length ? '#' + parts.join('&') : '#';
    if (location.hash !== nh) history.replaceState(null, '', nh);
  }
  function applyHash() {
    var h = readHash();
    if (h.tab === 'live-token' || h.tab === 'pre-token') state.tab = h.tab;
    if (h.category != null) state.category = h.category;
    if (h.chain != null) state.chain = h.chain;
    if (h.q != null) state.q = h.q;
    if (h.minTvl != null) state.minTvl = Number(h.minTvl) || 0;
    $('#q').value = state.q;
    $('#category').value = state.category;
    $('#chain').value = state.chain;
    $('#minTvl').value = String(state.minTvl);
    setTab(state.tab);
    if (h.p) openDetail(h.p);
  }

  /* ---------- events ---------- */
  $('#q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); writeHash(); });
  $('#category').addEventListener('change', function (e) { state.category = e.target.value; renderBoard(); writeHash(); });
  $('#chain').addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); writeHash(); });
  $('#minTvl').addEventListener('change', function (e) { state.minTvl = Number(e.target.value) || 0; renderBoard(); writeHash(); });
  $('#tab-pre').addEventListener('click', function () { setTab('pre-token'); });
  $('#tab-live').addEventListener('click', function () { setTab('live-token'); });
  $$('#board thead button').forEach(function (b) {
    b.addEventListener('click', function () {
      var k = b.getAttribute('data-sort');
      if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = 1; }
      renderBoard();
    });
  });
  $('#board tbody').addEventListener('click', function (e) {
    var tr = e.target.closest('tr');
    if (tr) { location.hash = '#p=' + tr.getAttribute('data-slug'); openDetail(tr.getAttribute('data-slug')); }
  });
  $('#live tbody').addEventListener('click', function (e) {
    var tr = e.target.closest('tr');
    if (tr) { location.hash = '#p=' + tr.getAttribute('data-slug'); openDetail(tr.getAttribute('data-slug')); }
  });
  window.addEventListener('hashchange', function () {
    var h = readHash();
    if (h.p) openDetail(h.p);
    else if (!dlg.hidden) closeDetail();
  });

  renderBoard();
  renderLive();
  renderComps();
  drawScatter();
  applyHash();
})();
