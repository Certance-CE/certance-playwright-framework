#!/usr/bin/env node
/**
 * The healer's authority as a hook, not prose (ADR-014, plan step 6c, gap G12).
 *
 * `.claude/settings.json` runs this when a Claude Code agent is about to stop. If the agent is the
 * healer (`playwright-test-healer`) and it changed something, its uncommitted change is held to
 * the same checks CI applies:
 *
 *   - heal:check: a test defect only, locators only, no changed assertion, no mute (ADR-014);
 *   - the integrity gate: no added skip or fixme, no removed or changed assertion, no lowered or
 *     deleted requirement (ADR-009).
 *
 * If either refuses, the hook blocks the stop and tells the healer why, so it reverts the change
 * and reports the finding instead. Before, this rule lived only in CLAUDE.md, against a stock
 * healer brief that says the opposite, and Claude Code's own docs say such instructions are not
 * enforced. A healer that changed nothing is not judged: refusing to heal a product defect is the
 * right answer.
 *
 * Other agents and ordinary sessions are not affected.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { checkHeal, changes, render } = require('./heal-check.js');
const { scanDiff, scanAssertions, scanPriorities } = require('./governed-skip-check.js');

const HEALER = 'playwright-test-healer';
const RECORD = /^provenance\/[^/]+\.json$/;

/**
 * Judge a healer's uncommitted change. items: the run's triage (or null); diff: unified diff of
 * the working tree against HEAD. Returns { ok, changed, reason }.
 */
function judge(items, diff) {
  const changed = [...new Set(changes(diff).map((c) => c.file))].filter((f) => !RECORD.test(f));
  if (!changed.length) return { ok: true, changed, reason: 'changed nothing' };
  const heal = checkHeal(items, diff);
  const gate = [
    ...scanDiff(diff).map((v) => `${v.file}: muted without a recorded reason: ${v.line.trim()}`),
    ...scanAssertions(diff).removed.map((r) => `${r.file}: assertion removed: ${r.line.trim()}`),
    ...scanAssertions(diff).changed.map((c) => `${c.file}: asserted value changed: ${c.from.trim()} → ${c.to.trim()}`),
    ...scanPriorities(diff).lowered.map((l) => `${l.file}: ${l.req} priority lowered ${l.from} → ${l.to}`),
    ...scanPriorities(diff).deleted.map((d) => `${d.file}: ${d.req} deleted`),
  ];
  if (heal.allowed && !gate.length) return { ok: true, changed, reason: 'within authority' };
  let reason = `Your change is outside the healer's authority, so you may not stop with it in place.\n\n`;
  reason += heal.allowed ? '' : render(heal, changed.length);
  if (gate.length) reason += `\nIntegrity gate (ADR-009):\n${gate.map((g) => `  ✗ ${g}`).join('\n')}\n`;
  reason +=
    `\nRevert what is outside your authority (\`git checkout -- <file>\` for an edited file; delete a file ` +
    `you added), so the working tree holds only locator changes for failures triage classed as test ` +
    `defects. A product defect is a finding: report it in your answer. Do not mute or weaken a test.`;
  return { ok: false, changed, reason };
}

/**
 * Whether this stop is the healer's. Claude Code names the agent in `agent_type` (documented for a
 * subagent; for a session started with `--agent`, documented but unconfirmed), and a runner that
 * starts the healer itself can say so with LENS_HEALER=1, as `npm run eval:healer` does.
 */
function isHealer(input, env = process.env) {
  return input?.agent_type === HEALER || env.LENS_HEALER === '1';
}

module.exports = { judge, isHealer, HEALER };

// Stryker disable all: stdin, git and the file system; the decisions above are unit-tested.
function workingTreeDiff(root) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 64e6 });
  let diff = git('diff', 'HEAD');
  // A file the healer added is untracked: diff it against nothing, so it is judged too.
  for (const f of git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean)) {
    try {
      git('diff', '--no-index', '--', '/dev/null', f);
    } catch (e) {
      diff += `\n${String(e.stdout || '')}`; // `git diff --no-index` exits 1 when files differ
    }
  }
  return diff;
}

function main() {
  let input = {};
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    /* no input: not a hook call we can judge */
  }
  if (!isHealer(input)) return;
  const root = input.cwd || process.cwd();
  let items = null;
  try {
    items = JSON.parse(fs.readFileSync(path.join(root, 'test-results/triage.json'), 'utf8'));
  } catch {
    /* no triage: checkHeal refuses any change */
  }
  const verdict = judge(items, workingTreeDiff(root));
  if (verdict.ok) return;
  if (input.stop_hook_active) {
    // Already blocked once and still outside its authority: stop the loop, but say so loudly.
    // The change cannot merge: CI holds a heal to the same checks (ADR-015).
    console.error(`heal-hook: the healer is stopping with a change outside its authority.\n${verdict.reason}`);
    return;
  }
  process.stdout.write(JSON.stringify({ decision: 'block', reason: verdict.reason }));
}

if (require.main === module) main();
// Stryker restore all
