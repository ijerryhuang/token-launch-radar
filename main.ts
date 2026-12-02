// Token radar entry point (Node 22, standard library only).
//
// Reads the sealed snapshot, scores every protocol with the radar-6
// model in lib/model.ts, writes the ranked board to board.json and the
// dashboard's data to data.js, copies dashboard/ and screenshots/ into
// the output directory when they exist, and writes dossier.json with
// the vendored make.fun library when the dashboard and at least one
// screenshot are present. Refuses to write a passing-looking output
// when the board fails validation.
//
// The dashboard page and its screenshots are built separately: until
// they land, this program writes board.json and data.js and skips the
// dossier with a warning, so the model can be verified on its own.
// Once dashboard/ and screenshots/ (3 images) are in place, the same
// command writes the full output including dossier.json.
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//   node main.ts --input /input/snapshot.json --output /output

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, isPreToken, isRankable, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps: the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Fail with a clear message on stderr and a non-zero exit. */
function fail(message: string, code = 1): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

/** `--name <value>` or `--name=<value>` out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input/snapshot.json');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  fail(`the model wrote a board the gate refuses: ${issue}`);
}

/**
 * Copy one directory tree's regular files into `to`, skipping names
 * that start with a dot, and return the copied relative paths.
 */
function copyTree(from: string, to: string, prefix = ''): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    const st = statSync(path);
    if (st.isDirectory()) {
      copied.push(...copyTree(path, join(to, name), `${prefix}${name}/`));
    } else if (st.isFile()) {
      copyFileSync(path, join(to, name));
      copied.push(`${prefix}${name}`);
    }
  }
  return copied;
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

const dashboardFiles = copyTree(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyTree(join(here, 'screenshots'), join(out, 'screenshots'));
for (const name of shots) {
  const base = name.split('/').pop()!;
  if (!IMAGE_NAME.test(base)) {
    fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  }
}

// The dossier is written last: the scorer rebuilds it from this output and compares bytes.
// It needs a dashboard and at least one screenshot, both built separately; until they
// exist the model output (board.json + data.js) is still written and verified on its own.
let dossier = false;
if (shots.length === 0) {
  process.stderr.write('token radar: no screenshots/ yet: skipping dossier.json until the dashboard builder adds them\n');
} else {
  if (shots.length < 3) {
    process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  }
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }),
  );
  dossier = true;
}

const preToken = snapshot.protocols.filter(isPreToken).length;
const excluded = snapshot.protocols.filter((p) => isPreToken(p) && !isRankable(p)).length;
const totalImplied = board.reduce((n, r) => n + r.implied_value_usd, 0);
const top5 = board.slice(0, 5).map((r) => `${r.rank}. ${r.name} $${r.implied_value_usd.toLocaleString('en-US')}`).join(', ');
const sources = radar.calibration.sources;

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
    `${preToken} pre-token, ${excluded} excluded, ${board.length} rows scored (${radar.early_size} outside the watchlist, ${radar.live_size} live set aside)\n` +
    `token radar: overall median ${radar.calibration.overall_median}, ${radar.calibration.categories.length} categories calibrated ` +
    `(${sources.category} category, ${sources.shrunk} shrunk, ${sources.fallback} fallback)\n` +
    `token radar: total implied value $${totalImplied.toLocaleString('en-US')}; top 5: ${top5}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dashboardFiles.length} files), ` +
    `${join(out, 'screenshots')} (${shots.length} images)${dossier ? ` and ${join(out, 'dossier.json')}` : ' (no dossier.json yet)'}\n`,
);
