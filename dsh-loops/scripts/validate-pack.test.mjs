#!/usr/bin/env node
/**
 * Tests for validate-pack.mjs.
 *
 * Fixture strategy: build a synthetic pack in a temp dir (real templates copied
 * from ../templates, seven valid SKILL.md fixtures), mutate one thing per case,
 * and assert the validator exits 1 naming the file. The pristine fixture and
 * the real pack must both exit 0.
 *
 * Run: node dsh-loops/scripts/validate-pack.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VALIDATOR = path.join(HERE, 'validate-pack.mjs');
const PACK = path.resolve(HERE, '..');

const CHAIN = [
  'looping-router',
  'looping-interview',
  'looping-spec',
  'looping-scaffold',
  'looping-test',
  'looping-accept',
];
const SKILLS = [...CHAIN, 'looping-ops'];

function skillMd(name, { tail = true } = {}) {
  const fm = [
    '---',
    `name: ${name}`,
    `description: Stage of the looping pipeline; invoked by the previous stage tail or explicitly as /${name}.`,
    '---',
    '',
    `# ${name}`,
    '',
    'Body. See references/worker-schema.md for the worker contract.',
    '',
  ].join('\n');
  if (!tail) return fm;
  let nextSection;
  if (name === 'looping-accept') {
    nextSection = [
      '## Next stage',
      '',
      'Artifact: checklist done, status: accepted. Gate: the human installs the trigger by hand.',
      'Next: hand off to the human; standing operations surface is `looping-ops`.',
      '',
    ];
  } else {
    const next = CHAIN[CHAIN.indexOf(name) + 1];
    nextSection = [
      '## Next stage',
      '',
      'Artifact produced. Gate passed (explicit human answer).',
      `Next: invoke \`${next}\`.`,
      '',
    ];
  }
  return fm + nextSection.join('\n');
}

function makePack() {
  const dir = mkdtempSync(path.join(tmpdir(), 'validate-pack-test-'));
  cpSync(path.join(PACK, 'templates'), path.join(dir, 'templates'), { recursive: true });
  mkdirSync(path.join(dir, 'references'), { recursive: true });
  writeFileSync(path.join(dir, 'references', 'worker-schema.md'), '# schema\n');
  for (const name of SKILLS) {
    mkdirSync(path.join(dir, 'skills', name), { recursive: true });
    writeFileSync(path.join(dir, 'skills', name, 'SKILL.md'), skillMd(name));
  }
  return dir;
}

function runValidator(dir) {
  const r = spawnSync(process.execPath, [VALIDATOR, dir], { encoding: 'utf8' });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

let pack;

test('pristine fixture pack exits 0', () => {
  const { code, stdout } = runValidator(pack);
  assert.equal(code, 0, `exit ${code}\nstdout: ${stdout}`);
});

test('real pack exits 0 (skills may be partially authored)', () => {
  const { code, stderr } = runValidator(PACK);
  assert.equal(code, 0, `exit ${code}\nstderr: ${stderr}`);
});

test('broken frontmatter (no closing fence) exits 1', () => {
  const file = path.join(pack, 'skills/looping-router/SKILL.md');
  writeFileSync(file, '---\nname: looping-router\ndescription: x\n');
  const { code, stderr } = runValidator(pack);
  assert.equal(code, 1);
  assert.match(stderr, /looping-router/);
});

test('name != directory exits 1', () => {
  const file = path.join(pack, 'skills/looping-spec/SKILL.md');
  writeFileSync(file, skillMd('looping-spec').replace('name: looping-spec', 'name: looping-wrong'));
  const { code, stderr } = runValidator(pack);
  assert.equal(code, 1);
  assert.match(stderr, /name/);
});

test('missing description exits 1', () => {
  const file = path.join(pack, 'skills/looping-test/SKILL.md');
  writeFileSync(file, skillMd('looping-test').replace(/description: .*\n/, ''));
  const { code, stderr } = runValidator(pack);
  assert.equal(code, 1);
  assert.match(stderr, /description/);
});

test('disable-model-invocation flag exits 1', () => {
  const file = path.join(pack, 'skills/looping-router/SKILL.md');
  writeFileSync(
    file,
    skillMd('looping-router').replace(
      '\n---\n\n# ',
      '\ndisable-model-invocation: true\n---\n\n# '
    )
  );
  const { code, stderr } = runValidator(pack);
  assert.equal(code, 1);
  assert.match(stderr, /disable-model-invocation/);
});

test('missing Next stage tail exits 1', () => {
  const file = path.join(pack, 'skills/looping-interview/SKILL.md');
  writeFileSync(file, skillMd('looping-interview', { tail: false }));
  const { code, stderr } = runValidator(pack);
  assert.equal(code, 1);
  assert.match(stderr, /Next stage/);
});

test('successor outside the §2.7 map exits 1', () => {
  const file = path.join(pack, 'skills/looping-router/SKILL.md');
  writeFileSync(
    file,
    skillMd('looping-router').replace('invoke `looping-interview`', 'invoke `looping-scaffold`')
  );
  const { code, stderr } = runValidator(pack);
  assert.equal(code, 1);
  assert.match(stderr, /looping-scaffold|successor/i);
});

test('"hermes" in a skill exits 1', () => {
  const file = path.join(pack, 'skills/looping-spec/SKILL.md');
  writeFileSync(file, skillMd('looping-spec').replace('Body.', 'Body. Run hermes to automate.'));
  const { code, stderr } = runValidator(pack);
  assert.equal(code, 1);
  assert.match(stderr, /hermes/);
});

test('"automation create" in a skill exits 1', () => {
  const file = path.join(pack, 'skills/looping-test/SKILL.md');
  writeFileSync(
    file,
    skillMd('looping-test').replace('Body.', 'Body. Use `automation create` here.')
  );
  const { code, stderr } = runValidator(pack);
  assert.equal(code, 1);
  assert.match(stderr, /automation create/);
});

test('unknown template placeholder exits 1', () => {
  const file = path.join(pack, 'templates/worker.yaml.tpl');
  writeFileSync(file, 'id: {{bogus_var}}\n');
  const { code, stderr } = runValidator(pack);
  assert.equal(code, 1);
  assert.match(stderr, /bogus_var/);
});

test('skill mentioning a missing file exits 1', () => {
  const file = path.join(pack, 'skills/looping-scaffold/SKILL.md');
  writeFileSync(
    file,
    skillMd('looping-scaffold').replace('Body.', 'Body. Copy templates/never-lands.tpl first.')
  );
  const { code, stderr } = runValidator(pack);
  assert.equal(code, 1);
  assert.match(stderr, /never-lands\.tpl/);
});

let failed = 0;
for (const { name, fn } of cases) {
  pack = makePack();
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`not ok - ${name}\n  ${err.message.split('\n').join('\n  ')}`);
  } finally {
    rmSync(pack, { recursive: true, force: true });
  }
}

if (failed > 0) {
  console.error(`\n${failed}/${cases.length} tests failed`);
  process.exit(1);
}
console.log(`\n${cases.length}/${cases.length} tests passed`);
