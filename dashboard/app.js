// Token Radar dashboard (radar-3). Renders only from window.RADAR
// (data.js beside this folder); no network, no fetch, no outside fonts.
// Farm steps come from farm.js — this file never duplicates the
// farm-step templates. The multiple is read from each row, so the page
// recomputes exactly the value the board carries.
var farmSteps = (window.FARM || {}).farmSteps;

var DATA = window.RADAR;
var main = document.querySelector('.shell');
if (!DATA) {
  if (main) main.innerHTML = '<p class="empty">No snapshot data found beside this page.</p>';
  throw new Error('RADAR data missing');
}

var state = { q: '', category: 'all', chain: 'all', minTvl: 0, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };
var NONE = '__none';
var boardMax = 1;
DATA.rows.forEach(function (r) { if (r.implied_value_usd > boardMax) boardMax = r.implied_value_usd; });

function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmtUsd(n) {
  if (n == null || !isFinite(n)) return 'n/a';
  var a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
  return '$' + Math.round(n);
}
function fmtInt(n) {
  if (n == null || !isFinite(n)) return 'n/a';
  return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function fmtPct(n) {
  if (n == null || !isFinite(n)) return 'n/a';
  return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
}
function fmtAge(d) {
  if (d == null) return 'unknown';
  if (d >= 365) return (d / 365).toFixed(1) + 'y';
  return Math.max(0, Math.round(d)) + 'd';
}
function catOf(r) { return r.category || NONE; }
function catLabel(r) { return r.category || 'Uncategorised'; }
function chainsOf(r) {
  if (!r.chains || !r.chains.length) return 'chain not listed';
  var shown = r.chains.slice(0, 3).join(', ');
  return r.chains.length > 3 ? shown + ' +' + (r.chains.length - 3) : shown;
}
function growthClass(n) { return n == null ? '' : (n >= 0 ? 'pos' : 'neg'); }

// The model, recomputed here from the snapshot figures, the row's own
// calibrated multiple and DATA.model, so the page and board.json can be
// checked against each other, row by row.
function recompute(r, m) {
  var g = r.change_7d == null ? 0 : r.change_7d;
  g = Math.min(m.growth_cap, Math.max(m.growth_floor, g));
  var gm = 1 + (g / 100) * m.growth_weight;
  var age = r.age_days == null ? m.unknown_age_days : r.age_days;
  var mm = m.maturity_floor + Math.sqrt(Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
  return { growth: g, gm: gm, mm: mm, age: age, value: Math.max(1, Math.round(r.tvl_usd * r.category_multiple * gm * mm)) };
}
function formulaText(m, c) {
  return 'implied value = round( TVL x category multiple' +
    ' x (1 + clamp(7d change, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ')' +
    ' x (' + m.maturity_floor + ' + sqrt(min(age, ' + m.maturity_days + ') / ' + m.maturity_days + ') x ' + m.maturity_range + ') )' +
    '   Category multiple = median market-cap/TVL of live tokens in that category (at least ' + m.min_comps +
    ' comparables, clamped to ' + m.clamp_lo + '–' + m.clamp_hi + '), else the overall median ' + c.overall_median.toFixed(4) + '.' +
    '   Age unknown: ' + m.unknown_age_days + ' days. Result at least $1.';
}

// ---- hash state: #p= #tab= #category= #chain= #q= #minTvl= ----
function readHash() {
  var params = new URLSearchParams(window.location.hash.slice(1));
  if (params.has('q')) state.q = params.get('q') || '';
  if (params.has('category')) state.category = params.get('category') || 'all';
  if (params.has('chain')) state.chain = params.get('chain') || 'all';
  if (params.has('minTvl')) state.minTvl = parseInt(params.get('minTvl'), 10) || 0;
  if (params.get('tab') === 'live' || params.get('tab') === 'pre-token') state.tab = params.get('tab');
  if (params.has('p')) state.selected = params.get('p') || null;
}
function writeHash() {
  var p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.category !== 'all') p.set('category', state.category);
  if (state.chain !== 'all') p.set('chain', state.chain);
  if (state.minTvl > 0) p.set('minTvl', String(state.minTvl));
  p.set('tab', state.tab);
  if (state.selected) p.set('p', state.selected);
  var next = '#' + p.toString();
  if (window.location.hash !== next) window.history.replaceState(null, '', next);
}

// ---- filtering and sorting ----
function filtered() {
  var list = state.tab === 'live' ? DATA.live : DATA.rows;
  var q = state.q.trim().toLowerCase();
  return list.filter(function (r) {
    if (r.tvl_usd < state.minTvl) return false;
    if (state.category !== 'all' && catOf(r) !== state.category) return false;
    if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
    if (!q) return true;
    var hay = [r.name, r.slug, r.category || '', (r.chains || []).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  });
}
function sortVal(r, key) {
  if (key === 'name') return (r.name || '').toLowerCase();
  if (key === 'tvl') return r.tvl_usd;
  if (key === 'growth') return r.change_7d == null ? -Infinity : r.change_7d;
  if (key === 'age') return r.age_days == null ? -1 : r.age_days;
  if (key === 'mcap') return r.mcap_usd == null ? 0 : r.mcap_usd;
  return state.tab === 'live' ? (r.mcap_usd == null ? 0 : r.mcap_usd) : r.implied_value_usd;
}
function sorted(list) {
  var key = state.sort, dir = state.dir;
  return list.slice().sort(function (a, b) {
    var av = sortVal(a, key), bv = sortVal(b, key);
    if (av < bv) return -dir;
    if (av > bv) return dir;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
}

// ---- static header, stats, model panel, filter options, calibration ----
function initStatic() {
  $('meta-date').textContent = DATA.as_of;
  $('meta-model').textContent = DATA.model_version;
  $('meta-cover').textContent = DATA.watchlist_size + ' / ' + DATA.watchlist_size + ' watchlist · ' + DATA.board_size + ' rows · ' + DATA.live_size + ' live';
  var total = DATA.rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  var vals = DATA.rows.map(function (r) { return r.implied_value_usd; }).sort(function (a, b) { return a - b; });
  var median = vals.length % 2 ? vals[(vals.length - 1) / 2] : Math.round((vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2);
  var counts = {};
  DATA.rows.forEach(function (r) { var c = catLabel(r); counts[c] = (counts[c] || 0) + 1; });
  var topCat = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); })[0] || '—';
  var liveTotal = DATA.live.reduce(function (s, r) { return s + (r.mcap_usd || 0); }, 0);
  $('stat-total').textContent = fmtUsd(total);
  $('stat-total').classList.add('amber');
  $('stat-median').textContent = fmtUsd(median);
  $('stat-cat').textContent = topCat + ' · ' + (counts[topCat] || 0);
  $('stat-live').textContent = fmtUsd(liveTotal);
  $('formula').textContent = formulaText(DATA.model, DATA.calibration);
  var cats = {};
  DATA.rows.concat(DATA.live).forEach(function (r) { cats[catOf(r)] = catLabel(r); });
  var catSel = $('category');
  catSel.innerHTML = '<option value="all">All categories</option>' + Object.keys(cats).sort().map(function (k) {
    return '<option value="' + esc(k) + '">' + esc(cats[k]) + '</option>';
  }).join('');
  var chains = {};
  DATA.rows.concat(DATA.live).forEach(function (r) { (r.chains || []).forEach(function (c) { chains[c] = true; }); });
  $('chain').innerHTML = '<option value="all">All chains</option>' + Object.keys(chains).sort().map(function (c) {
    return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
  }).join('');
  $('cal-rows').innerHTML = (DATA.calibration.categories || []).map(function (c) {
    return '<tr><td>' + esc(c.category || 'Uncategorised') + '</td><td class="num">' + c.comps + '</td>' +
      '<td class="num">' + c.multiple.toFixed(4) + '</td><td>' + (c.source === 'category' ? 'Category median' : 'Overall median') + '</td></tr>';
  }).join('');
  // ---- prominent calibration panel (above the board) ----
  var cal = DATA.calibration;
  var own = cal.categories.filter(function (c) { return c.source === 'category'; });
  var fallbacks = cal.categories.filter(function (c) { return c.source === 'fallback'; });
  var totalComps = cal.categories.reduce(function (s, c) { return s + c.comps; }, 0);
  $('cal-rule').textContent = 'Each category\u2019s multiple is the median market-cap/TVL of its live-token protocols when it has at least ' + DATA.model.min_comps + ' comparables, clamped to ' + DATA.model.clamp_lo + '–' + DATA.model.clamp_hi + '; categories with fewer use the overall median ' + cal.overall_median.toFixed(4) + '.';
  $('cal-median').textContent = cal.overall_median.toFixed(4);
  $('cal-own').textContent = own.length + ' of ' + cal.categories.length;
  $('cal-comps').textContent = String(totalComps);
  $('cal-top-rows').innerHTML = own.map(function (c) {
    return '<tr><td>' + esc(c.category || 'Uncategorised') + '</td><td class="num">' + c.comps + '</td>' +
      '<td class="num strong">' + c.multiple.toFixed(4) + '</td><td>Category median</td></tr>';
  }).join('');
  $('cal-fallback-note').textContent = fallbacks.length + ' further categories have fewer than ' + DATA.model.min_comps + ' live comparables each and use the overall median ' + cal.overall_median.toFixed(4) + ' — the full ' + cal.categories.length + '-category table is in \u201cHow implied value is computed\u201d below.';
  // ---- live comparables behind the multiples ----
  var compRows = [];
  own.forEach(function (c) {
    (c.top || []).forEach(function (t) {
      compRows.push('<tr><td>' + esc(c.category || 'Uncategorised') + '</td><td>' + esc(t.name) + '</td>' +
        '<td class="num">' + fmtUsd(t.mcap_usd) + '</td><td class="num">' + fmtUsd(t.tvl_usd) + '</td>' +
        '<td class="num strong">' + t.ratio.toFixed(4) + '</td></tr>');
    });
  });
  $('comps-rows').innerHTML = compRows.join('');
}

// ---- board rendering ----
function rowHtml(r) {
  var pct = Math.max(2, Math.round((r.implied_value_usd / boardMax) * 100));
  return '<tr data-slug="' + esc(r.slug) + '" tabindex="0" data-open="' + (state.selected === r.slug) + '">' +
    '<td class="num">' + r.rank + '</td>' +
    '<td><div class="name-cell"><button type="button" class="rowlink" data-slug="' + esc(r.slug) + '">' + esc(r.name) + '</button>' +
    '<span class="sub">' + esc(catLabel(r)) + ' · ' + esc(chainsOf(r)) + '</span></div></td>' +
    '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
    '<td class="num ' + growthClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</td>' +
    '<td class="num">' + fmtAge(r.age_days) + '</td>' +
    '<td><div class="implied-cell"><span class="bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' +
    '<span class="num">' + fmtUsd(r.implied_value_usd) + '</span></div></td>' +
    '<td><span class="chip">records no token</span></td></tr>';
}
function liveHtml(r, i) {
  return '<tr><td class="num">' + (i + 1) + '</td>' +
    '<td><div class="name-cell"><b>' + esc(r.name) + '</b>' +
    '<span class="sub">' + esc(catLabel(r)) + ' · ' + esc(chainsOf(r)) + '</span></div></td>' +
    '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
    '<td class="num ' + growthClass(r.change_7d) + '">' + fmtPct(r.change_7d) + '</td>' +
    '<td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
    '<td><span class="chip live">already trades</span></td></tr>';
}
function renderBoard() {
  var list = sorted(filtered());
  var pre = state.tab === 'pre-token';
  $('pre-panel').hidden = !pre;
  $('live-panel').hidden = pre;
  $('tab-pre').setAttribute('aria-pressed', pre ? 'true' : 'false');
  $('tab-live').setAttribute('aria-pressed', pre ? 'false' : 'true');
  if (pre) {
    $('rows').innerHTML = list.map(rowHtml).join('');
    $('count').textContent = list.length + ' of ' + DATA.rows.length + ' pre-token rows';
  } else {
    $('live-rows').innerHTML = list.map(liveHtml).join('');
    $('count').textContent = list.length + ' of ' + DATA.live.length + ' live-token protocols';
  }
  $('empty').hidden = list.length > 0;
  document.querySelectorAll('[data-sort]').forEach(function (btn) {
    var k = btn.getAttribute('data-sort');
    var active = k === state.sort || ((k === 'mcap' || k === 'implied') && (state.sort === 'mcap' || state.sort === 'implied'));
    var ind = btn.querySelector('.ind');
    if (ind) ind.textContent = active ? (state.dir < 0 ? ' ▼' : ' ▲') : '';
    var th = btn.closest('th');
    if (th) {
      if (active) th.setAttribute('aria-sort', state.dir < 0 ? 'descending' : 'ascending');
      else th.removeAttribute('aria-sort');
    }
  });
}
function syncControls() {
  $('q').value = state.q;
  $('category').value = state.category;
  $('chain').value = state.chain;
  $('min-tvl').value = String(state.minTvl);
}

// ---- detail view ----
function splitStep(s) {
  var i = s.indexOf(' Cost: ');
  if (i < 0) return { a: s, c: '', t: '' };
  var a = s.slice(0, i), rest = s.slice(i + 7);
  var j = rest.indexOf(' Time: ');
  if (j < 0) return { a: a, c: rest.replace(/\.$/, ''), t: '' };
  return { a: a, c: rest.slice(0, j).replace(/\.$/, ''), t: rest.slice(j + 7).replace(/\.$/, '') };
}
function openDetail(slug) {
  var row = null;
  DATA.rows.forEach(function (r) { if (r.slug === slug) row = r; });
  if (!row) return;
  state.selected = slug;
  writeHash();
  var m = DATA.model, rc = recompute(row, m);
  var match = rc.value === row.implied_value_usd;
  var steps = farmSteps({ name: row.name, category: row.category, chains: row.chains, tvl_usd: row.tvl_usd, age_days: row.age_days });
  var d = $('detail');
  d.innerHTML =
    '<div class="detail-head"><div><p class="rank-line">RANK ' + row.rank + ' OF ' + DATA.board_size + '</p>' +
    '<h2 id="detail-title">' + esc(row.name) + '</h2>' +
    '<p class="sub">' + esc(catLabel(row)) + ' · ' + esc(chainsOf(row)) + '</p></div>' +
    '<button type="button" class="close" id="detail-close" aria-label="Close details">Close</button></div>' +
    '<section class="detail-section"><h3>Implied value</h3><div class="equation">' +
    '<div><span>TVL</span><span class="num">' + fmtUsd(row.tvl_usd) + '</span></div>' +
    '<div><span>Category multiple — ' + esc(catLabel(row)) + ' (' + row.category_comps + ' comparable' + (row.category_comps === 1 ? '' : 's') + ', ' + esc(row.multiple_source) + ')</span><span class="num">' + row.category_multiple.toFixed(4) + '</span></div>' +
    '<div><span>7d change (clamped)</span><span class="num">' + fmtPct(rc.growth) + '</span></div>' +
    '<div><span>Growth multiplier</span><span class="num">' + row.growth_multiplier + '</span></div>' +
    '<div><span>Age used — ' + (row.age_days == null ? 'unknown, model default' : 'listed') + '</span><span class="num">' + fmtAge(rc.age) + '</span></div>' +
    '<div><span>Maturity multiplier</span><span class="num">' + row.maturity_multiplier + '</span></div>' +
    '<div class="total"><span>Implied value</span><span class="num">' + fmtUsd(row.implied_value_usd) + '</span></div>' +
    '</div><p class="deriv">' + fmtInt(row.tvl_usd) + ' &times; ' + row.category_multiple.toFixed(4) + ' &times; ' + row.growth_multiplier.toFixed(4) + ' &times; ' + row.maturity_multiplier.toFixed(4) + ' &rarr; <b>' + fmtInt(row.implied_value_usd) + '</b></p>' +
    '<p class="fine">TVL &times; category multiple &times; growth multiplier &times; maturity multiplier. Multipliers are rounded to 4 places for display; the recompute check below uses full precision.</p>' +
    '<p class="check">This page recomputes the row from TVL, growth and age as <b>' + fmtUsd(rc.value) + '</b> — ' +
    (match ? 'the same number the board carries.' : 'which differs from the board figure; the data would be stale.') +
    ' An estimate, not a price. ' + esc(row.name) + ' records no token.</p></section>' +
    '<section class="detail-section"><h3>Farm plan — 7 steps</h3><ol class="steps">' +
    steps.map(function (s) {
      var p = splitStep(s);
      return '<li><span class="action">' + esc(p.a) + '</span>' +
        (p.c || p.t ? '<span class="cost">Cost: ' + esc(p.c || '—') + ' · Time: ' + esc(p.t || '—') + '</span>' : '') + '</li>';
    }).join('') + '</ol></section>' +
    '<section class="detail-section"><h3>Record</h3><dl class="meta-grid">' +
    '<div><dt>First listed</dt><dd>' + esc(row.listed_at || 'not listed') + '</dd></div>' +
    '<div><dt>Age with no token on record</dt><dd>' + fmtAge(row.age_days) + '</dd></div>' +
    '<div><dt>Snapshot</dt><dd>' + esc(DATA.as_of) + '</dd></div>' +
    '<div><dt>Model</dt><dd>' + esc(DATA.model_version) + '</dd></div>' +
    '</dl></section>';
  if (!d.open) d.showModal();
  var c = $('detail-close');
  if (c) c.focus();
}

// ---- events ----
$('q').addEventListener('input', function (e) { state.q = e.target.value; writeHash(); renderBoard(); });
$('category').addEventListener('change', function (e) { state.category = e.target.value; writeHash(); renderBoard(); });
$('chain').addEventListener('change', function (e) { state.chain = e.target.value; writeHash(); renderBoard(); });
$('min-tvl').addEventListener('change', function (e) { state.minTvl = parseInt(e.target.value, 10) || 0; writeHash(); renderBoard(); });
$('tab-pre').addEventListener('click', function () { state.tab = 'pre-token'; writeHash(); renderBoard(); });
$('tab-live').addEventListener('click', function () { state.tab = 'live'; writeHash(); renderBoard(); });
$('clear-filters').addEventListener('click', function () {
  state.q = ''; state.category = 'all'; state.chain = 'all'; state.minTvl = 0;
  syncControls(); writeHash(); renderBoard(); $('q').focus();
});
document.addEventListener('click', function (e) {
  var sortBtn = e.target.closest('[data-sort]');
  if (sortBtn) {
    var key = sortBtn.getAttribute('data-sort');
    if (state.sort === key) state.dir = -state.dir;
    else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
    renderBoard();
    return;
  }
  if (e.target.closest('#detail-close')) { $('detail').close(); return; }
  var rowEl = e.target.closest('tr[data-slug]');
  if (rowEl) openDetail(rowEl.getAttribute('data-slug'));
});
document.addEventListener('keydown', function (e) {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('tr[data-slug]')) {
    e.preventDefault();
    openDetail(e.target.getAttribute('data-slug'));
  }
});
$('detail').addEventListener('close', function () { state.selected = null; writeHash(); renderBoard(); });
window.addEventListener('hashchange', function () {
  var had = state.selected;
  readHash(); syncControls(); renderBoard();
  if (state.selected && state.selected !== had) openDetail(state.selected);
});

// ---- boot ----
readHash();
initStatic();
syncControls();
renderBoard();
if (state.selected) openDetail(state.selected);
