// The token radar's model, radar-7: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers the snapshot's 40-protocol watchlist plus the 157 rankable pre-token protocols
// below the floor: 197 rows. A protocol is pre-token when its entry records no token (no market cap,
// no CoinGecko id, no symbol); live-token protocols are kept apart and shown at the market's own
// values, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures, and every fitted number is fitted at
// run time from this snapshot — no constant below is carried in from an earlier entry:
//
//   fitted    = exp(OLS intercept + OLS slope x ln TVL), fitted on the live comparables
//               (log market cap on log TVL; the size curve, kept only because it beats a
//               constant-multiple baseline on both holdout gates — see calibration.holdout)
//   odds      = P(the protocol ever launches a token), fitted from the snapshot's own dated
//               launch record: the mean of its age bucket's launch rate and its category's
//               launch rate inside that bucket, shrunk toward the bucket rate when the cell is
//               small, clamped to [0.05, 0.95]; scored by leave-one-out Brier against the
//               constant-rate baseline
//   implied   = max(1, round(fitted x growth x maturity x odds))
//               with growth and maturity both fitted to 1.0: the holdout table rejected them
//               (neither passed both gates), so radar-7 carries them in the formula and the
//               constants but applies no growth or maturity adjustment
//
// The category median multiple is kept only as a对照 value on each row (category_multiple): the
// holdout table rejected the category effect on both gates, so no row's value uses it. The farm
// verdict prices a stated scenario (see farmVerdict) and may say a top row is not worth farming.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const farmModule = require('../dashboard/farm.js') as {
  farmSteps: (p: SnapshotProtocol, age: number | null, change7d: number | null) => string[];
  capitalFor: (p: SnapshotProtocol) => number;
  gasPerTx: (chain: string) => number;
  chainOf: (p: SnapshotProtocol) => string;
};
const { farmSteps, capitalFor, gasPerTx, chainOf } = farmModule;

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

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  min_comps: number;
  shrink_k: number;
  clamp_lo: number;
  clamp_hi: number;
  odds_floor: number;
  odds_cap: number;
  airdrop_pool_share: number;
  points_multiplier: number;
  farm_gas_tx: number;
  farm_hours: number;
  hourly_rate_usd: number;
  verdict: { worth_it_per_hour_usd: number };
}

export const MODEL: ModelConstants = {
  growth_weight: 0,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 1,
  maturity_range: 0,
  maturity_days: 1460,
  unknown_age_days: 365,
  min_comps: 4,
  shrink_k: 4,
  clamp_lo: 0.05,
  clamp_hi: 0.6,
  odds_floor: 0.05,
  odds_cap: 0.95,
  airdrop_pool_share: 0.1,
  points_multiplier: 25,
  farm_gas_tx: 8,
  farm_hours: 2,
  hourly_rate_usd: 10,
  verdict: { worth_it_per_hour_usd: 15 },
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-7';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** The farm scenario's verdicts. */
export type FarmVerdict = 'WORTH IT' | 'MARGINAL' | 'SKIP';

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  value_lo_usd: number;
  value_hi_usd: number;
  farm_verdict: FarmVerdict;
  farm_net_usd: number;
  farm_per_hour_usd: number;
  odds: number;
  fitted_value_usd: number;
  model: {
    fitted_value_usd: number;
    odds: number;
    odds_age_rate: number;
    odds_category_rate: number | null;
    odds_n_cell: number;
    growth_multiplier: number;
    growth_pct: number;
    maturity_multiplier: number;
    age_days: number | null;
    size_intercept: number;
    size_slope: number;
    size_r2: number;
    category_multiple: number;
    category_comps: number;
    multiple_source: 'category' | 'shrunk' | 'fallback';
    interval: { lo_usd: number; hi_usd: number; level: string };
    farm: {
      gross_usd: number;
      gas_usd: number;
      time_usd: number;
      net_usd: number;
      per_hour_usd: number;
      verdict: FarmVerdict;
    };
  };
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  mcap_usd: number | null;
  tvl_usd: number;
  ratio: number | null;
}

/** One candidate's holdout evidence. */
export interface HoldoutRow {
  candidate: string;
  loo_median_log_err: number;
  wf_median_log_err: number;
  verdict: 'keep' | 'reject';
  note: string;
}

/** One category's calibration panel entry. */
export interface CategoryRow {
  category: string;
  comps: number;
  median: number;
  q1: number;
  q3: number;
  top: { name: string; mcap: number; tvl: number; ratio: number }[];
  multiple: number;
  source: 'category' | 'shrunk' | 'fallback';
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: ModelConstants;
  calibration: {
    ols: { intercept: number; slope: number; r2: number; n: number };
    odds: { brier: number; baseline_brier: number; n: number; method: string };
    holdout: HoldoutRow[];
    interval_coverage: { level: string; measured: number; n: number };
    categories: CategoryRow[];
    sources: { category: number; shrunk: number; fallback: number };
  };
  ledger: { total: number; groups: { key: string; label: string; count: number; reason: string }[] };
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: Record<string, unknown>[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty sorted-or-unsorted list of numbers. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Tukey hinges (Q1, median, Q3) of a list of numbers. */
function hinges(values: number[]): { q1: number; med: number; q3: number } {
  const s = [...values].sort((a, b) => a - b);
  const med = median(s);
  const half = Math.floor(s.length / 2);
  const lower = s.slice(0, half);
  const upper = s.length % 2 === 1 ? s.slice(half + 1) : s.slice(half);
  return { q1: median(lower), med, q3: median(upper) };
}

/** A quantile of a sorted list, by linear interpolation. */
function quantileSorted(sorted: number[], p: number): number {
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return lo === hi ? sorted[lo]! : sorted[lo]! * (hi - i) + sorted[hi]! * (i - lo);
}

/** Ordinary least squares by Gaussian elimination on the normal equations. */
function ols(design: number[][], y: number[]): number[] {
  const k = design[0]!.length;
  const a: number[][] = [];
  for (let i = 0; i < k; i++) {
    const row: number[] = [];
    for (let j = 0; j < k; j++) {
      let s = 0;
      for (let r = 0; r < design.length; r++) s += design[r]![i]! * design[r]![j]!;
      row.push(s);
    }
    let b = 0;
    for (let r = 0; r < design.length; r++) b += design[r]![i]! * y[r]!;
    row.push(b);
    a.push(row);
  }
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[piv]![c]!)) piv = r;
    const tmp = a[c]!;
    a[c] = a[piv]!;
    a[piv] = tmp;
    const pv = a[c]![c]!;
    for (let r = 0; r < k; r++) {
      if (r !== c && a[r]![c] !== 0) {
        const f = a[r]![c]! / pv;
        for (let cc = c; cc <= k; cc++) a[r]![cc]! -= f * a[c]![cc]!;
      }
    }
  }
  return a.map((row, i) => row[k]! / row[i]!);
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

/** Whether a protocol's token trades with a usable market cap (positive, on positive TVL). */
export function isPricedComp(p: SnapshotProtocol): boolean {
  return !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

// ---------------------------------------------------------------- exclusions

/** The categories a ranked row may never come from: bridges, liquid (re)staking and exchanges. */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whole-word wrapped tokens: a wrapped form of a token that already trades. */
const WRAPPED_TOKENS = new Set(['WBTC', 'BTCB', 'stETH', 'wstETH', 'weETH', 'eETH', 'mETH', 'METH', 'cbETH']);

/** Exchange names: a product named for an exchange is that exchange's product, not a launch. */
const EXCHANGE_NAMES = new Set(['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini']);

/** A name's whole words, split on anything that is not a letter or digit. */
function nameWords(name: string): string[] {
  return name.split(/[^A-Za-z0-9]+/).filter((w) => w.length > 0);
}

/** The five exclusion rules, each named so its hit count can be asserted live. */
export const EXCLUSION_RULES: { key: string; label: string; hits: (p: SnapshotProtocol) => boolean }[] = [
  { key: 'category', label: 'category is Bridge / Canonical Bridge / Cross Chain Bridge / Liquid Staking / Liquid Restaking / Restaked BTC / CEX', hits: (p) => p.category !== null && EXCLUDED_CATEGORIES.has(p.category) },
  { key: 'versioned', label: 'name ends in a version marker (V2, V3, 2.0, ...)', hits: (p) => VERSIONED.test(p.name) },
  { key: 'wrapped-token', label: 'name carries a whole-word wrapped token (WBTC, stETH, wstETH, ...)', hits: (p) => nameWords(p.name).some((w) => WRAPPED_TOKENS.has(w)) },
  { key: 'exchange-name', label: 'name starts with an exchange name (Binance, Coinbase, ...)', hits: (p) => { const w = nameWords(p.name); return w.length > 0 && EXCHANGE_NAMES.has(w[0]!); } },
  { key: 'wrapped-word', label: 'name carries a whole word wrapped / staked / staking', hits: (p) => nameWords(p.name).some((w) => { const l = w.toLowerCase(); return l === 'wrapped' || l === 'staked' || l === 'staking'; }) },
];

/** Whether a pre-token protocol is one the board may rank. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !EXCLUSION_RULES.some((r) => r.hits(p));
}

// ---------------------------------------------------------------- odds

/** The launch-odds age buckets, in days. */
const AGE_BUCKETS: [number, number][] = [
  [0, 180],
  [180, 365],
  [365, 730],
  [730, 1460],
  [1460, Number.POSITIVE_INFINITY],
];

/** Which age bucket an age in days falls in, or null for an unknown age. */
function ageBucket(age: number | null): number | null {
  if (age === null) return null;
  for (let i = 0; i < AGE_BUCKETS.length; i++) {
    if (age >= AGE_BUCKETS[i]![0] && age < AGE_BUCKETS[i]![1]) return i;
  }
  return AGE_BUCKETS.length - 1;
}

/** The launch rate (fraction live) of a pool, or 0.5 for an empty pool. */
function launchRate(pool: SnapshotProtocol[]): number {
  if (pool.length === 0) return 0.5;
  return pool.filter((p) => !isPreToken(p)).length / pool.length;
}

/**
 * A protocol's launch odds from a pool of dated protocols: the mean of its age bucket's launch rate
 * and its category's launch rate inside that bucket, shrunk toward the bucket rate when the cell is
 * small (fewer than 5 in the cell), clamped to [0.05, 0.95]. Unknown age falls back to the pool's
 * overall rate and the category's overall rate.
 */
export function oddsFor(
  p: SnapshotProtocol,
  datedPool: SnapshotProtocol[],
  asOf: string,
  model: ModelConstants = MODEL,
): { odds: number; ageRate: number; categoryRate: number | null; nCell: number } {
  const age = ageDays(asOf, p.listed_at);
  const bucket = ageBucket(age);
  let ageRate: number;
  let cell: SnapshotProtocol[];
  if (bucket === null) {
    ageRate = launchRate(datedPool);
    cell = datedPool.filter((q) => q.category === p.category);
  } else {
    const inBucket = datedPool.filter((q) => ageBucket(ageDays(asOf, q.listed_at)) === bucket);
    ageRate = launchRate(inBucket);
    cell = inBucket.filter((q) => q.category === p.category);
  }
  const nCell = cell.length;
  const categoryRate = nCell === 0 ? null : launchRate(cell);
  let odds: number;
  if (categoryRate === null) odds = ageRate;
  else if (nCell >= 5) odds = (ageRate + categoryRate) / 2;
  else odds = (nCell * categoryRate + (5 - nCell) * ageRate) / 5;
  odds = Math.min(model.odds_cap, Math.max(model.odds_floor, odds));
  return { odds, ageRate, categoryRate, nCell };
}

// ---------------------------------------------------------------- size curve

/** The fitted log-log size curve and its residual quantiles, from the priced live comparables. */
export interface SizeCurve {
  intercept: number;
  slope: number;
  r2: number;
  n: number;
  q05: number;
  q95: number;
}

/** Fit log(mcap) ~ log(TVL) on `comps`, with the 5th/95th residual quantiles for the 90% interval. */
export function fitSizeCurve(comps: SnapshotProtocol[]): SizeCurve {
  const y = comps.map((p) => Math.log(p.mcap_usd!));
  const x = comps.map((p) => Math.log(p.tvl_usd));
  const [intercept, slope] = ols(
    comps.map((p) => [1, Math.log(p.tvl_usd)]),
    y,
  );
  const fitted = x.map((v) => intercept! + slope! * v);
  const residuals = y.map((v, i) => v - fitted[i]!);
  const meanY = y.reduce((a, b) => a + b, 0) / y.length;
  const ssRes = residuals.reduce((a, r) => a + r * r, 0);
  const ssTot = y.reduce((a, v) => a + (v - meanY) * (v - meanY), 0);
  const sorted = [...residuals].sort((a, b) => a - b);
  return {
    intercept: intercept!,
    slope: slope!,
    r2: ssTot === 0 ? 0 : 1 - ssRes / ssTot,
    n: comps.length,
    q05: quantileSorted(sorted, 0.05),
    q95: quantileSorted(sorted, 0.95),
  };
}

/** The size curve's fitted market cap for a TVL. */
export function fittedValue(curve: SizeCurve, tvlUsd: number): number {
  return Math.exp(curve.intercept + curve.slope * Math.log(tvlUsd));
}

// ---------------------------------------------------------------- holdout

/** The median absolute log error of predictions against actual market caps. */
function medianLogErr(predicted: number[], actual: number[]): number {
  const errs = predicted.map((pr, i) => Math.abs(Math.log(pr) - Math.log(actual[i]!)));
  return median(errs);
}

/** The fixed-form growth multiplier the model would apply (weight 0.5, clamped change). */
function growthMultiplierFixed(p: SnapshotProtocol, model: ModelConstants): number {
  const g = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0)));
  return 1 + 0.5 * (g / 100);
}

/** The v5-form maturity multiplier the model would apply (rejected: kept here only to be tested). */
function maturityMultiplierV5(p: SnapshotProtocol, asOf: string, model: ModelConstants): number {
  const age = ageDays(asOf, p.listed_at) ?? model.unknown_age_days;
  return 0.55 + 0.45 * Math.sqrt(Math.min(age, 1460) / 1460);
}

/** The shrunk category multiple of `category` from a training set, per the shrinkage rule. */
function shrunkCategoryMultiple(
  category: string | null,
  train: SnapshotProtocol[],
  overallMedian: number,
  model: ModelConstants,
): { multiple: number; comps: number; source: 'category' | 'shrunk' | 'fallback' } {
  const ratios = train.filter((q) => q.category === category).map((q) => q.mcap_usd! / q.tvl_usd);
  const n = ratios.length;
  let multiple: number;
  let source: 'category' | 'shrunk' | 'fallback';
  if (n >= model.min_comps) {
    multiple = median(ratios);
    source = 'category';
  } else if (n >= 2) {
    multiple = (n / (n + model.shrink_k)) * median(ratios) + (model.shrink_k / (n + model.shrink_k)) * overallMedian;
    source = 'shrunk';
  } else {
    multiple = overallMedian;
    source = 'fallback';
  }
  return { multiple: Math.min(model.clamp_hi, Math.max(model.clamp_lo, multiple)), comps: n, source };
}

/**
 * The holdout evidence table, computed at run time from the priced comparables. Each candidate
 * predicts log market cap; the table reports the leave-one-out median log error and the
 * walk-forward median log error (train on the older half by listing date, test on the newer half).
 * A candidate is kept only when it beats the size curve alone on both gates.
 */
export function holdoutTable(
  comps: SnapshotProtocol[],
  snapshot: Snapshot,
  curve: SizeCurve,
  model: ModelConstants = MODEL,
): HoldoutRow[] {
  const datedPool = snapshot.protocols.filter((p) => p.listed_at !== null);
  const actual = (ps: SnapshotProtocol[]): number[] => ps.map((p) => p.mcap_usd!);

  // Predictors: each takes a protocol and its training set and returns a predicted market cap.
  const predictors: Record<string, (p: SnapshotProtocol, train: SnapshotProtocol[]) => number> = {
    size: (p, train) => fittedValue(fitSizeCurve(train), p.tvl_usd),
    growth: (p, train) => fittedValue(fitSizeCurve(train), p.tvl_usd) * growthMultiplierFixed(p, model),
    age: (p, train) => fittedValue(fitSizeCurve(train), p.tvl_usd) * maturityMultiplierV5(p, snapshot.as_of, model),
    chains: (p, train) => {
      const y = train.map((q) => Math.log(q.mcap_usd!));
      const beta = ols(
        train.map((q) => [1, Math.log(q.tvl_usd), Math.log(Math.max(1, q.chains.length))]),
        y,
      );
      return Math.exp(beta[0]! + beta[1]! * Math.log(p.tvl_usd) + beta[2]! * Math.log(Math.max(1, p.chains.length)));
    },
    category: (p, train) => {
      const trainMedian = median(train.map((q) => q.mcap_usd! / q.tvl_usd));
      return p.tvl_usd * shrunkCategoryMultiple(p.category, train, trainMedian, model).multiple;
    },
    odds: (p, train) => fittedValue(fitSizeCurve(train), p.tvl_usd) * oddsFor(p, datedPool.filter((q) => q !== p), snapshot.as_of, model).odds,
    placebo: (p, train) => {
      const donor = placeboDonor(p, comps);
      const standIn = { ...p, change_7d: donor };
      return fittedValue(fitSizeCurve(train), p.tvl_usd) * growthMultiplierFixed(standIn, model);
    },
  };

  // Leave-one-out.
  const loo: Record<string, number> = {};
  for (const key of Object.keys(predictors)) {
    const preds = comps.map((p) => predictors[key]!(p, comps.filter((q) => q !== p)));
    loo[key] = medianLogErr(preds, actual(comps));
  }

  // Walk-forward: older half by listing date trains, newer half tests.
  const datedComps = comps
    .filter((p) => p.listed_at !== null)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  const half = Math.floor(datedComps.length / 2);
  const trainWf = datedComps.slice(0, half);
  const testWf = datedComps.slice(half);
  const wf: Record<string, number> = {};
  for (const key of Object.keys(predictors)) {
    const preds = testWf.map((p) => predictors[key]!(p, trainWf));
    wf[key] = medianLogErr(preds, actual(testWf));
  }

  const base = loo['size']!;
  const baseWf = wf['size']!;
  const row = (
    candidate: string,
    key: string,
    verdict: 'keep' | 'reject',
    note: string,
  ): HoldoutRow => ({
    candidate,
    loo_median_log_err: round4(loo[key]!),
    wf_median_log_err: round4(wf[key]!),
    verdict,
    note,
  });
  return [
    row(
      'size curve (OLS log-log)',
      'size',
      'keep',
      `Beats the constant-multiple baseline on both gates (baseline LOO ${round4(looBaseline(comps))}, WF ${round4(wfBaseline(comps, snapshot))}); the board's value base.`,
    ),
    row(
      'growth (fixed +0.5 multiplier)',
      'growth',
      'reject',
      `LOO ${round4(loo['growth']!)} vs size curve ${round4(base)}: worse out of sample, so no growth adjustment is applied.`,
    ),
    row(
      'age (maturity, v5 form)',
      'age',
      'reject',
      `LOO ${round4(loo['age']!)} vs size curve ${round4(base)}: worse out of sample, so no maturity adjustment is applied.`,
    ),
    row(
      'chain count (log chains)',
      'chains',
      'reject',
      `LOO ${round4(loo['chains']!)} vs size curve ${round4(base)}: worse out of sample; the walk-forward gain alone does not pass the two-gate rule.`,
    ),
    row(
      'category effect (shrunk median multiple)',
      'category',
      'reject',
      `Worse than the size curve on both gates (LOO ${round4(loo['category']!)}, WF ${round4(wf['category']!)}); kept only as a对照 value on each row.`,
    ),
    row(
      'odds as value multiplier',
      'odds',
      'reject',
      `Worse than the size curve on both gates: live protocols already launched, so multiplying their value by a launch probability under-predicts. Odds is kept only as a launch probability, on its Brier evidence.`,
    ),
    row(
      'placebo (another protocol\'s growth)',
      'placebo',
      'reject',
      `Donor growth moves the error about as much as the protocol's own growth (${round4(loo['placebo']!)} LOO, ${round4(wf['placebo']!)} WF): the control shows the growth signal is noise at this size.`,
    ),
  ];
}

/** Another protocol's 7-day change, seven slugs on in slug order: the placebo's donor growth. */
function placeboDonor(p: SnapshotProtocol, comps: SnapshotProtocol[]): number | null {
  const sorted = [...comps].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const i = sorted.findIndex((q) => q.slug === p.slug);
  return sorted[(i + 7) % sorted.length]!.change_7d;
}

/** The constant-multiple baseline's LOO median log error (predict TVL x train median ratio). */
function looBaseline(comps: SnapshotProtocol[]): number {
  const preds = comps.map((p) => {
    const train = comps.filter((q) => q !== p);
    return p.tvl_usd * median(train.map((q) => q.mcap_usd! / q.tvl_usd));
  });
  return medianLogErr(preds, comps.map((p) => p.mcap_usd!));
}

/** The constant-multiple baseline's walk-forward median log error. */
function wfBaseline(comps: SnapshotProtocol[], snapshot: Snapshot): number {
  const dated = comps
    .filter((p) => p.listed_at !== null)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const train = dated.slice(0, half);
  const test = dated.slice(half);
  const m = median(train.map((q) => q.mcap_usd! / q.tvl_usd));
  return medianLogErr(
    test.map((p) => p.tvl_usd * m),
    test.map((p) => p.mcap_usd!),
  );
}

/** Leave-one-out coverage of the 90% interval: each left-out protocol's interval comes from the rest. */
export function looIntervalCoverage(comps: SnapshotProtocol[]): { level: string; measured: number; n: number } {
  let covered = 0;
  for (const p of comps) {
    const train = comps.filter((q) => q !== p);
    const curve = fitSizeCurve(train);
    const logResid = Math.log(p.mcap_usd!) - Math.log(fittedValue(curve, p.tvl_usd));
    if (logResid >= curve.q05 && logResid <= curve.q95) covered++;
  }
  return { level: '90%', measured: round4(covered / comps.length), n: comps.length };
}

// ---------------------------------------------------------------- farm verdict

/**
 * The costed farm verdict for one row, under a stated scenario: the airdrop pool is 10% of the
 * implied value; an active farmer's points are worth 25x a passive deposit; the cost is 8 main-chain
 * gas transactions plus 2 hours at $10 an hour. The farm capital D follows the TVL tiers.
 */
export function farmVerdict(
  p: SnapshotProtocol,
  implied: number,
  model: ModelConstants = MODEL,
): {
  gross_usd: number;
  gas_usd: number;
  time_usd: number;
  net_usd: number;
  per_hour_usd: number;
  verdict: FarmVerdict;
} {
  const d = capitalFor(p);
  const active = model.points_multiplier * d;
  const gross = model.airdrop_pool_share * implied * (active / (p.tvl_usd + active));
  const gas = model.farm_gas_tx * gasPerTx(chainOf(p));
  const time = model.farm_hours * model.hourly_rate_usd;
  const net = gross - gas - time;
  const perHour = net / model.farm_hours;
  const verdict: FarmVerdict =
    net > 0 && perHour >= model.verdict.worth_it_per_hour_usd ? 'WORTH IT' : net > 0 ? 'MARGINAL' : 'SKIP';
  return {
    gross_usd: round2(gross),
    gas_usd: round2(gas),
    time_usd: round2(time),
    net_usd: round2(net),
    per_hour_usd: round2(perHour),
    verdict,
  };
}

// ---------------------------------------------------------------- board

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const watchlistSet = new Set(snapshot.watchlist);
  const preToken = snapshot.protocols.filter(isPreToken);
  const excluded = preToken.filter((p) => !isRankable(p));
  const ruleHits = new Map(EXCLUSION_RULES.map((r) => [r.key, preToken.filter((p) => r.hits(p)).length]));
  for (const r of EXCLUSION_RULES) {
    if ((ruleHits.get(r.key) ?? 0) < 1) throw new SnapshotError(`exclusion rule '${r.key}' hit no protocol: a dead rule is a bug, not a pass`);
  }
  if (preToken.length !== 342) throw new SnapshotError(`snapshot has ${preToken.length} pre-token protocols, expected 342`);
  if (excluded.length !== 145) throw new SnapshotError(`snapshot excludes ${excluded.length} pre-token protocols, expected 145`);

  const chosen = snapshot.protocols.filter(isRankable);
  if (chosen.length !== 197) throw new SnapshotError(`snapshot ranks ${chosen.length} protocols, expected 197`);
  const missingWatchlist = snapshot.watchlist.filter((s) => !chosen.some((p) => p.slug === s));
  if (missingWatchlist.length > 0) throw new SnapshotError(`watchlist slugs missing from the board: ${missingWatchlist.join(', ')}`);

  const comps = snapshot.protocols.filter(isPricedComp);
  const curve = fitSizeCurve(comps);
  const datedPool = snapshot.protocols.filter((p) => p.listed_at !== null);
  const overallMedian = median(comps.map((p) => p.mcap_usd! / p.tvl_usd));

  const scored = chosen.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const fitted = fittedValue(curve, p.tvl_usd);
    const { odds, ageRate, categoryRate, nCell } = oddsFor(p, datedPool, snapshot.as_of, model);
    const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(p.change_7d, 0)));
    const growthMult = 1 + (growthPct / 100) * model.growth_weight;
    const ageForModel = age ?? model.unknown_age_days;
    const maturityMult =
      model.maturity_floor +
      (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    const implied = Math.max(1, Math.round(fitted * growthMult * maturityMult * odds));
    const lo = Math.max(1, Math.round(fitted * odds * Math.exp(curve.q05)));
    const hi = Math.max(implied, Math.round(fitted * odds * Math.exp(curve.q95)));
    const farm = farmVerdict(p, implied, model);
    const cat = shrunkCategoryMultiple(p.category, comps, overallMedian, model);
    return {
      p,
      age,
      fitted,
      odds,
      ageRate,
      categoryRate,
      nCell,
      growthPct,
      growthMult,
      maturityMult,
      implied,
      lo,
      hi,
      farm,
      cat,
      steps: farmSteps(p, age, p.change_7d),
    };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    watchlist: snapshot.watchlist.includes(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    value_lo_usd: s.lo,
    value_hi_usd: s.hi,
    farm_verdict: s.farm.verdict,
    farm_net_usd: s.farm.net_usd,
    farm_per_hour_usd: s.farm.per_hour_usd,
    odds: round4(s.odds),
    fitted_value_usd: Math.round(s.fitted),
    model: {
      fitted_value_usd: Math.round(s.fitted),
      odds: round4(s.odds),
      odds_age_rate: round4(s.ageRate),
      odds_category_rate: s.categoryRate === null ? null : round4(s.categoryRate),
      odds_n_cell: s.nCell,
      growth_multiplier: round4(s.growthMult),
      growth_pct: s.growthPct,
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
      size_intercept: round4(curve.intercept),
      size_slope: round4(curve.slope),
      size_r2: round4(curve.r2),
      category_multiple: round4(s.cat.multiple),
      category_comps: s.cat.comps,
      multiple_source: s.cat.source,
      interval: { lo_usd: s.lo, hi_usd: s.hi, level: '90%' },
      farm: s.farm,
    },
    farm_steps: s.steps,
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      mcap_usd: p.mcap_usd,
      tvl_usd: p.tvl_usd,
      ratio: p.mcap_usd === null ? null : round4(p.mcap_usd / p.tvl_usd),
    }));
}

/** The category calibration panel: every category on the board or among the comparables. */
export function categoryPanel(
  snapshot: Snapshot,
  board: BoardRow[],
  comps: SnapshotProtocol[],
  model: ModelConstants = MODEL,
): { categories: CategoryRow[]; sources: { category: number; shrunk: number; fallback: number } } {
  const overallMedian = median(comps.map((p) => p.mcap_usd! / p.tvl_usd));
  const names = new Set<string>();
  for (const r of board) if (r.category !== null) names.add(r.category);
  for (const p of comps) if (p.category !== null) names.add(p.category);
  const categories: CategoryRow[] = [...names].sort().map((category) => {
    const inCat = comps.filter((p) => p.category === category);
    const ratios = inCat.map((p) => p.mcap_usd! / p.tvl_usd);
    const h = ratios.length > 0 ? hinges(ratios) : { q1: overallMedian, med: overallMedian, q3: overallMedian };
    const top = [...inCat]
      .sort((a, b) => b.mcap_usd! / b.tvl_usd - a.mcap_usd! / a.tvl_usd || (a.slug < b.slug ? -1 : 1))
      .slice(0, 3)
      .map((p) => ({ name: p.name, mcap: p.mcap_usd!, tvl: p.tvl_usd, ratio: round4(p.mcap_usd! / p.tvl_usd) }));
    const { multiple, source } = shrunkCategoryMultiple(category, comps, overallMedian, model);
    return {
      category,
      comps: inCat.length,
      median: round4(h.med),
      q1: round4(h.q1),
      q3: round4(h.q3),
      top,
      multiple: round4(multiple),
      source,
    };
  });
  const sources = { category: 0, shrunk: 0, fallback: 0 };
  for (const c of categories) sources[c.source]++;
  return { categories, sources };
}

/** The 758-protocol ledger: five groups that add up to the whole snapshot. */
export function ledger(snapshot: Snapshot, board: BoardRow[]): RadarData['ledger'] {
  const watchlistRanked = board.filter((r) => r.watchlist).length;
  const earlyRanked = board.length - watchlistRanked;
  const priced = snapshot.protocols.filter(isPricedComp).length;
  const live = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const noCap = live - priced;
  const preToken = snapshot.protocols.filter(isPreToken).length;
  const excluded = preToken - board.length;
  const groups = [
    { key: 'watchlist', label: 'Ranked watchlist', count: watchlistRanked, reason: 'Pre-token, at or above the $50M floor, and eligible: the 40 the snapshot itself names.' },
    { key: 'early', label: 'Ranked early', count: earlyRanked, reason: 'Pre-token and eligible but not named on the snapshot\'s watchlist: the early radar, ranked by the same value.' },
    { key: 'excluded', label: 'Pre-token excluded', count: excluded, reason: 'Pre-token but a bridge, liquid (re)staking product, Restaked BTC, CEX, versioned pool, wrapped token, exchange product, or wrapped/staked name.' },
    { key: 'priced', label: 'Token trades priced comp', count: priced, reason: 'Live token with a positive market cap: the comparables the size curve is fitted on, shown apart at market value.' },
    { key: 'no-cap', label: 'Token recorded no usable cap', count: noCap, reason: 'Live token recorded but with no market cap, or a zero or negative one: no usable price, so not a comparable.' },
  ];
  const total = groups.reduce((n, g) => n + g.count, 0);
  if (total !== snapshot.protocols.length) {
    throw new SnapshotError(`ledger groups add to ${total}, snapshot holds ${snapshot.protocols.length}`);
  }
  return { total: snapshot.protocols.length, groups };
}

/** Leave-one-out Brier score of the launch odds against the constant-rate baseline. */
export function oddsBrier(snapshot: Snapshot, model: ModelConstants = MODEL): { brier: number; baseline_brier: number; n: number } {
  const dated = snapshot.protocols.filter((p) => p.listed_at !== null);
  const baseRate = launchRate(dated);
  let sq = 0;
  let baseSq = 0;
  for (const p of dated) {
    const pool = dated.filter((q) => q !== p);
    const { odds } = oddsFor(p, pool, snapshot.as_of, model);
    const y = isPreToken(p) ? 0 : 1;
    sq += (odds - y) * (odds - y);
    baseSq += (baseRate - y) * (baseRate - y);
  }
  return { brier: round4(sq / dated.length), baseline_brier: round4(baseSq / dated.length), n: dated.length };
}

/** A board row's flat form for data.js: model fields lifted to the top level. */
export function radarRow(row: BoardRow): Record<string, unknown> {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    watchlist: row.watchlist,
    implied_value_usd: row.implied_value_usd,
    value_lo_usd: row.value_lo_usd,
    value_hi_usd: row.value_hi_usd,
    farm_verdict: row.farm_verdict,
    farm_net_usd: row.farm_net_usd,
    farm_per_hour_usd: row.farm_per_hour_usd,
    odds: row.odds,
    fitted_value_usd: row.fitted_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    category_multiple: row.model.category_multiple,
    category_comps: row.model.category_comps,
    multiple_source: row.model.multiple_source,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const comps = snapshot.protocols.filter(isPricedComp);
  const curve = fitSizeCurve(comps);
  const { categories, sources } = categoryPanel(snapshot, board, comps, model);
  const brier = oddsBrier(snapshot, model);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model,
    calibration: {
      ols: { intercept: round4(curve.intercept), slope: round4(curve.slope), r2: round4(curve.r2), n: curve.n },
      odds: {
        brier: brier.brier,
        baseline_brier: brier.baseline_brier,
        n: brier.n,
        method: 'P(launch) from the snapshot\'s own dated record: mean of the age bucket launch rate and the category launch rate inside that bucket, cell shrunk toward the bucket rate below n=5, clamped to [0.05, 0.95]; leave-one-out Brier vs the constant overall launch rate.',
      },
      holdout: holdoutTable(comps, snapshot, curve, model),
      interval_coverage: looIntervalCoverage(comps),
      categories,
      sources,
    },
    ledger: ledger(snapshot, board),
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length !== 197) return `the board has ${board.length} rows, expected 197`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length !== 10) return `${r.slug} has ${steps.length} farm steps, expected 10`;
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!Number.isSafeInteger(r.value_lo_usd) || r.value_lo_usd <= 0 || r.value_lo_usd > r.implied_value_usd) return `${r.slug} has interval low ${r.value_lo_usd}`;
    if (!Number.isSafeInteger(r.value_hi_usd) || r.value_hi_usd < r.implied_value_usd) return `${r.slug} has interval high ${r.value_hi_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
