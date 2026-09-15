#!/usr/bin/env node
/**
 * Tests for scaffold.mjs — Task 14 (worktree + isolation for L2).
 *
 * Fixture strategy: a synthetic git repo in a temp dir, a worker home under
 * `<repo>/.loops/<id>/` with a hand-written worker.yaml and the verbatim
 * home .gitignore (as the spec stage renders it). HOME is overridden in the
 * spawned scaffold so the dsh profile stub never lands in the real ~/.dsh.
 *
 * Cases 1-4 and 7 are the Task 14 acceptance criteria (RED until the L2
 * scaffold path exists); 5-6 guard existing behavior.
 *
 * Run: node dsh-loops/scripts/scaffold.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCAFFOLD = path.join(HERE, 'scaffold.mjs');
const PACK = path.resolve(HERE, '..');
const GITIGNORE = readFileSync(path.join(PACK, 'templates/gitignore.tpl'), 'utf8');

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  assert.equal(r.status, 0, `${cmd} ${args.join(' ')} failed\n${r.stderr}`);
  return r.stdout.trim();
}

function makeRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'scaffold-repo-'));
  sh('git', ['-C', dir, 'init', '-b', 'main']);
  sh('git', ['-C', dir, 'config', 'user.email', 'test@looping']);
  sh('git', ['-C', dir, 'config', 'user.name', 'looping-test']);
  writeFileSync(path.join(dir, 'file.txt'), 'base\n');
  sh('git', ['-C', dir, 'add', '.']);
  sh('git', ['-C', dir, 'commit', '-m', 'base']);
  return dir;
}

function makeHome(repo, id, overrides = {}) {
  const home = path.join(repo, '.loops', id);
  mkdirSync(home, { recursive: true });
  const w = {
    id,
    mode: 'local',
    autonomy: 'L1',
    source: { type: 'beads', config: { repo } },
    trigger: { type: 'cron', spec: `0 21 * * * # looping:${id}` },
    sink: { type: 'file', paths: ['briefs/'] },
    artifacts: [{ name: 'brief', path: 'briefs/', format: 'md', required: true }],
    models: { maker: { provider: 'zai', model: 'glm-5.3-flash' } },
    budget: { ticksPerDay: 2, dailyCap: 100000 },
    status: 'draft',
    paused: false,
    createdAt: '2026-09-14T00:00:00.000Z',
    ...overrides,
  };
  const toYaml = (v, ind = '') => {
    if (Array.isArray(v)) {
      return v
        .map((item) => {
          if (item === null || typeof item !== 'object') return `${ind}- ${JSON.stringify(item)}`;
          const [[k0, v0], ...rest] = Object.entries(item);
          const head = `${ind}- ${k0}: ${JSON.stringify(v0)}`;
          return [head, ...rest.map(([k, val]) => `${ind}  ${k}: ${JSON.stringify(val)}`)].join('\n');
        })
        .join('\n');
    }
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    const lines = [];
    for (const [k, val] of Object.entries(v)) {
      if (val === null || typeof val !== 'object') lines.push(`${ind}${k}: ${JSON.stringify(val)}`);
      else {
        lines.push(`${ind}${k}:`);
        lines.push(toYaml(val, `${ind}  `));
      }
    }
    return lines.join('\n');
  };
  writeFileSync(path.join(home, 'worker.yaml'), toYaml(w) + '\n');
  writeFileSync(path.join(home, '.gitignore'), GITIGNORE);
  return home;
}

function runScaffold(home) {
  const fakeHome = mkdtempSync(path.join(tmpdir(), 'scaffold-home-'));
  const r = spawnSync(process.execPath, [SCAFFOLD, home], {
    encoding: 'utf8',
    env: { ...process.env, HOME: fakeHome },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, fakeHome };
}

const L2_EXTRA = {
  autonomy: 'L2',
  verify: { commands: ['npm test'] },
  isolation: { mode: 'worktree', baseBranch: 'main' },
  publish: false,
  retries: 3,
  models: { maker: { provider: 'zai', model: 'glm-5.3-flash' }, verifier: { provider: 'zai', model: 'glm-5.3' } },
};

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

test('L2: scaffold creates the worktree inside the home on branch looping/<id>', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l2-ok', { dshRepo: '/nonexistent', ...L2_EXTRA });
  const base = sh('git', ['-C', repo, 'rev-parse', 'main']);
  const { code, stdout } = runScaffold(home);
  assert.equal(code, 0, `exit ${code}\nstdout: ${stdout}`);
  const wt = path.join(home, 'worktree');
  assert.ok(existsSync(path.join(wt, '.git')), 'worktree/.git missing');
  const list = sh('git', ['-C', repo, 'worktree', 'list', '--porcelain']);
  const wtKey = path.join(realpathSync(home), 'worktree'); // git registers real paths
  assert.ok(list.includes(`worktree ${wtKey}`), 'worktree not registered in the target repo');
  assert.equal(sh('git', ['-C', wt, 'rev-parse', '--abbrev-ref', 'HEAD']), 'looping/scaffold-l2-ok');
  assert.equal(sh('git', ['-C', repo, 'rev-parse', 'looping/scaffold-l2-ok']), base, 'branch not at baseBranch');
  const status = sh('git', ['-C', repo, 'status', '--porcelain', '-uall']);
  assert.ok(!status.split('\n').some((l) => l.includes('worktree')), `worktree leaks into git status:\n${status}`);
  assert.equal(readFileSync(path.join(home, '.gitignore'), 'utf8'), GITIGNORE, 'home .gitignore changed');
  rmSync(repo, { recursive: true, force: true });
});

test('L2: re-scaffold is idempotent and never resets the branch', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l2-again', { dshRepo: '/nonexistent', ...L2_EXTRA });
  assert.equal(runScaffold(home).code, 0);
  const wt = path.join(home, 'worktree');
  writeFileSync(path.join(wt, 'change.txt'), 'evidence\n');
  sh('git', ['-C', wt, 'add', '.']);
  sh('git', ['-C', wt, 'commit', '-m', 'wip evidence']);
  const head = sh('git', ['-C', wt, 'rev-parse', 'HEAD']);
  const { code, stdout } = runScaffold(home);
  assert.equal(code, 0, `exit ${code}\nstdout: ${stdout}`);
  assert.match(stdout, /worktree exists.*left untouched/);
  assert.equal(sh('git', ['-C', wt, 'rev-parse', 'HEAD']), head, 're-scaffold reset the branch');
  rmSync(repo, { recursive: true, force: true });
});

test('L2 without isolation → refusal naming isolation, nothing rendered', () => {
  const repo = makeRepo();
  const { isolation, ...extraNoIso } = L2_EXTRA;
  const home = makeHome(repo, 'scaffold-l2-noiso', { dshRepo: '/nonexistent', ...extraNoIso });
  const { code, stderr } = runScaffold(home);
  assert.equal(code, 1);
  assert.match(stderr, /isolation/);
  assert.ok(!existsSync(path.join(home, 'worktree')), 'worktree created despite refusal');
  assert.ok(!existsSync(path.join(home, 'run.sh')), 'run.sh rendered despite refusal');
  rmSync(repo, { recursive: true, force: true });
});

test('L2 without verify.commands → refusal naming verify.commands', () => {
  const repo = makeRepo();
  const { verify, ...extraNoVerify } = L2_EXTRA;
  const home = makeHome(repo, 'scaffold-l2-noverify', { dshRepo: '/nonexistent', ...extraNoVerify });
  const { code, stderr } = runScaffold(home);
  assert.equal(code, 1);
  assert.match(stderr, /verify\.commands/);
  assert.ok(!existsSync(path.join(home, 'worktree')));
  rmSync(repo, { recursive: true, force: true });
});

test('L1: no worktree dir, no new ignore entries, .gitignore untouched', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l1-plain', { dshRepo: '/nonexistent' });
  const { code, stdout } = runScaffold(home);
  assert.equal(code, 0, `exit ${code}\nstdout: ${stdout}`);
  assert.ok(!existsSync(path.join(home, 'worktree')), 'L1 scaffold created worktree/');
  assert.equal(readFileSync(path.join(home, '.gitignore'), 'utf8'), GITIGNORE, 'L1 scaffold touched .gitignore');
  const status = sh('git', ['-C', repo, 'status', '--porcelain', '-uall']);
  assert.ok(!status.split('\n').some((l) => l.includes('worktree')));
  rmSync(repo, { recursive: true, force: true });
});

test('autonomy L3 → explicit refusal', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l3-bad', { dshRepo: '/nonexistent', autonomy: 'L3' });
  const { code, stderr } = runScaffold(home);
  assert.equal(code, 1);
  assert.match(stderr, /autonomy/);
  rmSync(repo, { recursive: true, force: true });
});

test('stale worktree dir (exists, not registered) → refusal with recovery hint', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l2-stale', { dshRepo: '/nonexistent', ...L2_EXTRA });
  mkdirSync(path.join(home, 'worktree'), { recursive: true });
  writeFileSync(path.join(home, 'worktree', 'stray.txt'), 'x\n');
  const { code, stderr } = runScaffold(home);
  assert.equal(code, 1);
  assert.match(stderr, /stale|worktree remove/i);
  rmSync(repo, { recursive: true, force: true });
});

test('L2 render: verify patch (verifier model, tool-fs off), verifier skill, L2 run.sh, verdicts dir', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l2-render', {
    dshRepo: '/nonexistent',
    ...L2_EXTRA,
    models: {
      maker: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
      verifier: { provider: 'zai', model: 'glm-5.3' },
    },
  });
  const { code, stdout } = runScaffold(home);
  assert.equal(code, 0, `exit ${code}\nstdout: ${stdout}`);
  const verifyPatch = readFileSync(path.join(home, 'profile.verify.patch.yml'), 'utf8');
  assert.match(verifyPatch, /model: glm-5\.3/, 'verifier model missing from the verify patch');
  assert.match(verifyPatch, /- id: tool-fs[\s\S]*?disabled: true/, 'tool-fs disable row missing');
  assert.ok(!verifyPatch.includes('{{'), 'unrendered placeholder in the verify patch');
  assert.match(verifyPatch, /- id: llm-pi-ai[\s\S]*?zai:/, 'pi-ai route row missing for the zai verifier');
  const vskill = readFileSync(path.join(home, 'skills', 'scaffold-l2-render-verifier', 'SKILL.md'), 'utf8');
  assert.match(vskill, /name: scaffold-l2-render-verifier/);
  assert.match(vskill, /verify\.commands/, 'verifier skill does not run verify.commands');
  const runsh = readFileSync(path.join(home, 'run.sh'), 'utf8');
  assert.match(runsh, /profile\.verify\.patch\.yml/, 'L2 run.sh never calls the verifier');
  assert.match(runsh, /retries=3/, 'L2 run.sh lacks the rendered retry count');
  assert.match(runsh, /nonce=/, 'L2 run.sh has no per-attempt nonce');
  assert.ok(existsSync(path.join(home, 'verdicts')), 'verdicts/ dir not created');
  const mskill = readFileSync(path.join(home, 'skills', 'scaffold-l2-render', 'SKILL.md'), 'utf8');
  assert.match(mskill, /QUARANTINED/, 'L2 maker skill ignores quarantined items');
  assert.match(mskill, /worktree/, 'L2 maker skill does not mention the worktree');
  const hooksJson = readFileSync(path.join(home, 'hooks', 'hooks.json'), 'utf8');
  JSON.parse(hooksJson);
  assert.match(hooksJson, /PreToolUse/);
  assert.match(hooksJson, /deny-push/, 'hooks.json does not run the deny script');
  assert.ok(existsSync(path.join(home, 'hooks', 'deny-push.js')), 'deny-push.js not rendered');
  assert.match(verifyPatch + readFileSync(path.join(home, 'profile.patch.yml'), 'utf8'),
    /insert:[\s\S]*?hooks-claude-code[\s\S]*?configPath: hooks\/hooks\.json/,
    'the hooks row is not inserted into the L2 maker patch');
  rmSync(repo, { recursive: true, force: true });
});

test('L1 render carries no hooks row', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l1-nohooks', { dshRepo: '/nonexistent' });
  const { code, stdout } = runScaffold(home);
  assert.equal(code, 0, `exit ${code}\nstdout: ${stdout}`);
  const patch = readFileSync(path.join(home, 'profile.patch.yml'), 'utf8');
  assert.doesNotMatch(patch, /hooks-claude-code/, 'L1 patch must not carry the hooks row');
  assert.ok(!existsSync(path.join(home, 'hooks')), 'L1 scaffold rendered hooks/');
  rmSync(repo, { recursive: true, force: true });
});

test('same-family maker/verifier models → warning on stderr, exit 0', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l2-samefamily', { dshRepo: '/nonexistent', ...L2_EXTRA });
  const { code, stderr } = runScaffold(home);
  assert.equal(code, 0, `exit ${code}\nstderr: ${stderr}`);
  assert.match(stderr, /same provider family/i);
  rmSync(repo, { recursive: true, force: true });
});

test('launchd trigger: scaffold renders a valid plist (label, hour/minute, absolute run.sh)', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l2-launchd', {
    dshRepo: '/nonexistent',
    ...L2_EXTRA,
    trigger: { type: 'launchd', spec: '21:30' },
  });
  const { code, stdout } = runScaffold(home);
  assert.equal(code, 0, `exit ${code}\nstdout: ${stdout}`);
  const plist = readFileSync(path.join(home, 'com.looping.scaffold-l2-launchd.plist'), 'utf8');
  assert.match(plist, /<string>com\.looping\.scaffold-l2-launchd<\/string>/);
  assert.match(plist, /<key>StartCalendarInterval<\/key>/);
  assert.match(plist, /<integer>21<\/integer>/);
  assert.match(plist, /<integer>30<\/integer>/);
  assert.match(plist, new RegExp(`<string>${home}/run.sh</string>`));
  assert.ok(!plist.includes('{{'), 'unrendered placeholder in the plist');
  assert.match(stdout, /cp .*plist .*Library\/LaunchAgents/, 'no exact install command printed');
  assert.match(stdout, /launchctl load/);
  rmSync(repo, { recursive: true, force: true });
});

test('launchd trigger with a bad spec → refusal naming the HH:MM format', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l2-launchd-bad', {
    dshRepo: '/nonexistent',
    ...L2_EXTRA,
    trigger: { type: 'launchd', spec: 'каждый вечер' },
  });
  const { code, stderr } = runScaffold(home);
  assert.equal(code, 1);
  assert.match(stderr, /HH:MM/);
  rmSync(repo, { recursive: true, force: true });
});

test('cron trigger: no plist rendered, cron line printed as before', () => {
  const repo = makeRepo();
  const home = makeHome(repo, 'scaffold-l2-cron-plain', { dshRepo: '/nonexistent', ...L2_EXTRA });
  const { code, stdout } = runScaffold(home);
  assert.equal(code, 0, `exit ${code}\nstdout: ${stdout}`);
  assert.ok(!existsSync(path.join(home, 'com.looping.scaffold-l2-cron-plain.plist')), 'plist rendered for a cron worker');
  assert.match(stdout, /crontab -e/);
  rmSync(repo, { recursive: true, force: true });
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
