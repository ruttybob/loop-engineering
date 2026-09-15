#!/usr/bin/env node
/**
 * scaffold.mjs — materialize a worker from its home (SPEC §2.4-§2.5, §2.9; Tasks 9, 14).
 *
 * Usage: node scaffold.mjs <home>
 *
 * Renders from templates/: profile.patch.yml (+ provider row when the maker
 * rides a pi-ai route), run.sh, the maker skill, the spine from
 * cobus-templates, loop-constraints.md. Creates the dsh profile stub if
 * absent. For L2 also creates the worktree inside the home (branch
 * looping/<id> at isolation.baseBranch) — once, never reset on re-runs.
 * Prints the trigger lines — installs NOTHING (the human installs
 * triggers, §2.3).
 *
 * Idempotent: a re-run renders identical bytes for every generated file and
 * never touches post-run.sh (user-owned), an existing profile package.json,
 * or a registered worktree (its branch holds escalation evidence, §2.4).
 *
 * Refuses: L3 autonomy (§2.1), L2 without verify.commands (§2.10), L2 without
 * isolation {mode: worktree, baseBranch} (§2.9), a stale worktree directory,
 * status accepted (a production worker changes through its spec and a re-test,
 * not a re-scaffold), a missing/invalid worker.yaml.
 */
import { readFile, writeFile, mkdir, chmod, access, realpath } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const PACK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TPL = (name) => path.join(PACK, 'templates', name);
const COBUS = (name) => path.join(PACK, 'cobus-templates', name);

/** pi-ai catalog routes v1 — composition must register them (settings sealed). */
const PI_AI_ROUTES = new Set(['zai']);

const fail = (msg) => {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
};

async function exists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function readTemplate(file) {
  return readFile(file, 'utf8');
}

/** git helper — rejects with git's stderr so refusal messages stay verbatim. */
const git = (args) =>
  new Promise((resolve, reject) => {
    execFile('git', args, { encoding: 'utf8' }, (err, _stdout, stderr) => {
      if (err) reject(new Error(`git ${args.join(' ')}: ${(stderr || err.message).trim()}`));
      else resolve(_stdout.trim());
    });
  });

function render(tpl, values) {
  const out = tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in values)) throw new Error(`no value for placeholder {{${k}}}`);
    return String(values[k]);
  });
  if (out.includes('{{')) throw new Error('unrendered placeholder survives');
  return out;
}

async function main() {
  const home = path.resolve(process.argv[2] ?? fail('usage: scaffold.mjs <home>'));
  const workerFile = path.join(home, 'worker.yaml');
  if (!(await exists(workerFile))) fail(`no worker.yaml in ${home} — run the spec stage first`);

  const w = parse(await readFile(workerFile, 'utf8'));
  if (w.autonomy !== 'L1' && w.autonomy !== 'L2') {
    fail(`autonomy "${w.autonomy}" — v1 generates L1/L2 only; L3 and effector forms are an explicit refusal (§2.1)`);
  }
  const isL2 = w.autonomy === 'L2';
  if (isL2) {
    if (!Array.isArray(w.verify?.commands) || w.verify.commands.length === 0
      || !w.verify.commands.every((c) => typeof c === 'string' && c.trim())) {
      fail('L2 requires verify.commands (>= 1) — no objective signal, no worker (§2.10)');
    }
    if (w.isolation?.mode !== 'worktree') {
      fail(`L2 requires isolation.mode: worktree (got "${w.isolation?.mode ?? 'none'}") — a single sandbox workspaceRoot must cover home + worktree (§2.9)`);
    }
    if (typeof w.isolation.baseBranch !== 'string' || !w.isolation.baseBranch.trim()) {
      fail('L2 requires isolation.baseBranch — the base branch is protected from pushes (§2.9)');
    }
    const verifierProvider = w.models?.verifier?.provider ?? 'zai';
    if (w.models.maker?.provider === verifierProvider) {
      console.error(`WARN: maker and verifier ride the same provider family "${verifierProvider}" — different families catch different blind spots (§2.10); the owner may accept this`);
    }
  }
  if (w.status === 'accepted') {
    fail('status accepted — a production worker changes through its spec and a re-test, not a re-scaffold');
  }
  if (!/^[a-z][a-z0-9-]*$/.test(w.id ?? '')) fail('worker.yaml: id missing or invalid');

  // launchd trigger: spec is a daily HH:MM (StartCalendarInterval — it
  // catches up missed firings on wake; cron does not, man launchd.plist).
  let triggerHour = 0;
  let triggerMinute = 0;
  if (w.trigger?.type === 'launchd') {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(w.trigger.spec ?? '').trim());
    if (!m || +m[1] > 23 || +m[2] > 59) {
      fail(`trigger.spec "${w.trigger.spec}" for launchd must be HH:MM (daily, StartCalendarInterval)`);
    }
    triggerHour = +m[1];
    triggerMinute = +m[2];
  }

  // 0. L2 isolation: the worktree inside the home (§2.9) — before any render,
  //    so a refusal leaves the home untouched. Created once; a re-scaffold
  //    never resets the branch (escalation evidence lives there, §2.4).
  if (isL2) {
    const repo = w.source.config.repo;
    if (typeof repo !== 'string' || !(await exists(repo))) {
      fail(`source.config.repo "${repo}" does not exist — the worktree needs the target repo`);
    }
    try {
      await git(['-C', repo, 'rev-parse', '--verify', w.isolation.baseBranch]);
    } catch {
      fail(`isolation.baseBranch "${w.isolation.baseBranch}" not found in ${repo} — fix worker.yaml before scaffolding`);
    }
    const wt = path.join(home, 'worktree');
    const wtKey = path.join(await realpath(home), 'worktree'); // git registers real paths
    const registered = (await git(['-C', repo, 'worktree', 'list', '--porcelain']))
      .split('\n')
      .some((l) => l === `worktree ${wtKey}`);
    if (registered) {
      console.log('worktree exists — left untouched (a re-scaffold never resets the branch)');
    } else if (await exists(wt)) {
      fail(`worktree path ${wt} exists but is not registered — stale; recover with 'git -C ${repo} worktree remove --force ${wt}' (or delete the directory), then re-run`);
    } else {
      await git(['-C', repo, 'worktree', 'add', '-B', `looping/${w.id}`, wt, w.isolation.baseBranch]);
      console.log(`created worktree ${wt} (branch looping/${w.id} at ${w.isolation.baseBranch})`);
    }
  }

  const values = {
    id: w.id,
    mode: w.mode,
    autonomy: w.autonomy,
    source_type: w.source.type,
    source_repo: w.source.config.repo,
    trigger_type: w.trigger.type,
    trigger_spec: w.trigger.spec,
    maker_provider: w.models.maker.provider,
    maker_model: w.models.maker.model,
    budget_ticks_per_day: w.budget.ticksPerDay,
    budget_daily_cap: w.budget.dailyCap,
    created_at: w.createdAt,
    dsh_repo: w.dshRepo ?? path.join(process.env.HOME, 'pets/harnesses-ai/ya-ow/deepseek-harness'),
    path: '$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
    directive:
      `Follow the ${w.id} skill (its SKILL.md is in this session's skill roots): ` +
      'produce the Brief and print it to stdout; update STATE.md and ' +
      'loop-run-log.md as the skill instructs.',
    verifier_provider: w.models?.verifier?.provider ?? 'zai',
    verifier_model: w.models?.verifier?.model ?? 'glm-5.3',
    retries: w.retries ?? 3,
    isolation_base_branch: w.isolation?.baseBranch ?? 'main',
    home_abs: home,
    trigger_hour: triggerHour,
    trigger_minute: triggerMinute,
    maker_directive_l2:
      `Follow the ${w.id} skill (its SKILL.md is in this session's skill roots): ` +
      `pick ONE open item, implement it inside worktree/ on branch looping/${w.id}, ` +
      'print the Russian Brief to stdout, update STATE.md and loop-run-log.md. ' +
      'Skip items marked QUARANTINED.',
    verifier_directive:
      `Follow the ${w.id}-verifier skill (its SKILL.md is in this session's skill roots): ` +
      'run verify.commands in worktree, review the diff against the named diff base, ' +
      'write the verdict file named in this directive with its nonce, print a short summary. ' +
      'Never edit code.',
  };

  const out = async (rel, content, mode) => {
    const file = path.join(home, rel);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
    if (mode) await chmod(file, mode);
    console.log(`rendered ${rel}`);
  };

  // 1. Composition patch: base rows + pi-ai provider row for a pi-ai maker;
  //    L2 also inserts the hooks-claude-code row (the mechanical push ban).
  let patch = render(await readTemplate(TPL('profile.patch.yml.tpl')), values);
  if (PI_AI_ROUTES.has(w.models.maker.provider)) {
    patch += '\n' + render(await readTemplate(TPL('provider-row.llm-pi-ai.yml.tpl')), values);
  }
  if (isL2) {
    patch += '\n' + await readTemplate(TPL('hooks-row.yml.tpl'));
  }
  await out('profile.patch.yml', patch);

  // 1b. L2: the verifier's delta patch (applied after the maker patch, so
  //     only the verifier's rows differ — §2.4, §2.10).
  if (isL2) {
    let verifyPatch = render(await readTemplate(TPL('profile.verify.patch.yml.tpl')), values);
    if (PI_AI_ROUTES.has(values.verifier_provider)) {
      // Same provider-row template as the maker's, fed the verifier route —
      // the placeholder name is just a slot; templates carry no logic.
      verifyPatch += '\n' + render(await readTemplate(TPL('provider-row.llm-pi-ai.yml.tpl')),
        { ...values, maker_provider: values.verifier_provider });
    }
    await out('profile.verify.patch.yml', verifyPatch);
  }

  // 2. run.sh (executable), maker skill (+ the verifier skill for L2).
  await out('run.sh', render(await readTemplate(TPL(isL2 ? 'run.sh.l2.tpl' : 'run.sh.tpl')), values), 0o755);
  await out(
    path.join('skills', w.id, 'SKILL.md'),
    render(await readTemplate(TPL(isL2 ? 'maker-skill.l2.md.tpl' : 'maker-skill.md.tpl')), values)
  );
  if (isL2) {
    await out(
      path.join('skills', `${w.id}-verifier`, 'SKILL.md'),
      render(await readTemplate(TPL('verifier-skill.md.tpl')), values)
    );
    // Hooks: the deny rules + script (probe №7 shapes; the row is already
    // inserted into the patch above).
    await out(path.join('hooks', 'hooks.json'), await readTemplate(TPL('hooks.json.tpl')));
    await out(path.join('hooks', 'deny-push.js'), await readTemplate(TPL('deny-push.js.tpl')), 0o755);
    // Publication: orchestrator-only, run.sh calls it outside the sandbox.
    await out(path.join('bin', 'publish.sh'), render(await readTemplate(TPL('publish.sh.tpl')), values), 0o755);
  }

  // 2b. launchd trigger: the rendered plist lives in the home as a
  //     reference; installing it (cp + launchctl load) is human hands.
  if (w.trigger.type === 'launchd') {
    await out(`com.looping.${w.id}.plist`, render(await readTemplate(TPL('launchd.plist.tpl')), values));
  }

  // 3. Spine from cobus-templates.
  const state = (await readTemplate(COBUS('STATE.md.template')))
    .replaceAll('{{PROJECT_NAME}}', w.id);
  await out('STATE.md', state);

  const runLog = (await readTemplate(COBUS('loop-run-log.md.template')))
    .replaceAll('YOUR_PROJECT', w.id);
  await out('loop-run-log.md', runLog);

  const budget = (await readTemplate(COBUS('loop-budget.md.template')))
    .replace(/<!--[\s\S]*?-->[\s\S]*$/, '\n')
    + `\n## Limits — ${w.id}\n\n`
    + `| Loop | Max runs/day | Max tokens/day | Max sub-agent spawns/run |\n`
    + `|------|--------------|----------------|--------------------------|\n`
    + `| ${w.id} tick | ${w.budget.ticksPerDay} | ${w.budget.dailyCap} | 0 |\n\n`
    + `## On budget exceed\n\n1. Set \`paused: true\` in worker.yaml (run.sh short-circuits)\n`
    + `2. Append the event to loop-run-log.md\n\n`
    + `## Kill switch\n\n- \`paused: true\` in worker.yaml; resume only after the human clears it\n`;
  await out('loop-budget.md', budget);

  await out('loop-constraints.md',
    `# Constraints — ${w.id}\n\n`
    + (isL2
      ? `- Autonomy: L2 repo-writer — edits live inside worktree/ (branch looping/${w.id}); the main tree is read-only for the worker.\n`
        + `- Objective bar: verify.commands in worker.yaml, judged by the independent verifier (§2.10); publishing is run.sh-only.\n`
      : `- Autonomy: L1 report-only — reads the source, writes only this home.\n`)
    + `- Sink: ${w.sink.paths.join(', ')} (plus the spine files).\n`
    + `- Budget: ${w.budget.ticksPerDay} ticks/day, ${w.budget.dailyCap} tokens/day.\n`
    + `- Trigger (${w.trigger.type}): installed and removed by the human only.\n`
    + `- Source: ${w.source.type} at ${w.source.config.repo} — ${isL2 ? 'edited only through the worktree' : 'read-only'}.\n`);

  // 4. Directories; post-run.sh stub only when absent (never overwritten).
  const dirs = ['briefs', 'runs', 'sessions', 'storages'];
  if (isL2) dirs.push('verdicts');
  for (const d of dirs) {
    await mkdir(path.join(home, d), { recursive: true });
  }
  const postRun = path.join(home, 'post-run.sh');
  if (!(await exists(postRun))) {
    await writeFile(postRun,
      '#!/usr/bin/env bash\n# post-run.sh — user-owned hook; the scaffold never overwrites this file.\nexit 0\n');
    await chmod(postRun, 0o755);
    console.log('created post-run.sh (stub, user-owned from here)');
  } else {
    console.log('post-run.sh exists — left untouched');
  }

  // 5. dsh profile stub (~/.dsh/profiles/<id>/package.json) — never overwritten.
  const profileDir = path.join(process.env.HOME, '.dsh/profiles', w.id);
  const pkgFile = path.join(profileDir, 'package.json');
  if (!(await exists(pkgFile))) {
    await mkdir(profileDir, { recursive: true });
    await writeFile(pkgFile, JSON.stringify({
      name: `dsh-profile-${w.id}`,
      private: true,
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless'] } },
    }, null, 2) + '\n');
    console.log(`created profile stub ~/.dsh/profiles/${w.id}/package.json`);
  } else {
    console.log(`profile ~/.dsh/profiles/${w.id} exists — left untouched`);
  }

  // 6. Trigger lines — printed, never installed (§2.3: triggers are human hands).
  console.log('\nTrigger lines (install by hand, nothing was installed):');
  if (w.trigger.type === 'cron') {
    console.log(`  crontab -e   # add: ${w.trigger.spec}`);
  } else {
    console.log(`  cp ${path.join(home, `com.looping.${w.id}.plist`)} ~/Library/LaunchAgents/`);
    console.log(`  launchctl load ~/Library/LaunchAgents/com.looping.${w.id}.plist   # catches up missed firings on wake`);
  }
  console.log(`\nnext: node dsh-loops/scripts/verify.mjs ${home}   # one tick + the §2.6 bar`);
}

main().catch((err) => fail(err.message));
