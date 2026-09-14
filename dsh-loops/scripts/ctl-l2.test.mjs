#!/usr/bin/env node
/**
 * Tests for ctl.mjs L2 behavior (Task 19: status details, install
 * recreating the worktree, remove printing without executing).
 *
 * Run: node dsh-loops/scripts/ctl-l2.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCAFFOLD = path.join(HERE, 'scaffold.mjs');
const CTL = path.join(HERE, 'ctl.mjs');

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  assert.equal(r.status, 0, `${cmd} ${args.join(' ')} failed\n${r.stderr}${r.stdout}`);
  return { stdout: r.stdout.trim(), stderr: r.stderr.trim() };
}

const GH = `#!/usr/bin/env bash
state="$GH_STATE"
if [ "$1" = pr ] && [ "$2" = list ]; then
  [ -s "$state" ] && cat "$state" || echo "[]"
fi
exit 0
`;

function makeScene() {
  const root = mkdtempSync(path.join(tmpdir(), 'ctl-l2-'));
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
  const gh = path.join(stubDir, 'gh');
  writeFileSync(gh, GH);
  chmodSync(gh, 0o755);
  const ghState = path.join(stubDir, 'gh-state');
  writeFileSync(ghState, '');
  const fakeHome = path.join(root, 'home');
  mkdirSync(fakeHome, { recursive: true });

  const id = 'ctl-l2-probe';
  const home = path.join(repo, '.loops', id);
  mkdirSync(home, { recursive: true });
  writeFileSync(path.join(home, 'worker.yaml'), [
    `id: ${id}`,
    'mode: local',
    'autonomy: L2',
    `dshRepo: ${stubDir}`,
    'source:',
    '  type: beads',
    '  config:',
    `    repo: ${repo}`,
    'trigger:',
    '  type: cron',
    `  spec: '0 22 * * * # looping:${id}'`,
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

  // A last-run envelope so status can show the attempts trail.
  writeFileSync(path.join(home, 'runs', '20260915T000000Z.json'), JSON.stringify({
    id, autonomy: 'L2', ts: '20260915T000000Z', exitCode: 1, durationSec: 5,
    brief: 'briefs/20260915T000000Z-2.md',
    models: {
      maker: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
      verifier: { provider: 'zai', model: 'glm-5.3' },
    },
    attempts: [
      { n: 1, makerExit: 0, verifierExit: 0, verdict: 'fail' },
      { n: 2, makerExit: 0, verifierExit: 0, verdict: 'fail' },
    ],
    escalated: true, infraAbort: null, publish: null, noOpTick: false,
  }));

  const env = () => ({ ...process.env, HOME: fakeHome, GH_BIN: gh, GH_STATE: ghState });
  const ctl = (...args) => spawnSync(process.execPath, [CTL, ...args], {
    encoding: 'utf8', env: env(), cwd: repo,
  });
  const base = sh('git', ['-C', repo, 'rev-parse', 'main']).stdout;
  return { root, repo, home, stubDir, id, ctl, ghState, base };
}

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

test('status L2: branch, PR url, clean worktree, attempts trail, escalated', () => {
  const scene = makeScene();
  writeFileSync(scene.ghState, JSON.stringify([{ number: 8, url: 'https://github.com/ruttybob/ybg/pull/8' }]));
  const r = scene.ctl('status');
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /ctl-l2-probe\s+L2/);
  assert.match(r.stdout, /branch:\s+looping\/ctl-l2-probe/);
  assert.match(r.stdout, /pull\/8/);
  assert.match(r.stdout, /worktree:\s+clean/);
  assert.match(r.stdout, /attempts:\s+2\/3/);
  assert.match(r.stdout, /escalated/);
  rmSync(scene.root, { recursive: true, force: true });
});

test('status L2: no PR open, dirty worktree', () => {
  const scene = makeScene();
  writeFileSync(path.join(scene.home, 'worktree', 'wip.txt'), 'dirty\n');
  const r = scene.ctl('status');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /pr:\s+none open/);
  assert.match(r.stdout, /worktree:\s+dirty/);
  rmSync(scene.root, { recursive: true, force: true });
});

test('status L2: deleted worktree directory detected as stale', () => {
  const scene = makeScene();
  rmSync(path.join(scene.home, 'worktree'), { recursive: true, force: true });
  const r = scene.ctl('status');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /worktree:\s+stale/);
  rmSync(scene.root, { recursive: true, force: true });
});

test('install recreates a deleted worktree; second install is a no-op', () => {
  const scene = makeScene();
  rmSync(path.join(scene.home, 'worktree'), { recursive: true, force: true });
  const r = scene.ctl('install', scene.id);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /created worktree/);
  const wt = path.join(scene.home, 'worktree');
  assert.ok(readFileSync(path.join(wt, '.git'), 'utf8').trim().length > 0, 'worktree not recreated');
  assert.equal(sh('git', ['-C', wt, 'rev-parse', 'HEAD']).stdout, scene.base, 'recreated branch not at base');
  // a local commit must survive a re-install (never reset)
  writeFileSync(path.join(wt, 'keep.txt'), 'evidence\n');
  sh('git', ['-C', wt, 'add', '.']);
  sh('git', ['-C', wt, 'commit', '-qm', 'evidence']);
  const head = sh('git', ['-C', wt, 'rev-parse', 'HEAD']).stdout;
  const r2 = scene.ctl('install', scene.id);
  assert.equal(r2.status, 0, `${r2.stdout}${r2.stderr}`);
  assert.match(r2.stdout, /already in place|left untouched/);
  assert.equal(sh('git', ['-C', wt, 'rev-parse', 'HEAD']).stdout, head, 're-install reset the branch');
  rmSync(scene.root, { recursive: true, force: true });
});

test('remove prints worktree + branch commands and changes nothing', () => {
  const scene = makeScene();
  const before = sh('git', ['-C', scene.repo, 'worktree', 'list']).stdout;
  const r = scene.ctl('remove', scene.id);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /git -C .* worktree remove/);
  assert.match(r.stdout, /branch -D looping\/ctl-l2-probe/);
  const after = sh('git', ['-C', scene.repo, 'worktree', 'list']).stdout;
  assert.equal(after, before, 'remove mutated git state');
  assert.ok(readFileSync(path.join(scene.home, 'worker.yaml'), 'utf8').includes('autonomy: L2'),
    'remove mutated the home');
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
