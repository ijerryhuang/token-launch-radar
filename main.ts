// The token radar's entry point (radar-8, Node 22+, standard library only).
//
// Reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores every
// pre-token protocol with the model in lib/model.ts, writes the ranked board to
// /output/board.json, writes the dashboard's data to /output/data.js, and copies this
// repository's dashboard/ and screenshots/ to /output. Last, it writes /output/dossier.json,
// the summary the judge reads, with the vendored make.fun library — when the dashboard page
// and its screenshots exist. At the model stage they do not yet: the run then warns, skips the
// dossier, and still writes a board and data.js the gates can check.
//
// The farm plan and the farm economics live in dashboard/farm.js, shared by this program and
// the dashboard page; it is loaded here with createRequire so the model always runs the same
// file the page ships.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import type { FarmModule } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// The farm module, loaded as the page ships it: one file, two readers.
const require = createRequire(import.meta.url);
const farm = require(join(here, 'dashboard', 'farm.js')) as FarmModule;

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar, report } = buildRadar(snapshot, farm);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dash = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
// Until the dashboard page and its screenshots land, there is no dossier to write.
if (dash.length > 0 && shots.length > 0) {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));
} else {
  process.stderr.write(`token radar: skipping dossier.json: the dashboard page and screenshots are built in the next stage (dashboard ${dash.length} file${dash.length === 1 ? '' : 's'}, screenshots ${shots.length})\n`);
}

const usd = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dash.length} files), ${join(out, 'screenshots')} (${shots.length} images)\n` +
    `--- model radar-8 ---\n` +
    `size curve: intercept ${report.fit.intercept.toFixed(4)}, slope ${report.fit.slope.toFixed(4)}, R2 ${report.fit.r2.toFixed(4)}, n=${report.fit.n}, residual SD ${report.fit.residualSd.toFixed(4)} (log)\n` +
    `odds candidates (LOO Brier; selection on non-CEX dated n=595, all-645 alongside):\n` +
    report.odds.candidates.map((c) => `  ${c.method}: non-CEX ${c.brier_non_cex.toFixed(4)}, all ${c.brier_all.toFixed(4)}`).join('\n') +
    `\n  baseline cell-with-cex: non-CEX ${report.odds.baselineCellWithCex.brier_non_cex.toFixed(4)}, all ${report.odds.baselineCellWithCex.brier_all.toFixed(4)}\n` +
    `  constant: non-CEX ${report.odds.constant.brier_non_cex.toFixed(4)}, all ${report.odds.constant.brier_all.toFixed(4)}\n` +
    `odds winner: ${report.odds.winner} (logit lambda ${report.odds.logit.lambda}, b0 ${report.odds.logit.b[0].toFixed(3)}, b1 ${report.odds.logit.b[1].toFixed(3)}, b2 ${report.odds.logit.b[2].toFixed(3)}, median age ${report.odds.logit.medAge}d)\n` +
    `holdout (median |log error|, multiplicative miss):\n` +
    report.holdout.map((h) => `  ${h.candidate}: LOO ${h.loo.toFixed(4)} (x${h.loo_x.toFixed(2)}) / WF ${h.wf.toFixed(4)} (x${h.wf_x.toFixed(2)}) ${h.verdict}`).join('\n') +
    `\ninterval 90%: x${report.interval.lo_mult} .. x${report.interval.hi_mult}, LOO coverage ${report.interval.coverage_90} (${report.interval.coverage_90_n}); 50%: x${report.interval.p25_mult} .. x${report.interval.p75_mult}, coverage ${report.interval.coverage_50} (${report.interval.coverage_50_n})\n` +
    `ledger: watchlist ${report.ledger.watchlist} + early ${report.ledger.early} + excluded ${report.ledger.excluded} (bridge ${report.ledger.excluded_breakdown.bridge}, liquid ${report.ledger.excluded_breakdown.liquid_restaking}, exchange ${report.ledger.excluded_breakdown.exchange}, versioned ${report.ledger.excluded_breakdown.versioned}, wrapped ${report.ledger.excluded_breakdown.wrapped}) + priced ${report.ledger.priced} + no-cap ${report.ledger.no_cap} = ${report.ledger.total}\n` +
    `verdicts: WORTH IT ${report.verdicts['WORTH IT']}, MARGINAL ${report.verdicts.MARGINAL}, SKIP ${report.verdicts.SKIP}\n` +
    `board total: ${usd(report.board_total_usd)}; top 5: ${report.top5.map((t) => `#${t.rank} ${t.slug} ${usd(t.implied_value_usd)}`).join(', ')}\n` +
    `category multiples (rows): category ${report.category_multiple_sources.category}, shrunk ${report.category_multiple_sources.shrunk}, fallback ${report.category_multiple_sources.fallback}\n` +
    `peers per row: 0 peers ${report.peer_counts.zero}, 1 peer ${report.peer_counts.one}, 2 peers ${report.peer_counts.two}, 3 peers ${report.peer_counts.three}\n`,
);
