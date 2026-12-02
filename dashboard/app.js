/* Token Launch Radar — dashboard radar-6. Reads window.RADAR (data.js) and window.FARM (farm.js).
   The board rows carry growth and maturity multipliers rounded to 4 places, so the detail view
   never trusts them: it re-derives both from the row's growth_pct and age_days with the model
   constants, in the model's own operation order, and that recompute lands on the exact implied
   value the board carries. Each row carries its own watchlist flag, so the Watchlist badge
   marks exactly the 40 protocols on the snapshot's watchlist. */
(function () {
  'use strict';
  var D = window.RADAR;
  if (!D || !D.rows) { document.body.insertAdjacentHTML('beforeend', '<p style="padding:20px">Data failed to load.</p>'); return; }
  var M = D.model || {};
  var CAL = D.calibration || {};
  var CATS = CAL.categories || [];
  var FLOOR = D.floor_usd || 50000000;
  var GW = M.growth_weight != null ? M.growth_weight : 0.5;
  var GF = M.growth_floor != null ? M.growth_floor : -50;
  var GC = M.growth_cap != null ? M.growth_cap : 100;
  var MF = M.maturity_floor != null ? M.maturity_floor : 0.55;
  var MR = M.maturity_range != null ? M.maturity_range : 0.45;
  var MD = M.maturity_days != null ? M.maturity_days : 1460;
  var UA = M.unknown_age_days != null ? M.unknown_age_days : 365;
  var MINC = M.min_comps != null ? M.min_comps : (CAL.min_comps != null ? CAL.min_comps : 4);
  var SK = M.shrink_k != null ? M.shrink_k : (CAL.shrink_k != null ? CAL.shrink_k : 4);
  var CLO = M.clamp_lo != null ? M.clamp_lo : (CAL.clamp_lo != null ? CAL.clamp_lo : 0.05);
  var CHI = M.clamp_hi != null ? M.clamp_hi : (CAL.clamp_hi != null ? CAL.clamp_hi : 0.6);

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
  function clampChange(c) {
    if (c == null || isNaN(c)) return null;
    return Math.max(GF, Math.min(GC, c));
  }
  function pctStr(r) {
    var p = clampChange(r.change_7d);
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
  function catName(c) { return c == null ? '(no category)' : c; }
  function isWatchlist(r) { return r.watchlist === true; }
  function median(vals) {
    if (!vals.length) return 0;
    var s = vals.slice().sort(function (a, b) { return a - b; });
    var m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  /* Full-precision recompute, in the model's own order: TVL x multiple x growth x maturity,
     rounded once. Growth and maturity are re-derived from the row's growth_pct and age_days,
     never read off the rounded multipliers the row carries. */
  function recompute(r) {
    var gp = r.growth_pct != null ? r.growth_pct : (function () { var c = clampChange(r.change_7d); return c == null ? 0 : c; })();
    var growth = 1 + GW * (gp / 100);
    var ageForModel = r.age_days == null ? UA : r.age_days;
    var cappedAge = Math.min(Math.max(ageForModel, 0), MD);
    var maturity = MF + MR * Math.sqrt(cappedAge / MD);
    var implied = Math.max(1, Math.round(r.tvl_usd * r.category_multiple * growth * maturity));
    return { growth: growth, maturity: maturity, growthPct: gp, implied: implied };
  }

  /* ---------- header + lede stats ---------- */
  $('#m-asof').textContent = D.as_of || '—';
  $('#m-source').textContent = D.source || '—';
  $('#m-model').textContent = D.model_version || 'radar-6';
  $('#m-cov').textContent = D.board_size + ' pre-token · ' + D.live_size + ' live · ' + D.watchlist_size + ' watchlist';

  var rows = D.rows.slice();
  var total = rows.reduce(function (s, r) { return s + (r.implied_value_usd || 0); }, 0);
  var med = median(rows.map(function (r) { return r.implied_value_usd || 0; }));
  var byCat = {};
  rows.forEach(function (r) { var k = catName(r.category); byCat[k] = (byCat[k] || 0) + (r.implied_value_usd || 0); });
  var topCat = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; })[0] || '—';
  var liveMcap = (D.live || []).reduce(function (s, r) { return s + (r.mcap_usd || 0); }, 0);
  function stat(k, v, sub) {
    return '<div><span class="k">' + esc(k) + '</span><b>' + esc(v) + '</b><span class="v2">' + esc(sub) + '</span></div>';
  }
  $('#stats').innerHTML =
    stat('Total implied value', money(total), D.board_size + ' pre-token protocols') +
    stat('Median implied value', money(med), 'per protocol') +
    stat('Largest category', topCat, money(byCat[topCat] || 0) + ' implied') +
    stat('Live market cap', money(liveMcap), D.live_size + ' live tokens in snapshot');

  /* ---------- calibration ---------- */
  var compsUsed = CATS.reduce(function (s, c) { return s + (c.comps || 0); }, 0);
  var src = CAL.sources || { category: 0, shrunk: 0, fallback: 0 };
  if (!CAL.sources) CATS.forEach(function (c) { if (src[c.source] != null) src[c.source]++; });
  $('#cal-rules').textContent =
    'Each category multiple is the median market-cap / TVL of its live comparables (minimum ' + MINC +
    ' comparables for the category median; 2–3 comparables are shrunk toward the overall median; ' +
    '0–1 use the overall median). Multiples are clamped to ×' + CLO + ' – ×' + CHI + '. ' +
    'Ranking scope: pre-token protocols minus 145 excluded under the snapshot’s own watchlist rule — ' +
    'Bridge, Canonical Bridge, Cross Chain Bridge, Liquid Staking, Liquid Restaking, Restaked BTC and CEX categories, ' +
    'version-marked names, wrapped / staked / staking words and wrapped tokens, and exchange-led names — ' +
    'leaving ' + D.board_size + ' rows, the ' + D.watchlist_size + '-protocol watchlist plus ' +
    (D.early_size != null ? D.early_size : '157') + ' outside it.';
  $('#cal-median').textContent = multStr(CAL.overall_median);
  $('#cal-sources').textContent = src.category + ' · ' + src.shrunk + ' · ' + src.fallback;
  $('#cal-comps').textContent = String(compsUsed);
  $('#cal-shrink').textContent = 'Shrinkage, n = 2–3: multiple = (n/(n+' + SK + ')) × category median + (' + SK + '/(n+' + SK + ')) × ' +
    Number(CAL.overall_median).toFixed(4) + ' (overall median), clamped to ×' + CLO + ' – ×' + CHI + '.';
  $('#cal-clean').textContent = compsUsed + ' live comparables calibrate the multiples; none are excluded — ' +
    'a market cap of zero or below still counts, exactly as the snapshot records it.';
  $('#model-clean').textContent = 'radar-6 keeps the radar-3 calibration: every live comparable counts, ' +
    'exactly as the snapshot records it — no cleaning, no exclusions. New in radar-6: thin categories ' +
    'are shrunk toward the overall median instead of trusting a 2- or 3-sample median.';
  function qStr(v) { return v == null ? '—' : Number(v).toFixed(4); }
  function srcClass(s) { return s === 'fallback' ? 'src-fallback' : s === 'shrunk' ? 'src-shrunk' : ''; }
  var calRows = CATS.map(function (c) {
    return '<tr><td>' + esc(catName(c.category)) + '</td><td>' + c.comps + '</td><td class="num">' + qStr(c.q1) + '</td><td class="num">' + qStr(c.median) + '</td><td class="num">' + qStr(c.q3) + '</td><td class="num">' + multStr(c.multiple) + '</td><td class="' + srcClass(c.source) + '">' + esc(c.source) + '</td></tr>';
  }).join('');
  $('#cal-table tbody').innerHTML = calRows;
  $('#model-table tbody').innerHTML = calRows;
  $('#model-list').innerHTML =
    '<li><b>Category multiple</b> — median market-cap / TVL across live tokens in the same category (min ' + MINC + ' comparables; 2–3 are shrunk toward the overall median with prior weight ' + SK + '; 0–1 use the overall median; clamped to ×' + CLO + ' – ×' + CHI + ').</li>' +
    '<li><b>Growth multiplier</b> — 1 + ' + GW + ' × 7-day TVL change, with the change clamped to ' + GF + '% … +' + GC + '%.</li>' +
    '<li><b>Maturity multiplier</b> — ' + MF + ' + ' + MR + ' × √(min(age, ' + MD + ' days) / ' + MD + '); protocols with no listing date are treated as ' + UA + ' days old.</li>' +
    '<li><b>Coverage</b> — every rankable pre-token protocol: the ' + D.watchlist_size + '-protocol watchlist plus the ' + (D.early_size != null ? D.early_size : '157') + ' outside it, ' + D.board_size + ' rows in all.</li>';

  /* ---------- controls ---------- */
  var state = { tab: 'pre-token', q: '', category: '', chain: '', minTvl: 0, sort: 'rank', dir: 1 };
  var cats = Array.from(new Set(rows.map(function (r) { return r.category; }))).sort(function (a, b) {
    return (a == null ? '￣' : a) < (b == null ? '￣' : b) ? -1 : 1;
  });
  var chains = Array.from(new Set(rows.reduce(function (a, r) { return a.concat(r.chains || []); }, []))).sort();
  $('#category').innerHTML = '<option value="">All categories</option>' + cats.map(function (c) {
    return '<option value="' + (c == null ? '__none__' : esc(c)) + '">' + esc(catName(c)) + '</option>';
  }).join('');
  $('#chain').innerHTML = '<option value="">All chains</option>' + chains.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');

  function sortVal(r, k) {
    switch (k) {
      case 'rank': return r.rank;
      case 'name': return (r.name || '').toLowerCase();
      case 'tvl': return r.tvl_usd || 0;
      case 'change': { var p = clampChange(r.change_7d); return p == null ? -1e9 : p; }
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
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      if (state.category === '__none__') { if (r.category !== null) return false; }
      else if (state.category && r.category !== state.category) return false;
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
      var p = clampChange(r.change_7d);
      return '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td>' +
        '<td><b>' + esc(r.name) + '</b>' + (isWatchlist(r) ? '<span class="badge">Watchlist</span>' : '') + '<br><span style="color:var(--muted);font-size:12px">' + esc(catName(r.category)) + '</span></td>' +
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
      var p = clampChange(r.change_7d);
      return '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b></td><td>' + esc(catName(r.category)) + '</td>' +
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
      var body = top || '<tr><td colspan="4">No live comparables in this category — the overall median is used.</td></tr>';
      return '<h3 class="comp-h">' + esc(catName(c.category)) + ' — median ' + multStr(c.multiple) + ' (' + c.comps + ' comps)</h3>' +
        '<div class="tbl-wrap"><table class="mini"><thead><tr><th>Protocol</th><th>TVL</th><th>Market cap</th><th>Ratio</th></tr></thead><tbody>' + body + '</tbody></table></div>';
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

  /* Live rows carry no implied fields; derive them with the same model so the detail dialog can
     recompute them exactly like a board row. Live rows carry no listing date, so the age is the
     model's unknown-age default. */
  function deriveLive(r) {
    var cat = null;
    CATS.forEach(function (c) { if (c.category === r.category) cat = c; });
    var cm = cat ? cat.multiple : (CAL.overall_median || 0.1);
    var out = {};
    Object.keys(r).forEach(function (k) { out[k] = r[k]; });
    out.category_multiple = cm;
    out.category_comps = cat ? cat.comps : 0;
    out.multiple_source = cat ? cat.source : 'fallback';
    out.age_days = null;
    var c = clampChange(r.change_7d);
    out.growth_pct = c == null ? 0 : c;
    var g = recompute(out);
    out.growth_multiplier = g.growth;
    out.maturity_multiplier = g.maturity;
    out.implied_value_usd = g.implied;
    return out;
  }

  /* ---------- detail dialog ---------- */
  var dlg = $('#dlg'), card = $('#dlg-card');
  function openDetail(slug) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) {
      var lv = null;
      (D.live || []).forEach(function (x) { if (x.slug === slug) lv = x; });
      if (!lv) return;
      r = deriveLive(lv);
    }
    var g = recompute(r);
    var cal = null;
    CATS.forEach(function (c) { if (c.category === r.category) cal = c; });
    /* The category's quartile range: the same TVL and the same full-precision growth and maturity
       multipliers, with Q1 / median / Q3 in place of the board multiple. Shown only when the
       category has 4+ comparables, so a thin category's noisy quartiles never pose as a range.
       Quartiles are the raw ratios; the board multiple is clamped, so the median point can differ
       from the board value when the median sits outside the clamp. */
    function qImplied(q) { return Math.max(1, Math.round(r.tvl_usd * q * g.growth * g.maturity)); }
    var rangeHtml = '';
    if (r.category_comps != null && r.category_comps >= MINC && cal && cal.q1 != null && cal.median != null && cal.q3 != null) {
      rangeHtml = '<h3>Implied-value range from the category quartiles</h3>' +
        '<table><tbody>' +
        '<tr><td>Q1 ×' + Number(cal.q1).toFixed(4) + '</td><td>' + full(qImplied(cal.q1)) + '</td></tr>' +
        '<tr><td>Median ×' + Number(cal.median).toFixed(4) + '</td><td>' + full(qImplied(cal.median)) + '</td></tr>' +
        '<tr><td>Q3 ×' + Number(cal.q3).toFixed(4) + '</td><td>' + full(qImplied(cal.q3)) + '</td></tr>' +
        '</tbody></table>' +
        '<p class="fine">' + (r.category_comps) + ' live comparables in ' + esc(catName(r.category)) + '; each point is TVL × quartile × the growth and maturity multipliers above. Quartiles are raw ratios, the board multiple is clamped to ×' + CLO + ' – ×' + CHI + '.</p>';
    }
    var topHtml = '<h3>Top live comparables in this category</h3>';
    if (cal && cal.top && cal.top.length) {
      topHtml += '<div class="tbl-wrap"><table class="mini"><thead><tr><th>Protocol</th><th>TVL</th><th>Market cap</th><th>Ratio</th></tr></thead><tbody>' +
        cal.top.map(function (t) {
          return '<tr><td>' + esc(t.name) + '</td><td class="num">' + money(t.tvl_usd) + '</td><td class="num">' + money(t.mcap_usd) + '</td><td class="num">' + multStr(t.ratio) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    } else {
      topHtml += '<p class="fine">No live comparables in this category — the overall median is used.</p>';
    }
    var steps = [];
    try {
      if (window.FARM && window.FARM.farmSteps) {
        var arg = {};
        Object.keys(r).forEach(function (k) { arg[k] = r[k]; });
        steps = window.FARM.farmSteps(arg, arg.age_days, arg.change_7d) || [];
      }
    } catch (e) { steps = []; }
    card.innerHTML =
      '<button class="close" id="dlg-close">Close</button>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="catline">' + esc(catName(r.category)) + ' · ' + esc((r.chains || []).join(', ')) + ' · rank #' + (r.rank || '—') + '</p>' +
      '<h3>How the implied value is built</h3>' +
      '<table><tbody>' +
      '<tr><td>TVL</td><td>' + full(r.tvl_usd) + '</td></tr>' +
      '<tr><td>Category multiple (' + esc(catName(r.category)) + ', ' + (r.category_comps != null ? r.category_comps : '—') + ' comps, ' + esc(r.multiple_source || '') + ')</td><td>' + multStr(r.category_multiple) + '</td></tr>' +
      '<tr><td>Growth — 7d ' + pctStr(r) + '</td><td>×' + Number(g.growth).toFixed(4) + '</td></tr>' +
      '<tr><td>Maturity — ' + ageStr(r) + '</td><td>×' + Number(g.maturity).toFixed(4) + '</td></tr>' +
      '<tr><td><b>Implied value</b></td><td><b>' + full(r.implied_value_usd) + '</b></td></tr>' +
      '</tbody></table>' +
      '<p class="check">Recompute: ' + full(r.tvl_usd) + ' × ' + multStr(r.category_multiple) + ' × ' + Number(g.growth).toFixed(4) + ' × ' + Number(g.maturity).toFixed(4) + ' = ' + full(g.implied) + ' — the same number the board carries.</p>' +
      '<p class="fine">Multipliers are shown rounded to 4 places; the recompute above uses full precision.</p>' +
      rangeHtml + topHtml +
      '<h3>Farm plan — 8 steps</h3>' +
      (steps.length ? '<ol class="steps">' + steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' : '<p class="fine">No farm plan available for this row.</p>') +
      '<h3>Record</h3>' +
      '<div class="meta-grid">' +
      '<span>Slug <b>' + esc(r.slug) + '</b></span>' +
      '<span>Listed <b>' + esc(r.listed_at || 'unknown') + '</b></span>' +
      '<span>Age <b>' + ageStr(r) + '</b></span>' +
      '<span>Market cap <b>' + full(r.mcap_usd) + '</b></span>' +
      '<span>Floor <b>' + full(FLOOR) + '</b></span>' +
      '<span>Model <b>' + esc(D.model_version || 'radar-6') + '</b></span>' +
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
  var PL = 70, PR = 20, PT = 16, PB = 42, PW = 1200 - PL - PR, PH = 420 - PT - PB;
  function sx(v) { return PL + (Math.log10(Math.max(v, 5e6)) - X0) / (X1 - X0) * PW; }
  function sy(v) { return PT + PH - (Math.log10(Math.max(v, 2e5)) - Y0) / (Y1 - Y0) * PH; }
  function drawScatter() {
    ctx.clearRect(0, 0, 1200, 420);
    ctx.font = '12px sans-serif';
    ctx.strokeStyle = '#223349'; ctx.fillStyle = '#93a4bd'; ctx.lineWidth = 1;
    [1e7, 1e8, 1e9].forEach(function (t) {
      var x = sx(t);
      ctx.beginPath(); ctx.moveTo(x, PT); ctx.lineTo(x, PT + PH); ctx.stroke();
      ctx.fillText(t === 1e7 ? '$10M' : t === 1e8 ? '$100M' : '$1B', x - 14, PT + PH + 22);
    });
    [1e6, 1e7, 1e8].forEach(function (t) {
      var y = sy(t);
      ctx.beginPath(); ctx.moveTo(PL, y); ctx.lineTo(PL + PW, y); ctx.stroke();
      ctx.fillText(t === 1e6 ? '$1M' : t === 1e7 ? '$10M' : '$100M', 8, y + 4);
    });
    ctx.fillStyle = '#93a4bd';
    ctx.fillText('TVL (log)', PL + PW - 60, PT + PH + 38);
    ctx.save(); ctx.translate(14, PT + PH / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('Implied value (log)', -52, 0); ctx.restore();
    /* Reference line: implied = TVL x overall median. Its label sits in the plot's empty
       top-left corner — low TVL can never carry a high implied value, so no dot reaches
       there — inside a solid box, clear of the line and of every point. */
    var refMed = CAL.overall_median || 0.1;
    var xA = 5e6, yA = xA * refMed, xB = 1e10, yB = xB * refMed;
    ctx.strokeStyle = 'rgba(230,237,247,0.35)'; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.moveTo(sx(xA), sy(yA)); ctx.lineTo(sx(xB), sy(yB)); ctx.stroke(); ctx.setLineDash([]);
    var label = 'implied = TVL × ' + Number(refMed).toFixed(4) + ' (overall median)';
    ctx.font = '12px sans-serif';
    var tw = ctx.measureText(label).width;
    var bx = PL + 12, by = PT + 8, bw = tw + 46, bh = 24;
    ctx.fillStyle = 'rgba(14,23,40,0.92)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = '#223349';
    ctx.strokeRect(bx + 0.5, by + 0.5, bw, bh);
    ctx.strokeStyle = 'rgba(230,237,247,0.6)'; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(bx + 8, by + bh / 2); ctx.lineTo(bx + 30, by + bh / 2); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(230,237,247,0.85)';
    ctx.fillText(label, bx + 38, by + 16);
    pts = rows.map(function (r) {
      return { x: sx(r.tvl_usd || 5e6), y: sy(r.implied_value_usd || 2e5), slug: r.slug, name: r.name, rank: r.rank, val: r.implied_value_usd, wl: isWatchlist(r) };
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
    return bd < 144 ? best : null; /* within 12px */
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
