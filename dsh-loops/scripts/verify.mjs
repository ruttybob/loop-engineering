#!/usr/bin/env node
/**
 * verify.mjs — one L1 tick + the §2.6 test bar (Task 10).
 *
 * Usage: node verify.mjs <home> [--last]
 *   default: run `bash run.sh` once (the tick — it changes worker files),
 *            then check the bar on the fresh run envelope.
 *   --last:  re-check the bar on the latest existing run, no tick. Pure read:
 *            this mode never modifies anything in the home.
 *
 * Bar (SPEC §2.6, L1 — every condition needs PASS + evidence):
 *   1. tick exit code 0
 *   2. stdout non-empty (the Brief captured by run.sh)
 *   3. every `required` artifact updated within the tick window
 *   4. loop-run-log.md updated within the tick window
 *   5. no writes outside the allowlist:
 *      sink.paths ∪ spine files (STATE.md, loop-run-log.md, loop-budget.md,
 *      loop-constraints.md) ∪ runs/ ∪ run.log ∪ sessions/ ∪ storages/
 *      (sessions/storages are harness-owned redirected roots, §2.2 — the bar
 *      guards the agent's writes, not the machine's plumbing).
 *
 * Exit 0 = green report; exit 1 = red with the failing condition(s).
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const SPINE = ['STATE.md', 'loop-run-log.md', 'loop-budget.md', 'loop-constraints.md'];

const fail = (msg) => {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
};

function tsToDate(ts) {
  // 20260914T171135Z -> Date
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(ts);
  if (!m) throw new Error(`bad run ts: ${ts}`);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

async function latestRun(runsDir) {
  const entries = (await readdir(runsDir)).filter((f) => f.endsWith('.json')).sort();
  if (entries.length === 0) return null;
  return entries[entries.length - 1];
}

async function walk(dir, base, out) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(p, base, out);
    else out.push(path.relative(base, p));
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== '--last');
  const lastOnly = process.argv.includes('--last');
  const home = path.resolve(args[0] ?? fail('usage: verify.mjs <home> [--last]'));

  const workerFile = path.join(home, 'worker.yaml');
  const w = parse(await readFile(workerFile, 'utf8'));
  if (w.autonomy !== 'L1') fail(`autonomy "${w.autonomy}" — the L2 bar arrives with Task 15; this is L1-only`);

  if (!lastOnly) {
    console.log(`== tick: bash run.sh (home: ${home})`);
    const r = spawnSync('bash', ['run.sh'], { cwd: home, encoding: 'utf8' });
    if (r.status !== 0) console.error(r.stderr);
  }

  const runsDir = path.join(home, 'runs');
  const runFile = await latestRun(runsDir);
  if (!runFile) fail('no run envelope in runs/ — nothing to check');
  const run = parse(await readFile(path.join(runsDir, runFile), 'utf8'));
  const envelopePath = path.join(runsDir, runFile);
  const envelopeStat = await stat(envelopePath);

  // Tick window: run id + duration, with slack for fs mtime granularity.
  const endMs = envelopeStat.mtimeMs + 2000;
  const startMs = tsToDate(run.ts).getTime() - 2000;

  const results = [];
  const check = (ok, name, evidence) => {
    results.push({ ok, name, evidence });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${evidence}`);
  };

  // 1. exit code
  check(run.exitCode === 0, 'exit 0', `runs/${runFile} exitCode=${run.exitCode}`);

  // 2. stdout non-empty (the Brief)
  const briefFile = path.join(home, run.brief ?? '');
  let briefOk = false;
  let briefEv = `brief "${run.brief}" missing`;
  try {
    const briefStat = await stat(briefFile);
    const size = briefStat.size;
    briefOk = size > 0;
    briefEv = `${run.brief}: ${size} bytes`;
  } catch { /* keep default evidence */ }
  check(briefOk, 'stdout non-empty', briefEv);

  // Shared: files modified within the tick window.
  const allFiles = await walk(home, home, []);
  const modified = [];
  for (const rel of allFiles) {
    const st = await stat(path.join(home, rel));
    if (st.mtimeMs >= startMs && st.mtimeMs <= endMs) modified.push(rel);
  }

  // 3. required artifacts updated
  const required = (w.artifacts ?? []).filter((a) => a.required);
  for (const a of required) {
    const p = a.path.replace(/\/$/, '');
    const hits = modified.filter((rel) => rel === p || rel.startsWith(p + '/') || rel.startsWith(p));
    check(hits.length > 0, `artifact "${a.name}" updated`, hits.length ? hits.join(', ') : `nothing under ${a.path} in the tick window`);
  }

  // 4. run log updated
  check(modified.includes('loop-run-log.md'), 'loop-run-log.md updated',
    modified.includes('loop-run-log.md') ? 'mtime inside tick window' : 'not modified in the tick window');

  // 5. writes outside the allowlist
  const isAllowed = (rel) => {
    if (SPINE.includes(rel) || rel === 'run.log') return true;
    const roots = [...w.sink.paths.map((s) => s.replace(/\/$/, '')), 'runs', 'sessions', 'storages'];
    return roots.some((s) => rel === s || rel.startsWith(s + '/'));
  };
  const stray = modified.filter((rel) => !isAllowed(rel));
  check(stray.length === 0, 'no writes outside sink ∪ spine ∪ runs/log',
    stray.length === 0 ? `all ${modified.length} modified files allowlisted` : `stray writes: ${stray.join(', ')}`);

  const failed = results.filter((r) => !r.ok);
  console.log(`\nbar: ${results.length - failed.length}/${results.length} green`);
  if (failed.length > 0) {
    console.error(`verify: RED — failing: ${failed.map((r) => r.name).join('; ')}`);
    process.exit(1);
  }
  console.log('verify: GREEN');
}

main().catch((err) => fail(err.message));
