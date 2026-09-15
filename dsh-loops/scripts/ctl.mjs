#!/usr/bin/env node
/**
 * ctl.mjs — standing operations for looping workers (SPEC §2.8, Task 12).
 *
 * Usage:
 *   node ctl.mjs status [--all]   scan cwd/.loops (+ ~/loops and roots: from
 *                                 ~/loops/config.yaml with --all); live checks
 *   node ctl.mjs install <id>     (re)create the dsh profile stub, print the
 *                                 trigger commands — installs NOTHING
 *   node ctl.mjs pause <id>       paused: true in worker.yaml (run.sh short-circuits)
 *   node ctl.mjs resume <id>      paused: false
 *   node ctl.mjs remove <id>      print the removal commands, execute nothing
 *
 * Status checks are facts, not files: profile = ~/.dsh/profiles/<id>/package.json
 * exists; trigger = the marker `# looping:<id>` in `crontab -l` output (cron) or
 * the plist ~/Library/LaunchAgents/com.looping.<id>.plist (launchd).
 */
import { readFile, readdir, stat, writeFile, access, realpath } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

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

async function readWorker(home) {
  return parse(await readFile(path.join(home, 'worker.yaml'), 'utf8'));
}

async function scanRoot(root, out) {
  const loopsDir = path.join(root, '.loops');
  if (!(await exists(loopsDir))) return;
  for (const entry of await readdir(loopsDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const home = path.join(loopsDir, entry.name);
      if (await exists(path.join(home, 'worker.yaml'))) out.push(home);
    }
  }
}

async function cronHas(marker) {
  const r = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
  if (r.status !== 0) return false; // no crontab at all
  return r.stdout.includes(marker);
}

async function triggerInstalled(w) {
  if (w.trigger.type === 'cron') return cronHas(`looping:${w.id}`);
  return exists(path.join(process.env.HOME, 'Library/LaunchAgents', `com.looping.${w.id}.plist`));
}

async function profileExists(id) {
  return exists(path.join(process.env.HOME, '.dsh/profiles', id, 'package.json'));
}

async function lastRun(home) {
  const runsDir = path.join(home, 'runs');
  if (!(await exists(runsDir))) return null;
  const files = (await readdir(runsDir)).filter((f) => f.endsWith('.json')).sort();
  if (files.length === 0) return null;
  return parse(await readFile(path.join(runsDir, files[files.length - 1]), 'utf8'));
}

/** L2 worktree state — facts, not files (mirrors scaffold.mjs step 0). */
async function worktreeFacts(home, w) {
  const repo = w.source.config.repo;
  const wt = path.join(home, 'worktree');
  const wtKey = path.join(await realpath(home), 'worktree'); // git registers real paths
  const list = spawnSync('git', ['-C', repo, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' });
  const registered = list.status === 0 && list.stdout.split('\n').some((l) => l === `worktree ${wtKey}`);
  const dirThere = await exists(wt);
  if (registered && dirThere) {
    const st = spawnSync('git', ['-C', wt, 'status', '--porcelain'], { encoding: 'utf8' });
    const lines = st.stdout.split('\n').filter(Boolean);
    return { state: lines.length === 0 ? 'clean' : 'dirty', dirty: lines.length };
  }
  if (registered && !dirThere) return { state: 'stale (registered, directory missing — install recreates)' };
  if (!registered && dirThere) return { state: 'stale (directory exists, not registered)' };
  return { state: 'missing (install creates it)' };
}

/** The worker's single open PR (AYCE) — url, null for none, 'unavailable'. */
function openPr(home, w) {
  const gh = process.env.GH_BIN ?? 'gh';
  const r = spawnSync(gh,
    ['pr', 'list', '--head', `looping/${w.id}`, '--state', 'open', '--json', 'number,url'],
    { encoding: 'utf8', cwd: path.join(home, 'worktree') });
  if (r.status !== 0) return 'unavailable';
  try {
    const prs = JSON.parse(r.stdout);
    return prs[0]?.url ?? null;
  } catch {
    return 'unavailable';
  }
}

async function findHome(id) {
  // workers live in cwd/.loops, ~/loops, or configured roots
  const roots = [process.cwd()];
  const globalRoot = path.join(process.env.HOME, 'loops');
  if (await exists(globalRoot)) roots.push(globalRoot);
  const cfg = path.join(globalRoot, 'config.yaml');
  if (await exists(cfg)) {
    const c = parse(await readFile(cfg, 'utf8'));
    for (const r of c.roots ?? []) roots.push(r);
  }
  for (const root of roots) {
    for (const mode of ['.loops', '']) {
      const home = path.join(root, mode, id);
      if (await exists(path.join(home, 'worker.yaml'))) return home;
    }
  }
  return null;
}

async function cmdStatus(all) {
  const homes = [];
  await scanRoot(process.cwd(), homes);
  if (all) {
    // global workers live directly under ~/loops/<id> (no .loops wrapper)
    const globalRoot = path.join(process.env.HOME, 'loops');
    if (await exists(globalRoot)) {
      for (const entry of await readdir(globalRoot, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          const home = path.join(globalRoot, entry.name);
          if (await exists(path.join(home, 'worker.yaml'))) homes.push(home);
        }
      }
    }
    const cfg = path.join(globalRoot, 'config.yaml');
    if (await exists(cfg)) {
      const c = parse(await readFile(cfg, 'utf8'));
      for (const r of c.roots ?? []) await scanRoot(r, homes);
    }
  }
  const seen = new Set();
  const unique = homes.filter((h) => (seen.has(h) ? false : seen.add(h)));
  if (unique.length === 0) {
    console.log(all ? 'no workers found (cwd/.loops, ~/loops, roots)' : 'no workers in cwd/.loops (use --all for global roots)');
    return;
  }
  for (const home of unique) {
    const w = await readWorker(home);
    const [profile, trigger, run] = await Promise.all([
      profileExists(w.id), triggerInstalled(w), lastRun(home),
    ]);
    let extra = '';
    if (w.autonomy === 'L2') {
      const facts = await worktreeFacts(home, w);
      const pr = openPr(home, w);
      const used = Array.isArray(run?.attempts) ? run.attempts.length : 0;
      const cap = w.retries ?? 3;
      extra =
        `  branch:   looping/${w.id} (base ${w.isolation?.baseBranch ?? '?'})\n` +
        `  pr:       ${pr === null ? 'none open' : pr === 'unavailable' ? 'gh unavailable' : pr}\n` +
        `  worktree: ${facts.state}${facts.dirty ? ` (${facts.dirty} files)` : ''}\n` +
        `  attempts: ${used}/${cap} last tick${run?.escalated ? ' (escalated — item quarantined)' : ''}\n`;
    }
    console.log(
      `${w.id}  ${w.autonomy} ${w.mode}  status=${w.status}${w.paused ? ' PAUSED' : ''}\n` +
      `  home:    ${home}\n` +
      `  profile: ${profile ? 'yes' : 'MISSING (~/.dsh/profiles/' + w.id + ')'}\n` +
      `  trigger: ${trigger ? `installed (${w.trigger.type})` : `not installed (${w.trigger.spec})`}\n` +
      `  last:    ${run ? `${run.ts} exit=${run.exitCode} brief=${run.brief}` : 'no runs yet'}\n` +
      extra
    );
  }
}

async function cmdInstall(id) {
  const home = await findHome(id) ?? fail(`worker "${id}" not found (cwd/.loops, ~/loops, roots)`);
  const w = await readWorker(home);
  const profileDir = path.join(process.env.HOME, '.dsh/profiles', id);
  const pkgFile = path.join(profileDir, 'package.json');
  if (!(await exists(pkgFile))) {
    const { mkdir } = await import('node:fs/promises');
    await mkdir(profileDir, { recursive: true });
    await writeFile(pkgFile, JSON.stringify({
      name: `dsh-profile-${id}`,
      private: true,
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless'] } },
    }, null, 2) + '\n');
    console.log(`created profile stub ~/.dsh/profiles/${id}/package.json`);
  } else {
    console.log(`profile ~/.dsh/profiles/${id} already exists`);
  }
  // L2 machine-binding: (re)create the worktree — a new machine clones the
  // home without it (gitignored), and a crashed tick can leave a stale
  // registration. Mirrors scaffold.mjs step 0: never reset a live branch.
  if (w.autonomy === 'L2') {
    if (!w.isolation?.baseBranch) fail('L2 worker without isolation.baseBranch — fix worker.yaml first');
    const repo = w.source.config.repo;
    const wt = path.join(home, 'worktree');
    const wtKey = path.join(await realpath(home), 'worktree'); // git registers real paths
    const list = spawnSync('git', ['-C', repo, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' });
    const registered = list.status === 0 && list.stdout.split('\n').some((l) => l === `worktree ${wtKey}`);
    const dirThere = await exists(wt);
    if (registered && dirThere) {
      console.log(`worktree already in place — left untouched (${wt})`);
    } else if (dirThere && !registered) {
      fail(`worktree path ${wt} exists but is not registered — stale; recover with 'git -C ${repo} worktree remove --force ${wt}' (or delete the directory), then re-run`);
    } else {
      if (registered && !dirThere) {
        spawnSync('git', ['-C', repo, 'worktree', 'prune'], { encoding: 'utf8' });
      }
      const add = spawnSync('git',
        ['-C', repo, 'worktree', 'add', '-B', `looping/${id}`, wt, w.isolation.baseBranch],
        { encoding: 'utf8' });
      if (add.status !== 0) fail(`git worktree add failed: ${add.stderr.trim()}`);
      console.log(`created worktree ${wt} (branch looping/${id} at ${w.isolation.baseBranch})`);
    }
  }
  console.log('\nTrigger commands (run by hand, nothing was installed):');
  if (w.trigger.type === 'cron') {
    console.log(`  crontab -e   # add: ${w.trigger.spec}`);
  } else {
    console.log(`  cp ${path.join(home, `com.looping.${id}.plist`)} ~/Library/LaunchAgents/`);
    console.log(`  launchctl load ~/Library/LaunchAgents/com.looping.${id}.plist   # catches up missed firings on wake`);
  }
}

async function setPaused(id, value) {
  const home = await findHome(id) ?? fail(`worker "${id}" not found`);
  const file = path.join(home, 'worker.yaml');
  const raw = await readFile(file, 'utf8');
  const w = parse(raw);
  const next = raw.replace(/^paused:.*$/m, `paused: ${value}`);
  if (next === raw && w.paused !== value) fail('could not edit the paused field');
  await writeFile(file, next);
  console.log(`${id}: paused=${value} (${home})`);
}

async function cmdRemove(id) {
  const home = await findHome(id) ?? fail(`worker "${id}" not found`);
  const w = await readWorker(home);
  console.log(`Removal commands for ${id} — nothing executed, review and run by hand:\n`);
  if (w.trigger.type === 'cron') {
    console.log(`  crontab -e            # remove the line: ${w.trigger.spec}`);
  } else {
    console.log(`  launchctl unload ~/Library/LaunchAgents/com.looping.${id}.plist`);
    console.log(`  rm ~/Library/LaunchAgents/com.looping.${id}.plist`);
  }
  if (w.autonomy === 'L2') {
    console.log(`  gh pr close <n> -R <repo>   # if a PR is still open for looping/${w.id}`);
    console.log(`  git -C ${w.source.config.repo} worktree remove ${path.join(home, 'worktree')}`);
    console.log(`  git -C ${w.source.config.repo} branch -D looping/${w.id}`);
  }
  console.log(`  rm -rf ~/.dsh/profiles/${id}`);
  console.log(`  rm -rf ${home}`);
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  switch (cmd) {
    case 'status': return cmdStatus(arg === '--all');
    case 'install': return cmdInstall(arg ?? fail('usage: ctl.mjs install <id>'));
    case 'pause': return setPaused(arg ?? fail('usage: ctl.mjs pause <id>'), true);
    case 'resume': return setPaused(arg ?? fail('usage: ctl.mjs resume <id>'), false);
    case 'remove': return cmdRemove(arg ?? fail('usage: ctl.mjs remove <id>'));
    default: fail('usage: ctl.mjs status [--all] | install <id> | pause <id> | resume <id> | remove <id>');
  }
}

main().catch((err) => fail(err.message));
