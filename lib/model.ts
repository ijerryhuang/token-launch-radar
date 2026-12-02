// Radar-6 value model for the token launch board.
//
// The model answers one question per pre-token protocol: if it launched
// a token today, what would that token be worth? The answer is derived
// only from the sealed snapshot: a protocol's TVL times a multiple
// calibrated from the live (already tokenised) protocols in its own
// category, adjusted for recent TVL growth and for how long the
// protocol has been running without a token.
//
// Two judgement calls shape the ranking scope. First, the board only
// ranks protocols that could plausibly launch a token: the snapshot's
// own watchlist rules are applied to the whole ranking universe, so
// bridges, wrapped products, liquid staking and restaking, and
// centralised exchanges are out. Second, thin categories do not get a
// cliff: a category with two or three live comparables has its median
// shrunk towards the overall median instead of falling back to it
// outright, and a category with at most one comparable falls back.
//
// This file is the only place the numbers come from. The dashboard
// reads the board this module writes; the farm plans come from the
// shared dashboard/farm.js module, imported here so both sides agree
// on the wording byte for byte.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// The farm planner lives in the dashboard bundle and is shared with
// Node through its CommonJS export, so the steps below are identical
// to the ones the page shows.
const { farmSteps } = require('../dashboard/farm.js') as {
  farmSteps: (protocol: SnapshotProtocol, ageDays: number | null, change7d: number | null) => string[];
};

/** One protocol as the sealed snapshot records it. */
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

/** The sealed snapshot: one fetch, frozen at the competition open. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The per-row model trace the dashboard shows in its detail view. */
export interface RowModel {
  category_multiple: number;
  category_comps: number;
  multiple_source: 'category' | 'shrunk' | 'fallback';
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  age_days: number | null;
}

/** One ranked row of the board. */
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
  model: RowModel;
  farm_steps: string[];
}

/** One comparable live protocol, as the calibration panel lists it. */
export interface Comparable {
  slug: string;
  name: string;
  ratio: number;
  mcap_usd: number;
  tvl_usd: number;
}

/** One calibrated category, with its quartiles and best comparables. */
export interface CategoryCalibration {
  category: string;
  comps: number;
  median: number | null;
  q1: number | null;
  q3: number | null;
  top: Comparable[];
  multiple: number;
  source: 'category' | 'shrunk' | 'fallback';
}

/** Everything the dashboard page needs, in one object. */
export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: Record<string, number>;
  calibration: {
    overall_median: number;
    min_comps: number;
    shrink_k: number;
    clamp_lo: number;
    clamp_hi: number;
    categories: CategoryCalibration[];
    sources: { category: number; shrunk: number; fallback: number };
  };
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: Record<string, unknown>[];
  live: Record<string, unknown>[];
}

/**
 * The model's constants. Growth is worth half its weight, maturity
 * spans four years, and a category needs four live comparables before
 * its own median is trusted on its own.
 */
export const MODEL = {
  growth_weight: 0.5,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  min_comps: 4,
  shrink_k: 4,
  clamp_lo: 0.05,
  clamp_hi: 0.6,
} as const;

export const MODEL_VERSION = 'radar-6';

/** Round to four decimals for the numbers the page displays. */
function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/** Clamp a number into a closed interval. */
function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

/** Median of an ascending array; null when there is nothing to take. */
function medianOf(sorted: number[]): number | null {
  const n = sorted.length;
  if (n === 0) return null;
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Tukey hinges: the medians of the lower and upper halves. With an
 * odd count the middle value belongs to neither half; with a single
 * value both hinges are that value.
 */
function hinges(sorted: number[]): { q1: number | null; q3: number | null } {
  const n = sorted.length;
  if (n === 0) return { q1: null, q3: null };
  if (n === 1) return { q1: sorted[0]!, q3: sorted[0]! };
  const half = n >> 1;
  const lower = sorted.slice(0, half);
  const upper = sorted.slice(n % 2 === 1 ? half + 1 : half);
  return { q1: medianOf(lower), q3: medianOf(upper) };
}

/** Whole days between two UTC calendar dates. */
function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const start = Date.UTC(fy!, fm! - 1, fd!);
  const end = Date.UTC(ty!, tm! - 1, td!);
  return Math.round((end - start) / 86_400_000);
}

/** Parse and sanity-check the sealed snapshot. Throws on bad input. */
export function parseSnapshot(text: string): Snapshot {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null) throw new Error('snapshot: not a JSON object');
  const snap = raw as Record<string, unknown>;
  if (typeof snap.as_of !== 'string') throw new Error('snapshot: as_of must be a date string');
  if (typeof snap.source !== 'string') throw new Error('snapshot: source must be a string');
  if (typeof snap.floor_usd !== 'number') throw new Error('snapshot: floor_usd must be a number');
  if (!Array.isArray(snap.protocols)) throw new Error('snapshot: protocols must be an array');
  if (!Array.isArray(snap.watchlist)) throw new Error('snapshot: watchlist must be an array');
  for (const p of snap.protocols as Record<string, unknown>[]) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string') {
      throw new Error('snapshot: every protocol needs a slug and a name');
    }
    if (typeof p.tvl_usd !== 'number' || !Array.isArray(p.chains)) {
      throw new Error(`snapshot: protocol ${p.slug} is missing tvl_usd or chains`);
    }
  }
  return snap as unknown as Snapshot;
}

/** A protocol is pre-token when it has no market cap, no Gecko id and no symbol. */
export function isPreToken(protocol: SnapshotProtocol): boolean {
  return protocol.mcap_usd === null && protocol.gecko_id === null && protocol.symbol === null;
}

/**
 * Categories that never belong on a token launch radar: bridges and
 * wrapped products cannot launch a token of their own, liquid staking
 * and restaking products already wrap one, and exchanges are not
 * protocols. This is the snapshot's own watchlist rule, applied to
 * the whole ranking universe instead of only to the watchlist.
 */
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Wrapped-token tickers that mark a product, not a protocol. */
const WRAPPED_TOKENS = new Set(['WBTC', 'BTCB', 'stETH', 'wstETH', 'weETH', 'eETH', 'mETH', 'METH', 'cbETH']);

/** Words that mark a wrapped or staked product. */
const WRAPPED_WORDS = new Set(['wrapped', 'staked', 'staking']);

/** Exchanges whose name at the front of a product name marks it as theirs. */
const EXCHANGE_NAMES = [
  'Binance',
  'Coinbase',
  'Kraken',
  'OKX',
  'Bybit',
  'KuCoin',
  'Bitfinex',
  'Huobi',
  'Gate',
  'Gemini',
  'Bitstamp',
  'Crypto.com',
  'BitMEX',
  'Deribit',
  'OKEx',
  'Bitget',
  'MEXC',
  'HTX',
];

/** A version tag such as " V2" or " V12" at the end of a name. */
const VERSION_SUFFIX = /\sV\d+$/;

/** Split a name into its words for whole-word matching. */
function wordsOf(name: string): string[] {
  return name.split(/[^A-Za-z0-9]+/).filter((w) => w.length > 0);
}

/**
 * Why a pre-token protocol is out of scope, one reason per rule that
 * fires. An empty list means the protocol can be ranked.
 */
export function exclusionReasons(protocol: SnapshotProtocol): string[] {
  const reasons: string[] = [];
  if (protocol.category !== null && EXCLUDED_CATEGORIES.has(protocol.category)) {
    reasons.push(`category ${protocol.category} is out of scope`);
  }
  if (VERSION_SUFFIX.test(protocol.name)) {
    reasons.push('name ends in a version tag');
  }
  const words = wordsOf(protocol.name);
  if (words.some((w) => WRAPPED_TOKENS.has(w))) {
    reasons.push('name is a wrapped token');
  }
  if (EXCHANGE_NAMES.some((e) => protocol.name === e || protocol.name.startsWith(`${e} `) || protocol.name.startsWith(`${e}-`) || protocol.name.startsWith(`${e}:`))) {
    reasons.push('name starts with an exchange name');
  }
  if (words.some((w) => WRAPPED_WORDS.has(w.toLowerCase()))) {
    reasons.push('name describes a wrapped or staked product');
  }
  return reasons;
}

/** A pre-token protocol is rankable when no exclusion rule fires. */
export function isRankable(protocol: SnapshotProtocol): boolean {
  return isPreToken(protocol) && exclusionReasons(protocol).length === 0;
}

/**
 * The multiple for one category from its live comparables. Four or
 * more comparables earn the category's own median; two or three are
 * shrunk towards the overall median, with the category's weight
 * growing with its sample; one or none falls back to the overall
 * median. The result is clamped to a sane band either way.
 */
function multipleFor(ratios: number[], overallMedian: number): { multiple: number; source: 'category' | 'shrunk' | 'fallback' } {
  const n = ratios.length;
  if (n >= MODEL.min_comps) {
    const median = medianOf([...ratios].sort((a, b) => a - b))!;
    return { multiple: clamp(median, MODEL.clamp_lo, MODEL.clamp_hi), source: 'category' };
  }
  if (n >= 2) {
    const median = medianOf([...ratios].sort((a, b) => a - b))!;
    const w = n / (n + MODEL.shrink_k);
    const shrunk = w * median + (1 - w) * overallMedian;
    return { multiple: clamp(shrunk, MODEL.clamp_lo, MODEL.clamp_hi), source: 'shrunk' };
  }
  return { multiple: clamp(overallMedian, MODEL.clamp_lo, MODEL.clamp_hi), source: 'fallback' };
}

/** Build the board and the dashboard payload from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const watchlist = new Set(snapshot.watchlist);
  const asOf = snapshot.as_of;

  // Live comparables: every protocol that already has a token. Their
  // market-cap-to-TVL ratios are the only outside numbers the model
  // ever touches, and zero or negative caps stay in the sample.
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null);
  const allRatios = live.map((p) => p.mcap_usd! / p.tvl_usd).sort((a, b) => a - b);
  const overallMedian = medianOf(allRatios)!;

  // Ratios grouped by category, each group sorted ascending.
  const byCategory = new Map<string, number[]>();
  for (const p of live) {
    if (p.category === null) continue;
    const ratios = byCategory.get(p.category) ?? [];
    ratios.push(p.mcap_usd! / p.tvl_usd);
    byCategory.set(p.category, ratios);
  }
  for (const ratios of byCategory.values()) ratios.sort((a, b) => a - b);

  // The ranking universe: pre-token protocols no exclusion rule fires on.
  const rankable = snapshot.protocols.filter(isRankable);
  const boardCategories = new Set<string>();
  for (const p of rankable) if (p.category !== null) boardCategories.add(p.category);

  // One calibrated entry per category that either has live comparables
  // or appears on the board, alphabetically. A category with no live
  // comparables keeps the overall median and empty quartiles; its key
  // order puts the multiple first, which the dashboard tolerates.
  const calibrationNames = [...new Set([...byCategory.keys(), ...boardCategories])].sort();
  const calibration: CategoryCalibration[] = calibrationNames.map((category) => {
    const ratios = byCategory.get(category) ?? [];
    const { multiple, source } = multipleFor(ratios, overallMedian);
    const { q1, q3 } = hinges(ratios);
    const median = medianOf(ratios);
    const top: Comparable[] = [...live]
      .filter((p) => p.category === category)
      .map((p) => ({ protocol: p, ratio: p.mcap_usd! / p.tvl_usd }))
      .sort((a, b) => b.ratio - a.ratio)
      .slice(0, 3)
      .map(({ protocol: p, ratio }) => ({
        slug: p.slug,
        name: p.name,
        ratio: round4(ratio),
        mcap_usd: p.mcap_usd!,
        tvl_usd: p.tvl_usd,
      }));
    if (ratios.length === 0) {
      return { category, comps: 0, multiple, source, median: null, q1: null, q3: null, top };
    }
    return {
      category,
      comps: ratios.length,
      median: median === null ? null : round4(median),
      q1: q1 === null ? null : round4(q1),
      q3: q3 === null ? null : round4(q3),
      top,
      multiple,
      source,
    };
  });
  const sources = { category: 0, shrunk: 0, fallback: 0 };
  for (const entry of calibration) sources[entry.source] += 1;

  // Score every rankable protocol. Growth and maturity use full
  // precision here; only the trace the page shows is rounded.
  const scored: BoardRow[] = rankable.map((p) => {
    const ageDays = p.listed_at === null ? null : daysBetween(p.listed_at, asOf);
    const calcAge = ageDays ?? MODEL.unknown_age_days;
    const growthPct = round4(clamp(p.change_7d ?? 0, MODEL.growth_floor, MODEL.growth_cap));
    const growthMultiplier = 1 + (MODEL.growth_weight * growthPct) / 100;
    const maturityMultiplier =
      MODEL.maturity_floor + MODEL.maturity_range * Math.sqrt(Math.min(calcAge, MODEL.maturity_days) / MODEL.maturity_days);
    const ratios = p.category === null ? [] : (byCategory.get(p.category) ?? []);
    const { multiple, source } = multipleFor(ratios, overallMedian);
    const implied = Math.round(p.tvl_usd * multiple * growthMultiplier * maturityMultiplier);
    return {
      rank: 0,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token' as const,
      watchlist: watchlist.has(p.slug),
      age_days: ageDays,
      implied_value_usd: implied,
      model: {
        category_multiple: multiple,
        category_comps: ratios.length,
        multiple_source: source,
        growth_pct: growthPct,
        growth_multiplier: round4(growthMultiplier),
        maturity_multiplier: round4(maturityMultiplier),
        age_days: ageDays,
      },
      farm_steps: farmSteps(p, ageDays, p.change_7d),
    };
  });
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd);
  scored.forEach((row, index) => {
    row.rank = index + 1;
  });

  // The live set aside: the biggest tokenised protocols outside the
  // exchanges, for the dashboard's comparables strip.
  const liveTop = [...live]
    .filter((p) => p.category !== 'CEX')
    .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));

  // The board flattened for the page: the model trace moves up a level
  // and the farm plans stay in board.json only. The keys are laid out
  // in the page's own order, with the age beside the listing date.
  const rows = scored.map((row) => ({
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
    growth_pct: row.model.growth_pct,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    category_multiple: row.model.category_multiple,
    category_comps: row.model.category_comps,
    multiple_source: row.model.multiple_source,
  }));

  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: { ...MODEL },
    calibration: {
      overall_median: overallMedian,
      min_comps: MODEL.min_comps,
      shrink_k: MODEL.shrink_k,
      clamp_lo: MODEL.clamp_lo,
      clamp_hi: MODEL.clamp_hi,
      categories: calibration,
      sources,
    },
    watchlist_size: snapshot.watchlist.length,
    board_size: scored.length,
    early_size: scored.filter((row) => !row.watchlist).length,
    live_size: liveTop.length,
    rows,
    live: liveTop,
  };
  return { board: scored, radar };
}

/**
 * The gate's own checks over a finished board. Returns null when the
 * board passes, otherwise a short description of the first failure.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `board has ${board.length} rows, outside 100-4000`;
  }
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (let i = 0; i < board.length; i += 1) {
    const row = board[i]!;
    if (row.rank !== i + 1) return `row ${row.slug} has rank ${row.rank}, expected ${i + 1}`;
    if (!slugs.has(row.slug)) return `row ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (!(row.implied_value_usd > 0)) return `row ${row.slug} has no positive implied value`;
    if (row.implied_value_usd > previous) return `board is not sorted by implied value at ${row.slug}`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps.length} farm steps, outside 3-12`;
    }
    for (const step of row.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) {
        return `row ${row.slug} has a farm step of ${trimmed.length} characters, outside 20-600`;
      }
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  }
  return null;
}

/** The dashboard payload as the page reads it: one script assignment. */
export function dataScript(radar: Radar): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
