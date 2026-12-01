---
name: certance-lens
description: 'Use before writing, reviewing or changing any test, step definition, Page Object, fixture or feature file in this repo: the twelve golden rules, the lanes, the guide index (locators, assertions, auth, mocking, fixtures, test data, API, CI).'
---

# Certance Lens framework skill

The knowledge base lives in [`skills/`](../../../skills/SKILL.md), at the repo root, so people
can read it too. This file is the entry point that agents (Claude Code, GitHub Copilot) load as
an Agent Skill. It holds no rules of its own, so it cannot drift from the knowledge base.

1. Read [`skills/SKILL.md`](../../../skills/SKILL.md): the golden rules and the guide index.
2. Load only the guide the task needs, from `skills/core/`, `skills/ci/`, `skills/pom/`,
   `skills/reporting/` or `skills/migration/`.
3. Run `npm run lint` before you finish. Nine of the twelve rules are lint errors.
