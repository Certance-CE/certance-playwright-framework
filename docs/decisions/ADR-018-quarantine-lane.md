# ADR-018: A known intermittent defect runs in a quarantine lane, with an owner and an end date

**Date:** 2026-12-01
**Status:** Accepted
**Deciders:** Ivan Stepantsov (decision D7, 2026-12-01: "D7 yes"); Certance Lens architecture

---

## Context

The Quick Add scenario that assigns a user and adds labels fails about one run in four. Vikunja
on SQLite loses the labels: a product defect, not a test defect. On 2026-11-10 Ivan decided it
should keep running, because muting it would hide a real defect. With `failOnFlakyTests`, though,
it turned CI red about one run in four. The architectural review of 2026-12-01 (gap G9) found
that this:

- kept routine Dependabot upgrades red, so the monthly upgrade loop stalled;
- taught people to ignore a red build, which is the habit `failOnFlakyTests` exists to prevent.

---

## Decision

- **Tag, not mute.** A known intermittent product defect is tagged `@quarantine`, with
  `@owner:<who>` and `@quarantine-until:YYYY-MM-DD` on the same tag line.
- **Two lanes.** Every normal run skips `@quarantine` (`utils/quarantine.ts`, applied in
  `playwright.config.ts` to whatever projects the target declares). The **quarantine lane**
  (`npm run test:quarantine`) runs only the quarantined tests, plus the setup they depend on. It
  runs on every pull request, in a job that reports but does not block: `continue-on-error` on
  GitHub, `continueOnError` on Azure DevOps, `allow_failure` on GitLab.
- **Never silent, never permanent.** `npm run quarantine:check` runs in the gating lint job. It
  fails when a quarantine has no owner or no valid end date, or when the date has passed. An
  expired quarantine turns the build red until a person brings the test back or sets a new date.
- **A person's decision.** Quarantining a test is a mute. The commit that adds, extends or
  removes the tag carries a person's `governed-skip:` reason and `Provenance: human`. Agents may
  not write either (ADR-009, ADR-015), and the code-review agent treats any other quarantine
  change as a weaker suite (ADR-017).
- **Isolated retries.** `retryStrategy: 'isolated'` (Playwright 1.62+) runs retries at the end,
  one at a time. A pass on retry then says more about the test than about the load at the time.

The first quarantine is the Quick Add scenario: owner Ivan, until 2027-03-01, or sooner if
Vikunja fixes the defect.

---

## Rationale

The founder's principle is kept: the defect still runs and reports on every pull request, in
its own lane, and triage still classes it as a product finding. What changes is that it no longer
decides whether an unrelated change can merge. The owner and end date answer the standard
objection to quarantine, that it becomes a graveyard. CI enforces the date, not anyone's memory.

## Alternatives considered

- **Leave it gating** (the 2026-11-10 decision). Honest, but the red builds cost more trust than
  they bought.
- **`test.fixme()` or `test.skip()`.** These hide it: it would not run at all.
- **`test.fail()`.** Wrong for an intermittent failure: it would fail on the three runs in four
  that pass.
- **Allure or a paid dashboard's quarantine.** That ties the framework to a vendor, and Allure 3's
  quality gate does not work with retries.

## Consequences

- The gating run is green when the product is. The quarantine lane's result is in its job
  summary, its triage and its `quarantine-report` artifact. It is not yet in the main quality
  report (a follow-up if a customer reads only that).
- `quarantine:check` is in every pipeline template, so a customer gets the same rule.
- A test can still be quarantined only by a tag in a `.feature` or spec file. The integrity gate
  does not yet read `.feature` files (G15), so until it does, the code-review agent and the
  person's `governed-skip:` reason are what record the decision.
