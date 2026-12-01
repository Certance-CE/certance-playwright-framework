import { describe, it, expect } from 'vitest';
import { quarantineProjects, QUARANTINE_TAG } from '../utils/quarantine';
// @ts-expect-error: a CommonJS script, imported (not required) so Stryker can instrument it.
import checkScript from '../scripts/quarantine-check.js';

/**
 * The quarantine lane (D7, ADR-018): a known intermittent defect leaves the gating run, runs in
 * its own lane, and is never silent or permanent: an owner and an end date, checked in CI.
 */
const { checkQuarantine } = checkScript;

const PROJECTS = [
  { name: 'setup', testMatch: /auth\.setup\.ts/ },
  { name: 'bdd:app', grep: /@app/, grepInvert: /@signed-out/, dependencies: ['setup', 'bdd:app-anon'] },
  { name: 'bdd:app-anon', grep: /@signed-out/, dependencies: ['setup'] },
  { name: 'chromium' },
];
const title = (tags: string) => `Quick Add Magic › Assignee, labels and a relative date combine ${tags}`;
const runs = (p: { grep?: RegExp | RegExp[]; grepInvert?: RegExp | RegExp[] }, t: string) => {
  const any = (g: RegExp | RegExp[] | undefined) => (Array.isArray(g) ? g : g ? [g] : []).some((r) => r.test(t));
  return (p.grep === undefined || any(p.grep)) && !any(p.grepInvert);
};

describe('quarantine — every normal run skips @quarantine', () => {
  const projects = quarantineProjects(PROJECTS, 'exclude');
  it('a quarantined scenario runs nowhere; everything else runs where it did', () => {
    const app = projects[1]!;
    expect(runs(app, title('@app @smoke @quarantine @owner:ivan'))).toBe(false);
    expect(runs(app, title('@app @smoke'))).toBe(true);
    expect(runs(app, title('@app @signed-out'))).toBe(false);
    expect(runs(projects[3]!, 'framework test @quarantine')).toBe(false);
    expect(runs(projects[3]!, 'framework test')).toBe(true);
  });
  it('only the whole tag counts: @quarantine-until alone does not quarantine', () => {
    expect(runs(projects[1]!, title('@app @quarantine-until:2027-03-01'))).toBe(true);
    expect(QUARANTINE_TAG.test('@quarantined')).toBe(false);
  });
});

describe('quarantine — the lane runs only @quarantine, with the setup it needs', () => {
  const projects = quarantineProjects(PROJECTS, 'only');
  it('the setup a lane depends on runs as usual', () => {
    expect(projects[0]).toEqual(PROJECTS[0]);
  });
  it('a project runs a quarantined test only within its own selection', () => {
    const app = projects[1]!;
    expect(runs(app, title('@app @quarantine'))).toBe(true);
    expect(runs(app, title('@app'))).toBe(false);
    expect(runs(app, title('@todos @quarantine'))).toBe(false); // not this project's
    expect(runs(app, title('@app @signed-out @quarantine'))).toBe(false); // still excluded
    expect(runs(projects[2]!, title('@app @quarantine'))).toBe(false); // the signed-out lane's grep
    expect(runs(projects[3]!, 'framework test @quarantine')).toBe(true);
  });
});

describe('quarantine:check — an owner and an end date, never silent, never permanent', () => {
  const today = '2026-12-01';
  const feature = (line: string) => [{ file: 'features/a.feature', text: `Feature: a\n\n  ${line}\n  Scenario: x` }];

  it('a quarantine with an owner and a date ahead passes', () => {
    expect(checkQuarantine(feature('@app @quarantine @owner:ivan @quarantine-until:2027-03-01'), today)).toEqual({
      entries: [{ file: 'features/a.feature', line: 3, owner: 'ivan', until: '2027-03-01' }],
      problems: [],
    });
    expect(checkQuarantine(feature('@quarantine @owner:ivan @quarantine-until:2026-12-01'), today).problems).toEqual(
      [],
    );
  });

  it('no owner, no date, a malformed date, or a date passed fails, naming the line', () => {
    const problems = (l: string) =>
      checkQuarantine(feature(l), today).problems.map((p: { problem: string }) => p.problem);
    expect(problems('@quarantine @quarantine-until:2027-03-01')).toEqual(['no @owner:<who>']);
    expect(problems('@quarantine @owner:ivan')).toEqual(['no @quarantine-until:YYYY-MM-DD']);
    expect(problems('@quarantine @owner:ivan @quarantine-until:March')).toEqual([
      '@quarantine-until:March is not a date (YYYY-MM-DD)',
    ]);
    expect(problems('@quarantine @owner:ivan @quarantine-until:2026-13-45')).toEqual([
      '@quarantine-until:2026-13-45 is not a date (YYYY-MM-DD)',
    ]);
    expect(problems('@quarantine @owner:ivan @quarantine-until:2026-11-30')).toEqual([
      'expired on 2026-11-30: bring it back into the gate, or a person re-decides and sets a new date',
    ]);
    expect(checkQuarantine(feature('@quarantine'), today).problems).toEqual([
      { file: 'features/a.feature', line: 3, problem: 'no @owner:<who>' },
      { file: 'features/a.feature', line: 3, problem: 'no @quarantine-until:YYYY-MM-DD' },
    ]);
  });

  it('prose that mentions the tag, and tags that only look like it, are not quarantines', () => {
    const text =
      '# a @quarantine needs an owner\n// @quarantine in a spec comment\n * @quarantine in JSDoc\n@quarantined @app';
    expect(checkQuarantine([{ file: 'a.feature', text }], today)).toEqual({ entries: [], problems: [] });
  });
});
