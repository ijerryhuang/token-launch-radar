// The token radar's model (radar-8): one snapshot of the protocol universe in, one ranked
// board out. Node 22+, standard library only, erasable TypeScript.
//
// The board ranks 197 pre-token protocols: the snapshot's 40-protocol watchlist (the floor,
// never a ceiling) plus 157 early rows below and above the floor that the same eligibility rule
// keeps. Live-token protocols are kept apart and shown at the market's own market cap, never
// mixed into the ranked board. No protocol name is ever special-cased: the same functions score
// every row, and the run refuses a snapshot whose counts moved (342 pre-token / 145 excluded /
// 197 ranked / 128 priced comparables / 288 live without a usable cap).
//
// Implied value follows only from the snapshot's own figures:
//
//   fitted  = exp(a + b x ln TVL)                 — OLS log-log size curve, fitted at run time
//   implied = fitted x odds                       — growth and maturity are exactly 1.0
//   odds    = P(the protocol ever launches), the winner of four candidates run against the
//             dated launch record and picked by leave-one-out Brier score (see selectOdds).
//
// Growth (a fixed +0.5 multiplier on the seven-day change), maturity (an age curve) and chain
// count were each tested against the size curve alone on two holdout gates — leave-one-out and
// walk-forward median |log error| predicting live market caps — and each failed at least one
// gate, so none of them is applied. The holdout table is computed at run time and shipped in
// data.js. The farm verdict and the ten-step plan come from dashboard/farm.js, which this
// module does not reimplement: main.ts loads that file and hands it in.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The farm module (dashboard/farm.js), handed in by main.ts. */
export interface FarmModule {
  farmSteps: (protocol: SnapshotProtocol, ageDays: number | null, change7d: number | null, opts?: Record<string, number>) => string[];
  farmEconomics: (args: { tvlUsd: number; impliedUsd: number; chain: string; depositUsd?: number; dropShare?: number; holdDays?: number }) => {
    depositUsd: number;
    dropShare: number;
    holdDays: number;
    weeks: number;
    tx: number;
    hours: number;
    gasPerTx: number;
    cost: number;
    gross: number;
    net: number;
    perHour: number;
    verdict: string;
  };
  breakEvenDropShare: (args: { tvlUsd: number; impliedUsd: number; chain: string; depositUsd?: number; dropShare?: number; holdDays?: number }) => number | null;
  gasPerTx: (chain: string) => number;
  chainOf: (protocol: SnapshotProtocol) => string;
  capitalFor: (protocol: SnapshotProtocol, depositUsd?: number) => number;
  FARM_DEFAULTS: {
    depositUsd: number;
    dropShare: number;
    pointMultiple: number;
    holdDays: number;
    hourlyUsd: number;
    gasUsd: Record<string, number>;
    depositOptionsUsd: number[];
    dropShareOptions: number[];
    holdDaysOptions: number[];
    worthItPerHourUsd: number;
  };
}

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-8';

/** How many pre-token protocols outside the watchlist the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

// ------------------------------------------------------------------ the counts the run asserts

const EXPECTED = { total: 758, preToken: 342, excluded: 145, board: 197, priced: 128, noCap: 288, dated: 645, watchlist: 40 };

// ------------------------------------------------------------------ eligibility

/** Categories the board never ranks: bridges, liquid (re)staking, Restaked BTC, exchanges. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** Bridge categories, for the ledger's split. */
const BRIDGE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge']);
/** Liquid (re)staking categories, for the ledger's split. */
const LIQUID_CATEGORIES = new Set(['Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
/** A name ending in a release marker is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word wrapped, staked or staking in the name. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** A wrapped token's own symbol as a whole word (WBTC, USDT0, ...). */
const WRAPPED_TOKEN = /\b(WBTC|WETH|WBETH|WSTETH|USDT0|WEETH|STETH)\b/i;
/** A name beginning with an exchange's name. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The median of a non-empty list. */
function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

/** A quantile by linear interpolation (the type-7 rule), p in [0, 1]. */
function quantile(values: number[], p: number): number {
  const v = [...values].sort((a, b) => a - b);
  if (v.length === 1) return v[0]!;
  const at = (v.length - 1) * p;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return v[lo]! + (v[hi]! - v[lo]!) * (at - lo);
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** The first exclusion rule a protocol trips, in order, or null when it is rankable. */
export function exclusionOf(p: SnapshotProtocol): { rule: string; detail: string } | null {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return { rule: 'category', detail: p.category };
  if (VERSIONED.test(p.name)) return { rule: 'versioned', detail: 'version marker' };
  if (WRAPPED_WORD.test(p.name)) return { rule: 'wrapped-word', detail: 'wrapped/staked/staking word' };
  if (WRAPPED_TOKEN.test(p.name)) return { rule: 'wrapped-token', detail: 'wrapped token symbol' };
  if (EXCHANGE_PREFIX.test(p.name)) return { rule: 'exchange-prefix', detail: 'exchange name prefix' };
  return null;
}

/** Whether a protocol is one the board may rank: pre-token and tripping no exclusion rule. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && exclusionOf(p) === null;
}

// ------------------------------------------------------------------ linear algebra

/** Solve a small dense linear system by Gauss-Jordan with partial pivoting. */
function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[piv]![c]!)) piv = r;
    const tmp = m[c]!;
    m[c] = m[piv]!;
    m[piv] = tmp;
    const d = m[c]![c]! || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r]![c]! / d;
      for (let k = c; k <= n; k++) m[r]![k]! -= f * m[c]![k]!;
    }
  }
  return m.map((row, i) => row[n]! / (row[i]! || 1e-12));
}

/** Ordinary least squares for y on the given feature functions; returns the coefficients. */
function ols<T>(rows: T[], yFn: (r: T) => number, xFns: Array<(r: T) => number>): number[] {
  const k = xFns.length;
  const xtx: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty: number[] = new Array<number>(k).fill(0);
  for (const r of rows) {
    const x = xFns.map((f) => f(r));
    const y = yFn(r);
    for (let i = 0; i < k; i++) {
      xty[i]! += x[i]! * y;
      for (let j = 0; j < k; j++) xtx[i]![j]! += x[i]! * x[j]!;
    }
  }
  return solveLinear(xtx, xty);
}

// ------------------------------------------------------------------ the size curve

/** A priced comparable: a live-token protocol with a positive market cap. */
interface Comp extends SnapshotProtocol {
  age: number | null;
}

const logMcap = (r: Comp): number => Math.log(r.mcap_usd!);
const logTvl = (r: Comp): number => Math.log(r.tvl_usd);
const sizeFeatures: Array<(r: Comp) => number> = [() => 1, logTvl];

/** The fitted size curve and its in-sample fit. */
export interface SizeFit {
  intercept: number;
  slope: number;
  r2: number;
  n: number;
  residualSd: number;
}

function fitSizeCurve(comps: Comp[]): SizeFit {
  const beta = ols(comps, logMcap, sizeFeatures);
  const mean = comps.reduce((n, r) => n + logMcap(r), 0) / comps.length;
  let ssTot = 0;
  let ssRes = 0;
  for (const r of comps) {
    const pred = beta[0]! + beta[1]! * logTvl(r);
    ssTot += (logMcap(r) - mean) ** 2;
    ssRes += (logMcap(r) - pred) ** 2;
  }
  return {
    intercept: beta[0]!,
    slope: beta[1]!,
    r2: 1 - ssRes / ssTot,
    n: comps.length,
    residualSd: Math.sqrt(ssRes / Math.max(1, comps.length - 2)),
  };
}

/** The size curve's fitted log market cap for a TVL. */
function fittedLog(fit: SizeFit, tvlUsd: number): number {
  return fit.intercept + fit.slope * Math.log(tvlUsd);
}

// ------------------------------------------------------------------ the holdout table

/** One row of the holdout table: median |log error| and its multiplicative miss, both gates. */
export interface HoldoutRow {
  candidate: string;
  loo: number;
  loo_x: number;
  wf: number;
  wf_x: number;
  verdict: 'keep' | 'reject' | 'reference';
}

/**
 * The holdout table. Every candidate predicts live market caps the same way — median absolute
 * log error, leave-one-out and walk-forward (train on the older half by listing date, test on
 * the newer half) — and a candidate is kept only if it beats the size curve alone on both gates.
 * Growth is the size curve times (1 + 0.5 x clamped seven-day change); age is the size curve
 * times the starter's maturity (0.6 + min(age, 1095)/1095 x 0.4, unknown age 365 days); chain
 * count adds log(chain count) as a second regressor; the category effect predicts TVL times a
 * shrunk category median multiple; flat predicts TVL times the overall median ratio.
 */
function holdoutTable(comps: Comp[]): HoldoutRow[] {
  const yFn = logMcap;
  const chainFeatures: Array<(r: Comp) => number> = [() => 1, logTvl, (r) => Math.log(Math.max(1, r.chains.length))];
  const growthOf = (r: Comp): number => {
    const g = clamp(r.change_7d ?? 0, -60, 120);
    return Math.log(1 + (0.5 * g) / 100);
  };
  const ageOf = (r: Comp): number => {
    const a = r.age ?? 365;
    return Math.log(0.6 + (Math.min(Math.max(a, 0), 1095) / 1095) * 0.4);
  };
  const shrunkMultiples = (train: Comp[]): { overall: number; byCat: Map<string, number> } => {
    const ratios = train.map((r) => r.mcap_usd! / r.tvl_usd);
    const overall = clamp(median(ratios), 0.05, 0.6);
    const byCat = new Map<string, number>();
    const grouped = new Map<string, number[]>();
    for (const r of train) {
      const key = r.category ?? '(null)';
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key)!.push(r.mcap_usd! / r.tvl_usd);
    }
    for (const [key, rs] of grouped) {
      byCat.set(key, clamp((rs.length * median(rs) + 4 * overall) / (rs.length + 4), 0.05, 0.6));
    }
    return { overall, byCat };
  };
  const predict = (kind: string, train: Comp[], r: Comp): number => {
    if (kind === 'size') {
      const beta = ols(train, yFn, sizeFeatures);
      return beta[0]! + beta[1]! * logTvl(r);
    }
    if (kind === 'growth') {
      const beta = ols(train, yFn, sizeFeatures);
      return beta[0]! + beta[1]! * logTvl(r) + growthOf(r);
    }
    if (kind === 'age') {
      const beta = ols(train, yFn, sizeFeatures);
      return beta[0]! + beta[1]! * logTvl(r) + ageOf(r);
    }
    if (kind === 'chains') {
      const beta = ols(train, yFn, chainFeatures);
      return beta[0]! + beta[1]! * logTvl(r) + beta[2]! * Math.log(Math.max(1, r.chains.length));
    }
    if (kind === 'category') {
      const mult = shrunkMultiples(train);
      const m = mult.byCat.get(r.category ?? '(null)') ?? mult.overall;
      return Math.log(r.tvl_usd * m);
    }
    // flat
    const med = median(train.map((x) => x.mcap_usd! / x.tvl_usd));
    return Math.log(r.tvl_usd * med);
  };

  const kinds = ['size', 'growth', 'age', 'chains', 'category', 'flat'] as const;
  const looErr: Record<string, number> = {};
  for (const kind of kinds) {
    const errs: number[] = [];
    for (let i = 0; i < comps.length; i++) {
      const train = comps.filter((_, j) => j !== i);
      errs.push(Math.abs(yFn(comps[i]!) - predict(kind, train, comps[i]!)));
    }
    looErr[kind] = median(errs);
  }
  const dated = comps
    .filter((c) => c.listed_at !== null)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const wfTrain = dated.slice(0, half);
  const wfTest = dated.slice(half);
  const wfErr: Record<string, number> = {};
  for (const kind of kinds) {
    const errs = wfTest.map((r) => Math.abs(yFn(r) - predict(kind, wfTrain, r)));
    wfErr[kind] = median(errs);
  }

  const names: Record<string, string> = {
    size: 'size curve (OLS log-log)',
    growth: 'growth (fixed +0.5 multiplier)',
    age: 'age (maturity, starter form)',
    chains: 'chain count (log chains)',
    category: 'category effect (shrunk median multiple)',
    flat: 'flat constant multiple',
  };
  const rows: HoldoutRow[] = kinds.map((kind) => {
    const loo = looErr[kind]!;
    const wf = wfErr[kind]!;
    let verdict: HoldoutRow['verdict'] = 'reject';
    if (kind === 'size') verdict = 'keep';
    else if (kind === 'flat') verdict = 'reference';
    else if (loo < looErr.size! && wf < wfErr.size!) verdict = 'keep';
    return { candidate: names[kind]!, loo: round4(loo), loo_x: round2(Math.exp(loo)), wf: round4(wf), wf_x: round2(Math.exp(wf)), verdict };
  });
  return rows;
}

// ------------------------------------------------------------------ value intervals

/** The 90% and 50% value intervals, from the size curve's leave-one-out residuals. */
export interface IntervalCal {
  lo_mult: number;
  hi_mult: number;
  coverage_90: number;
  coverage_90_n: string;
  p25_mult: number;
  p75_mult: number;
  coverage_50: number;
  coverage_50_n: string;
  method: string;
}

function intervalCalibration(comps: Comp[]): IntervalCal {
  const residuals: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const train = comps.filter((_, j) => j !== i);
    const beta = ols(train, logMcap, sizeFeatures);
    residuals.push(logMcap(comps[i]!) - (beta[0]! + beta[1]! * logTvl(comps[i]!)));
  }
  const q05 = quantile(residuals, 0.05);
  const q95 = quantile(residuals, 0.95);
  const q25 = quantile(residuals, 0.25);
  const q75 = quantile(residuals, 0.75);
  const in90 = residuals.filter((e) => e >= q05 && e <= q95).length;
  const in50 = residuals.filter((e) => e >= q25 && e <= q75).length;
  return {
    lo_mult: round4(Math.exp(q05)),
    hi_mult: round4(Math.exp(q95)),
    coverage_90: round4(in90 / comps.length),
    coverage_90_n: `${in90}/${comps.length}`,
    p25_mult: round4(Math.exp(q25)),
    p75_mult: round4(Math.exp(q75)),
    coverage_50: round4(in50 / comps.length),
    coverage_50_n: `${in50}/${comps.length}`,
    method: 'leave-one-out residual quantiles of the log-log size curve (5th/95th for 90%, 25th/75th for 50%); a row interval is its implied value times the multipliers',
  };
}

// ------------------------------------------------------------------ category multiples

/** A row's shrunk category median multiple, for reference: it sets no row's value. */
export interface CategoryMultiple {
  multiple: number;
  source: 'category' | 'shrunk' | 'fallback';
}

function categoryMultiples(comps: Comp[]): { overall: number; byCat: Map<string, CategoryMultiple> } {
  const ratios = comps.map((r) => r.mcap_usd! / r.tvl_usd);
  const overall = clamp(median(ratios), 0.05, 0.6);
  const grouped = new Map<string, number[]>();
  for (const r of comps) {
    const key = r.category ?? '(null)';
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(r.mcap_usd! / r.tvl_usd);
  }
  const byCat = new Map<string, CategoryMultiple>();
  for (const [key, rs] of grouped) {
    const multiple = clamp((rs.length * median(rs) + 4 * overall) / (rs.length + 4), 0.05, 0.6);
    byCat.set(key, { multiple: round4(multiple), source: rs.length >= 5 ? 'category' : 'shrunk' });
  }
  return { overall: round4(overall), byCat };
}

// ------------------------------------------------------------------ launch odds

/** Age buckets for the cohort table: <180, 180-364, 365-729, 730-1459, >=1460 days. */
function ageBucket(age: number | null): number {
  if (age === null) return -1;
  if (age < 180) return 0;
  if (age < 365) return 1;
  if (age < 730) return 2;
  if (age < 1460) return 3;
  return 4;
}

const ODDS_LO = 0.05;
const ODDS_HI = 0.95;
/** A cell with fewer than this many protocols is shrunk toward its bucket rate. */
const CELL_SHRINK_N = 5;
/** The logistic regression's ridge penalty (not on the intercept). */
const LOGIT_LAMBDA = 3;

/** A dated protocol: it has a listing date, and y says whether it records a token. */
interface DatedRow {
  protocol: SnapshotProtocol;
  age: number;
  y: number;
}

/** The cohort table: bucket rates, shrunk cell rates, and overall rates. */
interface CellTable {
  overall: number;
  bucketRate: number[];
  cellRate: Map<string, number>;
  catOverall: Map<string, number>;
}

function buildCellTable(rows: DatedRow[]): CellTable {
  const overall = rows.reduce((n, r) => n + r.y, 0) / rows.length;
  const bucketRate: number[] = [];
  for (let b = 0; b < 5; b++) {
    const inB = rows.filter((r) => ageBucket(r.age) === b);
    bucketRate.push(inB.length > 0 ? inB.reduce((n, r) => n + r.y, 0) / inB.length : overall);
  }
  const cellRate = new Map<string, number>();
  const cells = new Map<string, DatedRow[]>();
  for (const r of rows) {
    const key = `${ageBucket(r.age)}|${r.protocol.category ?? '(null)'}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(r);
  }
  for (const [key, cell] of cells) {
    const b = ageBucket(cell[0]!.age);
    const bRate = bucketRate[b]!;
    const raw = cell.reduce((n, r) => n + r.y, 0) / cell.length;
    cellRate.set(key, cell.length < CELL_SHRINK_N ? (cell.length * raw + (CELL_SHRINK_N - cell.length) * bRate) / CELL_SHRINK_N : raw);
  }
  const catOverall = new Map<string, number>();
  const byCat = new Map<string, DatedRow[]>();
  for (const r of rows) {
    const key = r.protocol.category ?? '(null)';
    if (!byCat.has(key)) byCat.set(key, []);
    byCat.get(key)!.push(r);
  }
  for (const [key, rs] of byCat) catOverall.set(key, rs.reduce((n, r) => n + r.y, 0) / rs.length);
  return { overall, bucketRate, cellRate, catOverall };
}

/** The cohort-table odds for one protocol: the mean of its bucket rate and its (shrunk) cell rate. */
function cellOdds(table: CellTable, protocol: SnapshotProtocol, age: number | null): number {
  const cat = protocol.category ?? '(null)';
  if (age === null) {
    const catRate = table.catOverall.get(cat) ?? table.overall;
    return clamp((table.overall + catRate) / 2, ODDS_LO, ODDS_HI);
  }
  const b = ageBucket(age);
  const bRate = table.bucketRate[b]!;
  const cRate = table.cellRate.get(`${b}|${cat}`) ?? bRate;
  return clamp((bRate + cRate) / 2, ODDS_LO, ODDS_HI);
}

/** The survival view: the odds of ever launching, given no token so far. */
function survivalOdds(table: CellTable, protocol: SnapshotProtocol, age: number | null): number {
  const fInf = table.bucketRate[4]!;
  let f: number;
  if (age === null) {
    f = table.overall;
  } else {
    const b = ageBucket(age);
    const bRate = table.bucketRate[b]!;
    f = table.cellRate.get(`${b}|${protocol.category ?? '(null)'}`) ?? bRate;
  }
  if (1 - f <= 0) return ODDS_LO;
  return clamp((fInf - f) / (1 - f), ODDS_LO, ODDS_HI);
}

/** One row of the logistic regression's design: log age, a missing-age flag, a category. */
interface LogitRow {
  x1: number;
  x2: number;
  c: number;
  y: number;
}

/** A fitted logistic regression: logit(p) = b0 + b1 ln(age+1) + b2 missing + g[category]. */
interface LogitFit {
  b: [number, number, number];
  g: number[];
  cats: string[];
  medAge: number;
  lambda: number;
}

function solve3(a: number[][], v: number[]): number[] {
  const m = a.map((row, i) => [...row, v[i]!]);
  for (let c = 0; c < 3; c++) {
    let piv = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[piv]![c]!)) piv = r;
    const tmp = m[c]!;
    m[c] = m[piv]!;
    m[piv] = tmp;
    const d = m[c]![c]! || 1e-12;
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = m[r]![c]! / d;
      for (let k = c; k <= 3; k++) m[r]![k]! -= f * m[c]![k]!;
    }
  }
  return m.map((row, i) => row[3]! / (row[i]! || 1e-12));
}

/**
 * The logistic fit by iteratively reweighted least squares. The normal equations are solved
 * through a Schur complement: the category block is diagonal (one category per row), so the
 * three continuous coefficients come out of a 3x3 system and each category effect follows
 * directly. Warm-starting from a previous fit converges in a few steps, which is what makes
 * the leave-one-out loop over the dated sample cheap.
 */
function fitLogit(rows: LogitRow[], cats: string[], medAge: number, lambda: number, warm?: LogitFit): LogitFit {
  const cCount = cats.length;
  let b: [number, number, number] = warm ? [...warm.b] : [0, 0, 0];
  let g: number[] = warm ? [...warm.g] : new Array<number>(cCount).fill(0);
  if (!warm) {
    const base = rows.reduce((n, r) => n + r.y, 0) / rows.length;
    b = [Math.log(base / (1 - base)), 0, 0];
  }
  for (let it = 0; it < 30; it++) {
    const a: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const rhs: number[] = [0, 0, 0];
    const wc = new Array<number>(cCount).fill(0);
    const sc = new Array<number>(cCount).fill(0);
    const tc: number[][] = Array.from({ length: cCount }, () => [0, 0, 0]);
    for (const r of rows) {
      const eta = b[0] + b[1] * r.x1 + b[2] * r.x2 + g[r.c]!;
      const p = 1 / (1 + Math.exp(-clamp(eta, -30, 30)));
      const w = Math.max(p * (1 - p), 1e-6);
      const z = eta + (r.y - p) / w;
      const xv = [1, r.x1, r.x2];
      for (let i = 0; i < 3; i++) {
        rhs[i]! += w * xv[i]! * z;
        for (let j = 0; j < 3; j++) a[i]![j]! += w * xv[i]! * xv[j]!;
      }
      wc[r.c]! += w;
      sc[r.c]! += w * z;
      for (let i = 0; i < 3; i++) tc[r.c]![i]! += w * xv[i]!;
    }
    const a2 = a.map((row) => [...row]);
    const rhs2 = [...rhs];
    for (let c = 0; c < cCount; c++) {
      const d = wc[c]! + lambda;
      if (d === 0) continue;
      for (let i = 0; i < 3; i++) {
        rhs2[i]! -= (tc[c]![i]! * sc[c]!) / d;
        for (let j = 0; j < 3; j++) a2[i]![j]! -= (tc[c]![i]! * tc[c]![j]!) / d;
      }
    }
    a2[1]![1]! += lambda;
    a2[2]![2]! += lambda;
    const nb = solve3(a2, rhs2) as [number, number, number];
    const ng = new Array<number>(cCount).fill(0);
    for (let c = 0; c < cCount; c++) {
      const d = wc[c]! + lambda;
      ng[c] = d === 0 ? 0 : (sc[c]! - (tc[c]![0]! * nb[0] + tc[c]![1]! * nb[1] + tc[c]![2]! * nb[2])) / d;
    }
    let delta = 0;
    for (let i = 0; i < 3; i++) delta = Math.max(delta, Math.abs(nb[i]! - b[i]!));
    for (let c = 0; c < cCount; c++) delta = Math.max(delta, Math.abs(ng[c]! - g[c]!));
    b = nb;
    g = ng;
    if (delta < 1e-7) break;
  }
  return { b, g, cats, medAge, lambda };
}

/** The logistic odds for one protocol, clamped to the same [0.05, 0.95] as the table. */
function logitOdds(fit: LogitFit, protocol: SnapshotProtocol, age: number | null): number {
  const catIdx = fit.cats.indexOf(protocol.category ?? '(null)');
  const x1 = Math.log((age ?? fit.medAge) + 1);
  const x2 = age === null ? 1 : 0;
  const eta = fit.b[0] + fit.b[1] * x1 + fit.b[2] * x2 + (catIdx >= 0 ? fit.g[catIdx]! : 0);
  return clamp(1 / (1 + Math.exp(-clamp(eta, -30, 30))), ODDS_LO, ODDS_HI);
}

/** One candidate's leave-one-out Brier score on the dated sample, and on its non-CEX subset. */
export interface OddsCandidate {
  method: string;
  brier_all: number;
  brier_non_cex: number;
}

function brierOf(pairs: Array<[number, number]>): number {
  return pairs.reduce((n, [p, y]) => n + (p - y) ** 2, 0) / pairs.length;
}

// ------------------------------------------------------------------ picking the odds

/** The four odds candidates, their leave-one-out Briers, and the winner. */
export interface OddsSelection {
  candidates: OddsCandidate[];
  winner: string;
  baselineCellWithCex: OddsCandidate;
  constant: OddsCandidate;
  /** The fitted tables the board's odds come from. */
  cellNonCex: CellTable;
  cellAll: CellTable;
  logit: LogitFit;
}

/**
 * The four candidates, each leave-one-out scored on the same dated record:
 *   (a) the cohort table refitted without CEX in the sample;
 *   (b) that table blended half-and-half with the logistic regression;
 *   (c) the logistic regression alone (ridge lambda 3, chosen by its own leave-one-out sweep);
 *   (d) the survival view: the odds of ever launching, given no token so far.
 * The selection is made on the non-CEX dated protocols, because odds are only ever applied to
 * non-CEX rows; the all-645 figures are reported alongside for comparison with the earlier
 * cell-mean baseline. Only the winner's odds enter the board.
 */
function selectOdds(dated: DatedRow[]): OddsSelection {
  const nonCex = dated.filter((d) => d.protocol.category !== 'CEX');
  const cats = [...new Set(dated.map((d) => d.protocol.category ?? '(null)'))];
  const ages = dated.map((d) => d.age).sort((a, b) => a - b);
  const medAge = ages[Math.floor(ages.length / 2)]!;
  const logitRows: LogitRow[] = dated.map((d) => ({
    x1: Math.log(d.age + 1),
    x2: 0,
    c: cats.indexOf(d.protocol.category ?? '(null)'),
    y: d.y,
  }));
  const fullLogit = fitLogit(logitRows, cats, medAge, LOGIT_LAMBDA);
  const cellNonCex = buildCellTable(nonCex);
  const cellAll = buildCellTable(dated);

  // Leave-one-out predictions for every dated protocol, per candidate.
  const predA: number[] = [];
  const predB: number[] = [];
  const predC: number[] = [];
  const predD: number[] = [];
  for (let i = 0; i < dated.length; i++) {
    const row = dated[i]!;
    const trainNonCex = nonCex.filter((d) => d !== row);
    const pa = cellOdds(buildCellTable(trainNonCex), row.protocol, row.age);
    const trainLogit = logitRows.filter((_, j) => j !== i);
    const pc = logitOdds(fitLogit(trainLogit, cats, medAge, LOGIT_LAMBDA, fullLogit), row.protocol, row.age);
    const trainAll = dated.filter((_, j) => j !== i);
    const pd = survivalOdds(buildCellTable(trainAll), row.protocol, row.age);
    predA.push(pa);
    predC.push(pc);
    predB.push(0.5 * pa + 0.5 * pc);
    predD.push(pd);
  }
  const isNonCex = dated.map((d) => d.protocol.category !== 'CEX');
  const brier = (preds: number[], onlyNonCex: boolean): number => {
    const pairs: Array<[number, number]> = [];
    for (let i = 0; i < dated.length; i++) {
      if (onlyNonCex && !isNonCex[i]) continue;
      pairs.push([preds[i]!, dated[i]!.y]);
    }
    return brierOf(pairs);
  };
  const candidates: OddsCandidate[] = [
    { method: 'cell-cex-excluded', brier_all: round4(brier(predA, false)), brier_non_cex: round4(brier(predA, true)) },
    { method: 'blend', brier_all: round4(brier(predB, false)), brier_non_cex: round4(brier(predB, true)) },
    { method: 'logistic', brier_all: round4(brier(predC, false)), brier_non_cex: round4(brier(predC, true)) },
    { method: 'survival-conditional', brier_all: round4(brier(predD, false)), brier_non_cex: round4(brier(predD, true)) },
  ];
  // The earlier cell-mean baseline, refitted with CEX in the sample, on the same protocol.
  const predBase: number[] = [];
  for (let i = 0; i < dated.length; i++) {
    const row = dated[i]!;
    predBase.push(cellOdds(buildCellTable(dated.filter((_, j) => j !== i)), row.protocol, row.age));
  }
  const baseAll = brier(predBase, false);
  const baseNonCex = brier(predBase, true);
  const baselineCellWithCex: OddsCandidate = { method: 'cell-with-cex', brier_all: round4(baseAll), brier_non_cex: round4(baseNonCex) };
  const rateAll = dated.reduce((n, d) => n + d.y, 0) / dated.length;
  const rateNonCex = nonCex.reduce((n, d) => n + d.y, 0) / nonCex.length;
  const constant: OddsCandidate = {
    method: 'constant',
    brier_all: round4(rateAll * (1 - rateAll)),
    brier_non_cex: round4(rateNonCex * (1 - rateNonCex)),
  };
  const winner = candidates.reduce((best, c) => (c.brier_non_cex < best.brier_non_cex ? c : best), candidates[0]!).method;
  return { candidates, winner, baselineCellWithCex, constant, cellNonCex, cellAll, logit: fullLogit };
}

/** The winning odds for one protocol, from the fitted tables. */
function oddsFor(selection: OddsSelection, protocol: SnapshotProtocol, age: number | null): number {
  const { winner, cellNonCex, cellAll, logit } = selection;
  if (winner === 'cell-cex-excluded') return cellOdds(cellNonCex, protocol, age);
  if (winner === 'logistic') return logitOdds(logit, protocol, age);
  if (winner === 'survival-conditional') return survivalOdds(cellAll, protocol, age);
  return clamp(0.5 * cellOdds(cellNonCex, protocol, age) + 0.5 * logitOdds(logit, protocol, age), ODDS_LO, ODDS_HI);
}

// ------------------------------------------------------------------ the board

/** A live comparable shown beside a row: the same category's largest market caps first. */
export interface PeerRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  fitted_value_usd_loo: number;
  implied_value_usd_loo: number;
}

/** One row's what-ifs. Growth and age carry a factor of exactly 1.0: both were rejected by the holdout table, so their rows report the unchanged value and rank rather than inventing a move. */
export interface Sensitivity {
  tvl_plus_25: { tvl_usd: number; implied_value_usd: number; rank: number };
  tvl_minus_25: { tvl_usd: number; implied_value_usd: number; rank: number };
  growth_plus_10: { change_7d: number | null; implied_value_usd: number; rank: number; growth_factor: number };
  growth_minus_10: { change_7d: number | null; implied_value_usd: number; rank: number; growth_factor: number };
  age_plus_1y: { age_days: number | null; implied_value_usd: number; rank: number; maturity_factor: number };
}

/** One row of board.json and of data.js. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  fitted_value_usd: number;
  multiple: number;
  category_multiple: number;
  odds: number;
  verdict: string;
  gross_usd: number;
  cost_usd: number;
  net_usd: number;
  per_hour_usd: number;
  break_even_drop_share: number | null;
  interval_lo: number;
  interval_hi: number;
  farm_steps: string[];
  peers: PeerRow[];
  sensitivity: Sensitivity;
}

/** A live-token protocol, shown apart at the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The 758-protocol ledger: every protocol in exactly one group. */
export interface Ledger {
  total: number;
  watchlist: number;
  early: number;
  excluded: number;
  excluded_breakdown: { bridge: number; liquid_restaking: number; exchange: number; versioned: number; wrapped: number };
  priced: number;
  no_cap: number;
  never_ranked: Array<{ slug: string; name: string; category: string | null; tvl_usd: number; reason: string }>;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: {
    version: string;
    formula: string;
    fit: SizeFit;
    odds: { method: string; candidates: OddsCandidate[]; baseline_cell_with_cex: OddsCandidate; constant: OddsCandidate; lambda: number; median_age_days: number };
    growth_weight: number;
    maturity: number;
    farm: FarmModule['FARM_DEFAULTS'];
  };
  calibration: { holdout: HoldoutRow[]; interval: IntervalCal; odds_eval: string };
  ledger: Ledger;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: BoardRow[];
  live: LiveRow[];
}

/** The figures main.ts prints after a run, so the README and the report carry measured numbers. */
export interface RunReport {
  fit: SizeFit;
  odds: OddsSelection;
  holdout: HoldoutRow[];
  interval: IntervalCal;
  ledger: Ledger;
  verdicts: { 'WORTH IT': number; MARGINAL: number; SKIP: number };
  board_total_usd: number;
  top5: Array<{ rank: number; slug: string; implied_value_usd: number }>;
  category_multiple_sources: { category: number; shrunk: number; fallback: number };
  peer_counts: { zero: number; one: number; two: number; three: number };
}

/** Where a hypothetical implied value would rank, under the board's own comparator. */
function rankOf(implied: number, slug: string, sorted: Array<{ implied_value_usd: number; slug: string }>): number {
  let before = 0;
  for (const r of sorted) {
    if (r.implied_value_usd > implied || (r.implied_value_usd === implied && r.slug < slug)) before++;
    else break;
  }
  return before + 1;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, farm: FarmModule): { board: BoardRow[]; radar: RadarData; report: RunReport } {
  const watchlistSet = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));

  // The ledger first: every protocol in exactly one group, and the run refuses moved counts.
  const preToken = snapshot.protocols.filter(isPreToken);
  const live = snapshot.protocols.filter((p) => !isPreToken(p));
  const priced = live.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
  const noCap = live.filter((p) => !(p.mcap_usd !== null && p.mcap_usd > 0));
  const dated = snapshot.protocols
    .filter((p) => p.listed_at !== null)
    .map((p) => ({ protocol: p, age: ageDays(snapshot.as_of, p.listed_at)!, y: isPreToken(p) ? 0 : 1 }));
  const excluded: Array<{ p: SnapshotProtocol; rule: string; detail: string }> = [];
  const rankable: SnapshotProtocol[] = [];
  for (const p of preToken) {
    const hit = exclusionOf(p);
    if (hit === null) rankable.push(p);
    else excluded.push({ p, rule: hit.rule, detail: hit.detail });
  }
  const breakdown = { bridge: 0, liquid_restaking: 0, exchange: 0, versioned: 0, wrapped: 0 };
  for (const e of excluded) {
    if (e.rule === 'category') {
      if (BRIDGE_CATEGORIES.has(e.p.category!)) breakdown.bridge++;
      else if (LIQUID_CATEGORIES.has(e.p.category!)) breakdown.liquid_restaking++;
      else breakdown.exchange++;
    } else if (e.rule === 'versioned') breakdown.versioned++;
    else breakdown.wrapped++;
  }
  // Each rule must fire at least once on this snapshot, so a dead pattern is caught, not dropped.
  const rawHits = {
    category: preToken.filter((p) => p.category !== null && EXCLUDED_CATEGORIES.has(p.category)).length,
    versioned: preToken.filter((p) => VERSIONED.test(p.name)).length,
    wrappedWord: preToken.filter((p) => WRAPPED_WORD.test(p.name)).length,
    wrappedToken: preToken.filter((p) => WRAPPED_TOKEN.test(p.name)).length,
    exchangePrefix: preToken.filter((p) => EXCHANGE_PREFIX.test(p.name)).length,
  };
  for (const [rule, n] of Object.entries(rawHits)) {
    if (n === 0) throw new SnapshotError(`exclusion rule ${rule} fires on no pre-token protocol`);
  }
  const neverRanked = [...excluded]
    .sort((a, b) => b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1))
    .slice(0, 10)
    .map((e) => ({ slug: e.p.slug, name: e.p.name, category: e.p.category, tvl_usd: e.p.tvl_usd, reason: e.rule === 'category' ? e.detail : e.detail }));
  const ledger: Ledger = {
    total: snapshot.protocols.length,
    watchlist: snapshot.watchlist.length,
    early: rankable.length - snapshot.watchlist.length,
    excluded: excluded.length,
    excluded_breakdown: breakdown,
    priced: priced.length,
    no_cap: noCap.length,
    never_ranked: neverRanked,
  };
  if (snapshot.protocols.length !== EXPECTED.total) throw new SnapshotError(`snapshot holds ${snapshot.protocols.length} protocols, not ${EXPECTED.total}`);
  if (preToken.length !== EXPECTED.preToken) throw new SnapshotError(`snapshot holds ${preToken.length} pre-token protocols, not ${EXPECTED.preToken}`);
  if (excluded.length !== EXPECTED.excluded) throw new SnapshotError(`exclusion rules leave ${excluded.length} protocols out, not ${EXPECTED.excluded}`);
  if (rankable.length !== EXPECTED.board) throw new SnapshotError(`the board would hold ${rankable.length} rows, not ${EXPECTED.board}`);
  if (priced.length !== EXPECTED.priced) throw new SnapshotError(`snapshot holds ${priced.length} priced comparables, not ${EXPECTED.priced}`);
  if (noCap.length !== EXPECTED.noCap) throw new SnapshotError(`snapshot holds ${noCap.length} live protocols without a usable cap, not ${EXPECTED.noCap}`);
  if (dated.length !== EXPECTED.dated) throw new SnapshotError(`snapshot holds ${dated.length} dated protocols, not ${EXPECTED.dated}`);
  if (snapshot.watchlist.length !== EXPECTED.watchlist) throw new SnapshotError(`watchlist holds ${snapshot.watchlist.length} slugs, not ${EXPECTED.watchlist}`);
  const missingWatchlist = snapshot.watchlist.filter((s) => !rankable.some((p) => p.slug === s));
  if (missingWatchlist.length > 0) throw new SnapshotError(`watchlist slugs the board cannot rank: ${missingWatchlist.join(', ')}`);

  // The model, fitted at run time.
  const comps: Comp[] = priced.map((p) => ({ ...p, age: ageDays(snapshot.as_of, p.listed_at) }));
  const fit = fitSizeCurve(comps);
  const holdout = holdoutTable(comps);
  const interval = intervalCalibration(comps);
  const catMult = categoryMultiples(comps);
  const oddsSel = selectOdds(dated);

  // The board: every watchlist slug, then the early rows by TVL, capped.
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = rankable
    .filter((p) => !chosen.has(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  // Score, sort, rank.
  interface Scored {
    p: SnapshotProtocol;
    age: number | null;
    fitted: number;
    odds: number;
    implied: number;
  }
  const scored: Scored[] = [...chosen.values()].map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const fitted = Math.exp(fittedLog(fit, p.tvl_usd));
    const odds = oddsFor(oddsSel, p, age);
    const implied = Math.max(1, Math.round(fitted * odds));
    return { p, age, fitted, odds, implied };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const sortedImplied = scored.map((s) => ({ implied_value_usd: s.implied, slug: s.p.slug }));

  // Live comparables by category, for the peer columns.
  const liveByCat = new Map<string, Comp[]>();
  for (const c of comps) {
    const key = c.category ?? '(null)';
    if (!liveByCat.has(key)) liveByCat.set(key, []);
    liveByCat.get(key)!.push(c);
  }
  for (const arr of liveByCat.values()) arr.sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1));

  const peerCounts = { zero: 0, one: 0, two: 0, three: 0 };
  const sourceCounts = { category: 0, shrunk: 0, fallback: 0 };
  const verdicts: RunReport['verdicts'] = { 'WORTH IT': 0, MARGINAL: 0, SKIP: 0 };
  const board: BoardRow[] = scored.map((s, i) => {
    const p = s.p;
    const chain = farm.chainOf(p);
    const econ = farm.farmEconomics({ tvlUsd: p.tvl_usd, impliedUsd: s.implied, chain });
    const breakEven = farm.breakEvenDropShare({ tvlUsd: p.tvl_usd, impliedUsd: s.implied, chain });
    verdicts[econ.verdict as keyof typeof verdicts]++;
    const cm = catMult.byCat.get(p.category ?? '(null)');
    const categoryMultiple = cm === undefined ? catMult.overall : cm.multiple;
    if (cm === undefined) sourceCounts.fallback++;
    else sourceCounts[cm.source]++;
    const peers: PeerRow[] = (liveByCat.get(p.category ?? '(null)') ?? []).slice(0, 3).map((peer) => {
      const train = comps.filter((c) => c.slug !== peer.slug);
      const looFit = fitSizeCurve(train);
      const fittedLoo = Math.exp(fittedLog(looFit, p.tvl_usd));
      return {
        slug: peer.slug,
        name: peer.name,
        category: peer.category,
        tvl_usd: peer.tvl_usd,
        mcap_usd: peer.mcap_usd!,
        fitted_value_usd_loo: Math.max(1, Math.round(fittedLoo)),
        implied_value_usd_loo: Math.max(1, Math.round(fittedLoo * s.odds)),
      };
    });
    if (peers.length === 0) peerCounts.zero++;
    else if (peers.length === 1) peerCounts.one++;
    else if (peers.length === 2) peerCounts.two++;
    else peerCounts.three++;
    const baseGrowth = p.change_7d ?? 0;
    const sensitivity: Sensitivity = {
      tvl_plus_25: {
        tvl_usd: Math.round(p.tvl_usd * 1.25),
        implied_value_usd: Math.max(1, Math.round(Math.exp(fittedLog(fit, p.tvl_usd * 1.25)) * s.odds)),
        rank: 0,
      },
      tvl_minus_25: {
        tvl_usd: Math.round(p.tvl_usd * 0.75),
        implied_value_usd: Math.max(1, Math.round(Math.exp(fittedLog(fit, p.tvl_usd * 0.75)) * s.odds)),
        rank: 0,
      },
      growth_plus_10: { change_7d: round2(baseGrowth + 10), implied_value_usd: s.implied, rank: i + 1, growth_factor: 1 },
      growth_minus_10: { change_7d: round2(baseGrowth - 10), implied_value_usd: s.implied, rank: i + 1, growth_factor: 1 },
      age_plus_1y: { age_days: s.age === null ? null : s.age + 365, implied_value_usd: s.implied, rank: i + 1, maturity_factor: 1 },
    };
    sensitivity.tvl_plus_25.rank = rankOf(sensitivity.tvl_plus_25.implied_value_usd, p.slug, sortedImplied);
    sensitivity.tvl_minus_25.rank = rankOf(sensitivity.tvl_minus_25.implied_value_usd, p.slug, sortedImplied);
    const row: BoardRow = {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: s.age,
      watchlist: watchlistSet.has(p.slug),
      implied_value_usd: s.implied,
      fitted_value_usd: Math.max(1, Math.round(s.fitted)),
      multiple: round4(s.implied / p.tvl_usd),
      category_multiple: categoryMultiple,
      odds: round4(s.odds),
      verdict: econ.verdict,
      gross_usd: econ.gross,
      cost_usd: econ.cost,
      net_usd: econ.net,
      per_hour_usd: econ.perHour,
      break_even_drop_share: breakEven,
      interval_lo: Math.max(1, Math.round(s.implied * interval.lo_mult)),
      interval_hi: Math.max(1, Math.round(s.implied * interval.hi_mult)),
      farm_steps: farm.farmSteps(p, s.age, p.change_7d, { impliedUsd: s.implied }),
      peers,
      sensitivity,
    };
    for (const n of [row.implied_value_usd, row.fitted_value_usd, row.odds, row.gross_usd, row.cost_usd, row.net_usd, row.per_hour_usd]) {
      if (!Number.isFinite(n)) throw new SnapshotError(`row ${p.slug} produced a non-finite number`);
    }
    return row;
  });

  const liveRows: LiveRow[] = live
    .filter((p) => p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: {
      version: MODEL_VERSION,
      formula: 'implied_value_usd = fitted(tvl_usd) x odds; fitted = exp(intercept + slope x ln tvl_usd); growth = 1.0; maturity = 1.0',
      fit,
      odds: {
        method: oddsSel.winner,
        candidates: oddsSel.candidates,
        baseline_cell_with_cex: oddsSel.baselineCellWithCex,
        constant: oddsSel.constant,
        lambda: LOGIT_LAMBDA,
        median_age_days: oddsSel.logit.medAge,
      },
      growth_weight: 0,
      maturity: 1.0,
      farm: farm.FARM_DEFAULTS,
    },
    calibration: { holdout, interval, odds_eval: 'leave-one-out Brier on the dated launch record; selection on the non-CEX dated protocols (n=595), because odds are only ever applied to non-CEX rows; all-645 figures alongside' },
    ledger,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early.length,
    live_size: liveRows.length,
    rows: board,
    live: liveRows,
  };

  const report: RunReport = {
    fit,
    odds: oddsSel,
    holdout,
    interval,
    ledger,
    verdicts,
    board_total_usd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    top5: board.slice(0, 5).map((r) => ({ rank: r.rank, slug: r.slug, implied_value_usd: r.implied_value_usd })),
    category_multiple_sources: sourceCounts,
    peer_counts: peerCounts,
  };
  return { board, radar, report };
}

/** Everything the dashboard needs, from the snapshot. */
export function buildRadar(snapshot: Snapshot, farm: FarmModule): { board: BoardRow[]; radar: RadarData; report: RunReport } {
  return buildBoard(snapshot, farm);
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
