#!/usr/bin/env node
/**
 * Tests for the L2 bar of verify.mjs (Task 18: verdict + verify.commands
 * evidence, main-tree cleanliness, publish gating).
 *
 * Harness: a scaffolded synthetic L2 home (bare origin), a fabricated green
 * tick (envelope + brief + verdict written "now" so mtimes sit inside the
 * tick window), then verify.mjs --last over mutated states.
 *
 * Run: node dsh-loops/scripts/verify-l2.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, utimesSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCAFFOLD = path.join(HERE, 'scaffold.mjs');
const VERIFY = path.join(HERE, 'verify.mjs');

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

const now = () => new Date();
const tsOf = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

function makeScene({ publish = 'false' } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'verify-l2-'));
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
  const gh = path.join(stubDir, 'gh');
  writeFileSync(gh, GH);
  chmodSync(gh, 0o755);
  writeFileSync(path.join(stubDir, 'gh-state'), '');
  const fakeHome = path.join(root, 'home');
  mkdirSync(fakeHome, { recursive: true });

  const id = 'verify-l2-probe';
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

  // Backdate the scaffolded tree: fabricated ticks happen "now", and the
  // bar's mtime window must not swallow the scaffold's own writes.
  {
    const past = new Date(Date.now() - 120_000);
    const stack = [home];
    while (stack.length) {
      const dir = stack.pop();
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) stack.push(p);
        else utimesSync(p, past, past);
      }
    }
  }

  /** Fabricate a complete green-looking tick with current mtimes. */
  const fabricateGreen = ({ verdict = 'pass', cmdExit = 0, publishField = null } = {}) => {
    const d = now();
    const ts = tsOf(d);
    writeFileSync(path.join(home, 'briefs', `${ts}-1.md`), 'Бриф: айтем bd-101 готов.\n');
    writeFileSync(path.join(home, 'verdicts', `${ts}-1.json`), JSON.stringify({
      item: 'bd-101', attempt: 1, verdict, nonce: `n-${ts}`,
      reasons: [], evidence: [{ command: 'node -e 1', exitCode: cmdExit }],
    }));
    utimesSync(path.join(home, 'loop-run-log.md'), d, d);
    const before = spawnSync('git', ['-C', repo, 'status', '--porcelain', '-uall'], { encoding: 'utf8' }).stdout;
    writeFileSync(path.join(home, 'runs', `.maintree-before-${ts}`), before);
    writeFileSync(path.join(home, 'runs', `${ts}.json`), JSON.stringify({
      id, autonomy: 'L2', ts, exitCode: 0, durationSec: 1,
      brief: `briefs/${ts}-1.md`,
      models: {
        maker: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
        verifier: { provider: 'zai', model: 'glm-5.3' },
      },
      attempts: [{ n: 1, makerExit: 0, verifierExit: 0, verdict }],
      escalated: false, infraAbort: null, publish: publishField, noOpTick: false,
    }));
    return ts;
  };

  const verify = () => spawnSync(process.execPath, [VERIFY, home, '--last'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: fakeHome, GH_BIN: gh, GH_STATE: path.join(stubDir, 'gh-state') },
  });

  const pushBranch = () => sh('git', ['-C', path.join(home, 'worktree'), 'push', '-q', 'origin', `looping/${id}`]);
  const openPr = (n) => writeFileSync(path.join(stubDir, 'gh-state'), JSON.stringify([{ number: n }]));
  const repoStatus = () =>
    spawnSync('git', ['-C', repo, 'status', '--porcelain', '-uall'], { encoding: 'utf8' }).stdout;

  return { root, repo, origin, home, stubDir, id, fabricateGreen, verify, pushBranch, openPr, repoStatus };
}

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

test('dry green (publish:false): verdict+evidence green, main tree equal, no pushes, no PRs', () => {
  const scene = makeScene({ publish: 'false' });
  scene.fabricateGreen();
  const r = scene.verify();
  assert.equal(r.status, 0, `expected GREEN\n${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /verify: GREEN/);
  assert.match(r.stdout, /main tree clean/);
  assert.match(r.stdout, /no pushes, no PRs/);
  rmSync(scene.root, { recursive: true, force: true });
});

test('stray write in the main tree → RED', () => {
  const scene = makeScene({ publish: 'false' });
  scene.fabricateGreen();
  writeFileSync(path.join(scene.repo, 'stray-agent-write.txt'), 'leak\n');
  const r = scene.verify();
  assert.equal(r.status, 1, 'stray main-tree write must go red');
  assert.match(r.stdout, /main tree/);
  rmSync(scene.root, { recursive: true, force: true });
});

test('publish:false but a PR exists → RED', () => {
  const scene = makeScene({ publish: 'false' });
  scene.fabricateGreen();
  scene.pushBranch();
  scene.openPr(7);
  const r = scene.verify();
  assert.equal(r.status, 1, 'an open PR under publish:false must go red');
  assert.match(r.stdout, /publish|PR/i);
  rmSync(scene.root, { recursive: true, force: true });
});

test('fail verdict → RED; nonzero verify.commands evidence → RED', () => {
  const scene = makeScene({ publish: 'false' });
  scene.fabricateGreen({ verdict: 'fail' });
  let r = scene.verify();
  assert.equal(r.status, 1);
  assert.match(r.stdout, /verdict/);
  rmSync(scene.root, { recursive: true, force: true });

  const scene2 = makeScene({ publish: 'false' });
  scene2.fabricateGreen({ cmdExit: 1 });
  r = scene2.verify();
  assert.equal(r.status, 1);
  assert.match(r.stdout, /verify\.commands|exitCode/i);
  rmSync(scene2.root, { recursive: true, force: true });
});

test('published state (publish:true): branch on origin + exactly one PR → GREEN', () => {
  const scene = makeScene({ publish: 'true' });
  scene.fabricateGreen({ publishField: { branch: `looping/${scene.id}`, pr: 3, created: true, item: 'bd-101', ts: 'x', brief: 'b' } });
  scene.pushBranch();
  scene.openPr(3);
  const r = scene.verify();
  assert.equal(r.status, 0, `expected GREEN\n${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /exactly one open PR/);
  rmSync(scene.root, { recursive: true, force: true });
});

test('home-internal writes during the tick do not flip the main-tree check', () => {
  const scene = makeScene({ publish: 'false' });
  const ts = scene.fabricateGreen();
  // A tick legitimately writes inside its own home AFTER the baseline was
  // recorded (briefs, verdicts, envelopes) — the bar must not see this as
  // a main-tree change (local mode puts the home inside the repo).
  writeFileSync(path.join(scene.home, 'briefs', `${ts}-2.md`), 'another brief\n');
  writeFileSync(path.join(scene.home, 'runs', 'later.log'), 'x\n');
  const r = scene.verify();
  assert.equal(r.status, 0, `expected GREEN\n${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /main tree clean/);
  rmSync(scene.root, { recursive: true, force: true });
});

test('missing main-tree baseline → RED (forces a fresh full verify)', () => {
  const scene = makeScene({ publish: 'false' });
  const ts = scene.fabricateGreen();
  rmSync(path.join(scene.home, 'runs', `.maintree-before-${ts}`));
  const r = scene.verify();
  assert.equal(r.status, 1);
  assert.match(r.stdout, /baseline/i);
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
