#!/usr/bin/env node
/**
 * Behavior tests for the rendered bin/publish.sh and its run.sh wiring
 * (Task 17: publication outside the sandbox, one open PR, refusals).
 *
 * Harness: synthetic repo with a BARE origin (real offline pushes), real
 * scaffold render, fake tsx (green maker/verifier) and a fake gh behind the
 * GH_BIN seam — run.sh and publish.sh resolve gh via ${GH_BIN:-gh}.
 *
 * Run: node dsh-loops/scripts/publish.test.mjs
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

const TSX = `#!/usr/bin/env bash
is_verifier=0
for a in "$@"; do case "$a" in *profile.verify.patch.yml) is_verifier=1;; esac; done
if [ "$is_verifier" = 1 ]; then
  nonce=""; vf=""
  [[ "$*" =~ nonce=([^ ]+) ]] && nonce="\${BASH_REMATCH[1]}"
  [[ "$*" =~ verdict-file=([^ ]+) ]] && vf="\${BASH_REMATCH[1]}"
  cat > "$vf" <<EOF
{"item":"bd-101","attempt":1,"verdict":"pass","nonce":"$nonce","reasons":[],"evidence":[]}
EOF
  echo "verifier summary"
else
  echo "Бриф: айтем bd-101 готов."
  echo "change from a publish tick" >> worktree/file.txt
fi
exit 0
`;

const GH = `#!/usr/bin/env bash
state="$GH_STATE"
[ -n "\${1:-}" ] || exit 0
printf 'gh %s\\n' "$*" >> "$state.log"
if [ "$1" = pr ] && [ "$2" = list ]; then
  [ -s "$state" ] && cat "$state" || echo "[]"
elif [ "$1" = pr ] && [ "$2" = create ]; then
  n=$(( \$(cat "$state.count" 2>/dev/null || echo 0) + 1 ))
  echo "$n" > "$state.count"
  printf '[{"number":%s}]' "$n" > "$state"
  echo "https://github.com/ruttybob/ybg/pull/$n"
fi
exit 0
`;

let seq = 0;

function makeScene({ publish = 'true' } = {}) {
  seq += 1;
  const root = mkdtempSync(path.join(tmpdir(), `publish-${seq}-`));
  const repo = path.join(root, 'repo');
  const origin = path.join(root, 'origin.git');
  mkdirSync(repo);
  sh('git', ['-C', repo, 'init', '-b', 'main']);
  sh('git', ['init', '--bare', '-b', 'main', origin], { cwd: root });
  sh('git', ['-C', repo, 'config', 'user.email', 'test@looping']);
  sh('git', ['-C', repo, 'config', 'user.name', 'looping-test']);
  writeFileSync(path.join(repo, 'file.txt'), 'base\n');
  sh('git', ['-C', repo, 'add', '.']);
  sh('git', ['-C', repo, 'commit', '-m', 'base']);
  sh('git', ['-C', repo, 'remote', 'add', 'origin', origin]);

  const stubDir = path.join(root, 'dshrepo');
  mkdirSync(path.join(stubDir, 'node_modules', '.bin'), { recursive: true });
  writeFileSync(path.join(stubDir, 'node_modules', '.bin', 'tsx'), TSX);
  chmodSync(path.join(stubDir, 'node_modules', '.bin', 'tsx'), 0o755);
  const gh = path.join(stubDir, 'gh');
  writeFileSync(gh, GH);
  chmodSync(gh, 0o755);
  writeFileSync(path.join(stubDir, 'gh-state'), '');
  const fakeHome = path.join(root, 'home');
  mkdirSync(fakeHome, { recursive: true });

  const home = path.join(repo, '.loops', 'publish-probe');
  mkdirSync(home, { recursive: true });
  writeFileSync(path.join(home, 'worker.yaml'), [
    'id: publish-probe',
    'mode: local',
    'autonomy: L2',
    `dshRepo: ${stubDir}`,
    'source:',
    '  type: beads',
    '  config:',
    `    repo: ${repo}`,
    'trigger:',
    '  type: cron',
    "  spec: '0 22 * * * # looping:publish-probe'",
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
    `publish: ${publish}`,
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

  const env = () => ({
    ...process.env, HOME: fakeHome, DSH_REPO: stubDir, STUB_DIR: stubDir,
    GH_BIN: gh, GH_STATE: path.join(stubDir, 'gh-state'),
  });
  const tick = () => spawnSync('bash', [path.join(home, 'run.sh')], { encoding: 'utf8', env: env() });
  const runPublish = (args) =>
    spawnSync('bash', [path.join(home, 'bin', 'publish.sh'), ...args], { encoding: 'utf8', env: env() });
  const envelopeOf = () => {
    const runs = readdirSync(path.join(home, 'runs')).filter((f) => f.endsWith('.json'));
    runs.sort();
    return JSON.parse(readFileSync(path.join(home, 'runs', runs[runs.length - 1]), 'utf8'));
  };
  const branchOnOrigin = () => {
    const r = spawnSync('git', ['ls-remote', origin, 'looping/publish-probe'], { encoding: 'utf8' });
    return r.stdout.trim().length > 0;
  };
  return { root, repo, origin, home, stubDir, tick, runPublish, envelopeOf, branchOnOrigin, ghLog: path.join(stubDir, 'gh-state.log') };
}

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

const verdictFile = (home, ts, n, nonce, verdict = 'pass') => {
  const dir = path.join(home, 'verdicts');
  mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `${ts}-${n}.json`);
  writeFileSync(f, JSON.stringify({ item: 'bd-101', attempt: n, verdict, nonce, reasons: [], evidence: [] }));
  return f;
};

test('publish:false tick → no publish call, envelope publish null, nothing on origin', () => {
  const scene = makeScene({ publish: 'false' });
  const r = scene.tick();
  assert.equal(r.status, 0, `exit ${r.status}\n${r.stdout}${r.stderr}`);
  const env = scene.envelopeOf();
  assert.equal(env.publish, null, 'publish field must be null when publishing is off');
  assert.ok(!scene.branchOnOrigin(), 'branch appeared on origin despite publish:false');
  assert.ok(!existsSync(scene.ghLog), 'gh was invoked despite publish:false');
  rmSync(scene.root, { recursive: true, force: true });
});

test('first publish:true tick → push + exactly one PR; second tick appends, no second PR', () => {
  const scene = makeScene();
  const r1 = scene.tick();
  assert.equal(r1.status, 0, `tick1 exit ${r1.status}\n${r1.stdout}${r1.stderr}`);
  const e1 = scene.envelopeOf();
  assert.ok(scene.branchOnOrigin(), 'branch not pushed to origin');
  assert.equal(e1.publish?.pr, 1, `envelope publish.pr: ${JSON.stringify(e1.publish)}`);
  assert.equal(e1.publish?.created, true);
  const r2 = scene.tick();
  assert.equal(r2.status, 0, `tick2 exit ${r2.status}\n${r2.stdout}${r2.stderr}`);
  const e2 = scene.envelopeOf();
  assert.equal(e2.publish?.pr, 1, 'second tick must reuse the same PR');
  assert.equal(e2.publish?.created, false);
  const fullLog = readFileSync(scene.ghLog, 'utf8');
  const creates = fullLog.split('\n').filter((l) => l.includes(' pr create ') || l.includes('pr create --title'));
  assert.equal(creates.length >= 1 && fullLog.split('pr create').length - 1, 1, `gh pr create called ${fullLog.split('pr create').length - 1} times`);
  assert.match(fullLog, /bd-101/, 'PR title/body lacks the item');
  assert.match(fullLog, /Brief: briefs\//, 'PR title/body lacks the Brief reference');
  rmSync(scene.root, { recursive: true, force: true });
});

test('refusals: no verdict, fail verdict, wrong nonce, force, publish:off, empty diff', () => {
  const scene = makeScene();
  const brief = 'briefs/x-1.md';
  // no verdict file
  let r = scene.runPublish(['20260914T000000Z', '1', 'n1', brief]);
  assert.equal(r.status, 1, 'missing verdict must refuse');
  assert.match(r.stderr, /no verdict/i);
  // fail verdict
  verdictFile(scene.home, '20260914T000000Z', '2', 'n2', 'fail');
  r = scene.runPublish(['20260914T000000Z', '2', 'n2', brief]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pass/i);
  // wrong nonce
  verdictFile(scene.home, '20260914T000000Z', '3', 'n3');
  r = scene.runPublish(['20260914T000000Z', '3', 'WRONG', brief]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /nonce|pass/i);
  // force
  verdictFile(scene.home, '20260914T000000Z', '4', 'n4');
  r = scene.runPublish(['20260914T000000Z', '4', 'n4', brief, '--force']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /force/i);
  // publish disabled scene
  const off = makeScene({ publish: 'false' });
  verdictFile(off.home, '20260914T000000Z', '1', 'n1');
  r = off.runPublish(['20260914T000000Z', '1', 'n1', brief]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /publish.*not enabled/i);
  rmSync(off.root, { recursive: true, force: true });
  // empty diff: publish the same green state twice
  const t1 = scene.tick();
  assert.equal(t1.status, 0, `tick exit ${t1.status}\n${t1.stdout}${t1.stderr}`);
  const env = scene.envelopeOf();
  r = scene.runPublish([env.ts, '1', envAt(scene, env.ts), 'briefs/x-1.md']);
  assert.equal(r.status, 1, 'second publish of the same state must refuse');
  assert.match(r.stderr, /nothing to publish/i);
  rmSync(scene.root, { recursive: true, force: true });
});

/** Dig the nonce of the passing attempt out of the verdict file run.sh kept. */
function envAt(scene, ts) {
  const files = readdirSync(path.join(scene.home, 'verdicts')).filter((f) => f.startsWith(ts));
  const j = JSON.parse(readFileSync(path.join(scene.home, 'verdicts', files[0]), 'utf8'));
  return j.nonce;
}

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
