#!/usr/bin/env node
/**
 * deny-push.js — the mechanical publication ban for looping L2 agents
 * (SPEC §2.11, probe №7). Runs as a Claude-Code PreToolUse hook on the bash
 * tool: the payload arrives on stdin, a deny decision on stdout blocks the
 * command BEFORE execution. Publication belongs to run.sh (outside any
 * agent session) — an agent never pushes, opens, or merges PRs.
 *
 * Reads a command the way an agent actually writes it: splits on shell
 * separators (;, &&, ||, |, newlines) and judges each segment that STARTS
 * with git/gh (after an optional sudo). A quoted string inside another
 * command (grep "git push") is an argument, not a command — allowed.
 */
const FORBIDDEN = {
  git: (tokens) => tokens.includes('push'),
  gh: (tokens) => tokens.includes('pr') && ['create', 'merge'].some((t) => tokens.includes(t)),
};

const segmentsOf = (command) =>
  command
    .split(/(?:&&|\|\||;|\||\n|\()/)
    .map((s) => s.trim().replace(/^sudo\s+/, '').replace(/^["'](.*?)["']$/, '$1').trim())
    .filter(Boolean);

const forbiddenSegment = (command) => {
  for (const segment of segmentsOf(command)) {
    const tokens = segment.split(/\s+/);
    const rule = FORBIDDEN[tokens[0]];
    if (rule && rule(tokens.slice(1))) return segment;
  }
  return null;
};

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', () => {
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    process.exit(0); // unreadable payload: the codec treats this as "no decision"
  }
  if (payload?.tool_name !== 'bash') process.exit(0);
  const command = payload?.tool_input?.command;
  if (typeof command !== 'string') process.exit(0);
  const segment = forbiddenSegment(command);
  if (!segment) process.exit(0);
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason:
        `looping: publication is run.sh-only (SPEC §2.11) — this bash call is denied: "${segment}". `
        + 'git push and gh pr create/merge belong to bin/publish.sh, never to an agent session.',
    },
  }));
});
