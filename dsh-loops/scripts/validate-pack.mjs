#!/usr/bin/env node
/**
 * validate-pack.mjs — self-check of the looping pack (SPEC §6, gate before commit).
 *
 * Usage: node dsh-loops/scripts/validate-pack.mjs [packDir]
 *   packDir defaults to the directory containing scripts/.
 *
 * Checks (exit 1 with file + reason on violation):
 *   - every skills/<name>/SKILL.md: valid frontmatter (name == directory, description
 *     present, no `disable-model-invocation` — the chain is model-invoked, §2.7),
 *     a `## Next stage` tail naming the exact successor from the §2.7 map
 *     (looping-accept → human + looping-ops; looping-ops is a standing surface,
 *     not a chain link — no tail required), no `hermes` / `automation create`,
 *     and every pack-relative file mentioned in the body exists;
 *   - templates/*.tpl: only placeholders from the map in references/worker-schema.md,
 *     naive render leaves no `{{` behind; hooks.json.tpl (Task 16) must render
 *     to valid JSON when it exists;
 *   - no `hermes` / `automation create` in templates.
 *
 * Missing skills are a warning, never a failure — the pack is authored
 * incrementally and the validator must not fail falsely while fewer than
 * seven skills exist.
 *
 * The forbidden-string scan deliberately covers authoring surfaces only
 * (skills + templates): this script itself names the literals.
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PACK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packDir = path.resolve(process.argv[2] ?? DEFAULT_PACK);

const CHAIN = [
  'looping-router',
  'looping-interview',
  'looping-spec',
  'looping-scaffold',
  'looping-test',
  'looping-accept',
];
const OPS = 'looping-ops';
const ALL_SKILLS = [...CHAIN, OPS];

// Successors per the §2.7 map. looping-accept hands off to the human; the
// standing operations surface it may name is looping-ops.
const NEXT = new Map(
  CHAIN.slice(0, -1).map((name, i) => [name, CHAIN[i + 1]])
);
NEXT.set('looping-accept', OPS);

// Placeholder map — mirrors references/worker-schema.md §"Карта плейсхолдеров".
const PLACEHOLDERS = new Set([
  'id', 'mode', 'autonomy',
  'source_type', 'source_repo',
  'trigger_type', 'trigger_spec',
  'maker_provider', 'maker_model',
  'verifier_provider', 'verifier_model',
  'retries', 'isolation_base_branch',
  'maker_directive_l2', 'verifier_directive',
  'home_abs', 'trigger_hour', 'trigger_minute',
  'budget_ticks_per_day', 'budget_daily_cap',
  'created_at', 'dsh_repo', 'path', 'directive',
]);

const FORBIDDEN = [/\bhermes\b/i, /automation\s+create/i];

// Pack-relative path prefixes whose mentions must resolve to real files.
const PACK_PREFIXES = '(?:references|templates|scripts|skills|cobus-templates|cobus-docs|humanlayer)';
const MENTION_RE = new RegExp(`\\b(?:dsh-loops/)?${PACK_PREFIXES}/[A-Za-z0-9._/-]+`, 'g');

const errors = [];
const warnings = [];
const rel = (p) => path.relative(packDir, p) || '.';

function error(file, message) {
  errors.push(`${rel(file)}: ${message}`);
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

function parseFrontmatter(text, file) {
  if (!text.startsWith('---\n')) {
    error(file, 'missing frontmatter (must open with ---)');
    return null;
  }
  const end = text.indexOf('\n---', 4);
  if (end === -1) {
    error(file, 'frontmatter not closed (no closing ---)');
    return null;
  }
  const body = text.slice(4, end);
  const fm = {};
  for (const line of body.split('\n')) {
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (m) fm[m[1]] = m[2].trim();
  }
  return fm;
}

function tailBody(text) {
  const start = /^##\s+Next stage\s*$/m.exec(text);
  if (!start) return null;
  const rest = text.slice(start.index + start[0].length);
  const next = /^##\s+/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

async function validateSkill(file, name) {
  const text = await readFile(file, 'utf8');

  for (const re of FORBIDDEN) {
    const m = re.exec(text);
    if (m) error(file, `forbidden string "${m[0]}" (§5: no hermes / automation create)`);
  }

  const fm = parseFrontmatter(text, file);
  if (fm) {
    if (!fm.name) error(file, 'frontmatter: name missing');
    else if (fm.name !== name) error(file, `frontmatter: name "${fm.name}" != directory "${name}"`);
    if (!fm.description) error(file, 'frontmatter: description missing or empty');
    if ('disable-model-invocation' in fm) {
      error(file, 'frontmatter: disable-model-invocation present — the chain is model-invoked (§2.7)');
    }
  }

  // Next stage tail — required for the six chain stages, exempt for ops.
  if (NEXT.has(name)) {
    const tail = tailBody(text);
    if (tail === null) {
      error(file, 'missing "## Next stage" tail (§2.7)');
    } else {
      const successor = NEXT.get(name);
      if (!tail.includes(successor)) {
        error(file, `Next stage tail does not name the §2.7 successor "${successor}"`);
      }
      for (const m of tail.matchAll(/looping-[a-z-]+/g)) {
        const mentioned = m[0];
        if (mentioned !== successor && mentioned !== name) {
          error(file, `Next stage tail names "${mentioned}" — outside the §2.7 successor map`);
        }
      }
    }
  }

  // Mentioned pack files must exist. dsh-loops/… resolves the same as bare
  // prefixes (packDir IS dsh-loops).
  for (const m of text.matchAll(MENTION_RE)) {
    let ref = m[0].replace(/[.,;:)'"]+$/, '');
    if (ref.startsWith('dsh-loops/')) ref = ref.slice('dsh-loops/'.length);
    if (!(await exists(path.join(packDir, ref)))) {
      error(file, `mentions missing file "${ref}"`);
    }
  }
}

async function validateTemplate(file) {
  const text = await readFile(file, 'utf8');

  for (const re of FORBIDDEN) {
    const m = re.exec(text);
    if (m) error(file, `forbidden string "${m[0]}" (§5: no hermes / automation create)`);
  }

  let rendered = text;
  for (const m of text.matchAll(/\{\{([^}]+)\}\}/g)) {
    const ph = m[1].trim();
    if (!PLACEHOLDERS.has(ph)) {
      error(file, `unknown placeholder "{{${m[1]}}}" — not in the references/worker-schema.md map`);
    }
    rendered = rendered.split(m[0]).join('x');
  }
  if (rendered.includes('{{')) {
    error(file, 'malformed placeholder syntax survives a naive render (stray "{{")');
  }

  // hooks.json.tpl (Task 16): rendered rules must parse as JSON — a broken
  // hooks file degrades silently to "no hooks" (harness-facts, Task 3).
  if (path.basename(file) === 'hooks.json.tpl') {
    try {
      JSON.parse(rendered);
    } catch (err) {
      error(file, `rendered hooks.json.tpl is not valid JSON: ${err.message}`);
    }
  }
}

async function main() {
  if (!(await exists(packDir))) {
    console.error(`ERROR: pack directory not found: ${packDir}`);
    process.exit(1);
  }

  let foundSkills = 0;
  for (const name of ALL_SKILLS) {
    const file = path.join(packDir, 'skills', name, 'SKILL.md');
    if (await exists(file)) {
      foundSkills += 1;
      await validateSkill(file, name);
    } else {
      warnings.push(`skill ${name} not authored yet`);
    }
  }

  const templatesDir = path.join(packDir, 'templates');
  let templateCount = 0;
  if (await exists(templatesDir)) {
    for (const entry of await readdir(templatesDir)) {
      if (entry.endsWith('.tpl')) {
        templateCount += 1;
        await validateTemplate(path.join(templatesDir, entry));
      }
    }
  } else {
    warnings.push('templates/ directory not found');
  }

  for (const w of warnings) console.warn(`WARN: ${w}`);
  if (errors.length > 0) {
    for (const e of errors) console.error(`ERROR: ${e}`);
    console.error(`validate-pack: ${errors.length} error(s), pack INVALID`);
    process.exit(1);
  }
  console.log(
    `validate-pack: OK (skills ${foundSkills}/${ALL_SKILLS.length}, templates ${templateCount}` +
      (foundSkills < ALL_SKILLS.length ? '; missing skills listed as warnings above' : '') +
      ')'
  );
}

main().catch((err) => {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
});
