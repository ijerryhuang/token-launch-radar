# Token Launch Radar

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for the [token-radar-01](https://make.fun/bounty/token-radar-01) bounty: it ranks the pre-token protocols in the sealed DefiLlama snapshot by implied token value, and gives each one a farm plan for earning a future launch.

## Model (radar-4)

Every board row is scored from the snapshot's own figures only — no protocol name is ever special-cased:

```
multiple   = calibrated multiple for the protocol's category (below)
growth     = clamp(change_7d, -50, +100) per cent
growthMult = 1 + (growth / 100) x 0.5
maturity   = 0.55 + 0.45 x sqrt(min(age_days, 1460) / 1460)   (age unknown: 365 days)
implied    = max(1, round(tvl_usd x multiple x growthMult x maturity))
```

Growth and maturity are kept as stated, not fitted: measured on the snapshot, the 7-day growth slope is −0.042 per point (r = −0.15, terciles non-monotone), the age slope is ≈ 0 (r = −0.01), and the size slope flips sign within categories (Lending +1.15, Dexs +1.79 vs RWA −1.40). None of the three carries a stable signal to fit, so the model does not fit them and adds no size term.

**Calibration.** A category's multiple is the median mcap/TVL of that category's comparable live protocols, clamped to [0.05, 0.60] when the category has at least 4 comps; otherwise the category falls back to the overall median. Each category also lists its 3 largest comps by market cap, so the page can show what the multiple rests on.

**Calibration cleaning (v3).** A comparable is a live protocol whose market cap and TVL are both finite and above zero. The snapshot's 144 protocols that record a market cap split as:

| | count |
| --- | ---: |
| comparables used | 128 |
| excluded: market cap ≤ 0 or not finite | 16 |
| excluded: usable market cap but TVL ≤ 0 or not finite | 0 |

The 16 excluded are 15 with a market cap of exactly 0 — tokens with no quote, such as dead bridges — and 1 with a negative market cap. Counting a zero ratio as a comparable drags every median down: the overall median falls from 0.2138 to 0.1689, Bridge from 0.5567 to 0.0884, and Yield Aggregator from 0.1510 to 0.0504. v3 leaves those records out of every median, so the overall median is **0.2138** and each category multiple is the median of its quoted comps only.

## Board

- **40 watchlist rows**: every slug in the snapshot's watchlist, the $50,000,000 floor, covered in full.
- **180 early rows**: the highest-TVL rankable pre-token protocols below the floor, for 220 rows in total.
- **Rankable** means pre-token (market cap, CoinGecko id and symbol all null), not a CEX, and not a versioned pool (name ending in a version marker such as `V2`).
- **Live 24**: the 24 largest live-token protocols by market cap are listed separately, at the market's own values — never mixed into the ranked board.
- Rows are ordered by implied value descending, ties broken by slug, ranks 1..N.

## Farm plans

Every board row carries an 8-step farm plan (`dashboard/farm.js`, shared by Node and the page), derived from the protocol's own category, chains, TVL, age and 7-day TVL change:

1. fresh wallet, seed phrase on paper, offline;
2. the setup action for the protocol's category, with capital tiered by TVL ($250 / $150 / $100 / $50) and a gas note for its first chain;
3. getting funds onto the chain;
4. a weekly action by category family — tiered by the 7-day trend: TVL rising (> +10%) allows a small top-up, TVL falling (< −15%) means holding without adding funds, anything else stays neutral;
5. holding at least 60 / 45 / 30 days by age, so the activity is counted in more than one snapshot;
6. claiming only from the protocol's own points page, never paying to claim;
7. a farm log of wallet, dates and transactions;
8. the plan total: capital plus gas across the whole plan's transactions.

## Run

```sh
node main.ts --input /input/snapshot.json --output /output
```

Node 22, standard library only, no install and no build. Two runs over the same snapshot are byte-identical. `main.ts` writes `board.json` (`{rows}`), `data.js` (`window.RADAR`), copies `dashboard/` and `screenshots/`, and writes `dossier.json` last with the vendored make.fun library.

## Files

| File | What it does |
| --- | --- |
| `lib/model.ts` | The radar-4 model: snapshot parsing, calibration, implied value, board, live set, gate check, `data.js` script. |
| `dashboard/farm.js` | The 8-step farm plans (UMD: `window.FARM` on the page, `module.exports` in Node), including the plan total and the trend-tiered weekly action. |
| `main.ts` | The pipeline: read the snapshot, build the board, check it, write `board.json` / `data.js`, copy the dashboard and screenshots, write `dossier.json`. |
| `vendor/makefun-board.ts` | The make.fun dossier library, copied unchanged from the kit starter. |
| `README.md` | This file. |
| `.makefun/owner.json` | The reward wallet for this entry. |
| `.gitignore` | Ignores `out/` and `node_modules/`. |
