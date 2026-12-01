/**
 * The quarantine lane (D7, ADR-018). A scenario or test tagged `@quarantine` is a known defect
 * that fails intermittently: it leaves the gating run and runs in its own lane, which reports
 * it on every pull request and does not block a merge. `npm run quarantine:check` makes sure
 * each one has an owner and an end date.
 *
 * - mode 'exclude' (every normal run): each project also skips `@quarantine`.
 * - mode 'only' (`QUARANTINE=only`, the quarantine lane): each project runs only `@quarantine`,
 *   except the setup projects others depend on (no tag filter of their own, e.g. sign-in),
 *   which run as usual so the quarantined tests have what they need.
 *
 * App-agnostic: it works on whatever projects the target layer declares.
 */
export const QUARANTINE_TAG = /@quarantine(?![\w-])/;

type Grep = RegExp | RegExp[] | undefined;
interface Project {
  name?: string;
  grep?: Grep;
  grepInvert?: Grep;
  dependencies?: string[];
}

const sources = (g: Grep): string[] => (g === undefined ? [] : (Array.isArray(g) ? g : [g]).map((r) => r.source));

export function quarantineProjects<P extends Project>(projects: P[], mode: 'exclude' | 'only'): P[] {
  const needed = new Set(projects.flatMap((p) => p.dependencies ?? []));
  return projects.map((p) => {
    if (mode === 'exclude') {
      return { ...p, grepInvert: new RegExp([...sources(p.grepInvert), QUARANTINE_TAG.source].join('|')) };
    }
    const setup = needed.has(p.name ?? '') && p.grep === undefined && p.grepInvert === undefined;
    if (setup) return p;
    // Its own selection, AND the tag: a lookahead per pattern.
    const all = [...sources(p.grep).map((s) => `(?:${s})`), QUARANTINE_TAG.source];
    return { ...p, grep: new RegExp(`^${all.map((s) => `(?=[\\s\\S]*${s})`).join('')}`) };
  });
}
