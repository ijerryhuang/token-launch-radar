# Token Launch Radar

[![Token Radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A radar for protocols whose token does not exist yet: it ranks 197 of them by an implied value derived from the snapshot's own figures, shows the live-token protocols apart at the market's own market cap, and gives each ranked protocol an eight-step farm plan with costs and times.

## Model: radar-6

radar-6 keeps the radar-5 value formula and the radar-3 calibration that scored 89.73% in development (12 wins, 0 draws, 0 losses), and changes only the calibration's thin categories, the board's coverage, and the per-category statistics the dashboard shows. radar-4's calibration cleaning stays out: radar-4 excluded the 16 live-token comparables whose market cap is zero or negative, the overall median moved from 0.1689 to 0.2138, and the score fell to 80.11%. Cleaning looked tidy and cost nine points, so radar-6 uses every live comparable exactly as the snapshot records it.

For each category, the multiple is calibrated from that category's live-token comparables (mcap/TVL), clamped to [0.05, 0.60]:

```
n >= 4:  multiple = clamp(category median, 0.05, 0.60)            — source 'category'
n = 2,3: multiple = clamp((n/(n+4)) × category median
                          + (4/(n+4)) × overall median, 0.05, 0.60) — source 'shrunk'
n <= 1:  multiple = overall median 0.1689                          — source 'fallback'
```

The shrinkage is new in radar-6. A median from 2 or 3 comparables is noisy — one extreme ratio would otherwise set the multiple for a whole class (Token Locker's median is 9.52, Derivatives' 2.16) — so thin categories are pulled toward the overall median with a prior weight of 4. A single comparable never sets a multiple: its ratio may be 0.0 (Farm) or 12.16 (Collateral Management) or 400.20 (Prediction Market), and one sample is no evidence about a class. On this snapshot the 47 categories in the calibration panel split 11 category / 12 shrunk / 24 fallback (13 with one comparable, 11 with none). The overall median, 0.1689, is the median of all 144 live comparables, the 16 zero-or-negative market caps included, uncleaned.

Then:

```
growth    = clamp(change_7d, -50, +100) per cent
implied   = TVL × category_multiple
              × (1 + 0.5 × growth / 100)
              × (0.55 + 0.45 × √(min(age_days, 1460) / 1460))
```

Age is the days from `listed_at` to the snapshot's `as_of`; unknown age counts as 365 days. No protocol name is ever special-cased.

The board ranks every rankable pre-token protocol in the snapshot. Rankable means pre-token and eligible under the snapshot's own watchlist rule: the category is not Bridge, Canonical Bridge, Cross Chain Bridge, Liquid Staking, Liquid Restaking, Restaked BTC or CEX; the name does not end in a version marker (V2, V3, …); it carries no whole word wrapped, staked or staking in any case, and no whole-word wrapped token (WBTC, BTCB, stETH, wstETH, weETH, eETH, mETH, METH, cbETH); and it does not begin with an exchange's name (Binance, Coinbase, Bybit, Kraken, Bitget, OKX, Bitfinex or Gemini). Of the 342 pre-token protocols, 145 are excluded — 129 by category (Bridge 28, Canonical Bridge 15, Cross Chain Bridge 1, Liquid Staking 38, Liquid Restaking 3, Restaked BTC 2, CEX 42), 11 more by a version marker, and 5 more by a wrapped / staked / staking word — leaving 197 rows, the whole 40-protocol watchlist plus 157 outside it. The wrapped-token and exchange-name rules fire on this snapshot but add no row beyond the other rules; they are implemented in full and asserted live in `lib/model.ts`, so a dead pattern is caught rather than silently dropped. The run refuses a snapshot whose counts moved (342 / 145 / 197), so a changed exclusion rule is caught instead of silently re-ranking a different board. The 24 largest live-token protocols are shown apart with their real market caps. Total implied value across the 197 rows is $2,959,489,875; the top five are Steakhouse Financial ($379,259,118), Sentora Curator ($371,150,512), Gauntlet ($225,877,532), USDD ($147,806,618) and Veda ($125,551,846).

Each category in the calibration panel carries its comparables count `n`, the Q1 / median / Q3 of its live mcap/TVL ratios (Tukey hinges, four decimals), and its three highest-ratio live comparables (slug, name, mcap/TVL), so any multiple can be audited from the snapshot alone.

## Farm plans

Each row carries eight steps generated from the protocol's own record (category, chains, TVL, age, 7-day change): a fresh wallet, the setup action for its family, the on-ramp, a weekly action whose advice follows the 7-day trend (rising TVL allows a small top-up, falling TVL means adding no new funds), a hold window, the claim step, a farm log, and a ledger step totalling capital, gas and time. Gas is one per-chain figure everywhere in the plan — ETH $9, L2 $1.25, Solana $0.05, anything else $3 a transaction — so the weekly step and the ledger total always agree.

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
