# Token Launch Radar

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ijerryhuang/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for the [Make.Fun bounty "Build the best token launch radar"](https://make.fun/bounty/token-radar-01) (token-radar-01).

The radar reads a sealed snapshot of 758 DeFi protocols from DefiLlama and ranks the
ones that record no token yet by what their token would be worth if they launched
today, with a concrete farm plan for each.

## The model

```
implied = round(TVL x 0.30 x (1 + 0.5 x clamp(change_7d, -50, +100) / 100)
                x (0.55 + 0.45 x sqrt(min(age_days, 1460) / 1460)))
```

- **TVL** — the protocol's total value locked, the scale of what a token would price.
- **7-day growth** — momentum, clamped so one wild week cannot dominate.
- **Time with no token** — days since DefiLlama began tracking it, with diminishing
  returns (square root, capped at 4 years).

One function scores every row; no protocol is hardcoded. The board holds 220 rows:
all 40 protocols on the snapshot's watchlist plus the 180 highest-TVL pre-token
protocols below the $50M floor. The 24 highest-market-cap protocols whose token
already trades are set aside in their own labeled section with their actual
market caps.

Every row carries a 7-step farm plan with concrete costs and times, generated
from the protocol's category and chains. The dashboard says a protocol
"records no token" — never that it has none — because DefiLlama's record is not
proof.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

`main.ts` (Node 22, standard library only) writes `board.json`, the dashboard's
data, and `dossier.json` to the output directory. Two runs write byte-identical
output.

## The dashboard

`dashboard/` is a static page that renders with no network: a sortable, filterable
board, a detail view for every protocol (showing the model equation in actual
numbers), and a model panel. `screenshots/` holds three renders of it: the board,
a protocol detail, and a filtered view.
