import { describe, it, expect } from 'vitest';
// @ts-expect-error: a CommonJS script, imported (not required) so Stryker can instrument it.
import reviewScript from '../scripts/review-pr.js';

/**
 * The code review of record (ADR-017). What is pinned here is the judgement the script makes on
 * the agent's answer: an answer without a well-formed verdict is not a review, and the verdict
 * follows from the findings, whatever the agent says.
 */
const { parseVerdict, decide, render, MARKER } = reviewScript;

const answer = (v: unknown) => `I read the diff.\n\n\`\`\`json\n${JSON.stringify(v, null, 2)}\n\`\`\`\n`;
const blocking = {
  severity: 'blocking',
  file: 'features/todos.feature',
  line: 12,
  rule: 'weaker-suite',
  issue: 'Expected count changed from 3 to 2.',
  fix: 'Restore 3.',
};
const advisory = { severity: 'advisory', file: 'README.md', line: null, rule: 'drifted-guide', issue: 'Stale count.' };

describe('review:pr — reading the agent’s verdict', () => {
  it('reads the last json block, and fills what a finding may leave out', () => {
    const text = `${answer({ summary: 'draft', findings: [] })}\nOn reflection:\n${answer({
      summary: ' Safe to merge. ',
      findings: [{ severity: 'advisory', issue: ' x ' }],
    })}`;
    expect(parseVerdict(text)).toEqual({
      ok: true,
      summary: 'Safe to merge.',
      findings: [{ severity: 'advisory', file: '', line: null, rule: 'other', issue: 'x', fix: '' }],
    });
  });

  it('an answer without a well-formed verdict is not a review', () => {
    expect(parseVerdict('Looks good to me!')).toEqual({ ok: false, error: 'the reviewer gave no json verdict block' });
    expect(parseVerdict('```json\n{not json}\n```').ok).toBe(false);
    expect(parseVerdict(answer({ findings: [] }))).toEqual({ ok: false, error: 'the verdict has no summary' });
    expect(parseVerdict(answer({ summary: 'ok' }))).toEqual({ ok: false, error: 'the verdict has no findings list' });
    expect(parseVerdict(answer({ summary: 'ok', findings: [{ severity: 'nit', issue: 'x' }] }))).toEqual({
      ok: false,
      error: 'finding 1 has no valid severity',
    });
    expect(parseVerdict(answer({ summary: 'ok', findings: [{ severity: 'blocking', issue: '  ' }] }))).toEqual({
      ok: false,
      error: 'finding 1 has no issue',
    });
  });
});

describe('review:pr — the verdict follows from the findings', () => {
  it('any blocking finding requests changes; advisory only is approve-with-comments; none approves', () => {
    expect(decide([advisory, blocking])).toBe('request_changes');
    expect(decide([advisory])).toBe('comment');
    expect(decide([])).toBe('approve');
  });

  it('an agent that writes "verdict: approve" beside a blocking finding still requests changes', () => {
    const v = parseVerdict(answer({ summary: 'ok', verdict: 'approve', findings: [blocking] }));
    expect(v.ok && decide(v.findings)).toBe('request_changes');
  });
});

describe('review:pr — the posted review', () => {
  it('opens with the marker CI reads, names the head it reviewed, blocking findings first', () => {
    const md = render(
      { summary: 'Weakens a check.', findings: [advisory, blocking] },
      { sha: 'abcdef1234567', tool: 'claude-code@2.1.0', cost: 0.4 },
    );
    expect(md.startsWith(`${MARKER} verdict=request_changes sha=abcdef1234567 -->\n`)).toBe(true);
    expect(md).toContain('⛔ **Changes requested.**');
    expect(md.indexOf('features/todos.feature:12')).toBeLessThan(md.indexOf('README.md'));
    expect(md).toContain(
      '| ⛔ | `features/todos.feature:12` | weaker-suite | Expected count changed from 3 to 2. | Restore 3. |\n',
    );
    expect(md).toContain('| 💬 | `README.md` | drifted-guide | Stale count. |  |\n');
    expect(md).toContain('of `abcdef1` by claude-code@2.1.0, $0.40. A person decides whether to merge.');
  });

  it('a clean review approves with no table, and a pipe in a finding cannot break it', () => {
    const clean = render({ summary: 'Docs only.', findings: [] }, { sha: 'abc' });
    expect(clean).toContain('verdict=approve sha=abc -->');
    expect(clean).not.toContain('| Where |');
    const piped = render({ summary: 's', findings: [{ ...advisory, file: '', issue: 'a | b\nc' }] }, { sha: 'abc' });
    expect(piped).toContain('| 💬 | whole PR | drifted-guide | a \\| b c |  |\n');
  });
});
