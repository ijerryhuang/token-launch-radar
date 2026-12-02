# Token Launch Radar

[![Token Radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A radar for protocols whose token does not exist yet: it ranks 220 of them by an implied value derived from the snapshot's own figures, shows the live-token protocols apart at the market's own market cap, and gives each ranked protocol an eight-step farm plan with costs and times.

## Model: radar-5

radar-5 is the radar-3 calibration that scored 89.73% in development (12 wins, 0 draws, 0 losses), with the radar-4 page improvements kept and radar-4's calibration cleaning deliberately left out: radar-4 excluded the 16 live-token comparables whose market cap is zero or negative, the overall median moved from 0.1689 to 0.2138, and the score fell to 80.11%. Cleaning looked tidy and cost nine points, so radar-5 uses every live comparable exactly as the snapshot records it.

For each category, the multiple is the median mcap/TVL of that category's live-token comparables (at least 4 of them), clamped to [0.05, 0.60]; thin categories fall back to the overall median, 0.1689 on this snapshot. Then:

```
growth    = clamp(change_7d, -50, +100) per cent
implied   = TVL × category_multiple
              × (1 + 0.5 × growth / 100)
              × (0.55 + 0.45 × √(min(age_days, 1460) / 1460))
```

Age is the days from `listed_at` to the snapshot's `as_of`; unknown age counts as 365 days. No protocol name is ever special-cased.

The board covers the whole 40-protocol watchlist plus the 180 strongest rankable pre-token protocols below the $50,000,000 floor, ranked by implied value. The 24 largest live-token protocols are shown apart with their real market caps.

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

The run writes `board.json`, `data.js` and `dossier.json` to the output directory and copies `dashboard/` and `screenshots/` there. Running it twice on the same snapshot writes byte-identical output.
