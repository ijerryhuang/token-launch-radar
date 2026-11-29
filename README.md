# Token Launch Radar

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for the [Make.Fun bounty "Build the best token launch radar"](https://make.fun/bounty/token-radar-01) (token-radar-01).

Pre-token protocols ranked by implied value, for Make.Fun
`token-radar-01`.

## Model

The multiple is calibrated at runtime from the snapshot itself. For
every live-token protocol the ratio market-cap / TVL is taken; each
category's multiple is the median of its own ratios when it has at
least 4 live comparables, clamped to 0.05–0.60, otherwise the overall
median of all live ratios (source `fallback`).

```
growth_pct        = clamp(change_7d ?? 0, -50, +100)
growth_multiplier = 1 + 0.5 * growth_pct / 100
age               = days from listed_at to as_of (null -> 365)
maturity          = 0.55 + 0.45 * sqrt(min(age, 1460) / 1460)
implied           = max(1, round(tvl_usd * category_multiple
                                 * growth * maturity))
```

Board: the 40-protocol watchlist (the floor) plus the 180 highest-TVL
rankable pre-token protocols below the watchlist floor, ranked by
implied value. Rankable means pre-token (mcap, gecko_id and symbol all
null), category not `CEX`, and the name not ending in a version marker.
The top 24 live-token protocols by market cap (excluding CEX) are set
aside and shown with their real market cap.

## Run

```sh
node main.ts --input /input/snapshot.json --output /output
# or, outside the grader container:
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22, standard library only. Two runs produce byte-identical
output. `board.json` holds the ranked rows, `data.js` the dashboard
dataset (`window.RADAR`), `dashboard/` the static page (no network),
`screenshots/` the three dashboard screenshots, and `dossier.json`
the make.fun dossier built by the vendored library.

## Files

- `main.ts` — entry point: parse, score, validate, write, dossier.
- `lib/model.ts` — the radar-3 model, calibration, board and parser.
- `dashboard/farm.js` — seven farm steps per protocol, shared by Node
  and the page; the weekly step varies by category family and the claim
  step names the protocol's own chain and category.
- `dashboard/app.js`, `dashboard/index.html`, `dashboard/app.css` —
  the static dashboard, including the calibration table.
- `vendor/makefun-board.ts` — the kit's dossier library, unmodified.
