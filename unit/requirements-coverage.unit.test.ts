import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * P0 — pin two defects in scripts/requirements-coverage.js and guard three
 * behaviours that are currently correct. Found 2026-09-06.
 *
 * The script produces the traceability matrix the README advertises as
 * "24/24 traced to a passing test". Today it will call a critical requirement
 * ✅ covered on a result that passed with no assertion behind it, and its gate
 * passes when a critical requirement's only scenario never ran (a @wip mute).
 * A coverage engine that can be greened by silencing a test is the exact
 * failure Certance is paid to find at clients — so it is pinned here first.
 *
 * TWO tests are RED on purpose (cases 1 and 2a): they are the specification for
 * the P1 fix. The script is deliberately NOT touched in this session — a fix
 * without a prior red test is a claim, not a proof. The tests drive the real
 * script through a child process, so what is pinned is the artefact CI runs.
 */

const SCRIPT = path.join(__dirname, '../scripts/requirements-coverage.js');

type Fixture = {
  requirements?: Record<string, string>; // filename -> markdown
  features?: Record<string, string>; // filename -> gherkin
  steps?: Record<string, string>; // filename -> step-definition TS
  pages?: Record<string, string>; // filename -> page-object TS
  results?: Record<string, unknown>[]; // allure result objects
  gate?: boolean; // REQ_FAIL_ON_GAP=1
  env?: Record<string, string>; // extra environment, e.g. GITHUB_ACTIONS
};

/** Build a synthetic fixture set in a fresh temp dir and run the real script over it. */
function run(f: Fixture) {
  const root = mkdtempSync(path.join(tmpdir(), 'reqcov-'));
  const dir = (name: string, files: Record<string, string> = {}) => {
    const d = path.join(root, name);
    mkdirSync(d, { recursive: true });
    for (const [file, body] of Object.entries(files)) writeFileSync(path.join(d, file), body);
    return d;
  };
  const results = dir('allure-results');
  (f.results ?? []).forEach((r, i) => writeFileSync(path.join(results, `r${i}-result.json`), JSON.stringify(r)));
  const matrix = path.join(root, 'requirements-coverage.md');
  const proc = spawnSync('node', [SCRIPT], {
    encoding: 'utf8',
    env: {
      ...process.env,
      REQ_DIR: dir('requirements', f.requirements),
      FEATURES_DIR: dir('features', f.features),
      STEPS_DIR: dir('steps', f.steps), // not read by the script yet — P1 must honour it
      PAGES_DIR: dir('pages', f.pages), // not read by the script yet — P1 must honour it
      ALLURE_RESULTS_DIR: results,
      REQ_MATRIX_OUT: matrix,
      REQ_FAIL_ON_GAP: f.gate ? '1' : '',
      GITHUB_STEP_SUMMARY: '',
      GITHUB_ACTIONS: '',
      ...f.env,
    },
  });
  return { status: proc.status, stdout: proc.stdout, stderr: proc.stderr, matrix: readFileSync(matrix, 'utf8') };
}

// Shared fragments, so each case reads as a one-line difference from the last.

const REQ = `---
epic: Payments
journey: pay
priority: critical
---

# Payments

## REQ-PAY-001 — Fees are calculated correctly

**Priority:** critical
`;

const FEATURE = (tags = '@regression @req:REQ-PAY-001') => `@app @payments
Feature: Payments

  ${tags}
  Scenario: Fee is calculated correctly
    Given a payment
    When it is priced
    Then the fee is right
`;

const passed = (extra: Record<string, unknown> = {}) => ({
  uuid: 'r1',
  name: 'Fee is calculated correctly',
  status: 'passed',
  stage: 'finished',
  start: 1,
  stop: 2,
  labels: [{ name: 'tag', value: 'req:REQ-PAY-001' }],
  ...extra,
});

// Case 2a: three steps with empty bodies — the name promises a check the body never makes.
const STEPS_EMPTY = `import { createBdd } from 'playwright-bdd';
import { test } from '../../fixtures';

const { Given, When, Then } = createBdd(test);

Given('a payment', async () => {});
When('it is priced', async () => {});
Then('the fee is right', async () => {});
`;

// Case 2b: the Then step asserts, one hop away, through a Page Object method.
const STEPS_ASSERTING = `import { createBdd } from 'playwright-bdd';
import { test } from '../../fixtures';

const { Given, When, Then } = createBdd(test);

Given('a payment', async () => {});
When('it is priced', async () => {});
Then('the fee is right', async ({ payPage }) => {
  await payPage.expectFee();
});
`;

const PAGE_ASSERTING = `import { expect } from '@playwright/test';
import { BasePage } from './BasePage';

export class PayPage extends BasePage {
  private fee = this.page.getByTestId('fee');

  async expectFee() {
    await expect(this.fee).toHaveText('1.00');
  }
}
`;

const req = { 'payments.md': REQ };

/** The matrix row for a requirement, or '' if absent. */
const row = (md: string, id: string) => md.split('\n').find((l) => l.startsWith(`| \`${id}\``)) ?? '';

describe('requirements-coverage — coverage-engine defects and guards', () => {
  it('muted scenario cannot pass the gate', () => {
    // A @wip / muted scenario is excluded from the run, so it produces no result:
    // exactly this fixture (a scenario exists, nothing ran). A critical requirement
    // in that state must NOT pass the gate. RED today: the state is `pending`, which
    // the gate ignores, so the script exits 0.
    const { status, matrix } = run({ requirements: req, features: { 'payments.feature': FEATURE() }, gate: true });
    expect(status).toBe(1);
    expect(row(matrix, 'REQ-PAY-001')).not.toContain('covered');
  });

  it('a green result with no assertion is not coverage', () => {
    // The scenario passed, but its steps assert nothing. Present is not correct.
    // RED today: the script never inspects assertions, so the row says ✅ covered.
    const { matrix } = run({
      requirements: req,
      features: { 'payments.feature': FEATURE() },
      steps: { 'payments.steps.ts': STEPS_EMPTY },
      results: [passed()],
    });
    expect(row(matrix, 'REQ-PAY-001')).not.toContain('covered');
  });

  it('an assertion one hop away in a Page Object counts (positive control)', () => {
    // The assertion lives in a Page Object method the step calls — the golden-rules
    // way. This must still count, so P1's assertion floor does not punish good style.
    const { matrix } = run({
      requirements: req,
      features: { 'payments.feature': FEATURE() },
      steps: { 'payments.steps.ts': STEPS_ASSERTING },
      pages: { 'PayPage.ts': PAGE_ASSERTING },
      results: [passed()],
    });
    expect(row(matrix, 'REQ-PAY-001')).toMatch(/covered|asserted/);
  });

  it('a requirement with no scenario fails the gate', () => {
    // No scenario references the requirement (the tag is @regression, not @req:…),
    // and nothing ran — a genuine gap. A critical gap must fail the gate.
    const { status, matrix } = run({
      requirements: req,
      features: { 'payments.feature': FEATURE('@regression') },
      gate: true,
    });
    expect(status).toBe(1);
    expect(row(matrix, 'REQ-PAY-001')).toContain('gap');
  });

  it('a requirement covered only through an Allure label still counts', () => {
    // No .feature file mentions it; a plain spec reported req:REQ-PAY-001 and passed.
    // That is real coverage and the row must name the test that provides it.
    const { matrix } = run({ requirements: req, results: [passed()] });
    const r = row(matrix, 'REQ-PAY-001');
    expect(r).toContain('covered');
    expect(r).toContain('Fee is calculated correctly');
  });

  it('a skipped result is not coverage', () => {
    // The scenario was skipped, not asserted. A skip is not a pass.
    const { matrix } = run({
      requirements: req,
      features: { 'payments.feature': FEATURE() },
      results: [passed({ status: 'skipped' })],
    });
    expect(row(matrix, 'REQ-PAY-001')).not.toContain('covered');
  });
});

/**
 * Priority provenance and fail-closed gating (ADR-012). A priority says where it came from
 * (source, proposed, decided), and one that is missing, `unset` or misspelt gates as critical.
 * Before this, a missing priority defaulted to `normal` and a typo became a priority the gate
 * never enforced: either way the gate switched itself off for that requirement, silently.
 */
const reqWith = (priorityLine: string, frontmatterPriority = '') =>
  `---\nepic: Payments\njourney: pay\n${frontmatterPriority ? `priority: ${frontmatterPriority}\n` : ''}---\n\n# Payments\n\n## REQ-PAY-001 — Fees are calculated correctly\n\n${priorityLine}\n`;
const gap = { features: { 'payments.feature': FEATURE('@regression') }, gate: true };

describe('requirements-coverage — priority provenance, fail closed', () => {
  it('a requirement with no priority anywhere is unset, and gates as critical', () => {
    const { status, matrix } = run({ requirements: { 'p.md': reqWith('') }, ...gap });
    expect(status).toBe(1);
    expect(row(matrix, 'REQ-PAY-001')).toContain('unset');
    expect(matrix).toContain('Needs a priority (gated as critical until a person sets one)');
  });

  it('a misspelt priority is unset, not a priority the gate ignores', () => {
    const { status, matrix } = run({ requirements: { 'p.md': reqWith('**Priority:** hihg') }, ...gap });
    expect(status).toBe(1);
    expect(matrix).toContain('wrote "hihg"');
  });

  it('an explicit unset gates as critical', () => {
    const line = '**Priority:** unset <!-- the source has no business context -->';
    expect(run({ requirements: { 'p.md': reqWith(line) }, ...gap }).status).toBe(1);
  });

  it('an unset requirement that is covered passes: unset means "treat as critical", not "fail"', () => {
    const { status } = run({
      requirements: { 'p.md': reqWith('**Priority:** unset') },
      features: { 'payments.feature': FEATURE() },
      steps: { 'pay.steps.ts': STEPS_ASSERTING },
      pages: { 'PayPage.ts': PAGE_ASSERTING },
      results: [passed()],
      gate: true,
    });
    expect(status).toBe(0);
  });

  it('a proposed priority is enforced as proposed, and listed for confirmation', () => {
    const line = '**Priority:** critical <!-- proposed: data saved wrong silently -->';
    const { status, matrix } = run({ requirements: { 'p.md': reqWith(line) }, ...gap });
    expect(status).toBe(1);
    expect(row(matrix, 'REQ-PAY-001')).toContain('critical (proposed)');
    expect(matrix).toContain("awaiting a person's confirmation:** `REQ-PAY-001`");
  });

  it('a priority from the source is labelled as such', () => {
    const line = '**Priority:** high <!-- source: Jira priority "High" -->';
    expect(row(run({ requirements: { 'p.md': reqWith(line) }, ...gap }).matrix, 'REQ-PAY-001')).toContain(
      'high (source)',
    );
  });

  it('a person-written normal priority still only reports, as before', () => {
    const { status, matrix } = run({ requirements: { 'p.md': reqWith('**Priority:** normal') }, ...gap });
    expect(status).toBe(0);
    expect(row(matrix, 'REQ-PAY-001')).toContain('| normal |');
  });

  it('the frontmatter default still applies to a requirement without its own line', () => {
    expect(run({ requirements: { 'p.md': reqWith('', 'low') }, ...gap }).status).toBe(0);
  });
});

describe('requirements-coverage — report-only mode warns (2026-11-10)', () => {
  it('an uncovered critical requirement is a warning, at the top of the matrix, and does not fail', () => {
    const { status, matrix, stderr } = run({
      requirements: req,
      features: { 'payments.feature': FEATURE('@regression') },
    });
    expect(status).toBe(0);
    expect(matrix.split('\n').slice(0, 5).join('\n')).toContain(
      '⚠️ **1 critical, high or unset requirement(s) not covered:** `REQ-PAY-001` (gap)',
    );
    expect(stderr).toContain('requirement warning: 1');
  });

  it('becomes a GitHub warning annotation in Actions', () => {
    const { stdout } = run({
      requirements: req,
      features: { 'payments.feature': FEATURE('@regression') },
      env: { GITHUB_ACTIONS: 'true' },
    });
    expect(stdout).toContain('::warning title=Requirement not covered::REQ-PAY-001 [critical]');
  });

  it('says nothing when every gated requirement is covered', () => {
    const { matrix, stderr } = run({
      requirements: req,
      features: { 'payments.feature': FEATURE() },
      steps: { 'pay.steps.ts': STEPS_ASSERTING },
      pages: { 'PayPage.ts': PAGE_ASSERTING },
      results: [passed()],
    });
    expect(matrix).not.toContain('⚠️');
    expect(stderr).not.toContain('requirement warning');
  });
});

describe('requirements-coverage — each test counts once, by its latest result', () => {
  const at = (status: string, start: number, uuid: string) =>
    passed({ uuid, status, start, stop: start + 1, historyId: 'fee-test' });

  it('a test that passed in an earlier run and failed in the latest is failing, not covered', () => {
    // Step 7a: allure-results is never cleared locally, so yesterday's pass sat beside today's failure.
    const { matrix } = run({
      requirements: req,
      features: { 'pay.feature': FEATURE() },
      results: [at('passed', 1, 'old'), at('failed', 10, 'new')],
    });
    expect(row(matrix, 'REQ-PAY-001')).toMatch(/failing/i);
    expect(row(matrix, 'REQ-PAY-001')).not.toMatch(/covered/i);
  });

  it('a failure fixed in the latest run is covered again', () => {
    const { matrix } = run({
      requirements: req,
      features: { 'pay.feature': FEATURE() },
      steps: { 'pay.steps.ts': STEPS_ASSERTING },
      pages: { 'PayPage.ts': PAGE_ASSERTING },
      results: [at('failed', 1, 'old'), at('passed', 10, 'new')],
    });
    expect(row(matrix, 'REQ-PAY-001')).toMatch(/covered/i);
  });

  it('two different tests for one requirement each count', () => {
    const { matrix } = run({
      requirements: req,
      features: { 'pay.feature': FEATURE() },
      results: [
        passed({ uuid: 'a', historyId: 'one', start: 10 }),
        passed({ uuid: 'b', historyId: 'two', status: 'failed', start: 1 }),
      ],
    });
    // One test of the requirement passed and the other failed: not covered by the old rule's
    // accident, but by a pass of a distinct test. The latest-result rule must not merge them.
    expect(row(matrix, 'REQ-PAY-001')).not.toMatch(/failing/i);
  });
});
