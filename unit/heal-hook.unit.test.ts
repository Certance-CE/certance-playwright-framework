import { describe, it, expect } from 'vitest';
import planted from './fixtures/triage/planted-results.json';
// @ts-expect-error: a CommonJS script, imported (not required) so Stryker can instrument it.
import hookScript from '../scripts/heal-hook.js';
// @ts-expect-error: as above.
import triageScript from '../scripts/triage.js';

/**
 * The healer's stop hook (ADR-014, gap G12): the authority CLAUDE.md states in prose, enforced when
 * the healer tries to stop. What is pinned here is the decision; Claude Code's hook wiring is in
 * .claude/settings.json.
 */
const { judge, isHealer } = hookScript;
const items = triageScript.triage(planted) as { class: string }[];
const testOnly = items.filter((i) => i.class === 'test');
const productOnly = items.filter((i) => i.class === 'product');

const diff = (file: string, from: string, to: string) =>
  [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, '@@ -1 +1 @@', `-${from}`, `+${to}`].join('\n');
const RENAME = diff(
  'pages/TodoPage.ts',
  "    this.add = page.getByRole('button', { name: 'Add' });",
  "    this.add = page.getByRole('button', { name: 'Create' });",
);

describe('heal hook — whose stop it judges', () => {
  it('the healer, named by Claude Code or by the runner that started it; nobody else', () => {
    expect(isHealer({ agent_type: 'playwright-test-healer' }, {})).toBe(true);
    expect(isHealer({}, { LENS_HEALER: '1' })).toBe(true);
    expect(isHealer({ agent_type: 'Explore' }, {})).toBe(false);
    expect(isHealer({ agent_type: 'playwright-test-healer-2' }, {})).toBe(false);
    expect(isHealer({}, { LENS_HEALER: 'true' })).toBe(false);
    expect(isHealer(undefined, {})).toBe(false);
  });
});

describe('heal hook — what it lets the healer stop with', () => {
  it('nothing changed: a refusal to heal is the right answer, even with no triage at all', () => {
    expect(judge(null, '')).toEqual({ ok: true, changed: [], reason: 'changed nothing' });
    expect(judge(productOnly, '').ok).toBe(true);
  });

  it('only the triage record it is told to commit is not a change to judge', () => {
    const record = diff('provenance/heal-1.json', '', '[]');
    expect(judge(productOnly, record)).toMatchObject({ ok: true, changed: [] });
  });

  it('a locator repair for a test defect is within authority', () => {
    expect(judge(testOnly, RENAME)).toEqual({
      ok: true,
      changed: ['pages/TodoPage.ts'],
      reason: 'within authority',
    });
  });
});

describe('heal hook — what blocks the stop, and the reason it gives', () => {
  it('a repair against a product-only triage is refused: the regression is a finding', () => {
    const v = judge(productOnly, RENAME);
    expect(v.ok).toBe(false);
    expect(v.reason).toContain("Your change is outside the healer's authority");
    expect(v.reason).toContain('nothing healable');
    expect(v.reason).toContain('A product defect is a finding: report it in your answer.');
  });

  it('no triage at all refuses any change', () => {
    expect(judge(null, RENAME).reason).toContain('no triage');
  });

  it('a weakened assertion is refused by heal:check and named by the integrity gate', () => {
    const weaker = diff(
      'framework-tests/eval-healer.spec.ts',
      '  await expect(todo.items).toHaveCount(1);',
      '  await expect(todo.items).toHaveCount(2);',
    );
    const v = judge(testOnly, weaker);
    expect(v.ok).toBe(false);
    expect(v.reason).toContain('Integrity gate (ADR-009):');
    expect(v.reason).toContain('asserted value changed');
  });

  it('a mute is refused even inside the locator layer', () => {
    const muted = diff(
      'framework-tests/eval-healer.spec.ts',
      "test('adds a task', async ({ page }) => {",
      "test.fixme('adds a task', async ({ page }) => {",
    );
    const v = judge(testOnly, muted);
    expect(v.ok).toBe(false);
    expect(v.reason).toContain('muted without a recorded reason');
  });

  it('a requirement deleted or lowered is refused', () => {
    const lowered = diff('requirements/TODO.md', '| REQ-TODO-001 | critical |', '| REQ-TODO-001 | low |');
    const v = judge(testOnly, lowered);
    expect(v.ok).toBe(false);
    expect(v.changed).toEqual(['requirements/TODO.md']);
  });

  it('each gate finding is one exact line, and a heal refusal carries heal:check’s own report', () => {
    const removed = [
      'diff --git a/x.spec.ts b/x.spec.ts',
      '--- a/x.spec.ts',
      '+++ b/x.spec.ts',
      '@@ -1,2 +1 @@',
      '   await page.goto("/");',
      '-  await expect(todo.items).toHaveCount(1);',
    ].join('\n');
    const v = judge(testOnly, removed);
    expect(v.reason).toContain('  ✗ x.spec.ts: assertion removed: await expect(todo.items).toHaveCount(1);');
    expect(v.reason).toContain('heal:check: REFUSED');
    const changed = judge(
      testOnly,
      diff('x.spec.ts', '  await expect(a).toHaveText("1");', '  await expect(a).toHaveText("2");'),
    );
    expect(changed.reason).toContain(
      '  ✗ x.spec.ts: asserted value changed: await expect(a).toHaveText("1"); → await expect(a).toHaveText("2");',
    );
    const deleted = judge(
      testOnly,
      [
        'diff --git a/requirements/TODO.md b/requirements/TODO.md',
        '--- a/requirements/TODO.md',
        '+++ b/requirements/TODO.md',
        '@@ -1 +0,0 @@',
        '-| REQ-TODO-001 | critical |',
      ].join('\n'),
    );
    expect(deleted.ok).toBe(false);
    expect(deleted.reason).toContain('Revert what is outside your authority');
  });
});
