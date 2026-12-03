// The farm plan and the farm economics for the token radar (radar-8).
//
// One file, two readers. The Node model loads it with createRequire (main.ts) and the dashboard
// page loads it as an ES module or as a classic script (then it is window.TokenRadarFarm). No
// network, no state: every function below is pure arithmetic on the protocol record and the
// scenario it is given.
//
// The scenario (FARM_DEFAULTS) is the board's stated deal, and the page's controls move it:
//   - the airdrop pool is `dropShare` of the protocol's implied value (default 3.5%);
//   - an active farmer's points are worth `pointMultiple` (25x) a passive deposit, so a ticket of
//     D behaves like 25 x D of passive TVL inside the pool;
//   - the cost is the gas of the plan's transactions plus `hourlyUsd` an hour of work.
// The default ticket is $1,000 at a 3.5% pool share. Earlier versions tiered the ticket by TVL
// ($50-$250), which made every verdict SKIP: a $150 ticket is a rounding error inside a
// billion-dollar pool. The other extreme fails too: at a $10,000 ticket and a 10% pool share
// every one of the 197 rows is WORTH IT, so the verdict column cannot discriminate at all.
// The $1K / 3.5% default is the conservative end of the controls and the only corner measured
// that spreads the board — 118 WORTH IT, 31 MARGINAL, 48 SKIP — so the verdict column says
// something at the default instead of rubber-stamping every row. The page still lets the
// reader try $1K / $5K / $10K / $25K and 3.5% / 7% / 10% / 14% and watch the verdict move.
//
// How the cost is built, so the steps, the ledger and the verdict always agree:
//   - 2 setup transactions (on-ramp, then the position itself);
//   - 1 transaction a week for the hold: weeks = ceil(holdDays / 7), default 42 days = 6 weeks;
//   - hours = 1 + weeks / 6: half an hour of setup, ten minutes a weekly action, half an hour
//     of review, claim and ledger. At the default hold that is exactly 2 hours and 8 transactions,
//     so cost = 8 x gas(main chain) + 2 x $10, the figure the README states.
// A longer hold adds one gas transaction and ten minutes a week, so the verdict moves with it.

// ------------------------------------------------------------------ the scenario

export const FARM_DEFAULTS = {
  /** The ticket the board's verdicts are priced at, in dollars. */
  depositUsd: 1_000,
  /** The airdrop pool as a share of implied value. The page offers 3.5% / 7% / 10% / 14%. */
  dropShare: 0.035,
  /** An active farmer's points are worth this many times a passive deposit. */
  pointMultiple: 25,
  /** The default hold, in days: six weekly actions. */
  holdDays: 42,
  /** The value of an hour of the farmer's time, in dollars. */
  hourlyUsd: 10,
  /** Main-chain gas for one transaction, in dollars. Anything unlisted pays the "other" price. */
  gasUsd: { Ethereum: 9, Arbitrum: 1.25, Optimism: 1.25, Base: 1.25, Solana: 0.05, other: 3 },
  /** The ticket sizes the page offers. */
  depositOptionsUsd: [1000, 5000, 10_000, 25_000],
  /** The pool shares the page offers. */
  dropShareOptions: [0.035, 0.07, 0.1, 0.14],
  /** The holds the page offers, in days. */
  holdDaysOptions: [14, 30, 42, 90],
  /** WORTH IT needs this many dollars an hour, and a positive net. */
  worthItPerHourUsd: 15,
};

// ------------------------------------------------------------------ small helpers

/** A dollar amount as the reader sees it: $9, $1.25, $10,000, $72.50. */
export function money(n) {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** Hours as the reader sees them: 2 hours, 1.8 hours. */
export function hoursText(hours) {
  const h = Math.round(hours * 10) / 10;
  return `${h} hour${h === 1 ? '' : 's'}`;
}

const round2 = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 1e4) / 1e4;

/** The chain a protocol's farm runs on: the first chain it names, or 'other'. */
export function chainOf(protocol) {
  const chains = Array.isArray(protocol.chains) ? protocol.chains : [];
  return chains.length > 0 ? chains[0] : 'other';
}

/** One transaction's gas on a chain, in dollars. */
export function gasPerTx(chain) {
  const table = FARM_DEFAULTS.gasUsd;
  return Object.prototype.hasOwnProperty.call(table, chain) ? table[chain] : table.other;
}

/**
 * The ticket for a farm position. v7 does not tier capital by TVL: the scenario's deposit is the
 * ticket, whatever the protocol's size, so a small protocol and a large one are priced on the
 * same footing and the verdict compares protocols, not ticket sizes.
 */
export function capitalFor(_protocol, depositUsd = FARM_DEFAULTS.depositUsd) {
  return depositUsd;
}

// ------------------------------------------------------------------ the economics

/**
 * The farm economics of one protocol under one scenario.
 *
 *   gross   = dropShare x implied x (pointMultiple x D) / (TVL + pointMultiple x D)
 *   cost    = (2 + weeks) x gas(main chain) + (1 + weeks / 6) x $10
 *   net     = gross - cost;  perHour = net / hours
 *   verdict = WORTH IT when perHour >= $15 and net > 0; MARGINAL when net > 0; else SKIP.
 *
 * `tvlUsd` and `impliedUsd` come from the snapshot and the model; `chain` is the protocol's main
 * chain. Every field is returned so the page can recompute the verdict live when a control moves.
 */
export function farmEconomics(args) {
  const depositUsd = args.depositUsd ?? FARM_DEFAULTS.depositUsd;
  const dropShare = args.dropShare ?? FARM_DEFAULTS.dropShare;
  const holdDays = args.holdDays ?? FARM_DEFAULTS.holdDays;
  const weeks = Math.max(1, Math.ceil(holdDays / 7));
  const tx = 2 + weeks;
  const hours = 1 + weeks / 6;
  const gas = gasPerTx(args.chain);
  const cost = tx * gas + hours * FARM_DEFAULTS.hourlyUsd;
  const weight = (FARM_DEFAULTS.pointMultiple * depositUsd) / (args.tvlUsd + FARM_DEFAULTS.pointMultiple * depositUsd);
  const gross = dropShare * args.impliedUsd * weight;
  const net = gross - cost;
  const perHour = net / hours;
  const verdict = perHour >= FARM_DEFAULTS.worthItPerHourUsd && net > 0 ? 'WORTH IT' : net > 0 ? 'MARGINAL' : 'SKIP';
  return {
    depositUsd,
    dropShare,
    holdDays,
    weeks,
    tx,
    hours: round2(hours),
    gasPerTx: gas,
    cost: round2(cost),
    gross: round2(gross),
    net: round2(net),
    perHour: round2(perHour),
    verdict,
  };
}

/**
 * The pool share at which this farm breaks even (net = 0) under the scenario's ticket and hold:
 * the cost divided by the gross a 100% pool share would pay. Above 1 the farm cannot pay even
 * if the whole pool went to one farmer; below the default 3.5% the default verdict is positive.
 */
export function breakEvenDropShare(args) {
  const econ = farmEconomics(args);
  const weight =
    (FARM_DEFAULTS.pointMultiple * econ.depositUsd) / (args.tvlUsd + FARM_DEFAULTS.pointMultiple * econ.depositUsd);
  const fullPool = args.impliedUsd * weight;
  if (!(fullPool > 0)) return null;
  return round4(econ.cost / fullPool);
}

// ------------------------------------------------------------------ the ten steps

/** Which way the protocol's TVL moved over seven days: rising, falling, or flat. */
function trendOf(change7d) {
  if (typeof change7d !== 'number' || !Number.isFinite(change7d)) return 'flat';
  if (change7d > 2) return 'rising';
  if (change7d < -2) return 'falling';
  return 'flat';
}

/** The weekly advice for a trend: rising TVL allows a small top-up, falling TVL means no new funds. */
function trendAdvice(trend) {
  if (trend === 'rising') return 'TVL is rising over the last seven days, so a small top-up is defensible if you were already going to add.';
  if (trend === 'falling') return 'TVL is falling over the last seven days, so add no new funds this week; keep the position you have.';
  return 'TVL is roughly flat over the last seven days, so hold what you have and add nothing.';
}

/** The setup action for a protocol's family, in the words a farmer can follow. */
function actionFor(protocol, capital, chain) {
  const c = (protocol.category ?? '').toLowerCase();
  const name = protocol.name;
  const dep = money(capital);
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('borrow'))
    return `Lend ${dep} of USDC through ${name} on ${chain} and leave the deposit in place so the position keeps accruing.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('farm'))
    return `Provide ${dep} of liquidity to ${name}'s main pool on ${chain} and leave the position in place.`;
  if (c.includes('bridge'))
    return `Bridge ${dep} of USDC to ${chain} through ${name}, then use the bridged funds inside its app.`;
  if (c.includes('stak') || c.includes('restak'))
    return `Stake ${dep} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option'))
    return `Deposit ${dep} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction'))
    return `Fund ${dep} on ${name} and place one market position.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault'))
    return `Deposit ${dep} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable'))
    return `Mint or deposit ${dep} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa'))
    return `Mint ${dep} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance'))
    return `Buy ${dep} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit ${dep} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** Split `weeks` weekly actions over the three weekly steps as evenly as possible. */
function splitWeeks(weeks) {
  const base = Math.floor(weeks / 3);
  const rem = weeks % 3;
  return [base + (rem > 0 ? 1 : 0), base + (rem > 1 ? 1 : 0), base];
}

/**
 * One protocol's ten-step farm plan. Each step opens with [D{n} · $cost · time · tx tx], and the
 * tenth step is the ledger: total capital, total gas, total time and the transaction count.
 *
 * The steps follow the protocol's own record (category, chains, age, seven-day trend) and the
 * scenario in `opts` ({ depositUsd, dropShare, holdDays }); the page re-runs this function when
 * a control moves, so the plan and the verdict move together. `protocol` carries slug, name,
 * category, chains and tvl_usd; `ageDays` may be null; `change7d` may be null.
 */
export function farmSteps(protocol, ageDays, change7d, opts = {}) {
  const depositUsd = opts.depositUsd ?? FARM_DEFAULTS.depositUsd;
  const dropShare = opts.dropShare ?? FARM_DEFAULTS.dropShare;
  const holdDays = opts.holdDays ?? FARM_DEFAULTS.holdDays;
  const chain = chainOf(protocol);
  const gas = gasPerTx(chain);
  const capital = capitalFor(protocol, depositUsd);
  const trend = trendOf(change7d);
  // The verdict and the gross need the protocol's implied value, which the Node model and the
  // page both have; when a caller does not pass it, the plan still states the cost side and the
  // decision and ledger steps stay generic instead of inventing a verdict.
  const hasValue = typeof opts.impliedUsd === 'number' && Number.isFinite(opts.impliedUsd) && opts.impliedUsd > 0;
  const econ = hasValue
    ? farmEconomics({ tvlUsd: protocol.tvl_usd, impliedUsd: opts.impliedUsd, chain, depositUsd, dropShare, holdDays })
    : null;
  const weeks = Math.max(1, Math.ceil(holdDays / 7));
  const txTotal = 2 + weeks;
  const hoursTotal = 1 + weeks / 6;
  const weekly = splitWeeks(weeks);
  const holdText = ageDays === null ? 'an unknown listing age' : ageDays < 180 ? 'a listing under six months old' : ageDays < 365 ? 'a listing under a year old' : 'a listing over a year old';

  const label = (n, cost, time, tx) => `[D${n} · ${money(cost)} · ${time} · ${tx} tx]`;
  const weeklyStep = (n, count, text) => {
    if (count === 0) return `${label(n, 0, '10 min', 0)} Check the position and the points page; no transaction is due this week. ${trendAdvice(trend)}`;
    const plural = count === 1 ? 'one qualifying action' : `${count} qualifying actions`;
    return `${label(n, count * gas, `${count * 10} min`, count)} ${text} ${trendAdvice(trend)}`;
  };
  const verdictNote =
    econ === null
      ? `Judge the hold by the row's verdict and net at your ticket, not by the size of the position.`
      : econ.verdict === 'WORTH IT'
        ? `At this ticket the plan pays ${money(econ.net)} (${money(econ.perHour)} an hour), so extending the hold is defensible.`
        : econ.verdict === 'MARGINAL'
          ? `At this ticket the plan pays ${money(econ.net)} (${money(econ.perHour)} an hour) — barely. Extend only if you already use the protocol.`
          : `At this ticket the plan loses ${money(-econ.net)} (${money(econ.perHour)} an hour), so unwind unless you use the protocol anyway.`;
  const ledgerNote =
    econ === null
      ? `Ledger: ${money(capital)} of capital in the position; ${txTotal} transactions at ${money(gas)} gas on ${chain} come to ${money(txTotal * gas)} of gas; about ${hoursText(hoursTotal)} of work in total.`
      : `Ledger: ${money(capital)} of capital in the position; ${econ.tx} transactions at ${money(gas)} gas on ${chain} come to ${money(econ.tx * gas)} of gas; about ${hoursText(econ.hours)} of work in total. At the ${money(depositUsd)} ticket and a ${(dropShare * 100).toFixed(1)}% pool share the plan grosses ${money(econ.gross)} and nets ${money(econ.net)} — verdict: ${econ.verdict}.`;

  return [
    `${label(1, 0, '5 min', 0)} Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline. This is ${protocol.name} on ${chain}, ${holdText}.`,
    `${label(2, gas, '10 min', 1)} Move ${money(capital)} to ${chain} for the position — buy it there or bridge it in — and confirm the full amount arrived before you deposit.`,
    `${label(3, gas, '15 min', 1)} ${actionFor(protocol, capital, chain)}`,
    weeklyStep(4, weekly[0], `Make ${weekly[0] === 1 ? 'one qualifying action' : 'the first qualifying actions'} — a deposit, a borrow, a swap or a vote — and record the transaction.`),
    weeklyStep(5, weekly[1], `Make the next qualifying actions and check that the earlier ones still show on the protocol's activity or points page.`),
    weeklyStep(6, weekly[2], `Make the last qualifying actions of the hold, then leave the position alone so the activity spans more than one snapshot.`),
    `${label(7, 0, '10 min', 0)} Mid-hold review: open the protocol's own points or rewards page and confirm the position is counted. If a step is missing, do it now rather than at the end.`,
    `${label(8, 0, '10 min', 0)} Before you withdraw, check the claim only on the protocol's own page and only from the link it publishes. Never pay to claim, and never follow a claim link from a message.`,
    `${label(9, 0, '5 min', 0)} Decide: extend the hold or unwind it. ${verdictNote}`,
    `${label(10, 0, '5 min', 0)} ${ledgerNote}`,
  ];
}

// A classic-script load exposes the same functions on window.
if (typeof globalThis !== 'undefined') {
  globalThis.TokenRadarFarm = {
    FARM_DEFAULTS,
    money,
    hoursText,
    chainOf,
    gasPerTx,
    capitalFor,
    farmEconomics,
    breakEvenDropShare,
    farmSteps,
  };
}
