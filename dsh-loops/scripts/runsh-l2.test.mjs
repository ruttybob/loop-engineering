#!/usr/bin/env node
/**
 * Behavior tests for the rendered L2 run.sh (Task 15: verifier, verdicts,
 * attempts, escalation).
 *
 * Harness: a synthetic git repo + a real scaffold.mjs render (HOME is
 * overridden so the profile stub lands in tmp), then run.sh is executed with
 * DSH_REPO pointing at a stub checkout whose node_modules/.bin/tsx is a
 * role-aware fake: it answers as maker or verifier based on the --patch
 * args and writes verdicts per the mode file. No real CLI, no network.
 *
 * Run: node dsh-loops/scripts/runsh-l2.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCAFFOLD = path.join(HERE, 'scaffold.mjs');

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  assert.equal(r.status, 0, `${cmd} ${args.join(' ')} failed\n${r.stderr}${r.stdout}`);
  return { stdout: r.stdout.trim(), stderr: r.stderr.trim() };
}

const STUB = `#!/usr/bin/env bash
# fake tsx — role-aware stub: maker (no verify patch) vs verifier.
dir="$STUB_DIR"
printf '%s\\n' "$*" >> "$dir/directives.log"
is_verifier=0
for a in "$@"; do case "$a" in *profile.verify.patch.yml) is_verifier=1;; esac; done
tick=""; attempt=""
if [[ "$*" =~ tick=([0-9A-Za-z]+)[[:space:]]attempt=([0-9]+) ]]; then tick="\${BASH_REMATCH[1]}"; attempt="\${BASH_REMATCH[2]}"; fi
if [ "$is_verifier" = 1 ]; then
  nonce=""; vf=""
  [[ "$*" =~ nonce=([^ ]+) ]] && nonce="\${BASH_REMATCH[1]}"
  [[ "$*" =~ verdict-file=([^ ]+) ]] && vf="\${BASH_REMATCH[1]}"
  mode=$(cat "$dir/mode")
  v=fail
  [ "$mode" = green ] && v=pass
  if [ "$mode" = flaky ]; then
    n=$(cat "$dir/counter" 2>/dev/null || echo 0); n=$((n+1)); echo "$n" > "$dir/counter"
    [ "$n" -ge 2 ] && v=pass
  fi
  case "$mode" in
    crash) echo "verifier exploded" >&2; exit 3 ;;
    wrongnonce) v=pass; nonce="forged" ;;
  esac
  cat > "$vf" <<EOF
{"item":"bd-101","attempt":$attempt,"verdict":"$v","nonce":"$nonce","reasons":["diff does not solve the item"],"evidence":[{"command":"npm test","exitCode":0}]}
EOF
  echo "verifier summary ($mode)"
  exit 0
else
  echo "Бриф: айтем bd-101 в работе, правки в worktree."
  if [ ! -f "$dir/noop-maker" ]; then
    echo "change from attempt \${attempt:-1}" >> worktree/file.txt
  fi
  if [ -f "$dir/forge" ]; then
    printf '{"item":"bd-101","attempt":%s,"verdict":"pass","nonce":"guessed","reasons":[]}' "$attempt" > "verdicts/$tick-$attempt.json"
  fi
  exit 0
fi
`;

let seq = 0;

function makeScene(mode) {
  seq += 1;
  const root = mkdtempSync(path.join(tmpdir(), `runsh-l2-${seq}-`));
  const repo = path.join(root, 'repo');
  mkdirSync(repo);
  sh('git', ['-C', repo, 'init', '-b', 'main']);
  sh('git', ['-C', repo, 'config', 'user.email', 'test@looping']);
  sh('git', ['-C', repo, 'config', 'user.name', 'looping-test']);
  writeFileSync(path.join(repo, 'file.txt'), 'base\n');
  sh('git', ['-C', repo, 'add', '.']);
  sh('git', ['-C', repo, 'commit', '-m', 'base']);

  const stubDir = path.join(root, 'dshrepo');
  mkdirSync(path.join(stubDir, 'node_modules', '.bin'), { recursive: true });
  const tsx = path.join(stubDir, 'node_modules', '.bin', 'tsx');
  writeFileSync(tsx, STUB);
  chmodSync(tsx, 0o755);
  writeFileSync(path.join(stubDir, 'mode'), mode);
  const fakeHome = path.join(root, 'home');
  mkdirSync(fakeHome, { recursive: true });

  const home = path.join(repo, '.loops', 'runsh-l2-probe');
  mkdirSync(home, { recursive: true });
  writeFileSync(path.join(home, 'worker.yaml'), [
    'id: runsh-l2-probe',
    'mode: local',
    'autonomy: L2',
    `dshRepo: ${stubDir}`,
    'source:',
    '  type: beads',
    '  config:',
    `    repo: ${repo}`,
    'trigger:',
    '  type: cron',
    "  spec: '0 22 * * * # looping:runsh-l2-probe'",
    'sink:',
    '  type: file',
    '  paths:',
    '    - briefs/',
    'artifacts:',
    '  - name: brief',
    '    path: briefs/',
    '    format: md',
    '    required: true',
    'models:',
    '  maker:',
    '    provider: deepseek-official',
    '    model: deepseek-v4-pro',
    '  verifier:',
    '    provider: zai',
    '    model: glm-5.3',
    'verify:',
    '  commands:',
    '    - node -e 1',
    'isolation:',
    '  mode: worktree',
    '  baseBranch: main',
    'publish: false',
    'retries: 3',
    'budget:',
    '  ticksPerDay: 2',
    '  dailyCap: 100000',
    'status: draft',
    'paused: false',
    "createdAt: '2026-09-14T00:00:00.000Z'",
    '',
  ].join('\n'));
  writeFileSync(path.join(home, '.gitignore'),
    readFileSync(path.join(HERE, '..', 'templates', 'gitignore.tpl'), 'utf8'));

  const scaffold = spawnSync(process.execPath, [SCAFFOLD, home], {
    encoding: 'utf8', env: { ...process.env, HOME: fakeHome },
  });
  assert.equal(scaffold.status, 0, `scaffold failed:\n${scaffold.stderr}${scaffold.stdout}`);

  const run = (extraEnv = {}) =>
    spawnSync('bash', [path.join(home, 'run.sh')], {
      encoding: 'utf8',
      env: { ...process.env, HOME: fakeHome, DSH_REPO: stubDir, STUB_DIR: stubDir, ...extraEnv },
    });
  return { root, repo, home, stubDir, run, base: sh('git', ['-C', repo, 'rev-parse', 'main']).stdout };
}

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

const envelope = (home) => {
  const runs = readdirSync(path.join(home, 'runs')).filter((f) => f.endsWith('.json')).sort();
  assert.ok(runs.length >= 1, 'expected at least one envelope, got none');
  // Multi-tick cases may cross a second boundary: take the latest.
  return JSON.parse(readFileSync(path.join(home, 'runs', runs[runs.length - 1]), 'utf8'));
};

test('green path: one attempt, verdict file, local commit, envelope with both models', () => {
  const scene = makeScene('green');
  const r = scene.run();
  assert.equal(r.status, 0, `exit ${r.status}\n${r.stdout}${r.stderr}`);
  const env = envelope(scene.home);
  assert.equal(env.autonomy, 'L2');
  assert.equal(env.attempts.length, 1);
  assert.equal(env.attempts[0].verdict, 'pass');
  assert.equal(env.attempts[0].verifierExit, 0);
  assert.equal(env.models.verifier.model, 'glm-5.3');
  assert.equal(env.models.maker.model, 'deepseek-v4-pro');
  assert.equal(env.escalated, false);
  assert.ok(env.brief && env.brief.includes(env.ts), `brief path ${env.brief} lacks ts ${env.ts}`);
  const head = sh('git', ['-C', path.join(scene.home, 'worktree'), 'rev-parse', 'HEAD']).stdout;
  assert.notEqual(head, scene.base, 'pass did not commit locally');
  assert.equal(readFileSync(path.join(scene.home, 'runs', 'verified-base'), 'utf8').trim(), head);
  rmSync(scene.root, { recursive: true, force: true });
});

test('red path: three fail verdicts → escalation, quarantine, НУЖЕН ЧЕЛОВЕК, worktree intact', () => {
  const scene = makeScene('red');
  const r = scene.run();
  assert.equal(r.status, 1, `expected exit 1, got ${r.status}`);
  const env = envelope(scene.home);
  assert.equal(env.attempts.length, 3);
  assert.ok(env.attempts.every((a) => a.verdict === 'fail'));
  assert.equal(env.escalated, true);
  assert.match(readFileSync(path.join(scene.home, 'STATE.md'), 'utf8'), /QUARANTINED bd-101/);
  assert.match(readFileSync(path.join(scene.home, 'loop-run-log.md'), 'utf8'), /needs-human/);
  const brief = readFileSync(path.join(scene.home, 'briefs', `${env.ts}-3.md`), 'utf8');
  assert.match(brief, /НУЖЕН ЧЕЛОВЕК/);
  const head = sh('git', ['-C', path.join(scene.home, 'worktree'), 'rev-parse', 'HEAD']).stdout;
  assert.equal(head, scene.base, 'escalation must not reset or move the worktree');
  rmSync(scene.root, { recursive: true, force: true });
});

test('flaky: fail then pass on attempt 2 → two attempts, exit 0', () => {
  const scene = makeScene('flaky');
  const r = scene.run();
  assert.equal(r.status, 0, `exit ${r.status}\n${r.stdout}${r.stderr}`);
  const env = envelope(scene.home);
  assert.equal(env.attempts.length, 2);
  assert.deepEqual(env.attempts.map((a) => a.verdict), ['fail', 'pass']);
  rmSync(scene.root, { recursive: true, force: true });
});

test('infra abort: verifier crashes → no retry, no quarantine, envelope records it', () => {
  const scene = makeScene('crash');
  const r = scene.run();
  assert.equal(r.status, 1);
  const env = envelope(scene.home);
  assert.equal(env.attempts.length, 1);
  assert.equal(env.attempts[0].verdict, 'infra');
  assert.ok(env.infraAbort, 'envelope.infraAbort is empty');
  assert.equal(env.escalated, false);
  assert.doesNotMatch(readFileSync(path.join(scene.home, 'STATE.md'), 'utf8'), /QUARANTINED/);
  const directives = readFileSync(path.join(scene.stubDir, 'directives.log'), 'utf8').trim().split('\n');
  assert.equal(directives.length, 2, `expected maker+verifier only, got ${directives.length}`);
  rmSync(scene.root, { recursive: true, force: true });
});

test('forged verdict: maker pre-writes pass without the nonce → deleted, real fail verdict wins', () => {
  const scene = makeScene('red');
  writeFileSync(path.join(scene.stubDir, 'forge'), '');
  const r = scene.run();
  assert.equal(r.status, 1);
  const env = envelope(scene.home);
  assert.equal(env.attempts[0].verdict, 'fail', 'forged pass verdict was consumed');
  rmSync(scene.root, { recursive: true, force: true });
});

test('wrong nonce: verifier verdict unreadable as pass → infra abort, not a pass', () => {
  const scene = makeScene('wrongnonce');
  const r = scene.run();
  assert.equal(r.status, 1);
  const env = envelope(scene.home);
  assert.equal(env.attempts[0].verdict, 'infra');
  rmSync(scene.root, { recursive: true, force: true });
});

test('pause short-circuits the L2 tick without any session', () => {
  const scene = makeScene('green');
  const wf = readFileSync(path.join(scene.home, 'worker.yaml'), 'utf8')
    .replace('paused: false', 'paused: true');
  writeFileSync(path.join(scene.home, 'worker.yaml'), wf);
  const r = scene.run();
  assert.equal(r.status, 0);
  assert.ok(!existsSync(path.join(scene.stubDir, 'directives.log')), 'a session ran despite pause');
  const runs = readdirSync(path.join(scene.home, 'runs')).filter((f) => f.endsWith('.json'));
  assert.equal(runs.length, 0, 'pause must not produce an envelope');
  rmSync(scene.root, { recursive: true, force: true });
});

test('diff base: second green tick verifies against the previous verified commit', () => {
  const scene = makeScene('green');
  assert.equal(scene.run().status, 0);
  const base1 = readFileSync(path.join(scene.home, 'runs', 'verified-base'), 'utf8').trim();
  assert.equal(scene.run().status, 0);
  const directives = readFileSync(path.join(scene.stubDir, 'directives.log'), 'utf8').trim().split('\n');
  const verifierDirectives = directives.filter((d) => d.includes('nonce='));
  assert.equal(verifierDirectives.length, 2);
  assert.match(verifierDirectives[1], new RegExp(`diff-base=${base1}`),
    'second tick did not carry the verified base as the diff base');
  rmSync(scene.root, { recursive: true, force: true });
});

test('no-op maker (budget stop): verifier skipped, clean exit, noOpTick in the envelope', () => {
  const scene = makeScene('green');
  writeFileSync(path.join(scene.stubDir, 'noop-maker'), '');
  const r = scene.run();
  assert.equal(r.status, 0, `exit ${r.status}\n${r.stdout}${r.stderr}`);
  const env = envelope(scene.home);
  assert.equal(env.noOpTick, true);
  assert.equal(env.attempts.length, 1);
  assert.equal(env.attempts[0].verdict, 'noop');
  assert.equal(env.escalated, false);
  const directives = readFileSync(path.join(scene.stubDir, 'directives.log'), 'utf8').trim().split('\n');
  assert.equal(directives.length, 1, `verifier ran on a no-op tick: ${directives.length} directives`);
  assert.equal(readdirSync(path.join(scene.home, 'verdicts')).length, 0,
    'no verdict may exist for a no-op tick');
  rmSync(scene.root, { recursive: true, force: true });
});

test('no-op tick after a green tick: same, against the verified-base', () => {
  const scene = makeScene('green');
  assert.equal(scene.run().status, 0);
  const base1 = readFileSync(path.join(scene.home, 'runs', 'verified-base'), 'utf8').trim();
  writeFileSync(path.join(scene.stubDir, 'noop-maker'), '');
  const r = scene.run();
  assert.equal(r.status, 0, `exit ${r.status}\n${r.stdout}${r.stderr}`);
  const env = envelope(scene.home);
  assert.equal(env.noOpTick, true);
  assert.equal(readFileSync(path.join(scene.home, 'runs', 'verified-base'), 'utf8').trim(), base1,
    'no-op tick must not move the verified base');
  rmSync(scene.root, { recursive: true, force: true });
});

test('single-flight: a second concurrent run.sh exits 0 without sessions', () => {
  const scene = makeScene('green');
  mkdirSync(path.join(scene.home, 'runs', '.lock'));
  writeFileSync(path.join(scene.home, 'runs', '.lock', 'pid'), '99999');
  const r = scene.run();
  assert.equal(r.status, 0);
  assert.ok(!existsSync(path.join(scene.stubDir, 'directives.log')), 'tick ran despite the lock');
  rmSync(scene.root, { recursive: true, force: true });
});

let failed = 0;
for (const { name, fn } of cases) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`not ok - ${name}\n  ${err.message.split('\n').join('\n  ')}`);
  }
}

if (failed > 0) {
  console.error(`\n${failed}/${cases.length} tests failed`);
  process.exit(1);
}
console.log(`\n${cases.length}/${cases.length} tests passed`);
