# Token Launch Radar

[![Token Radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A radar for protocols whose token does not exist yet: it ranks 197 of them by an implied value derived from the snapshot's own figures, shows the live-token protocols apart at the market's own market cap, and gives each ranked protocol a ten-step farm plan with costs, times and a costed verdict.

## Model: radar-8

radar-8 keeps v6's value base and replaces its launch odds with the winner of a four-way shootout run on the snapshot's own dated launch record:

```
fitted    = exp(6.9646 + 0.5223 × ln TVL)          — OLS log-log size curve, fitted at run time
implied   = fitted × odds
            growth = 1.0, maturity = 1.0           — both rejected by the holdout table, see below
            odds   = P(the protocol ever launches), blend of a cohort table and a logistic fit
```

### The size curve

On the 128 live-token comparables with a positive market cap, log(mcap) on log(TVL) fits at intercept 6.9646, slope 0.5223, R² 0.1939. The slope is sublinear: a protocol ten times larger is worth about 3.3× as much, not 10×. The curve beats a constant-multiple baseline (predict TVL × the overall median ratio 0.2138) on both holdout gates — median log error 1.2234 vs 1.6233 leave-one-out and 1.1015 vs 1.6665 walk-forward — so it is the board's value base. The category median multiple is kept only as a reference value on each row (`category_multiple`, shrunk toward the overall median with prior weight 4, clamped to [0.05, 0.60]); it sets no row's value. Across the 197 board rows the sources split 76 category / 103 shrunk / 18 fallback.

### Launch odds: four candidates, one winner

Odds are fitted from the snapshot's own dated record — the 645 protocols with a `listed_at` date, of which 50.7% record a token. Four candidates were run under one protocol (leave-one-out Brier score, each candidate refitted without the scored protocol) and only the winner enters the model. The selection is made on the 595 non-CEX dated protocols, because odds are only ever applied to non-CEX rows; the all-645 figures are alongside for comparison with the earlier baseline.

| Candidate | LOO Brier, non-CEX (n=595) | LOO Brier, all (n=645) |
| --- | --- | --- |
| (a) cohort table, CEX excluded from the fit | 0.2139 | 0.2216 |
| (b) cohort table × logistic, half and half | **0.2103** | 0.2122 |
| (c) pure logistic regression (ridge λ=3) | 0.2129 | 0.2117 |
| (d) survival-conditional odds | 0.3958 | 0.3961 |
| baseline: cohort table with CEX in the fit (v6's method; v6 reported 0.2182, re-run here 0.2159) | 0.2143 | 0.2159 |
| constant rate | 0.2492 | 0.2500 |

The winner is **(b) the blend**. It beats the v6 baseline on the population the odds serve (0.2103 vs 0.2143) and beats every other candidate there. The margin over the pure logistic is small, and on the all-645 sample the logistic edges the blend by 0.0005 — a tie; the blend is taken because it wins where the odds are actually used and because averaging two good methods is the more robust choice. Excluding CEX from the cohort fit alone (a) does not help on the full sample (0.2216 vs 0.2159) and only ties the baseline on the non-CEX subset.

The two components:

- **Cohort table.** Age buckets <180, 180–364, 365–729, 730–1459 and ≥1460 days; on the non-CEX dated sample the bucket launch rates run 0.267, 0.415, 0.395, 0.678, 0.851 from youngest to oldest — older protocols are far more likely to have launched. A protocol's table odds are the mean of its bucket rate and its (bucket × category) cell rate, the cell shrunk toward the bucket rate when it holds fewer than 5 protocols, clamped to [0.05, 0.95]. Unknown age falls back to the mean of the overall rate and the category's overall rate.
- **Logistic regression.** logit(p) = −3.943 + 0.635 × ln(age in days + 1) + 0.000 × [age unknown] + category effect, ridge λ=3 (not on the intercept), fitted by IRLS. The missing-age coefficient is 0.000 because no dated protocol lacks an age, so the ridge leaves it unidentified; an unknown-age row is scored at the median age (677 days). The ridge was picked by its own leave-one-out sweep: λ=1 gives 0.2131, λ=3 gives 0.2117, λ=10 gives 0.2138, λ=30 gives 0.2200, λ=100 gives 0.2290, λ=300 gives 0.2376 (all-645). The flat region λ=1–10 sits within 0.002, so the choice is not knife-edge.

The survival candidate (d) answers a different question — P(launches eventually | no token so far), from (F∞ − F(age)) / (1 − F(age)) with F∞ the oldest bucket's rate — and it loses badly against the has-a-token-now target (0.3961): a young protocol that has not launched yet is usually just young, not doomed, and the conditional transform over-predicts it. It is reported, not used.

On the board, odds run 0.1332–0.8115 with median 0.4052. The new odds re-rank the board against v6: the top five are Steakhouse Financial ($24,990,461), USDD ($23,659,888), Sentora Curator ($23,363,072), Veda ($22,920,437) and Polymarket International ($20,787,709), and the board total is $907,379,398 (v6's blend-free board was $818,234,897).

### The holdout table

Every candidate is tested the same way — median absolute log error predicting live market caps, leave-one-out and walk-forward (train on the older half by listing date, test on the newer half; 95 dated comparables, 47 train / 48 test) — and kept only if it beats the size curve alone on **both** gates. The table is computed at run time and shipped in `data.js` (`calibration.holdout`):

| Candidate | LOO | Walk-forward | Verdict |
| --- | --- | --- | --- |
| size curve (OLS log-log) | 1.2234 (×3.40) | 1.1015 (×3.01) | keep |
| growth (fixed +0.5 multiplier) | 1.2244 (×3.40) | 1.1084 (×3.03) | reject |
| age (maturity, starter form) | 1.2228 (×3.40) | 1.1047 (×3.02) | reject |
| chain count (log chains) | 1.3356 (×3.80) | 1.0735 (×2.93) | reject |
| category effect (shrunk median multiple) | 1.6138 (×5.02) | 1.6243 (×5.08) | reject |
| flat constant multiple | 1.6233 (×5.07) | 1.6665 (×5.29) | reference |

Growth, age and chain count each win at most one gate — age passes leave-one-out by 0.0006 and fails walk-forward, chain count passes walk-forward and fails leave-one-out — so under the two-gate rule none of them is applied: `growth_weight` is 0 and maturity is flat at 1.0, and the formula above carries them at exactly 1.0. The miss is reported as a multiple (×) next to the log error everywhere: a median |log error| of 1.2234 means the typical prediction is off by a factor of 3.40.

### Value intervals

Each row carries a 90% interval from the size curve's leave-one-out residual quantiles (5th/95th): the row's implied value times 0.0325 at the low end and 23.8327 at the high end. The interval is wide because the fit is loose (residual SD 2.09 in log space) — the board says so rather than hiding it. Leave-one-out coverage is 0.8906 (114 of 128 comparables fall inside their interval). The 50% interval is ×0.3060–×4.1966 with coverage 0.5000 (64 of 128). Both are reported in `calibration.interval`, and each row's interval is its own implied value times the multipliers.

### The farm verdict

Each row is priced under one stated scenario: the airdrop pool is 3.5% of the implied value; an active farmer's points are worth 25× a passive deposit; the cost is 8 main-chain gas transactions plus 2 hours at $10 an hour. With D the scenario deposit ($1,000 by default):

```
gross = 0.035 × implied × (25 × D) / (TVL + 25 × D)
cost  = 8 × gas(main chain) + 2 × $10        — Ethereum $9, Arbitrum/Optimism/Base $1.25, Solana $0.05, other $3
net   = gross − cost;  per_hour = net / 2
WORTH IT  per_hour ≥ $15 and net > 0 · MARGINAL  net > 0 · SKIP  net ≤ 0
```

The default is the conservative end of the controls: a $1,000 ticket and a 3.5% pool share. It was chosen because the two obvious defaults both fail to discriminate. v6 tiered the ticket by TVL ($50–$250), which made every verdict SKIP, because a $150 ticket is a rounding error inside a billion-dollar pool. The other extreme fails the other way: at a $10,000 ticket and a 10% pool share **197 rows are WORTH IT, 0 MARGINAL, 0 SKIP** — the verdict column rubber-stamps the whole board. At the $1,000 / 3.5% default the verdicts actually spread: **118 WORTH IT, 31 MARGINAL, 48 SKIP**. The smallest net on the board is −$84.59 and the smallest gross $7.41, both Sentora Curator — its TVL is large next to its implied value, so a $1,000 ticket is a small weight inside its pool — and the board's #1, Steakhouse Financial, is itself SKIP at the default. The weakest WORTH IT row is Firelight at $30.94 net ($15.47 an hour), just above the $15 bar. The page lets the reader move the ticket ($1K/$5K/$10K/$25K), the pool share (3.5%/7%/10%/14%) and the hold (14/30/42/90 days), and every combination genuinely recomputes the verdict:

| Scenario | WORTH IT | MARGINAL | SKIP |
| --- | --- | --- | --- |
| $1K ticket, 3.5% pool (default) | 118 | 31 | 48 |
| $10K ticket, 10% pool | 197 | 0 | 0 |
| $5K ticket, 10% pool | 195 | 2 | 0 |
| $10K ticket, 3.5% pool | 195 | 0 | 2 |
| $1K ticket, 10% pool | 175 | 12 | 10 |

A longer hold adds one gas transaction and ten minutes a week (2 setup transactions plus 1 a week, hours = 1 + weeks/6), so the hold control moves the cost and the verdict too. Each row also carries its break-even pool share — the share at which its net is exactly zero at the default ticket — so the reader can see how much headroom the verdict has. The detail view shows the gross / cost / net breakdown for every row, so the verdict can be checked, not just trusted.

### The 758-protocol ledger

Every protocol in the snapshot is accounted for in exactly one group (`ledger` in `data.js`):

| Group | Count | Reason |
| --- | --- | --- |
| Ranked watchlist | 40 | Pre-token, at or above the $50M floor, and eligible: the 40 the snapshot itself names. |
| Ranked early | 157 | Pre-token and eligible but not named on the snapshot's watchlist: the early radar, ranked by the same value. |
| Pre-token excluded | 145 | Pre-token but a bridge, liquid (re)staking product, Restaked BTC, CEX, versioned pool, wrapped token, exchange product, or wrapped/staked name. |
| Token trades priced comp | 128 | Live token with a positive market cap: the comparables the size curve is fitted on, shown apart at market value. |
| Token recorded no usable cap | 288 | Live token recorded but with no market cap, or a zero or negative one: no usable price, so not a comparable. |

The 145 excluded split as bridge 44 (Bridge 28, Canonical Bridge 15, Cross Chain Bridge 1), liquid (re)staking 43 (Liquid Staking 38, Liquid Restaking 3, Restaked BTC 2), exchange 42 (CEX), versioned 11, wrapped 5 (wrapped / staked / staking word). The wrapped-token rule (WBTC, USDT0, …) and the exchange-name rule (Binance, Coinbase, …) each fire on this snapshot but add no row beyond the other rules; all five rules are implemented in full and each is asserted live to fire at least once, so a dead pattern is caught rather than silently dropped. Circle Gateway (Cross Chain Bridge, $65,310,531) is excluded with the bridges. The run refuses a snapshot whose counts moved (342 / 145 / 197), so a changed exclusion rule is caught instead of silently re-ranking a different board. The 24 largest live-token protocols are shown apart with their real market caps. No protocol name is ever special-cased.

Never ranked, though no token is on record — the largest excluded pre-token protocols, with TVL:

| Protocol | Category | TVL |
| --- | --- | --- |
| Bybit | CEX | $13,824,458,555 |
| Bitfinex | CEX | $12,570,924,793 |
| Robinhood | CEX | $12,173,647,267 |
| WBTC | Bridge | $7,908,800,359 |
| Binance staked ETH | Liquid Staking | $7,448,338,841 |
| Coinbase Bridge | Bridge | $7,230,430,318 |
| Bitget | CEX | $5,514,291,040 |
| Binance Bitcoin | Bridge | $4,658,084,203 |
| Gemini | CEX | $4,508,154,485 |
| Bitstamp | CEX | $3,846,689,048 |

## Farm plans

Each row carries ten steps generated from the protocol's own record (category, chains, TVL, age, 7-day change) and the scenario, in `dashboard/farm.js`, shared by the Node model and the dashboard page: a fresh wallet, the on-ramp, the setup action for its family, three weekly actions whose advice follows the 7-day trend (rising TVL allows a small top-up, falling TVL means adding no new funds, flat TVL means hold), a mid-hold review, the claim step, the extend-or-unwind decision, and a ledger step totalling capital, gas and time. Every step opens with `[D{n} · ${cost} · {time} · {tx} tx]`; the ledger counts 2 setup transactions plus 1 a week for the hold, every transaction at the protocol's main-chain gas price. Gas is one per-chain figure everywhere — ETH $9, L2 $1.25, Solana $0.05, anything else $3 a transaction — so the weekly steps, the ledger total and the farm verdict always agree. The page re-runs `farmSteps` when a scenario control moves, so the plan and the verdict move together.

## Detail data

Each row in `data.js` also carries, precomputed for the detail view:

- `peers`: the same category's top 3 live comparables by market cap, each with the row's fitted and implied value recomputed from the size curve refitted without that peer. 95 rows have 3 peers, 37 have 2, 47 have 1, 18 have none (their category has no priced comparable).
- `sensitivity`: TVL ±25% (new value and new rank each way), 7-day growth ±10 points, and one more year of age. Growth and age carry a factor of exactly 1.0 — both were rejected by the holdout table — so those three rows report the unchanged value and rank rather than inventing a move.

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
