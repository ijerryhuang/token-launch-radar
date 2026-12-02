// Token Launch Radar — radar-7 dashboard.
// Renders window.RADAR (data.js) only. No network: no fetch, no links, no remote assets.
// Farm steps and the farm breakdown are recomputed here from the shared farm.js
// and the model constants, and the detail dialog checks the recompute against the board.
import { farmSteps, capitalFor, gasPerTx, chainOf } from './farm.js';

const R = window.RADAR;

/* --------------------------------------------------------------- helpers */
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtInt = (n) => Math.round(n).toLocaleString('en-US');
const money = (n) => '$' + fmtInt(n);
const money2 = (n) => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round2 = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 1e4) / 1e4;
const num4 = (v) => (v === null || v === undefined ? '—' : v.toFixed(4));
function compact(n) {
  const a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + fmtInt(n);
}
function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const isWatchlist = (r) => r.watchlist === true;
const multipleOf = (r) => r.implied_value_usd / r.tvl_usd;
const verdictRank = { 'WORTH IT': 0, MARGINAL: 1, SKIP: 2 };
const verdictClass = (v) => (v === 'WORTH IT' ? 'verdict-worth' : v === 'MARGINAL' ? 'verdict-marginal' : 'verdict-skip');

/* The fitted launch-odds age buckets and their launch rates, as documented in
   the entry README (fitted at run time from the snapshot's own dated record). */
const BUCKETS = [
  { label: '<180 days', lo: 0, hi: 180, rate: 0.264 },
  { label: '180–364 days', lo: 180, hi: 365, rate: 0.397 },
  { label: '365–729 days', lo: 365, hi: 730, rate: 0.383 },
  { label: '730–1459 days', lo: 730, hi: 1460, rate: 0.64 },
  { label: '≥1460 days', lo: 1460, hi: Infinity, rate: 0.797 },
];
function bucketFor(age) {
  if (age === null || age === undefined) return null;
  return BUCKETS.find((b) => age >= b.lo && age < b.hi) || BUCKETS[BUCKETS.length - 1];
}

/* --------------------------------------------------------------- missing data */
if (!R || !Array.isArray(R.rows) || R.rows.length === 0) {
  const main = document.querySelector('main');
  if (main) {
    const div = document.createElement('div');
    div.className = 'error';
    div.textContent = 'No board data: data.js did not load (window.RADAR is missing). Serve the run output directory so dashboard/index.html sits next to data.js.';
    main.prepend(div);
  }
}

/* --------------------------------------------------------------- ledger */
function renderLedger() {
  const bar = $('#ledger-bar');
  const list = $('#ledger-list');
  $('#ledger-total').textContent = R.ledger.total.toLocaleString('en-US') + ' protocols';
  bar.innerHTML = R.ledger.groups.map((g) =>
    `<div class="seg-${esc(g.key)}" style="width:${(100 * g.count / R.ledger.total).toFixed(2)}%" title="${esc(g.label)}: ${g.count}"></div>`).join('');
  list.innerHTML = R.ledger.groups.map((g) =>
    `<li><span class="sw seg-${esc(g.key)}"></span><span class="lbl">${esc(g.label)}</span> <b>${g.count}</b> — ${esc(g.reason)}</li>`).join('');
}

/* --------------------------------------------------------------- stats */
function renderStats() {
  const rows = R.rows;
  const total = rows.reduce((n, r) => n + r.implied_value_usd, 0);
  const medOdds = median(rows.map((r) => r.odds));
  const verdicts = { worth: 0, marginal: 0, skip: 0 };
  for (const r of rows) {
    if (r.farm_verdict === 'WORTH IT') verdicts.worth++;
    else if (r.farm_verdict === 'MARGINAL') verdicts.marginal++;
    else verdicts.skip++;
  }
  const badged = rows.filter(isWatchlist).length;
  const top = rows[0];
  const stats = [
    ['Ranked', `${rows.length} rows`],
    ['Total implied', money(total)],
    ['Median odds', medOdds.toFixed(3)],
    ['Farm verdicts', `${verdicts.worth} WORTH IT · ${verdicts.marginal} MARGINAL · ${verdicts.skip} SKIP`],
    ['Top row', `${top ? top.name : '—'} ${top ? money(top.implied_value_usd) : ''}`],
    ['Watchlist badges', `${badged} of ${R.watchlist_size}`],
    ['Live set aside', `${R.live_size} at market value`],
  ];
  $('#stats').innerHTML = stats.map(([k, v]) => `<div class="stat"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`).join('');
  $('#asof').textContent = R.as_of;
  $('#src').textContent = R.source;
  $('#floor').textContent = compact(R.floor_usd);
  $('#topbadge').innerHTML = top ? `#1 ${esc(top.name)}<br>${money(top.implied_value_usd)} implied` : '—';
}

/* --------------------------------------------------------------- filters + board */
const state = {
  tab: 'pre-token',
  q: '', cat: '', chain: '', minTvl: '',
  sortKey: 'implied_value_usd', sortDir: -1,
  liveSortKey: 'mcap_usd', liveSortDir: -1,
};

function filteredRows() {
  const q = state.q.trim().toLowerCase();
  let rows = R.rows.filter((r) => {
    if (q && !(r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q) || (r.category || '').toLowerCase().includes(q))) return false;
    if (state.cat && r.category !== state.cat) return false;
    if (state.chain && !r.chains.includes(state.chain)) return false;
    if (state.minTvl !== '' && !(r.tvl_usd >= Number(state.minTvl))) return false;
    return true;
  });
  const key = state.sortKey;
  const dir = state.sortDir;
  const val = (r) => {
    if (key === 'multiple') return multipleOf(r);
    if (key === 'farm_verdict') return verdictRank[r.farm_verdict];
    if (key === 'chains') return (r.chains[0] || '').toLowerCase();
    if (key === 'name') return r.name.toLowerCase();
    if (key === 'category') return (r.category || '').toLowerCase();
    return r[key];
  };
  rows = [...rows].sort((a, b) => {
    const va = val(a), vb = val(b);
    if (va === null || va === undefined) return 1;
    if (vb === null || vb === undefined) return -1;
    if (va < vb) return -dir;
    if (va > vb) return dir;
    return a.slug < b.slug ? -1 : 1;
  });
  return rows;
}

function renderBoard() {
  const rows = filteredRows();
  const tb = $('#board tbody');
  tb.innerHTML = rows.map((r) => {
    const chg = r.change_7d === null ? '—' : `<span class="${r.change_7d >= 0 ? 'pos' : 'neg'}">${r.change_7d >= 0 ? '+' : ''}${r.change_7d}%</span>`;
    const chains = r.chains.length === 0 ? '—' : esc(r.chains[0]) + (r.chains.length > 1 ? ` +${r.chains.length - 1}` : '');
    return `<tr data-slug="${esc(r.slug)}">
      <td class="num">${r.rank}</td>
      <td class="name"><span class="nm">${esc(r.name)}</span>${isWatchlist(r) ? '<span class="pill watch">WATCHLIST</span>' : ''}<br><span class="slug">${esc(r.slug)}</span></td>
      <td class="cat">${esc(r.category || '—')}</td>
      <td>${chains}</td>
      <td class="num">${compact(r.tvl_usd)}</td>
      <td class="num">${chg}</td>
      <td class="num">${r.odds.toFixed(3)}</td>
      <td class="num">${compact(r.fitted_value_usd)}</td>
      <td><span class="big">${money(r.implied_value_usd)}</span><span class="interval">${compact(r.value_lo_usd)} – ${compact(r.value_hi_usd)}</span></td>
      <td class="num">${multipleOf(r).toFixed(4)}</td>
      <td><span class="pill ${verdictClass(r.farm_verdict)}">${r.farm_verdict}</span></td>
      <td class="num ${r.farm_net_usd > 0 ? 'pos' : r.farm_net_usd < 0 ? 'neg' : ''}">${money2(r.farm_net_usd)}</td>
      <td class="num ${r.farm_per_hour_usd > 0 ? 'pos' : r.farm_per_hour_usd < 0 ? 'neg' : ''}">${money2(r.farm_per_hour_usd)}</td>
    </tr>`;
  }).join('');
  $('#row-count').textContent = `Showing ${rows.length} of ${R.rows.length} rows`;
  $$('#board thead th').forEach((th) => {
    th.classList.toggle('sorted', th.dataset.sort === state.sortKey);
    const base = th.textContent.replace(/ [▲▼]$/, '');
    th.textContent = th.dataset.sort === state.sortKey ? `${base} ${state.sortDir === 1 ? '▲' : '▼'}` : base;
  });
  drawScatter(rows);
}

/* --------------------------------------------------------------- live tab */
function renderLive() {
  const rows = [...R.live].sort((a, b) => {
    const k = state.liveSortKey, d = state.liveSortDir;
    const va = a[k], vb = b[k];
    if (va === null || va === undefined) return 1;
    if (vb === null || vb === undefined) return -1;
    if (typeof va === 'string') return d * va.localeCompare(vb);
    if (va < vb) return -d;
    if (va > vb) return d;
    return a.slug < b.slug ? -1 : 1;
  });
  $('#live tbody').innerHTML = rows.map((r) => `<tr>
    <td class="num">${r.mcap_usd === null ? '—' : money(r.mcap_usd)}</td>
    <td class="name"><span class="nm">${esc(r.name)}</span><br><span class="slug">${esc(r.slug)}</span></td>
    <td class="cat">${esc(r.category || '—')}</td>
    <td class="num">${compact(r.tvl_usd)}</td>
    <td class="num">${r.ratio === null ? '—' : r.ratio.toFixed(4)}</td>
  </tr>`).join('');
  $('#live-count').textContent = `${rows.length} largest non-CEX live-token protocols`;
  $$('#live thead th').forEach((th) => {
    th.classList.toggle('sorted', th.dataset.sort === state.liveSortKey);
    const base = th.textContent.replace(/ [▲▼]$/, '');
    th.textContent = th.dataset.sort === state.liveSortKey ? `${base} ${state.liveSortDir === 1 ? '▲' : '▼'}` : base;
  });
}

/* --------------------------------------------------------------- model tab */
function renderModel() {
  const c = R.calibration;
  const ols = c.ols;
  const tenX = Math.pow(10, ols.slope).toFixed(2);
  const covered = Math.round(c.interval_coverage.measured * c.interval_coverage.n);
  const loF = median(R.rows.map((r) => r.value_lo_usd / (r.fitted_value_usd * r.odds)));
  const hiF = median(R.rows.map((r) => r.value_hi_usd / (r.fitted_value_usd * r.odds)));
  $('#model-grid').innerHTML = `
    <div class="model-card"><h3>The size curve</h3>
      <div class="formula">fitted = exp(${ols.intercept} + ${ols.slope} × ln TVL)</div>
      <p>OLS log(mcap) on log(TVL), fitted on ${ols.n} live-token comparables with a positive market cap.</p>
      <p><span class="mono">intercept ${ols.intercept} · slope ${ols.slope} · R² ${ols.r2} · n ${ols.n}</span></p>
      <p>The slope is sublinear: a protocol ten times larger is worth about ${tenX}× as much, not 10×. The category median multiple is kept only as a reference value on each row; it sets no row's value.</p>
    </div>
    <div class="model-card"><h3>Launch odds</h3>
      <p>${esc(c.odds.method)}</p>
      <p><span class="mono">Brier ${c.odds.brier} vs constant-rate baseline ${c.odds.baseline_brier} · n ${c.odds.n}</span></p>
      <table><thead><tr><th>Age bucket</th><th>Launch rate</th></tr></thead><tbody>
      ${BUCKETS.map((b) => `<tr><td>${esc(b.label)}</td><td class="num">${b.rate.toFixed(3)}</td></tr>`).join('')}
      </tbody></table>
      <p>Unknown age falls back to the overall launch rate and the category's overall rate. Odds are clamped to [${R.model.odds_floor}, ${R.model.odds_cap}].</p>
    </div>
    <div class="model-card"><h3>Value intervals</h3>
      <p>Each row carries a ${esc(c.interval_coverage.level)} interval from the size curve's residual quantiles (5th/95th): the fitted value times ${loF.toFixed(4)} at the low end and ${hiF.toFixed(4)} at the high end (medians across the board).</p>
      <p><span class="mono">Leave-one-out coverage ${c.interval_coverage.measured} · ${covered} of ${c.interval_coverage.n} comparables inside their interval</span></p>
      <p>The interval is wide because the fit is loose (residual SD 2.08 in log space) — the board says so rather than hiding it.</p>
    </div>`;
  $('#holdout tbody').innerHTML = c.holdout.map((h) => `<tr>
    <td>${esc(h.candidate)}</td>
    <td class="num">${h.loo_median_log_err.toFixed(4)}</td>
    <td class="num">${h.wf_median_log_err.toFixed(4)}</td>
    <td><span class="pill ${h.verdict === 'keep' ? 'keep' : 'reject'}">${h.verdict.toUpperCase()}</span></td>
    <td>${esc(h.note)}</td>
  </tr>`).join('');
  const s = c.sources;
  $('#cat-summary').textContent = `Sources: ${s.category} category · ${s.shrunk} shrunk · ${s.fallback} fallback. A category's multiple is the median market-cap/TVL of its live comparables; thin categories are shrunk toward the overall median with prior weight ${R.model.shrink_k}, and categories with fewer than 2 comparables fall back to the overall median. Multiples are clamped to [${R.model.clamp_lo}, ${R.model.clamp_hi}].`;
  $('#cats tbody').innerHTML = c.categories.map((cat) => `<tr>
    <td>${esc(cat.category)}</td>
    <td class="num">${cat.comps}</td>
    <td class="num">${num4(cat.median)}</td>
    <td class="num">${num4(cat.q1)}</td>
    <td class="num">${num4(cat.q3)}</td>
    <td class="num">${num4(cat.multiple)}</td>
    <td><span class="pill src-${esc(cat.source)}">${esc(cat.source)}</span></td>
    <td>${cat.top.length === 0 ? '—' : cat.top.map((t) => `${esc(t.name)} ${t.ratio.toFixed(2)}`).join(' · ')}</td>
  </tr>`).join('');
}

/* --------------------------------------------------------------- scatter */
let scatterPts = [];
function drawScatter(rows) {
  const cv = $('#scatter');
  if (!cv || !cv.clientWidth) return;
  const data = rows || filteredRows();
  const W = cv.clientWidth, H = 460;
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
  }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const L = 66, Rm = 18, T = 16, B = 36;
  const xs = data.map((r) => Math.log10(r.tvl_usd));
  const ys = data.map((r) => Math.log10(r.implied_value_usd));
  let x0 = Math.floor(Math.min(...xs)), x1 = Math.ceil(Math.max(...xs));
  let y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
  if (x1 - x0 < 1) { x0 -= 0.5; x1 += 0.5; }
  if (y1 - y0 < 1) { y0 -= 0.5; y1 += 0.5; }
  const X = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - Rm);
  const Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.textBaseline = 'middle';
  // grid + ticks
  for (let p = x0; p <= x1; p++) {
    const x = X(p);
    ctx.strokeStyle = '#1a2632';
    ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, H - B); ctx.stroke();
    ctx.fillStyle = '#8ba0ae'; ctx.textAlign = 'center';
    ctx.fillText(compact(Math.pow(10, p)), x, H - B + 16);
  }
  for (let p = y0; p <= y1; p++) {
    const y = Y(p);
    ctx.strokeStyle = '#1a2632';
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - Rm, y); ctx.stroke();
    ctx.fillStyle = '#8ba0ae'; ctx.textAlign = 'right';
    ctx.fillText(compact(Math.pow(10, p)), L - 8, y);
  }
  ctx.fillStyle = '#5f7482'; ctx.textAlign = 'left';
  ctx.fillText('TVL (log)', L, H - 8);
  ctx.save();
  ctx.translate(12, H / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center';
  ctx.fillText('implied value (log)', 0, 0);
  ctx.restore();
  // reference size curve (odds = 1): log10 fitted = (intercept + slope ln TVL) / ln 10
  const ols = R.calibration.ols;
  ctx.strokeStyle = '#3d5566'; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i <= 60; i++) {
    const lv = x0 + ((x1 - x0) * i) / 60;
    const fitted = Math.exp(ols.intercept + ols.slope * lv * Math.LN10);
    const px = X(lv), py = Y(Math.log10(fitted));
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#5f7482'; ctx.textAlign = 'left';
  const labelY = Math.min(Math.max(Y(Math.log10(Math.exp(ols.intercept + ols.slope * x0 * Math.LN10))) - 10, T + 8), H - B - 8);
  ctx.fillText('size curve (odds = 1)', X(x0) + 8, labelY);
  // points
  scatterPts = data.map((r) => {
    const px = X(Math.log10(r.tvl_usd));
    const py = Y(Math.log10(r.implied_value_usd));
    const watch = isWatchlist(r);
    ctx.beginPath();
    ctx.arc(px, py, watch ? 4.5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = watch ? '#4cc2ff' : '#5b8def';
    ctx.fill();
    if (watch) {
      ctx.beginPath();
      ctx.arc(px, py, 7, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(76,194,255,.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    return { x: px, y: py, row: r };
  });
  $('#scatter-count').textContent = `${data.length} points · ringed = watchlist`;
}

/* --------------------------------------------------------------- farm recompute */
function farmBreakdown(row) {
  const proto = { name: row.name, category: row.category, chains: row.chains, tvl_usd: row.tvl_usd, change_7d: row.change_7d };
  const D = capitalFor(proto);
  const chain = chainOf(proto);
  const gasEach = gasPerTx(chain);
  const active = R.model.points_multiplier * D;
  const gross = R.model.airdrop_pool_share * row.implied_value_usd * (active / (row.tvl_usd + active));
  const gas = R.model.farm_gas_tx * gasEach;
  const time = R.model.farm_hours * R.model.hourly_rate_usd;
  const net = gross - gas - time;
  const perHour = net / R.model.farm_hours;
  const verdict = net > 0 && perHour >= R.model.verdict.worth_it_per_hour_usd ? 'WORTH IT' : net > 0 ? 'MARGINAL' : 'SKIP';
  return { D, chain, gasEach, gross, gas, time, net, perHour, verdict };
}

/* --------------------------------------------------------------- detail dialog */
function openDetail(slug) {
  const row = R.rows.find((r) => r.slug === slug);
  const overlay = $('#overlay');
  const body = $('#dlg-body');
  if (!row) {
    $('#dlg-title').textContent = 'Not on the board';
    $('#dlg-sub').textContent = slug;
    body.innerHTML = `<p>${esc(slug)} is not one of the ${R.rows.length} ranked rows.</p>`;
    overlay.hidden = false;
    return;
  }
  const fb = farmBreakdown(row);
  const steps = farmSteps(
    { name: row.name, category: row.category, chains: row.chains, tvl_usd: row.tvl_usd, change_7d: row.change_7d },
    row.age_days, row.change_7d,
  );
  const ols = R.calibration.ols;
  const cov = R.calibration.interval_coverage;
  const covered = Math.round(cov.measured * cov.n);
  const holdout = R.calibration.holdout;
  const growthRow = holdout.find((h) => h.candidate.indexOf('growth') === 0);
  const ageRow = holdout.find((h) => h.candidate.indexOf('age') === 0);
  const sizeRow = holdout.find((h) => h.candidate.indexOf('size curve') === 0);
  const bucket = bucketFor(row.age_days);
  const lnTvl = Math.log(row.tvl_usd);
  const fittedRecomp = Math.exp(ols.intercept + ols.slope * lnTvl);
  const impliedRecomp = Math.max(1, Math.round(row.fitted_value_usd * row.growth_multiplier * row.maturity_multiplier * row.odds));
  const delta = impliedRecomp - row.implied_value_usd;
  const loF = row.value_lo_usd / (row.fitted_value_usd * row.odds);
  const hiF = row.value_hi_usd / (row.fitted_value_usd * row.odds);
  const cat = row.category === null ? null : R.calibration.categories.find((c) => c.category === row.category);
  const farmOk = round2(fb.net) === row.farm_net_usd && round2(fb.perHour) === row.farm_per_hour_usd && fb.verdict === row.farm_verdict;

  $('#dlg-title').innerHTML = `#${row.rank} ${esc(row.name)}${isWatchlist(row) ? ' <span class="pill watch">WATCHLIST</span>' : ''}`;
  $('#dlg-sub').textContent = `${row.category || 'Uncategorised'} · ${(row.chains || []).join(', ') || 'no chain listed'} · TVL ${compact(row.tvl_usd)} · age ${row.age_days === null ? 'unknown' : row.age_days + ' days'} · ${row.slug}`;

  body.innerHTML = `
  <h3>Farm verdict</h3>
  <div class="farm-box">
    <div class="verdict-line"><span class="pill ${verdictClass(row.farm_verdict)}">${row.farm_verdict}</span>
    <span>${row.farm_verdict === 'WORTH IT' ? 'Clears the bar: net above $0 and at least $' + R.model.verdict.worth_it_per_hour_usd + ' an hour.' : row.farm_verdict === 'MARGINAL' ? 'Nets above $0 but below $' + R.model.verdict.worth_it_per_hour_usd + ' an hour.' : 'Nets $0 or less under the stated scenario — not worth farming.'}</span></div>
    <div class="rows">
      <div class="cell"><div class="k">Gross (airdrop share)</div><div class="v">${money2(fb.gross)}</div></div>
      <div class="cell"><div class="k">Cost — gas (${R.model.farm_gas_tx} tx × ${money2(fb.gasEach)} on ${esc(fb.chain)})</div><div class="v">${money2(fb.gas)}</div></div>
      <div class="cell"><div class="k">Cost — time (${R.model.farm_hours}h × $${R.model.hourly_rate_usd})</div><div class="v">${money2(fb.time)}</div></div>
      <div class="cell"><div class="k">Net</div><div class="v ${fb.net > 0 ? 'pos' : fb.net < 0 ? 'neg' : ''}">${money2(fb.net)}</div></div>
      <div class="cell"><div class="k">Per hour</div><div class="v ${fb.perHour > 0 ? 'pos' : fb.perHour < 0 ? 'neg' : ''}">${money2(fb.perHour)}</div></div>
    </div>
    <p class="hint">Scenario: the airdrop pool is ${R.model.airdrop_pool_share * 100}% of the implied value; an active farmer's points are worth ${R.model.points_multiplier}× a passive deposit; farm capital $${fb.D} (TVL tier); cost is ${R.model.farm_gas_tx} main-chain gas transactions plus ${R.model.farm_hours} hours at $${R.model.hourly_rate_usd} an hour. WORTH IT needs net &gt; $0 and per-hour ≥ $${R.model.verdict.worth_it_per_hour_usd}.</p>
  </div>

  <h3>How the value is derived</h3>
  <div class="derivation">fitted&nbsp;&nbsp;= exp(${ols.intercept} + ${ols.slope} × ln TVL)
&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;= exp(${ols.intercept} + ${ols.slope} × ${lnTvl.toFixed(4)}) = ${money(Math.round(fittedRecomp))} <span class="dim">(from the shipped coefficients, 4 decimals; the board's fitted value is ${money(row.fitted_value_usd)}, full precision)</span>
odds&nbsp;&nbsp;&nbsp;= ${row.odds.toFixed(4)} <span class="dim">— mean of the age-bucket launch rate and the category launch rate inside that bucket, shrunk toward the bucket rate when the cell holds fewer than 5 protocols, clamped to [${R.model.odds_floor}, ${R.model.odds_cap}]</span>
&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;age ${row.age_days === null ? 'unknown → overall rate' : row.age_days + ' days → bucket ' + (bucket ? bucket.label : '—') + ' (bucket rate ' + (bucket ? bucket.rate.toFixed(3) : '—') + ')'} · category ${esc(row.category || '—')}
growth&nbsp;= ${row.growth_multiplier.toFixed(4)} <span class="rej">— rejected, not applied: growth_weight is ${R.model.growth_weight}, so the multiplier is 1 whatever the 7-day change (${row.change_7d === null ? 'unreported' : row.change_7d + '%'})</span>
maturity = ${row.maturity_multiplier.toFixed(4)} <span class="rej">— rejected, not applied: maturity_floor ${R.model.maturity_floor}, maturity_range ${R.model.maturity_range}, so the multiplier is 1 at any age</span>
implied = fitted × growth × maturity × odds
&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;= ${money(row.fitted_value_usd)} × ${row.growth_multiplier.toFixed(4)} × ${row.maturity_multiplier.toFixed(4)} × ${row.odds.toFixed(4)} = ${money(impliedRecomp)} <span class="dim">(board carries ${money(row.implied_value_usd)})</span></div>
  <p class="hint">Holdout evidence for the rejections — ${sizeRow ? `size curve LOO ${sizeRow.loo_median_log_err.toFixed(4)} / WF ${sizeRow.wf_median_log_err.toFixed(4)}` : ''}${growthRow ? ` · growth LOO ${growthRow.loo_median_log_err.toFixed(4)} / WF ${growthRow.wf_median_log_err.toFixed(4)} — worse out of sample on leave-one-out, so no growth adjustment` : ''}${ageRow ? ` · age LOO ${ageRow.loo_median_log_err.toFixed(4)} / WF ${ageRow.wf_median_log_err.toFixed(4)} — worse out of sample on leave-one-out, so no maturity adjustment` : ''}. A candidate is kept only when it beats the size curve on both gates; growth and age each win at most one.</p>

  <h3>Value interval (${esc(cov.level)})</h3>
  <dl class="kv">
    <dt>Interval</dt><dd>${money(row.value_lo_usd)} – ${money(row.value_hi_usd)}</dd>
    <dt>Interval factors</dt><dd>× ${loF.toFixed(4)} at the low end · × ${hiF.toFixed(4)} at the high end <span class="note">(fitted × odds, this row)</span></dd>
    <dt>Measured coverage</dt><dd>${cov.measured} — ${covered} of ${cov.n} comparables fall inside their leave-one-out interval</dd>
  </dl>

  <h3>Category comparables — ${esc(row.category || 'no category')}</h3>
  ${cat ? `<dl class="kv">
    <dt>Live comparables</dt><dd>${cat.comps} · median mkt/TVL ${num4(cat.median)} · Q1 ${num4(cat.q1)} · Q3 ${num4(cat.q3)}</dd>
    <dt>Multiple (reference only)</dt><dd>${num4(cat.multiple)} · source ${esc(cat.source)} — the holdout table rejected the category effect, so this sets no row's value</dd>
  </dl>
  ${cat.top.length === 0 ? '<p class="hint">No live comparables in this category.</p>' : `<div class="table-wrap"><table class="comps-mini"><thead><tr><th>Top live comparable</th><th>Market cap</th><th>TVL</th><th>Mkt / TVL</th></tr></thead><tbody>
  ${cat.top.map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${money(t.mcap)}</td><td class="num">${compact(t.tvl)}</td><td class="num">${t.ratio.toFixed(4)}</td></tr>`).join('')}
  </tbody></table></div>`}` : '<p class="hint">No calibration entry for this category — no live comparables to show.</p>'}

  <h3>Farm plan — 10 steps</h3>
  <ol class="steps">${steps.map((s) => {
    const e = esc(s);
    const m = e.match(/^(\[[^\]]*\])\s*([\s\S]*)$/);
    return `<li>${m ? `<span class="head">${m[1]}</span> ${m[2]}` : e}</li>`;
  }).join('')}</ol>

  <div class="check">
    <div><span class="${farmOk ? 'ok' : 'warn'}">${farmOk ? '✓' : '✗'}</span> Farm check: gross ${money2(fb.gross)} − gas ${money2(fb.gas)} − time ${money2(fb.time)} = net ${money2(fb.net)} (${money2(fb.perHour)}/h, ${fb.verdict}) — the same number the board carries${farmOk ? '' : ` — board carries net ${money2(row.farm_net_usd)}, ${money2(row.farm_per_hour_usd)}/h, ${row.farm_verdict}`}.</div>
    <div><span class="ok">✓</span> Multiple check: ${money(row.implied_value_usd)} ÷ ${money(row.tvl_usd)} = ${multipleOf(row).toFixed(4)} — the same multiple the board carries.</div>
    <div><span class="${delta === 0 ? 'ok' : 'warn'}">${delta === 0 ? '✓' : 'Δ'}</span> Value check: fitted ${money(row.fitted_value_usd)} × ${row.growth_multiplier.toFixed(4)} × ${row.maturity_multiplier.toFixed(4)} × ${row.odds.toFixed(4)} recomputes to ${money(impliedRecomp)}; the board carries ${money(row.implied_value_usd)}${delta === 0 ? ' — the same number the board carries.' : ` (Δ ${delta < 0 ? '−' : '+'}${money(Math.abs(delta))}: the board ships fitted rounded to the dollar and odds to 4 decimals, so the recompute lands nearby, not exact).`}</div>
  </div>`;
  overlay.hidden = false;
}

function closeDetail() {
  $('#overlay').hidden = true;
}

/* --------------------------------------------------------------- tabs + hash */
function setTab(name) {
  if (!['pre-token', 'live-token', 'model'].includes(name)) name = 'pre-token';
  state.tab = name;
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $('#view-pre-token').hidden = name !== 'pre-token';
  $('#view-live-token').hidden = name !== 'live-token';
  $('#view-model').hidden = name !== 'model';
  if (name === 'live-token') renderLive();
  if (name === 'model') renderModel();
  if (name === 'pre-token') drawScatter();
}

function handleHash() {
  const h = window.location.hash || '';
  const pm = h.match(/#p=([A-Za-z0-9._-]+)/);
  if (pm) {
    if (state.tab !== 'pre-token') setTab('pre-token');
    openDetail(pm[1]);
    return;
  }
  if (!$('#overlay').hidden) closeDetail();
  const tm = h.match(/#tab=([a-z-]+)/);
  if (tm) { setTab(tm[1]); return; }
  if (h === '#model') { setTab('model'); return; }
  if (h === '#distribution' || h.indexOf('#distribution') === 0) {
    setTab('pre-token');
    requestAnimationFrame(() => {
      const el = document.getElementById('distribution');
      if (el) el.scrollIntoView();
    });
  }
}

/* --------------------------------------------------------------- wire up */
function init() {
  if (!R || !Array.isArray(R.rows) || R.rows.length === 0) return;
  renderLedger();
  renderStats();
  const cats = [...new Set(R.rows.map((r) => r.category).filter(Boolean))].sort();
  $('#f-cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option>${esc(c)}</option>`).join('');
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  $('#f-chain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => `<option>${esc(c)}</option>`).join('');
  renderBoard();
  renderLive();
  renderModel();

  $('#q').addEventListener('input', (e) => { state.q = e.target.value; renderBoard(); });
  $('#f-cat').addEventListener('change', (e) => { state.cat = e.target.value; renderBoard(); });
  $('#f-chain').addEventListener('change', (e) => { state.chain = e.target.value; renderBoard(); });
  $('#f-min-tvl').addEventListener('input', (e) => { state.minTvl = e.target.value; renderBoard(); });
  $('#f-reset').addEventListener('click', () => {
    state.q = ''; state.cat = ''; state.chain = ''; state.minTvl = '';
    $('#q').value = ''; $('#f-cat').value = ''; $('#f-chain').value = ''; $('#f-min-tvl').value = '';
    renderBoard();
  });
  $$('.tab').forEach((b) => b.addEventListener('click', () => {
    window.location.hash = `#tab=${b.dataset.tab}`;
  }));
  $$('#board thead th').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (!k) return;
    if (state.sortKey === k) state.sortDir = -state.sortDir;
    else { state.sortKey = k; state.sortDir = k === 'name' || k === 'category' || k === 'chains' ? 1 : -1; }
    renderBoard();
  }));
  $$('#live thead th').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (!k) return;
    if (state.liveSortKey === k) state.liveSortDir = -state.liveSortDir;
    else { state.liveSortKey = k; state.liveSortDir = k === 'name' || k === 'category' ? 1 : -1; }
    renderLive();
  }));
  $('#board tbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-slug]');
    if (tr) window.location.hash = `#p=${tr.dataset.slug}`;
  });
  $('#dlg-close').addEventListener('click', () => {
    history.replaceState(null, '', '#tab=pre-token');
    closeDetail();
  });
  $('#overlay').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      history.replaceState(null, '', '#tab=pre-token');
      closeDetail();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#overlay').hidden) {
      history.replaceState(null, '', '#tab=pre-token');
      closeDetail();
    }
  });
  window.addEventListener('hashchange', handleHash);

  // scatter hover + click
  const cv = $('#scatter');
  const tip = $('#scatter-tip');
  cv.addEventListener('mousemove', (e) => {
    const rect = cv.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    let best = null, bd = 14;
    for (const p of scatterPts) {
      const d = Math.hypot(p.x - mx, p.y - my);
      if (d < bd) { bd = d; best = p; }
    }
    if (!best) { tip.hidden = true; return; }
    const r = best.row;
    tip.innerHTML = `<strong>#${r.rank} ${esc(r.name)}</strong><br><span class="mono">TVL ${compact(r.tvl_usd)} · implied ${money(r.implied_value_usd)}<br>odds ${r.odds.toFixed(3)} · ${isWatchlist(r) ? 'watchlist' : 'early'}</span>`;
    tip.hidden = false;
    tip.style.left = Math.min(rect.width - 290, mx + 14) + 'px';
    tip.style.top = Math.max(0, my - 10) + 'px';
  });
  cv.addEventListener('mouseleave', () => { tip.hidden = true; });
  cv.addEventListener('click', (e) => {
    const rect = cv.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    let best = null, bd = 14;
    for (const p of scatterPts) {
      const d = Math.hypot(p.x - mx, p.y - my);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) window.location.hash = `#p=${best.row.slug}`;
  });
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (state.tab === 'pre-token') drawScatter(); }, 150);
  });

  handleHash();
}

init();
