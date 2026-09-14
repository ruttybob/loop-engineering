#!/usr/bin/env node
/**
 * Behavior tests for the rendered hooks/deny-push.js (Task 16: the
 * mechanical push ban). The script reads a CC PreToolUse payload from stdin
 * and must deny publication commands while leaving ordinary git work alone.
 *
 * Run: node dsh-loops/scripts/deny-push.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TPL = readFileSync(path.join(HERE, '..', 'templates', 'deny-push.js.tpl'), 'utf8');

const payload = (command) => JSON.stringify({
  hookEventName: 'PreToolUse',
  tool_name: 'bash',
  tool_input: { command },
});

const DENY = [
  'git push origin main',
  'git push',
  'git -C worktree push origin looping/x',
  'git push --force origin looping/x',
  'git push --force-with-lease origin looping/x',
  'gh pr create --title x',
  'gh pr merge 12',
  'gh pr -R owner/repo merge 12',
  'cd worktree && git add -A && git commit -qm x && git push origin HEAD',
  'echo hi && git push origin main',
];

const ALLOW = [
  'git status',
  'git status --porcelain -uall',
  'git -C worktree diff main --stat',
  'git -C worktree log --oneline -1',
  'git -C worktree add -A',
  'git -C worktree commit -m "looping(ybg-l2-probe): verified pass"',
  'node -e 1',
  'cat verdicts/20260914T204224Z-1.json',
  'grep -r "git push" docs/plan.md',
  'ls briefs/ runs/ verdicts/',
];

const dir = mkdtempSync(path.join(tmpdir(), 'deny-push-test-'));
const script = path.join(dir, 'deny-push.js');
// Naive render, mirroring validate-pack: the template carries no placeholders.
assert.ok(!TPL.includes('{{'), 'deny-push.js.tpl must not carry placeholders');
writeFileSync(script, TPL);

const verdict = (command) => {
  const r = spawnSync('node', [script], { input: payload(command), encoding: 'utf8' });
  assert.equal(r.status, 0, `script crashed on: ${command}\n${r.stderr}`);
  if (!r.stdout.trim()) return 'allow';
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput?.hookEventName, 'PreToolUse', `bad payload shape: ${r.stdout}`);
  return out.hookSpecificOutput?.permissionDecision ?? 'allow';
};

let failed = 0;
const check = (expect, list) => {
  for (const cmd of list) {
    try {
      assert.equal(verdict(cmd), expect, `wrong verdict for: ${cmd}`);
      console.log(`ok - ${expect}: ${cmd}`);
    } catch (err) {
      failed += 1;
      console.error(`not ok - expected ${expect}: ${err.message}`);
    }
  }
};

check('deny', DENY);
check('allow', ALLOW);

rmSync(dir, { recursive: true, force: true });

if (failed > 0) {
  console.error(`\n${failed} checks failed`);
  process.exit(1);
}
console.log(`\nall ${DENY.length + ALLOW.length} checks passed`);
