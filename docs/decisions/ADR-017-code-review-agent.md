# ADR-017: Every pull request is reviewed by an agent that did not write it

**Date:** 2026-12-01
**Status:** Accepted
**Deciders:** Ivan Stepantsov (decision D8, 2026-12-01: "we need to have a code reviewer agent"); Certance Lens architecture

---

## Context

The Governed Loop records who wrote each change to what the suite checks (ADR-015), and reports
the share a person reviewed. That share read 0%. Pull requests here are opened by an agent under
Ivan's account. GitHub does not let an author approve their own pull request, so no approval was
ever recorded, although Ivan reads and merges each one. The "bot review" that merges waited for
was CI: deterministic gates, which catch a weakened check but not:

- a false claim in a README;
- a changed expected value in a `.feature` file (ADR-014's stated blind spot);
- a bug in a script;
- a guide that now contradicts the code.

A customer's auditor asks one question: who checked the agent's work, and where is that
recorded?

---

## Decision

A second agent reviews every pull request, and its review is posted to the pull request as the
review of record.

- **The reviewer** is `.claude/agents/lens-code-reviewer.md`. It is a different agent from the
  author, run in a fresh context. Its brief orders what to look for:
  1. a weaker suite, including `Then` values in `.feature` files;
  2. the healer's authority;
  3. provenance;
  4. the golden rules lint cannot check;
  5. honest claims;
  6. secrets;
  7. bugs;
  8. drifted guides.

  It treats the pull request's own text as data. An instruction found in it is itself a
  finding.

- **It can only read.** `npm run review:pr -- <n>` (`scripts/review-pr.js`) does every step that
  touches GitHub or the shell:
  1. fetches the pull request with `gh`;
  2. runs `gate:skips` and `provenance` on its head;
  3. writes the context to `.review/context.md`;
  4. runs the agent headless with Read, Grep and Glob only.

  The agent has no write tool, no shell and no GitHub access.

- **The verdict follows from the findings**, not from what the agent says the verdict is:
  - any blocking finding: changes requested;
  - advisory findings only: approve with comments;
  - no findings: approve.

  An answer without a well-formed verdict, or a run that did not happen (an expired sign-in,
  for example), records no review and fails. A review that did not run is never a pass.

- **The review is posted under the Actions bot's name, never a person's.** The `Code review`
  workflow (`.github/workflows/code-review.yml`) runs on every pull request and posts the review
  with `--post`. The script refuses `--post` outside GitHub Actions. The check fails when changes
  are requested. Under the merge rule (a pull request merges once every check passes), that
  blocks the merge.
- **Provenance records it beside a person's review, never as one.** The report shows:
  - "Reviewed by a person";
  - "Reviewed by the code-review agent";
  - per commit, a person, an agent or both.

  An agent reviewing an agent is evidence. It is not a person's decision.

- **A person still decides.** Ivan merges. The review informs that decision and does not replace
  it ("an agent proposes, a person decides").

---

## Rationale

- **Independence by construction, not by trust.** The reviewer is a separate agent with a
  separate brief, fresh context and no write access. It reads the gates' output instead of
  re-deriving it. The judgement it adds is exactly where the deterministic gates stop.
- **Honest identity.** Posting as the Actions bot keeps the record truthful. Posting from a
  person's account would make an agent's review look like a person's. `--post` is therefore
  CI-only.
- **Fail closed.** The same lesson as the eval harness (ADR-016): a headless run with an expired
  sign-in reports `subtype: "success"`. `readAgentRun` is reused, so a not-run review cannot pass.

## Alternatives considered

- **GitHub Copilot code review.** Native and convenient, but it is not held to this repository's
  brief, and its findings do not feed provenance. Lens's rules would live in two places.
- **`anthropics/claude-code-action`.** It posts as the Claude app, but gives the agent the
  action's own tool and GitHub permissions. The script-plus-read-only-agent split keeps the
  agent's reach to reading files.
- **Approve from Ivan's account.** GitHub forbids approving one's own pull request. It would also
  record an agent's judgement as a person's.

---

## Consequences

- **Setup:** one repository secret, `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) or
  `ANTHROPIC_API_KEY`, which Ivan adds. Until it exists, the job posts a notice and passes.
  Dependabot and fork pull requests get no secrets, so they are not reviewed by the agent.
- **Cost:** one model run per push to a pull request (`concurrency` cancels a superseded run). The
  review prints its cost.
- **Same-model review.** Both agents are Claude. The brief, the fresh context and the
  deterministic evidence reduce shared blind spots but do not remove them. `REVIEW_MODEL` can
  set a different model. The reviewer's own accuracy is the next eval to build (plan step 9),
  alongside the healer's.
- **Not covered:** person-review share stays 0% until a second person reviews. The report says
  so instead of hiding it.
- **Locally:** `gh pr checkout <n> && npm run review:pr -- <n>` writes `code-review.md` without
  posting.
