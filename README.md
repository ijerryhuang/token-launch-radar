# Token Launch Radar

[![Token Radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A radar for protocols whose token does not exist yet: it ranks 197 of them by an implied value derived from the snapshot's own figures, shows the live-token protocols apart at the market's own market cap, and gives each ranked protocol a ten-step farm plan with costs, times and a costed verdict.

## Model: radar-7

radar-7 changes the value itself. Earlier versions multiplied TVL by a category median and assumed every ranked protocol would launch (P = 1), which put the board's total at $2.96B — about 5.5× the scale of the strongest comparable board. radar-7 fits what the snapshot actually supports and prices the launch itself:

```
fitted    = exp(6.9646 + 0.5223 × ln TVL)          — OLS log-log size curve, fitted at run time
implied   = fitted × growth × maturity × odds
            growth = 1.0, maturity = 1.0           — both rejected by the holdout table, see below
            odds   = P(the protocol ever launches), fitted from the dated launch record
```

### The size curve

On the 128 live-token comparables with a positive market cap, log(mcap) on log(TVL) fits at intercept 6.9646, slope 0.5223, R² 0.1939. The slope is sublinear: a protocol ten times larger is worth about 3.3× as much, not 10×. The curve beats a constant-multiple baseline (predict TVL × the overall median ratio 0.2138) on both holdout gates — median log error 1.2234 vs 1.6233 leave-one-out and 1.1015 vs 1.6665 walk-forward — so it is the board's value base. The category median multiple is kept only as a对照 value on each row (`category_multiple`, shrunk toward the overall median with prior weight 4, clamped to [0.05, 0.60]); it sets no row's value. Across the 47 categories in the calibration panel the sources split 11 category / 11 shrunk / 25 fallback.

### Launch odds

Odds are fitted from the snapshot's own dated record — the 645 protocols with a `listed_at` date, of which 50.7% record a token. For a protocol, odds is the mean of its age bucket's launch rate and its category's launch rate inside that bucket, with the cell shrunk toward the bucket rate when it holds fewer than 5 protocols, clamped to [0.05, 0.95]. Age buckets are <180, 180–364, 365–729, 730–1459 and ≥1460 days; the bucket launch rates run 0.264, 0.397, 0.383, 0.640, 0.797 from youngest to oldest — older protocols are far more likely to have launched. Unknown age falls back to the overall rate and the category's overall rate. Leave-one-out Brier score is 0.2182 against a constant-rate baseline of 0.2500 (n = 645). On the board, odds run 0.106–0.774 with median 0.334. Adding odds re-ranks the board: high-odds protocols float up (Polymarket International, odds 0.638, and Lightning Network, odds 0.704, enter the top ten) and the total falls to $818,234,897. The top five are Sentora Curator ($22,885,142), Steakhouse Financial ($22,869,516), USDD ($19,550,932), Veda ($19,529,775) and Polymarket International ($18,683,876).

### The holdout table

Every candidate is tested the same way — median absolute log error predicting live market caps, leave-one-out and walk-forward (train on the older half by listing date, test on the newer half) — and kept only if it beats the size curve alone on **both** gates. The table is computed at run time and shipped in `data.js` (`calibration.holdout`):

| Candidate | LOO | Walk-forward | Verdict |
| --- | --- | --- | --- |
| size curve (OLS log-log) | 1.2234 | 1.1015 | keep |
| growth (fixed +0.5 multiplier) | 1.2244 | 1.1084 | reject |
| age (maturity, v5 form) | 1.2363 | 1.0715 | reject |
| chain count (log chains) | 1.3356 | 1.0735 | reject |
| category effect (shrunk median multiple) | 1.5539 | 1.6456 | reject |
| odds as value multiplier | 1.2952 | 1.2758 | reject |
| placebo (another protocol's growth) | 1.2365 | 1.0926 | reject |

Growth, age and chain count each win at most one gate — growth and age pass walk-forward but fail leave-one-out — so under the two-gate rule none of them is applied: `growth_weight` is 0 and maturity is flat at 1.0, and the formula above carries them at exactly 1.0. The placebo is the control that justifies the rule: another protocol's growth, seven slugs on in slug order, moves the error about as much as the protocol's own growth (1.2365 LOO, 1.0926 WF) — at this size the growth signal is noise, and a single walk-forward win is not evidence. The odds row tests odds as a *value* multiplier for live protocols and rejects it, correctly: a live protocol has already launched, so multiplying its value by a launch probability under-predicts. Odds is kept only as a launch probability, on its Brier evidence above — a different claim, tested a different way.

### Value intervals

Each row carries a 90% interval from the size curve's residual quantiles (5th/95th): the fitted value times 0.0338 at the low end and 23.0656 at the high end. The interval is wide because the fit is loose (residual SD 2.08 in log space) — the board says so rather than hiding it. Leave-one-out coverage is 0.8906 (114 of 128 comparables fall inside their interval), reported in `calibration.interval_coverage`.

### The farm verdict

Each row is priced under one stated scenario: the airdrop pool is 10% of the implied value; an active farmer's points are worth 25× a passive deposit; the cost is 8 main-chain gas transactions plus 2 hours at $10 an hour. With D the row's farm capital (TVL ≥ $5B: $250; ≥ $1B: $150; ≥ $100M: $100; else $50):

```
gross = 0.10 × implied × (25 × D) / (TVL + 25 × D)
cost  = 8 × gas(main chain) + 2 × $10        — Ethereum $9, Arbitrum/Optimism/Base $1.25, Solana $0.05, other $3
net   = gross − cost;  per_hour = net / 2
WORTH IT  per_hour ≥ $15 and net > 0 · MARGINAL  net > 0 · SKIP  net ≤ 0
```

The verdict is honest about the new, smaller values: **0 rows are WORTH IT, 11 are MARGINAL, 186 are SKIP**. The board's top row is not worth farming — Sentora Curator's gross is $3.11 against $92 of cost (net −$88.89), because $150 of capital is a rounding error inside a $2.76B pool. The best row on the board, manifest-trade, nets $24.31 ($12.16 an hour) and still falls short of the $15-an-hour bar. The detail view shows the gross / cost / net breakdown for every row, so the verdict can be checked, not just trusted.

### The 758-protocol ledger

Every protocol in the snapshot is accounted for in exactly one group (`ledger` in `data.js`):

| Group | Count | Reason |
| --- | --- | --- |
| Ranked watchlist | 40 | Pre-token, at or above the $50M floor, and eligible: the 40 the snapshot itself names. |
| Ranked early | 157 | Pre-token and eligible but not named on the snapshot's watchlist: the early radar, ranked by the same value. |
| Pre-token excluded | 145 | Pre-token but a bridge, liquid (re)staking product, Restaked BTC, CEX, versioned pool, wrapped token, exchange product, or wrapped/staked name. |
| Token trades priced comp | 128 | Live token with a positive market cap: the comparables the size curve is fitted on, shown apart at market value. |
| Token recorded no usable cap | 288 | Live token recorded but with no market cap, or a zero or negative one: no usable price, so not a comparable. |

The board's 197 rows are the 342 pre-token protocols minus the 145 excluded: 129 by category (Bridge 28, Canonical Bridge 15, Cross Chain Bridge 1, Liquid Staking 38, Liquid Restaking 3, Restaked BTC 2, CEX 42), 11 more by a version marker, and 5 more by a wrapped / staked / staking word. The wrapped-token rule (1 hit: WBTC) and the exchange-name rule (14 hits) fire on this snapshot but add no row beyond the other rules; all five rules are implemented in full and each is asserted live to hit at least once, so a dead pattern is caught rather than silently dropped. The run refuses a snapshot whose counts moved (342 / 145 / 197), so a changed exclusion rule is caught instead of silently re-ranking a different board. The 24 largest live-token protocols are shown apart with their real market caps. No protocol name is ever special-cased.

## Farm plans

Each row carries ten steps generated from the protocol's own record (category, chains, TVL, age, 7-day change), in `dashboard/farm.js`, shared by the Node model and the dashboard page: a fresh wallet, the on-ramp, the setup action for its family, three weekly actions whose advice follows the 7-day trend (rising TVL allows a small top-up, falling TVL means adding no new funds, flat TVL means hold), a mid-hold review, the claim step, the extend-or-unwind decision, and a ledger step totalling capital, gas and time. Every step opens with `[D{n} · ${cost} · {time} · {tx} tx]`; the ledger counts 2 setup transactions plus 1 a week for the hold, every transaction at the protocol's main-chain gas price. Gas is one per-chain figure everywhere — ETH $9, L2 $1.25, Solana $0.05, anything else $3 a transaction — so the weekly steps, the ledger total and the farm verdict always agree.

## Run it

Node 22, standard library only, no network:

```sh
node main.ts --input /input/snapshot.json --output /output
```

With a local snapshot:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

The run writes `board.json` and `data.js` to the output directory and copies `dashboard/` and `screenshots/` there when they exist. Running it twice on the same snapshot writes byte-identical output. The dashboard page and its screenshots are built separately; until they land, the run skips `dossier.json` with a warning (the dossier needs a dashboard and at least one screenshot), and the board gates that do not need them — `board_file`, `sorted_by_value`, `coverage`, `farm_steps` — all pass on the model output alone.
