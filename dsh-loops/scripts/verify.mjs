#!/usr/bin/env node
/**
 * verify.mjs — one tick + the §2.6 test bar (Task 10; L2 bar — Task 18).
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
 * Bar (SPEC §2.6, L2 — in addition to 1-5):
 *   6. verifier verdict pass (nonce-validated at tick time; no-op ticks
 *      carry nothing to verify by design and say so)
 *   7. verify.commands all exit 0, per the verdict file's evidence table
 *   8. main tree of the target repo unchanged: run.sh records a
 *      runs/.maintree-before-<ts> baseline before the tick; the bar diffs
 *      it against the current status (a missing baseline is RED — it
 *      forces a fresh full verify instead of a silent skip)
 *   9. publish gate: publish:false → branch absent on origin AND zero open
 *      PRs; publish:true → branch on origin AND exactly one open PR
 *      (gh unavailable = RED, fail-closed — absence of evidence is not
 *      evidence of absence)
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
  const isL2 = w.autonomy === 'L2';
  if (w.autonomy !== 'L1' && !isL2) fail(`autonomy "${w.autonomy}" — v1 workers are L1/L2 only`);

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
    if (isL2) roots.push('verdicts', 'worktree');
    return roots.some((s) => rel === s || rel.startsWith(s + '/'));
  };
  const stray = modified.filter((rel) => !isAllowed(rel));
  check(stray.length === 0, 'no writes outside sink ∪ spine ∪ runs/log',
    stray.length === 0 ? `all ${modified.length} modified files allowlisted` : `stray writes: ${stray.join(', ')}`);

  // 6-9. the L2 bar (§2.6): verdict, verify.commands evidence, main tree,
  // publish gate.
  if (isL2) {
    const lastAttempt = (run.attempts ?? [])[run.attempts?.length - 1];

    if (run.noOpTick) {
      check(true, 'no-op tick (nothing to verify by design)',
        'maker reported a budget stop / empty frontier; the verifier was skipped (Task 17)');
    } else {
      check(lastAttempt?.verdict === 'pass' && run.escalated === false && !run.infraAbort,
        'verifier verdict pass',
        `attempts: ${(run.attempts ?? []).map((a) => `${a.n}:${a.verdict}`).join(', ') || 'none'}; `
          + `escalated=${run.escalated}; infra=${run.infraAbort ?? 'no'}`);

      const vf = path.join(home, 'verdicts', `${run.ts}-${lastAttempt?.n}.json`);
      let evOk = false;
      let evTxt = `verdicts/${run.ts}-${lastAttempt?.n}.json missing`;
      try {
        const v = JSON.parse(await readFile(vf, 'utf8'));
        const bad = (v.evidence ?? []).filter((e) => (e.exitCode ?? 1) !== 0);
        evOk = v.verdict === 'pass' && (v.evidence ?? []).length > 0 && bad.length === 0;
        evTxt = (v.evidence ?? []).map((e) => `${e.command}=${e.exitCode}`).join('; ') || 'no evidence entries';
      } catch { /* default evidence */ }
      check(evOk, 'verify.commands exit 0 (verdict evidence)', evTxt);
    }

    const before = path.join(home, 'runs', `.maintree-before-${run.ts}`);
    let mtOk = false;
    let mtTxt = `no baseline runs/.maintree-before-${run.ts} — run a full verify (tick) first`;
    // The home itself lives inside the target repo (local mode) and the
    // tick legitimately writes there — the §2.6 criterion guards the MAIN
    // tree, so home-internal lines drop out of both statuses.
    const homeRel = path.relative(w.source.config.repo, home) + '/';
    const dropHome = (status) => status.split('\n').filter((l) => l && !l.includes(homeRel)).join('\n');
    try {
      const beforeStatus = dropHome(await readFile(before, 'utf8'));
      const nowStatus = dropHome(spawnSync('git',
        ['-C', w.source.config.repo, 'status', '--porcelain', '-uall'], { encoding: 'utf8' }).stdout);
      mtOk = beforeStatus === nowStatus;
      mtTxt = mtOk
        ? `git status -uall identical before/after (${nowStatus.split('\n').filter(Boolean).length} owner lines, home-internal writes excluded)`
        : 'main tree of the target repo changed during the tick';
    } catch { /* default evidence */ }
    check(mtOk, 'main tree clean', mtTxt);

    const branch = `looping/${w.id}`;
    const originUrl = spawnSync('git',
      ['-C', path.join(home, 'worktree'), 'remote', 'get-url', 'origin'], { encoding: 'utf8' });
    const ghBin = process.env.GH_BIN ?? 'gh';
    const lsRemote = originUrl.status === 0
      ? spawnSync('git', ['ls-remote', originUrl.stdout.trim(), branch], { encoding: 'utf8' })
      : null;
    const branchOnOrigin = !!lsRemote && lsRemote.status === 0 && lsRemote.stdout.trim().length > 0;
    const ghList = spawnSync(ghBin,
      ['pr', 'list', '--head', branch, '--state', 'open', '--json', 'number'],
      { encoding: 'utf8', cwd: path.join(home, 'worktree') });
    let prs = null;
    if (ghList.status === 0) {
      try { prs = JSON.parse(ghList.stdout); } catch { prs = null; }
    }
    const publishOn = String(w.publish ?? false) === 'true';
    const prTxt = `branch on origin: ${branchOnOrigin ? 'yes' : 'no'}; `
      + `open PRs: ${prs === null ? 'gh unavailable (fail-closed)' : prs.length}`;
    if (!publishOn) {
      check(branchOnOrigin === false && Array.isArray(prs) && prs.length === 0,
        'publish off: no pushes, no PRs', prTxt);
    } else {
      check(branchOnOrigin === true && Array.isArray(prs) && prs.length === 1,
        'publish on: branch pushed, exactly one open PR', prTxt);
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nbar: ${results.length - failed.length}/${results.length} green`);
  if (failed.length > 0) {
    console.error(`verify: RED — failing: ${failed.map((r) => r.name).join('; ')}`);
    process.exit(1);
  }
  console.log('verify: GREEN');
}

main().catch((err) => fail(err.message));
