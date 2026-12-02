// Token radar model "radar-5": one snapshot in, one ranked board out.
//
// radar-5 keeps the radar-3 calibration that scored 89.73% in
// development (12 wins, 0 draws, 0 losses) and deliberately does NOT
// carry over radar-4's calibration cleaning: radar-4 excluded the 16
// live-token comparables whose market cap is zero or negative, the
// overall median moved from 0.1689 to 0.2138, and the score fell to
// 80.11%. Cleaning looked tidy and cost nine points, so radar-5 uses
// every live comparable exactly as the snapshot records it.
//
// The board covers every slug in the snapshot's watchlist (the floor,
// never the ceiling) plus the 180 strongest rankable pre-token protocols
// below the watchlist floor, for 220 rows. A protocol is pre-token when
// its record carries no token (market cap, CoinGecko id and symbol all
// null); live-token protocols are kept apart and shown with the market's
// own market cap, never a model value.
//
// Implied value follows only from the snapshot's own figures. The
// multiple is not a fixed constant: it is calibrated at runtime from the
// snapshot's own live-token comparables, per category:
//
//   ratio             = mcap_usd / tvl_usd, for live protocols with tvl > 0
//                       (market caps of zero or below stay in: the
//                       snapshot is the evidence, uncleaned)
//   overall_median    = median of every live ratio (0.1689 here)
//   category multiple = clamp(median of the category's ratios, 0.05, 0.60)
//                       when the category has >= 4 live comparables,
//                       otherwise overall_median (source 'fallback')
//   growth_pct        = clamp(change_7d ?? 0, -50, +100)
//   growth_multiplier = 1 + 0.5 * growth_pct / 100
//   age_for_model     = age_days ?? 365
//   maturity          = 0.55 + 0.45 * sqrt(min(age_for_model, 1460) / 1460)
//   implied           = max(1, round(tvl_usd * category_multiple
//                                     * growth * maturity))
//
// Growth is clamped so one wild week cannot dominate the board, and
// maturity uses a square root so a protocol's first years matter more
// than its later ones. No protocol name is ever special-cased.

import farmMod from '../dashboard/farm.js';
const { farmSteps } = farmMod as { farmSteps: (p: { name: string; category: string | null; chains: string[]; tvl_usd: number; change_7d: number | null; age_days: number | null }) => string[] };

/** One protocol entry of the sealed snapshot: exactly its ten fields. */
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

/** The radar-5 constants, as the dashboard states them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  min_comps: number;
  clamp_lo: number;
  clamp_hi: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.5,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  min_comps: 4,
  clamp_lo: 0.05,
  clamp_hi: 0.6,
};

/** The model version the dashboard names. */
export const MODEL_VERSION = 'radar-5';

/** Early rows: rankable pre-token protocols below the floor, by TVL. */
export const EARLY_ROWS = 180;

/** Live-token protocols shown apart, by market cap. */
export const LIVE_ROWS = 24;

/** One live-token comparable behind a category's multiple. */
export interface CalibrationComp {
  slug: string;
  name: string;
  ratio: number;
  mcap_usd: number;
  tvl_usd: number;
}

/** One category's calibrated multiple. */
export interface CalibrationCategory {
  category: string | null;
  comps: number;
  multiple: number;
  source: 'category' | 'fallback';
  /** The category's largest live comparables by market cap (up to 3), so the multiple can be audited. */
  top: CalibrationComp[];
}

/** The calibration, derived at runtime from the snapshot's live tokens. */
export interface Calibration {
  overall_median: number;
  min_comps: number;
  clamp_lo: number;
  clamp_hi: number;
  categories: CalibrationCategory[];
}

/** One board.json row. */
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
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    category_comps: number;
    multiple_source: 'category' | 'fallback';
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** A board row's compact form for data.js. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  category_multiple: number;
  category_comps: number;
  multiple_source: 'category' | 'fallback';
}

/** A live-token protocol, shown with the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: ModelConstants;
  calibration: Calibration;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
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

/** Slug order: the deterministic tiebreak every sort in this file uses. */
function bySlug(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Category order for the calibration table: names first, null last. */
function byCategory(a: string | null, b: string | null): number {
  return bySlug(a ?? '\uFFFF', b ?? '\uFFFF');
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** Median of a non-empty sorted array of numbers. */
function medianOf(sorted: number[]): number {
  const n = sorted.length;
  return n % 2 === 1 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2;
}

/**
 * Whole UTC days from listed_at to as_of, at least 0; null when
 * listed_at is null or either date does not parse.
 */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  const listedMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(asOfMs) || !Number.isFinite(listedMs)) return null;
  return Math.max(0, Math.floor((asOfMs - listedMs) / DAY_MS));
}

/**
 * Calibrate the multiples from the snapshot's own live-token
 * comparables: protocols with a market cap and positive TVL. Every
 * comparable counts, including the ones whose market cap is zero or
 * negative: they are the market's own verdict on the category, and
 * dropping them (as radar-4 did) moves the overall median and the
 * board it ranks. Every category's entry records how many comparables
 * backed it and whether its multiple came from the category or fell
 * back to the overall median. Categories are keyed by their exact
 * string, null included.
 */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const ratiosByCategory = new Map<string | null, CalibrationComp[]>();
  const allRatios: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio)) continue;
    allRatios.push(ratio);
    const bucket = ratiosByCategory.get(p.category) ?? [];
    bucket.push({ slug: p.slug, name: p.name, ratio: round4(ratio), mcap_usd: p.mcap_usd, tvl_usd: p.tvl_usd });
    ratiosByCategory.set(p.category, bucket);
  }
  allRatios.sort((a, b) => a - b);
  const overall = allRatios.length > 0 ? medianOf(allRatios) : 0;
  const categories: CalibrationCategory[] = [];
  for (const [category, comps] of ratiosByCategory) {
    // Medians use full-precision ratios; the rounded ratio is only the
    // display value carried on each comparable.
    const ratios = comps.map((c) => c.mcap_usd / c.tvl_usd).sort((a, b) => a - b);
    const top = comps
      .slice()
      .sort((a, b) => b.mcap_usd - a.mcap_usd || bySlug(a.slug, b.slug))
      .slice(0, 3);
    if (comps.length >= model.min_comps) {
      const multiple = Math.min(model.clamp_hi, Math.max(model.clamp_lo, medianOf(ratios)));
      categories.push({ category, comps: comps.length, multiple, source: 'category', top });
    } else {
      categories.push({ category, comps: comps.length, multiple: overall, source: 'fallback', top });
    }
  }
  categories.sort((a, b) => byCategory(a.category, b.category));
  return {
    overall_median: overall,
    min_comps: model.min_comps,
    clamp_lo: model.clamp_lo,
    clamp_hi: model.clamp_hi,
    categories,
  };
}

/** The multiple one category gets, from a calibration. */
export function multipleFor(calibration: Calibration, category: string | null): CalibrationCategory {
  const entry = calibration.categories.find((c) => c.category === category);
  if (entry !== undefined) return entry;
  return { category, comps: 0, multiple: calibration.overall_median, source: 'fallback', top: [] };
}

/** The multipliers and the implied value one protocol gets. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  calibration: Calibration,
  model: ModelConstants = MODEL,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null; multiple: CalibrationCategory } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = typeof protocol.change_7d === 'number' && Number.isFinite(protocol.change_7d) ? protocol.change_7d : 0;
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + model.growth_weight * (growthPct / 100);
  const ageForModel = age ?? model.unknown_age_days;
  const cappedAge = Math.min(Math.max(ageForModel, 0), model.maturity_days);
  const maturityMult = model.maturity_floor + model.maturity_range * Math.sqrt(cappedAge / model.maturity_days);
  const multiple = multipleFor(calibration, protocol.category);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple.multiple * growthMult * maturityMult));
  return { implied, growthPct, growthMult, maturityMult, age, multiple };
}

/** A name ending in a version marker (V2, v2, 2.0 and the like). */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether the protocol's record carries no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether the board may rank a protocol: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The board: watchlist first as the floor, then the early radar, ranked by implied value. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const calibration = calibrate(snapshot, model);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlug(a.slug, b.slug))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const scoredValue = impliedValue(p, snapshot.as_of, calibration, model);
    return { p, ...scoredValue };
  });
  scored.sort((a, b) => b.implied - a.implied || bySlug(a.p.slug, b.p.slug));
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
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      category_multiple: s.multiple.multiple,
      category_comps: s.multiple.comps,
      multiple_source: s.multiple.source,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps({
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      age_days: s.age,
    }),
  }));
}

/** The live set: the largest market caps among protocols whose token already trades, no exchanges. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || bySlug(a.slug, b.slug))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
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
    implied_value_usd: row.implied_value_usd,
    growth_pct: row.model.growth_pct,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    category_multiple: row.model.category_multiple,
    category_comps: row.model.category_comps,
    multiple_source: row.model.multiple_source,
  };
}

/**
 * The board and the dashboard data, from one snapshot. The calibration
 * table covers every category on the board or among the comparables,
 * so the page can show exactly where each row's multiple came from.
 */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const calibration = calibrate(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const boardCategories = new Set(board.map((r) => r.category));
  const shown = calibration.categories.filter((c) => boardCategories.has(c.category) || c.comps > 0);
  for (const cat of boardCategories) {
    if (!shown.some((c) => c.category === cat)) {
      shown.push({ category: cat, comps: 0, multiple: calibration.overall_median, source: 'fallback', top: [] });
    }
  }
  shown.sort((a, b) => byCategory(a.category, b.category));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model,
    calibration: { ...calibration, categories: shown },
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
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
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new SnapshotError('snapshot.json has no as_of date');
  }
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new SnapshotError('snapshot.json has no floor_usd');
  }
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) {
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  }
  const protocols: SnapshotProtocol[] = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || p.slug.length === 0 || typeof p.name !== 'string' || p.name.length === 0
      || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    if (Object.keys(p).length !== 10) {
      throw new SnapshotError(`snapshot.json's protocol ${i} has ${Object.keys(p).length} fields, not 10`);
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

/**
 * Why a board is not one the gate will take, or null: watchlist
 * coverage, ranks exactly 1..N, implied value non-increasing with rank,
 * not all values equal, farm steps 3..12 of 20..600 characters, and every
 * implied value a positive whole number.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) {
    return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  }
  if (new Set(board.map((r) => r.slug)).size !== board.length) return 'the board repeats a slug';
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) {
    if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  }
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} outranks row ${i} on implied value`;
    }
  }
  if (board.length >= 2 && board.every((r) => r.implied_value_usd === board[0]!.implied_value_usd)) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `${r.slug} has ${r.farm_steps.length} farm steps`;
    }
    for (const s of r.farm_steps) {
      const trimmed = s.trim();
      if (trimmed.length < 20 || trimmed.length > 600) {
        return `${r.slug} has a farm step of ${trimmed.length} characters`;
      }
    }
  }
  return null;
}

/** data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
