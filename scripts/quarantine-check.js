#!/usr/bin/env node
/**
 * `npm run quarantine:check`: a quarantined scenario has an owner and an end date (D7, ADR-018).
 *
 * A known product defect that fails intermittently can be moved out of the gating run into the
 * quarantine lane (`npm run test:quarantine`), which runs it on every pull request, reports it,
 * and does not block a merge. Quarantine is never silent and never permanent: every scenario or
 * test tagged `@quarantine` must carry, in the same tag line,
 *
 *   @owner:<who>                  the person who answers for it
 *   @quarantine-until:YYYY-MM-DD  the day it comes back into the gate, or is re-decided
 *
 * This check fails when either is missing or malformed, or when the date has passed. It runs in
 * the gating lint job, so an expired quarantine turns the build red until a person re-decides.
 * Putting a test into quarantine is a mute: the commit carries a person's `governed-skip:`
 * reason and `Provenance: human` (ADR-009, ADR-015), never an agent's.
 */
const fs = require('node:fs');
const path = require('node:path');

const TAGGED = /@quarantine(?![\w-])/;

/**
 * files: [{ file, text }]; today: 'YYYY-MM-DD' (UTC).
 * Returns { entries: [{ file, line, owner, until }], problems: [{ file, line, problem }] }.
 */
function checkQuarantine(files, today) {
  const entries = [];
  const problems = [];
  for (const { file, text } of files) {
    String(text)
      .split('\n')
      .forEach((content, i) => {
        // A comment that mentions the tag is prose, not a quarantine.
        if (!TAGGED.test(content) || /^\s*(#|\/\/|\*)/.test(content)) return;
        const line = i + 1;
        const owner = content.match(/@owner:([\w.-]+)/)?.[1];
        const until = content.match(/@quarantine-until:(\S+)/)?.[1];
        const problem = (p) => problems.push({ file, line, problem: p });
        if (!owner) problem('no @owner:<who>');
        if (!until) {
          problem('no @quarantine-until:YYYY-MM-DD');
        } else if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(`${until}T00:00:00Z`))) {
          problem(`@quarantine-until:${until} is not a date (YYYY-MM-DD)`);
        } else if (until < today) {
          problem(`expired on ${until}: bring it back into the gate, or a person re-decides and sets a new date`);
        }
        entries.push({ file, line, owner: owner ?? null, until: until ?? null });
      });
  }
  return { entries, problems };
}

module.exports = { checkQuarantine };

// Stryker disable all: file walking; the decision above is unit-tested.
const ROOT = path.join(__dirname, '..');
const SKIP = new Set(['node_modules', '.git', '.features-gen', 'test-results', 'playwright-report', '.review']);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.feature$|\.spec\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

function main() {
  const files = walk(ROOT).map((f) => ({ file: path.relative(ROOT, f), text: fs.readFileSync(f, 'utf8') }));
  const { entries, problems } = checkQuarantine(files, new Date().toISOString().slice(0, 10));
  for (const e of entries) console.log(`quarantine: ${e.file}:${e.line} owner ${e.owner}, until ${e.until}`);
  if (problems.length) {
    for (const p of problems) console.error(`✖ ${p.file}:${p.line} ${p.problem}`);
    process.exit(1);
  }
  console.log(`✓ quarantine check: ${entries.length} quarantined, each with an owner and a date still ahead`);
}

if (require.main === module) main();
// Stryker restore all
