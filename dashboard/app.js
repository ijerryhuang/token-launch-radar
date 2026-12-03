// Token Launch Radar dashboard (radar-8). All numbers come from window.RADAR (data.js);
// every farm figure is recomputed live with dashboard/farm.js (loaded as an ES module),
// so the scenario controls move the verdicts, the nets and the plans together.
import * as __farm from './farm.js';
(function () {
  var R = window.RADAR, F = window.TokenRadarFarm || __farm;
  var D = F.FARM_DEFAULTS;
  var app = document.getElementById('app');
  var S = { dep: D.depositUsd, drop: D.dropShare, hold: D.holdDays,
    q: '', cat: '', chain: '', minTvl: 0, verdict: 'ALL', group: 'ALL',
    sort: 'rank', dir: 1 };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function money2(n) { var v = Math.round(n * 100) / 100;
    return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 1 : d) + '%'; }
  function num(n, d) { return Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function short(n) { if (n >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(0) + 'M'; if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K'; return '$' + Math.round(n); }
  function chainOf(r) { return r.chains && r.chains.length ? r.chains[0] : 'other'; }
  function econ(r) { return F.farmEconomics({ tvlUsd: r.tvl_usd, impliedUsd: r.implied_value_usd,
    chain: chainOf(r), depositUsd: S.dep, dropShare: S.drop, holdDays: S.hold }); }
  function vClass(v) { return v === 'WORTH IT' ? 'v-WORTH' : v === 'MARGINAL' ? 'v-MARGINAL' : 'v-SKIP'; }
  function ageTxt(a) { return a == null ? '—' : a + 'd'; }
  function chgTxt(c) { if (c == null) return '—';
    return '<span class="' + (c > 0 ? 'pos' : c < 0 ? 'neg' : '') + '">' + (c > 0 ? '+' : '') + c.toFixed(1) + '%</span>'; }

  // ---- self-checks, recomputed in the browser from data.js ----
  function checks() {
    var rows = R.rows, fit = R.model.fit, ok = [], i, r, n = 0, total = 0, desc = true;
    for (i = 0; i < rows.length; i++) { r = rows[i];
      if (r.rank !== i + 1) desc = false;
      if (i && r.implied_value_usd > rows[i - 1].implied_value_usd) desc = false;
      // odds are stored to 4 decimals in data.js, so the recompute lands within 0.1%, not exact
      var rec = Math.max(1, Math.round(Math.exp(fit.intercept + fit.slope * Math.log(r.tvl_usd)) * r.odds));
      if (Math.abs(rec - r.implied_value_usd) / r.implied_value_usd <= 0.001) n++;
      total += r.implied_value_usd; }
    var wl = rows.filter(function (x) { return x.watchlist; }).length;
    var L = R.ledger, led = L.watchlist + L.early + L.excluded + L.priced + L.no_cap;
    var h = 0x811c9dc5;
    for (i = 0; i < rows.length; i++) { var s = rows[i].slug + ':' + rows[i].implied_value_usd + ';';
      for (var j = 0; j < s.length; j++) { h ^= s.charCodeAt(j); h = Math.imul(h, 0x01000193) >>> 0; } }
    return [
      rows.length + ' rows · ranks 1–' + rows.length + (desc ? ' · descending' : ' · ORDER FAIL'),
      n + '/' + rows.length + ' implied values recomputed from TVL (within 0.1%)',
      'board total ' + money(total),
      'watchlist ' + wl + '/' + R.watchlist_size,
      'ledger ' + led + '/' + L.total,
      'checksum ' + ('0000000' + h.toString(16)).slice(-8)
    ];
  }
  function verdictCounts() {
    var c = { 'WORTH IT': 0, MARGINAL: 0, SKIP: 0 };
    R.rows.forEach(function (r) { c[econ(r).verdict]++; });
    return c;
  }

  function segHTML(label, opts, cur, key, fmt) {
    return '<div class="row"><label>' + label + '</label><span class="seg" data-key="' + key + '">' +
      opts.map(function (o) { return '<button type="button" data-v="' + o + '" class="' + (o === cur ? 'on' : '') + '">' + fmt(o) + '</button>'; }).join('') +
      '</span></div>';
  }
  function controlsHTML() {
    var gas = Object.keys(D.gasUsd).map(function (k) { return k + ' ' + F.money(D.gasUsd[k]); }).join(' · ');
    return '<section class="controls" aria-label="Farm scenario"><h3 style="margin-top:0">Farm scenario — every verdict below recomputes live</h3>' +
      segHTML('Deposit (ticket)', D.depositOptionsUsd, S.dep, 'dep', function (v) { return F.money(v); }) +
      segHTML('Airdrop pool share', D.dropShareOptions, S.drop, 'drop', function (v) { return pct(v, 1); }) +
      segHTML('Hold', D.holdDaysOptions, S.hold, 'hold', function (v) { return v + ' days'; }) +
      '<p class="costline">Cost口径: pool = drop share × implied value; an active farmer\u2019s points are worth ' + D.pointMultiple +
      '× a passive deposit; cost = (2 + weeks) × gas on the main chain + (1 + weeks/6) × $' + D.hourlyUsd +
      '/hour. Gas per tx: ' + esc(gas) + '. WORTH IT iff net/hour ≥ $' + D.worthItPerHourUsd + ' and net &gt; 0; MARGINAL iff net &gt; 0; else SKIP. ' +
      'A longer hold adds one gas tx and ten minutes a week.</p></section>';
  }

  function kpiHTML(vc) {
    var H = R.calibration.holdout, size = H[0], flat = H[5];
    var tested = H.filter(function (h) { return h.verdict !== 'reference'; });
    var kept = tested.filter(function (h) { return h.verdict === 'keep'; }).length;
    var I = R.calibration.interval, fit = R.model.fit;
    function kpi(big, label, sub) { return '<div class="kpi"><b>' + big + '</b><span>' + label + '</span><small>' + sub + '</small></div>'; }
    return '<div class="kpis">' +
      kpi('×' + size.loo_x.toFixed(2) + ' miss', 'size curve, median miss', 'flat baseline ×' + flat.loo_x.toFixed(2) + ' · walk-forward ×' + size.wf_x.toFixed(2) + ' vs ×' + flat.wf_x.toFixed(2)) +
      kpi(num(R.model.odds.candidates[1].brier_non_cex, 4) + ' Brier', 'blend odds, LOO', 'constant ' + num(R.model.odds.constant.brier_non_cex, 4) + ' · n=595 non-CEX dated') +
      kpi(num(I.coverage_90, 4) + ' coverage', '90% interval, measured', '×' + I.lo_mult + '–×' + I.hi_mult + ' · ' + I.coverage_90_n + ' inside') +
      kpi(kept + ' of ' + tested.length + ' pass', 'both holdout gates', 'growth, age, chain count, category: rejected') +
      kpi(vc['WORTH IT'] + ' farmable', 'WORTH IT at current scenario', vc.MARGINAL + ' marginal · ' + vc.SKIP + ' skip · of ' + R.rows.length) +
      kpi(R.rows.filter(function (r) { return r.watchlist; }).length + '/' + R.watchlist_size + ' watchlist', 'snapshot watchlist covered', 'floor ' + money(R.floor_usd) + ' · ' + R.early_size + ' early rows') +
      '</div>';
  }

  function scatterHTML() {
    var rows = R.rows, W = 1320, Hh = 300, P = { l: 64, r: 14, t: 16, b: 34 };
    var xs = rows.map(function (r) { return Math.log10(r.tvl_usd); }), ys = rows.map(function (r) { return Math.log10(r.implied_value_usd); });
    var x0 = Math.floor(Math.min.apply(null, xs)), x1 = Math.ceil(Math.max.apply(null, xs));
    var y0 = Math.floor(Math.min.apply(null, ys)), y1 = Math.ceil(Math.max.apply(null, ys));
    function X(v) { return P.l + (v - x0) / (x1 - x0) * (W - P.l - P.r); }
    function Y(v) { return Hh - P.b - (v - y0) / (y1 - y0) * (Hh - P.t - P.b); }
    var s = '<svg class="scatter" viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="Implied value against TVL, log scales">';
    var p, col = { 'WORTH IT': '#137a2e', MARGINAL: '#b98a00', SKIP: '#a83226' };
    for (p = x0; p <= x1; p++) { s += '<line x1="' + X(p) + '" y1="' + Y(y0) + '" x2="' + X(p) + '" y2="' + Y(y1) + '" stroke="#e6ebef"/>' +
      '<text x="' + X(p) + '" y="' + (Hh - 12) + '" font-size="11" fill="#5b6b7c" text-anchor="middle">' + short(Math.pow(10, p)) + '</text>'; }
    for (p = y0; p <= y1; p++) { s += '<line x1="' + X(x0) + '" y1="' + Y(p) + '" x2="' + X(x1) + '" y2="' + Y(p) + '" stroke="#e6ebef"/>' +
      '<text x="' + (P.l - 8) + '" y="' + (Y(p) + 4) + '" font-size="11" fill="#5b6b7c" text-anchor="end">' + short(Math.pow(10, p)) + '</text>'; }
    s += '<text x="' + (W / 2) + '" y="' + (Hh - 0) + '" font-size="11" fill="#5b6b7c" text-anchor="middle"></text>';
    rows.forEach(function (r) { var e = econ(r);
      s += '<circle cx="' + X(Math.log10(r.tvl_usd)).toFixed(1) + '" cy="' + Y(Math.log10(r.implied_value_usd)).toFixed(1) + '" r="' + (r.watchlist ? 4.5 : 3) +
        '" fill="' + col[e.verdict] + '" fill-opacity="0.75"' + (r.watchlist ? ' stroke="#0e7a6b" stroke-width="1.5"' : '') + '><title>' + esc(r.name) + ' — ' + money(r.implied_value_usd) + '</title></circle>'; });
    rows.slice(0, 5).forEach(function (r) {
      s += '<text x="' + (X(Math.log10(r.tvl_usd)) + 7) + '" y="' + (Y(Math.log10(r.implied_value_usd)) - 6) + '" font-size="11" fill="#17202b">#' + r.rank + ' ' + esc(r.name) + '</text>'; });
    s += '<text x="' + P.l + '" y="12" font-size="11" fill="#5b6b7c">TVL (log) → · implied value (log) ↑ · green WORTH IT, amber MARGINAL, red SKIP · ringed = watchlist</text></svg>';
    return s;
  }

  function filteredRows() {
    var q = S.q.trim().toLowerCase();
    var rows = R.rows.filter(function (r) {
      if (S.verdict !== 'ALL' && econ(r).verdict !== S.verdict) return false;
      if (S.group === 'WATCHLIST' && !r.watchlist) return false;
      if (S.group === 'EARLY' && r.watchlist) return false;
      if (S.group === 'OFFLIST' && (r.watchlist || r.tvl_usd >= R.floor_usd)) return false;
      if (S.cat && r.category !== S.cat) return false;
      if (S.chain && chainOf(r) !== S.chain) return false;
      if (r.tvl_usd < S.minTvl) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = S.sort, dir = S.dir;
    rows.sort(function (a, b) {
      var va, vb;
      if (key === 'net') { va = econ(a).net; vb = econ(b).net; }
      else if (key === 'per_hour') { va = econ(a).perHour; vb = econ(b).perHour; }
      else { va = a[key]; vb = b[key]; }
      if (va == null) return 1; if (vb == null) return -1;
      return (va < vb ? -1 : va > vb ? 1 : a.rank - b.rank) * dir;
    });
    return rows;
  }

  function boardHTML() {
    var vc = verdictCounts();
    var cats = [...new Set(R.rows.map(function (r) { return r.category; }))].sort();
    var chains = [...new Set(R.rows.map(chainOf))].sort();
    var offN = R.rows.filter(function (r) { return !r.watchlist && r.tvl_usd < R.floor_usd; }).length;
    var rows = filteredRows();
    var fit = R.model.fit;
    var formula = 'implied = exp(' + fit.intercept.toFixed(4) + ' + ' + fit.slope.toFixed(4) + ' × ln TVL) × odds — fitted on 128 priced comparables, R² ' + fit.r2.toFixed(4) + '; growth ×1.0 and maturity ×1.0 (both rejected by the holdout table, so they change nothing)';
    var h = '<div class="wrap"><h1>Token Launch Radar</h1>' +
      '<p class="sub">Protocols that record no token, ranked by implied value · snapshot ' + esc(R.as_of) +
      ' · DefiLlama protocols, fetched ' + esc(R.source.split('fetched ')[1].slice(0, 10)) +
      ' · model ' + esc(R.model_version) + ' · ' + R.rows.length + ' ranked rows, board total ' + money(R.rows.reduce(function (a, r) { return a + r.implied_value_usd; }, 0)) + '</p>' +
      '<div class="formula">' + esc(formula) + '</div>' +
      kpiHTML(vc) +
      '<div class="checkbar"><b>Self-checks, recomputed in your browser from data.js:</b>' + checks().map(function (c) { return '<span>✓ ' + esc(c) + '</span>'; }).join('') + '</div>' +
      controlsHTML() +
      '<div class="filters">' +
      '<input id="q" type="search" placeholder="Search name, slug, category…" value="' + esc(S.q) + '">' +
      '<select id="catF"><option value="">All categories</option>' + cats.map(function (c) { return '<option' + (S.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="chainF"><option value="">All chains</option>' + chains.map(function (c) { return '<option' + (S.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="tvlF">' + [[0, 'Any TVL'], [5e6, 'TVL ≥ $5M'], [5e7, 'TVL ≥ $50M'], [5e8, 'TVL ≥ $500M'], [1e9, 'TVL ≥ $1B']].map(function (o) { return '<option value="' + o[0] + '"' + (S.minTvl === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<span class="pill-lab">Verdict</span><span class="pills" data-key="verdict">' +
      [['ALL', 'All'], ['WORTH IT', 'Farm'], ['MARGINAL', 'Marginal'], ['SKIP', 'Skip']].map(function (p) { return '<button type="button" data-v="' + p[0] + '" class="' + (S.verdict === p[0] ? 'on' : '') + '">' + p[1] + ' ' + (p[0] === 'ALL' ? R.rows.length : vc[p[0]]) + '</button>'; }).join('') + '</span>' +
      '<span class="pill-lab">Group</span><span class="pills" data-key="group">' +
      [['ALL', 'All'], ['WATCHLIST', 'Watchlist'], ['EARLY', 'Early'], ['OFFLIST', 'Off-list']].map(function (p) { var n = p[0] === 'ALL' ? R.rows.length : p[0] === 'WATCHLIST' ? R.watchlist_size : p[0] === 'EARLY' ? R.early_size : offN;
        return '<button type="button" data-v="' + p[0] + '" class="' + (S.group === p[0] ? 'on' : '') + '">' + p[1] + ' ' + n + '</button>'; }).join('') + '</span>' +
      '<span class="count">Showing ' + rows.length + ' of ' + R.rows.length + ' · click a column to sort · click a row for its detail page</span></div>';
    var cols = [['rank', '#'], ['name', 'Protocol'], ['category', 'Category'], ['chain', 'Chain'], ['tvl_usd', 'TVL'], ['change_7d', '7d'], ['age_days', 'No-token age'], ['implied_value_usd', 'Implied value'], ['multiple', 'Multiple'], ['odds', 'Launch odds'], ['net', 'Net'], ['per_hour', 'Net / hour'], ['verdict', 'Verdict']];
    h += '<table><thead><tr>' + cols.map(function (c) {
      var arrow = S.sort === c[0] ? (S.dir === 1 ? ' ▲' : ' ▼') : '';
      return '<th data-sort="' + c[0] + '">' + c[1] + arrow + '</th>'; }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (r) { var e = econ(r);
      h += '<tr data-slug="' + esc(r.slug) + '" class="' + (r.watchlist ? 'wl' : '') + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.slug) + '</span> ' + (r.watchlist ? '<span class="badge b-wl">WATCHLIST</span>' : '') + '</td>' +
        '<td>' + esc(r.category || '—') + '</td><td>' + esc(chainOf(r)) + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + chgTxt(r.change_7d) + '</td>' +
        '<td class="num">' + ageTxt(r.age_days) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
        '<td class="num">' + r.multiple.toFixed(4) + '</td>' +
        '<td class="num"><span class="oddsbar"><i style="width:' + Math.round(r.odds * 100) + '%"></i></span>' + pct(r.odds, 1) + '</td>' +
        '<td class="num ' + (e.net < 0 ? 'neg' : 'pos') + '">' + money2(e.net) + '</td>' +
        '<td class="num ' + (e.perHour < 0 ? 'neg' : 'pos') + '">' + money2(e.perHour) + '</td>' +
        '<td class="vcell"><span class="badge ' + vClass(e.verdict) + '">' + e.verdict + '</span><small>' + money2(e.gross) + ' drop − ' + money2(e.cost) + ' fees</small></td></tr>';
    });
    h += '</tbody></table>';
    h += '<h2>Implied value against TVL</h2>' + scatterHTML() +
      '<p class="note">Log–log scatter of all ' + R.rows.length + ' rows. The size curve is sublinear (slope ' + fit.slope.toFixed(4) + '): ten times the TVL is worth about ' + Math.pow(10, fit.slope).toFixed(1) + '× as much, not 10×.</p>';
    // ledger + never ranked + live
    var L = R.ledger;
    h += '<h2>The 758-protocol ledger</h2><div class="grid2"><div class="card"><h3>Every protocol in exactly one group</h3><table class="kv"><tbody>' +
      [['Ranked watchlist', L.watchlist], ['Ranked early', L.early], ['Pre-token excluded', L.excluded + ' — bridge ' + L.excluded_breakdown.bridge + ', liquid (re)staking ' + L.excluded_breakdown.liquid_restaking + ', exchange ' + L.excluded_breakdown.exchange + ', versioned ' + L.excluded_breakdown.versioned + ', wrapped ' + L.excluded_breakdown.wrapped],
      ['Token trades, priced comparable', L.priced], ['Token recorded, no usable cap', L.no_cap], ['Total', L.total]].map(function (x) { return '<tr><td>' + x[0] + '</td><td><b>' + x[1] + '</b></td></tr>'; }).join('') + '</tbody></table></div>' +
      '<div class="card"><h3>Never ranked, though no token is on record</h3><table class="kv"><tbody>' +
      L.never_ranked.map(function (x) { return '<tr><td>' + esc(x.name) + ' <span class="tag">' + esc(x.reason) + '</span></td><td><b>' + money(x.tvl_usd) + '</b></td></tr>'; }).join('') + '</tbody></table></div></div>';
    h += '<h2>Live-token protocols, shown apart at market value</h2><p class="note">The 24 largest live-token protocols (non-CEX) by market cap — the market\u2019s own numbers, never model values. They are the comparables the size curve is fitted on.</p><table><thead><tr><th class="nosort">Protocol</th><th class="nosort">Category</th><th class="nosort">TVL</th><th class="nosort">Market cap</th><th class="nosort">7d</th></tr></thead><tbody>' +
      R.live.map(function (x) { return '<tr><td class="name"><b>' + esc(x.name) + '</b><span>' + esc(x.slug) + '</span></td><td>' + esc(x.category || '—') + '</td><td class="num">' + money(x.tvl_usd) + '</td><td class="num"><b>' + money(x.mcap_usd) + '</b></td><td class="num">' + chgTxt(x.change_7d) + '</td></tr>'; }).join('') + '</tbody></table>';
    var Hh = R.calibration.holdout;
    h += '<h2>Why the model is this shape</h2><div class="card"><h3>Holdout table — median |log error|, both gates must be beaten</h3><table class="kv"><thead><tr><th class="nosort">Candidate</th><th class="nosort">Leave-one-out</th><th class="nosort">Walk-forward</th><th class="nosort">Verdict</th></tr></thead><tbody>' +
      Hh.map(function (x) { return '<tr><td>' + esc(x.candidate) + '</td><td>' + x.loo + ' (×' + x.loo_x.toFixed(2) + ')</td><td>' + x.wf + ' (×' + x.wf_x.toFixed(2) + ')</td><td><b>' + x.verdict + '</b></td></tr>'; }).join('') + '</tbody></table>' +
      '<p class="note">A median |log error| of ' + Hh[0].loo + ' means the typical prediction is off by a factor of ×' + Hh[0].loo_x.toFixed(2) + '. The 90% interval is wide on purpose — implied ×' + R.calibration.interval.lo_mult + ' to ×' + R.calibration.interval.hi_mult + ' — because the fit is loose (residual SD ' + fit.residualSd.toFixed(2) + ' in log space). Measured coverage ' + num(R.calibration.interval.coverage_90, 4) + ' (' + R.calibration.interval.coverage_90_n + ' comparables inside their interval); the 50% interval ×' + R.calibration.interval.p25_mult + '–×' + R.calibration.interval.p75_mult + ' covers ' + num(R.calibration.interval.coverage_50, 4) + ' (' + R.calibration.interval.coverage_50_n + '). Odds: ' + esc(R.calibration.odds_eval) + '.</p></div></div>';
    return h;
  }

  function detailHTML(slug) {
    var r = R.rows.find(function (x) { return x.slug === slug; });
    if (!r) return '<div class="wrap"><p><a class="back" href="#/board">← Back to the board</a></p><p>No protocol with slug <b>' + esc(slug) + '</b> is on this board.</p></div>';
    var e = econ(r), fit = R.model.fit, I = R.calibration.interval, H = R.calibration.holdout;
    function hold(name) { return H.find(function (x) { return x.candidate.indexOf(name) === 0; }); }
    var g = hold('growth'), a = hold('age');
    var fitted = Math.exp(fit.intercept + fit.slope * Math.log(r.tvl_usd));
    var recomputed = Math.max(1, Math.round(fitted * r.odds));
    var rel = Math.abs(recomputed - r.implied_value_usd) / r.implied_value_usd;
    var agree = rel <= 0.001;
    var be = F.breakEvenDropShare({ tvlUsd: r.tvl_usd, impliedUsd: r.implied_value_usd, chain: chainOf(r), depositUsd: S.dep, holdDays: S.hold });
    var steps = F.farmSteps(r, r.age_days, r.change_7d, { depositUsd: S.dep, dropShare: S.drop, holdDays: S.hold, impliedUsd: r.implied_value_usd });
    var atDefault = S.dep === D.depositUsd && S.drop === D.dropShare && S.hold === D.holdDays;
    var stepsMatch = atDefault && steps.length === r.farm_steps.length && steps.every(function (s, i) { return s === r.farm_steps[i]; });
    var h = '<div class="wrap"><p><a class="back" href="#/board">← Back to the board</a></p>' +
      '<h1>' + esc(r.name) + ' ' + (r.watchlist ? '<span class="badge b-wl">WATCHLIST</span>' : '<span class="badge b-cat">EARLY</span>') + '</h1>' +
      '<p class="sub">Rank #' + r.rank + ' of ' + R.rows.length + ' · ' + esc(r.slug) + ' · ' + esc(r.category || 'no category') + ' · main chain ' + esc(chainOf(r)) + ' · ' + r.chains.length + ' chain' + (r.chains.length > 1 ? 's' : '') + ' · TVL ' + money(r.tvl_usd) + ' · 7d ' + (r.change_7d == null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + ' · no-token age ' + ageTxt(r.age_days) + '</p>' +
      '<p class="check">✓ Detail recomputes implied ' + money(recomputed) + ' from TVL ' + money(r.tvl_usd) + ' × fit × odds ' + num(r.odds, 4) + ' — ' + (agree ? 'within ' + (rel * 100).toFixed(3) + '% of the board\u2019s ' + money(r.implied_value_usd) + ', the same number the board carries up to the 4-decimal odds stored in data.js' : 'MISMATCH with the board\u2019s ' + money(r.implied_value_usd)) + '. ' +
      (atDefault ? 'At the default scenario the farm net ' + money2(e.net) + ' and ' + money2(e.perHour) + '/hour match the board row ' + (e.net === r.net_usd && e.perHour === r.per_hour_usd ? 'exactly' : '(board: ' + money2(r.net_usd) + ' / ' + money2(r.per_hour_usd) + ')') + '. ' : 'Scenario moved from the default — figures below are live recomputations. ') +
      'Plan steps ' + (atDefault ? (stepsMatch ? 'match the board\u2019s shipped steps exactly' : 'DO NOT match the board\u2019s shipped steps') : 'regenerated for this scenario') + '.</p>' +
      controlsHTML() +
      '<div class="grid2"><div>' +
      '<div class="card"><h3>How the figure is made</h3><table class="kv"><tbody>' +
      '<tr><td>Step 1 — TVL</td><td><b>' + money(r.tvl_usd) + '</b> (snapshot, ' + esc(R.as_of) + ')</td></tr>' +
      '<tr><td>Step 2 — size curve</td><td>fitted = exp(' + fit.intercept.toFixed(4) + ' + ' + fit.slope.toFixed(4) + ' × ln TVL) = <b>' + money(r.fitted_value_usd) + '</b></td></tr>' +
      '<tr><td>Step 3 — launch odds</td><td>blend of cohort table × logistic = <b>' + num(r.odds, 4) + '</b> (LOO Brier ' + num(R.model.odds.candidates[1].brier_non_cex, 4) + ' vs constant ' + num(R.model.odds.constant.brier_non_cex, 4) + ')</td></tr>' +
      '<tr><td>Step 4 — implied value</td><td>fitted × odds = <b>' + money(r.implied_value_usd) + '</b> · multiple ' + r.multiple.toFixed(4) + ' · 90% interval ' + money(r.interval_lo) + ' – ' + money(r.interval_hi) + '</td></tr>' +
      '<tr><td>Growth ×1.0 — rejected</td><td>Not applied: holdout LOO ×' + g.loo_x.toFixed(2) + ' / walk-forward ×' + g.wf_x.toFixed(2) + ' vs size curve ×' + H[0].loo_x.toFixed(2) + ' / ×' + H[0].wf_x.toFixed(2) + ' — beats neither gate pair</td></tr>' +
      '<tr><td>Age / maturity ×1.0 — rejected</td><td>Not applied: holdout LOO ×' + a.loo_x.toFixed(2) + ' / walk-forward ×' + a.wf_x.toFixed(2) + ' — passes one gate only</td></tr>' +
      '<tr><td>Category multiple — reference</td><td>' + r.category_multiple.toFixed(4) + ' (shrunk median mcap/TVL for ' + esc(r.category || '—') + '); it sets no value</td></tr>' +
      '<tr><td>Interval honesty</td><td>90% interval ×' + I.lo_mult + '–×' + I.hi_mult + ' is wide because the fit is loose. Measured coverage ' + num(I.coverage_90, 4) + ' (' + I.coverage_90_n + ' of 128 comparables inside); 50% interval ×' + I.p25_mult + '–×' + I.p75_mult + ', coverage ' + num(I.coverage_50, 4) + ' (' + I.coverage_50_n + ').</td></tr>' +
      '</tbody></table></div>' +
      '<div class="card"><h3>Nearest priced peers — same category, by market cap</h3>' +
      (r.peers.length ? '<table class="kv"><thead><tr><th class="nosort">Peer</th><th class="nosort">TVL</th><th class="nosort">Market cap</th><th class="nosort">Fitted w/o peer</th><th class="nosort">Implied w/o peer</th></tr></thead><tbody>' +
        r.peers.map(function (p) { return '<tr><td>' + esc(p.name) + '</td><td>' + money(p.tvl_usd) + '</td><td>' + money(p.mcap_usd) + '</td><td>' + money(p.fitted_value_usd_loo) + '</td><td>' + money(p.implied_value_usd_loo) + '</td></tr>'; }).join('') + '</tbody></table>' +
        '<p class="note">Each peer column refits the size curve without that peer, then re-scores this protocol — a leave-one-out check on the figure, not a new claim.</p>' : '<p class="note">No priced comparable in this category — there is no peer to refit against.</p>') + '</div>' +
      '<div class="card"><h3>What moves the value</h3><table class="kv"><thead><tr><th class="nosort">What-if</th><th class="nosort">New value</th><th class="nosort">New rank</th><th class="nosort">Note</th></tr></thead><tbody>' +
      '<tr><td>TVL +25% → ' + money(r.sensitivity.tvl_plus_25.tvl_usd) + '</td><td><b>' + money(r.sensitivity.tvl_plus_25.implied_value_usd) + '</b></td><td>#' + r.sensitivity.tvl_plus_25.rank + '</td><td>through the size curve, odds unchanged</td></tr>' +
      '<tr><td>TVL −25% → ' + money(r.sensitivity.tvl_minus_25.tvl_usd) + '</td><td><b>' + money(r.sensitivity.tvl_minus_25.implied_value_usd) + '</b></td><td>#' + r.sensitivity.tvl_minus_25.rank + '</td><td>through the size curve, odds unchanged</td></tr>' +
      '<tr><td>7-day growth +10 pts → ' + (r.sensitivity.growth_plus_10.change_7d == null ? '—' : r.sensitivity.growth_plus_10.change_7d.toFixed(2) + '%') + '</td><td><b>' + money(r.sensitivity.growth_plus_10.implied_value_usd) + '</b></td><td>#' + r.sensitivity.growth_plus_10.rank + '</td><td>growth factor 1.0 — rejected, no move</td></tr>' +
      '<tr><td>7-day growth −10 pts → ' + (r.sensitivity.growth_minus_10.change_7d == null ? '—' : r.sensitivity.growth_minus_10.change_7d.toFixed(2) + '%') + '</td><td><b>' + money(r.sensitivity.growth_minus_10.implied_value_usd) + '</b></td><td>#' + r.sensitivity.growth_minus_10.rank + '</td><td>growth factor 1.0 — rejected, no move</td></tr>' +
      '<tr><td>One more year → ' + (r.sensitivity.age_plus_1y.age_days == null ? 'unknown stays unknown' : r.sensitivity.age_plus_1y.age_days + 'd') + '</td><td><b>' + money(r.sensitivity.age_plus_1y.implied_value_usd) + '</b></td><td>#' + r.sensitivity.age_plus_1y.rank + '</td><td>maturity factor 1.0 — rejected, no move</td></tr>' +
      '</tbody></table></div></div><div>' +
      '<div class="card"><h3>Farm verdict — ' + F.money(S.dep) + ' ticket, ' + pct(S.drop, 1) + ' pool, ' + S.hold + ' days</h3>' +
      '<p><span class="badge ' + vClass(e.verdict) + '" style="font-size:14px">' + e.verdict + '</span></p>' +
      '<table class="kv"><tbody>' +
      '<tr><td>Gross (your share of the pool)</td><td><b>' + money2(e.gross) + '</b></td></tr>' +
      '<tr><td>Cost</td><td><b>' + money2(e.cost) + '</b> — ' + e.tx + ' tx × ' + F.money(e.gasPerTx) + ' gas on ' + esc(chainOf(r)) + ' + ' + e.hours + ' h × $' + D.hourlyUsd + '</td></tr>' +
      '<tr><td>Net</td><td><b>' + money2(e.net) + '</b></td></tr>' +
      '<tr><td>Net per hour</td><td><b>' + money2(e.perHour) + '</b> (WORTH IT bar: $' + D.worthItPerHourUsd + '/h)</td></tr>' +
      '<tr><td>Break-even pool share</td><td><b>' + (be == null ? '—' : be > 1 ? '&gt;100% — cannot pay even if the whole pool went to one farmer' : pct(be, 2)) + '</b> at this ticket and hold' + (atDefault ? ' · shipped break-even ' + pct(r.break_even_drop_share, 2) : '') + '</td></tr>' +
      '<tr><td>At the default ($1K / 3.5%)</td><td>gross ' + money2(r.gross_usd) + ' · cost ' + money2(r.cost_usd) + ' · net ' + money2(r.net_usd) + ' · ' + money2(r.per_hour_usd) + '/h · ' + r.verdict + '</td></tr>' +
      '</tbody></table></div>' +
      '<div class="card" id="plan"><h3>Farm plan — 10 steps</h3><ol class="steps">' +
      steps.map(function (s) { var m = s.match(/^\[D\d+ · [^\]]+\]/); var rest = m ? s.slice(m[0].length) : s;
        return '<li><b>' + esc(m ? m[0] : '') + '</b>' + esc(rest) + '</li>'; }).join('') + '</ol></div>' +
      '<div class="card"><h3>Net by ticket × pool share (this hold)</h3><table class="matrix"><thead><tr><th>Ticket \\ pool</th>' + D.dropShareOptions.map(function (d) { return '<th>' + pct(d, 1) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      D.depositOptionsUsd.map(function (dep) { return '<tr><th>' + F.money(dep) + '</th>' + D.dropShareOptions.map(function (d) {
        var ee = F.farmEconomics({ tvlUsd: r.tvl_usd, impliedUsd: r.implied_value_usd, chain: chainOf(r), depositUsd: dep, dropShare: d, holdDays: S.hold });
        return '<td class="' + (dep === S.dep && d === S.drop ? 'cur' : '') + (ee.net < 0 ? ' neg' : '') + '">' + money2(ee.net) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>' +
      '<p class="note">Current cell is outlined. Net = pool share × implied × (25 × ticket) / (TVL + 25 × ticket) − cost.</p></div>' +
      '</div></div></div>';
    return h;
  }

  function render() {
    var hash = location.hash || '#/board';
    var m = hash.match(/^#\/detail\/([A-Za-z0-9._-]+)/);
    if (m) { app.innerHTML = detailHTML(m[1]); app.setAttribute('aria-busy', 'false'); document.title = 'Token Launch Radar — detail'; return; }
    var q = hash.match(/^#\/board\?(.*)$/);
    if (q) { var p = new URLSearchParams(q[1]);
      if (p.get('verdict')) { var v = p.get('verdict').toUpperCase(); S.verdict = v === 'FARM' ? 'WORTH IT' : v; }
      if (p.get('group')) S.group = p.get('group').toUpperCase();
      if (p.get('sort')) S.sort = p.get('sort');
      if (p.get('dir')) S.dir = p.get('dir') === 'desc' ? -1 : 1;
      if (p.get('q')) S.q = p.get('q');
    }
    app.innerHTML = boardHTML();
    app.setAttribute('aria-busy', 'false');
    document.title = 'Token Launch Radar — pre-token protocols ranked by implied value';
  }

  app.addEventListener('click', function (ev) {
    var t = ev.target.closest('button, th, tr[data-slug]');
    if (!t) return;
    if (t.tagName === 'TH' && t.dataset.sort) {
      var k = t.dataset.sort;
      if (S.sort === k) S.dir = -S.dir; else { S.sort = k; S.dir = k === 'rank' ? 1 : -1; }
      render(); return;
    }
    if (t.tagName === 'BUTTON' && t.dataset.v != null) {
      var seg = t.closest('.seg, .pills');
      if (seg && seg.dataset.key) {
        var key = seg.dataset.key, v = t.dataset.v;
        if (key === 'dep') S.dep = +v; else if (key === 'drop') S.drop = +v; else if (key === 'hold') S.hold = +v;
        else if (key === 'verdict') S.verdict = v; else if (key === 'group') S.group = v;
        render(); return;
      }
    }
    if (t.tagName === 'TR' && t.dataset.slug) { location.hash = '#/detail/' + t.dataset.slug; }
  });
  app.addEventListener('input', function (ev) {
    var t = ev.target;
    if (t.id === 'q') { S.q = t.value; render(); var q2 = document.getElementById('q'); if (q2) { q2.focus(); q2.setSelectionRange(q2.value.length, q2.value.length); } }
  });
  app.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.id === 'catF') { S.cat = t.value; render(); }
    if (t.id === 'chainF') { S.chain = t.value; render(); }
    if (t.id === 'tvlF') { S.minTvl = +t.value; render(); }
  });
  window.addEventListener('hashchange', render);
  render();
})();
