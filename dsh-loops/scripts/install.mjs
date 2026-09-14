#!/usr/bin/env node
/**
 * install.mjs — install the looping pack's skills into a dsh agent preset (Task 13).
 *
 * Usage: node install.mjs --preset <name> [--uninstall] [--force]
 *
 * Symlinks every dsh-loops/skills/looping-* directory into
 * ~/.dsh/.agent-presets/<preset>/skills/. Idempotent: a link already pointing
 * at the pack is a no-op; a foreign entry at the same name is a named conflict
 * (overwrite only with --force). If the filesystem refuses symlinks, fall back
 * to copying (also --force-gated for existing entries).
 *
 * --uninstall removes ONLY entries that point at (or were copied from) this
 * pack; everything else in the preset is untouched.
 */
import { readFile, readdir, mkdir, rm, cp, lstat, symlink, readlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PACK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS_SRC = path.join(PACK, 'skills');

const args = process.argv.slice(2);
const presetIdx = args.indexOf('--preset');
const preset = presetIdx !== -1 ? args[presetIdx + 1] : undefined;
const uninstall = args.includes('--uninstall');
const force = args.includes('--force');

const fail = (msg) => {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
};

if (!preset) fail('usage: install.mjs --preset <name> [--uninstall] [--force]');

const targetDir = path.join(process.env.HOME, '.dsh', '.agent-presets', preset, 'skills');
const manifestFile = '.looping-pack'; // marker inside copied dirs (fallback mode)

async function packSkills() {
  return (await readdir(SKILLS_SRC, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && e.name.startsWith('looping-'))
    .map((e) => e.name);
}

async function main() {
  const skills = await packSkills();
  if (skills.length === 0) fail('no looping-* skills found in the pack');
  await mkdir(targetDir, { recursive: true });

  for (const name of skills) {
    const src = path.join(SKILLS_SRC, name);
    const dest = path.join(targetDir, name);

    if (uninstall) {
      let st;
      try {
        st = await lstat(dest);
      } catch {
        console.log(`${name}: not installed — skipped`);
        continue;
      }
      if (st.isSymbolicLink()) {
        const link = await readlink(dest);
        if (path.resolve(path.dirname(dest), link) === src) {
          await rm(dest);
          console.log(`${name}: symlink removed`);
        } else {
          console.log(`${name}: symlink points elsewhere (${link}) — untouched`);
        }
      } else if (st.isDirectory()) {
        // copied fallback: only ours if the manifest marker is present
        try {
          await readFile(path.join(dest, manifestFile), 'utf8');
          await rm(dest, { recursive: true });
          console.log(`${name}: copied dir removed (was ours)`);
        } catch {
          console.log(`${name}: directory is not ours — untouched`);
        }
      } else {
        console.log(`${name}: foreign entry — untouched`);
      }
      continue;
    }

    // install
    try {
      const st = await lstat(dest);
      if (st.isSymbolicLink()) {
        const link = await readlink(dest);
        if (path.resolve(path.dirname(dest), link) === src) {
          console.log(`${name}: symlink already correct — no-op`);
        } else if (force) {
          await rm(dest);
          await symlink(src, dest);
          console.log(`${name}: symlink re-pointed (--force, was ${link})`);
        } else {
          fail(`${name}: symlink exists pointing at ${link} — rerun with --force to re-point`);
        }
      } else if (st.isDirectory()) {
        try {
          await readFile(path.join(dest, manifestFile), 'utf8');
          if (force) {
            await rm(dest, { recursive: true });
            try {
              await symlink(src, dest);
              console.log(`${name}: replaced with symlink (--force)`);
            } catch {
              await cp(src, dest, { recursive: true });
              await cp(path.join(SKILLS_SRC, manifestFile), path.join(dest, manifestFile)).catch(() => {});
              console.log(`${name}: re-copied (--force, symlink unavailable)`);
            }
          } else {
            console.log(`${name}: copied install already present — no-op`);
          }
        } catch {
          fail(`${name}: directory exists and is not ours — rerun with --force to replace`);
        }
      } else {
        fail(`${name}: file exists at the destination — resolve by hand or rerun with --force`);
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      // no entry: install
      try {
        await symlink(src, dest);
        console.log(`${name}: symlinked -> ${src}`);
      } catch {
        await cp(src, dest, { recursive: true });
        await writeFile(path.join(dest, manifestFile), `${PACK}\n`);
        console.log(`${name}: copied (symlink unavailable)`);
      }
    }
  }

  if (!uninstall) {
    console.log(`\npack installed into preset "${preset}" (${skills.length} skills)`);
    console.log('note: descriptions load in NEW sessions of the preset (or after a reload)');
  } else {
    console.log(`\npack removed from preset "${preset}" (only its own entries)`);
  }
}

main().catch((err) => fail(err.message));
