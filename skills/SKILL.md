---
name: certance-playwright-framework
version: 1.0.0
description: >
  Certance Lens — the enterprise Playwright UI automation framework.
  Built on Clean Code principles, SOLID design patterns, and software engineering best practices.
  Load this skill whenever writing, reviewing, fixing, or generating Playwright tests.
applies-when: >
  Any task involving Playwright test creation, maintenance, migration,
  CI/CD pipeline setup, or test architecture decisions.
do-not-use-when: >
  Unit tests, Jest/Vitest component tests, or non-browser automation tasks.
agents:
  - claude-code
  - github-copilot
  - cursor
  - windsurf
transport:
  default: playwright-cli
  exploratory: playwright-mcp
foundations:
  - clean-code-principles
  - solid-design-principles
  - enterprise-design-patterns
  - test-automation-patterns
---

# Certance Lens — UI Automation Framework · root skill

This is the entry point for all AI coding agents working within
**Certance Lens**, the enterprise Playwright UI automation framework.
Read this file first. Load sub-guides as needed based on the task at hand.

**Foundation**: This framework is built upon Robert C. Martin's Clean Code principles,
SOLID design principles, and proven software engineering patterns. Every line of code
must adhere to these foundations for maintainability, readability, and testability.

---

## Foundation principles

- **Clean Code** — meaningful names, single responsibility, self-documenting code (Uncle Bob)
- **SOLID** — Single Responsibility, Open/Closed, Liskov, Interface Segregation, Dependency Inversion
- **Patterns** — Page Object Model, Factory, Command — applied throughout. See `docs/CODING_STANDARDS.md`.

---

## 12 golden rules

These rules are non-negotiable. They apply to every line of test code
generated, reviewed, or modified in a Certance Lens project.

> **How each rule is enforced.** `npm run lint` runs with `--max-warnings=0`, so a warning
> fails the build the same as an error. Not every rule below is machine-checkable, so the
> table says exactly which are — a rule enforced only by review is still a rule, but calling
> it automated would be a lie an adopter can check in two minutes.
>
> | Rule                              | Enforced by                                                                        |
> | --------------------------------- | ---------------------------------------------------------------------------------- |
> | 1 · Locator hierarchy             | **lint** — `.locator()`, `page.$`/`$$`, and text locators in specs are errors      |
> | 2 · Page Object Model             | **lint** — direct `page.click/fill/press/...` in a spec or step is an error        |
> | 3 · Fixtures over beforeEach      | **lint** — a `beforeEach`/`beforeAll` hook is an error; setup belongs in a fixture |
> | 4 · Test independence             | **lint** — `test.describe.serial` and module-scoped mutable state are errors       |
> | 5 · Web-first assertions          | **lint** — `waitForTimeout`, missing `await`, and assertion-free tests are errors  |
> | 6 · Mock external dependencies    | **lint** — raw `page.route()` is an error; mock through the `network` fixture      |
> | 7 · No real PII                   | **lint** — literal emails and direct `faker` imports are errors                    |
> | 8 · One scenario per test         | review                                                                             |
> | 9 · Trace on for new tests        | **config** — `trace: 'retain-on-failure'` in `playwright.config.ts`                |
> | 10 · Healer owns locator fixes    | process                                                                            |
> | 11 · Fixtures inject Page Objects | **lint** — constructing a Page Object with `new` is an error                       |
> | 12 · Application-agnostic core    | **lint** — `utils/` importing `pages/` or `features/` is an error                  |
>
> **Nine of these twelve are enforced by lint.** Which mechanism holds up each rule —
> lint, configuration, CI gate or review — is set out in `docs/GOLDEN_RULES.md`,
> including why three of them are not statically decidable and are not claimed to be.
>
> The lint rules are themselves tested (`unit/golden-rules.unit.test.ts`): each one is run
> against code that should break it, so a rule that stops firing fails the build.
> `npm run lint:fix` autofixes what it can; `npm run format` runs Prettier.

1. **Locators** — always use `getByRole()`, `getByLabel()`, or
   `getByTestId()`. Never use CSS selectors, XPath, or class-based
   locators. If a stable locator does not exist, ask the developer to
   add `data-testid`.

2. **Page Object Model** — every page or reusable UI component gets a
   Page Object class in `pages/`. No raw `page.click()` or
   `page.fill()` calls inside `*.spec.ts` files.

3. **Fixtures over BeforeEach** — authentication state, test data
   seeding, and shared setup live in `fixtures/`. Never log in inside
   a test body. Never repeat setup logic across spec files.

4. **Test independence** — every test must run in isolation. No shared
   mutable state between tests. No test must depend on the execution
   order of another test.

5. **Assert after every action** — never navigate or interact without
   a follow-up assertion. Use Playwright's web-first assertions
   (`expect(locator).toBeVisible()`) — never `waitForTimeout()`.

6. **Mock external dependencies** — all third-party APIs (payment
   gateways, identity providers, analytics) must be mocked at the
   network layer, never with a raw `page.route()` in a spec. Never call real external
   endpoints in automated tests. Use the **`network` fixture**
   (`fixtures/network.fixture.ts`): `mockThirdParties` blocks
   analytics/telemetry by default; `mock(url, handler)` fakes your
   own endpoints. See `core/mocking.md`.

7. **Data masking** — never commit real PII, credentials, or
   production data in test files, fixtures, or snapshots. Use the
   **`data` fixture** (`fixtures/data.fixture.ts`): `data.*` for
   unique persisted entities, `data.realistic.*` (faker) for display
   values, `data.edge.*` for boundary/stress + input-hardening probes.
   Mask screenshots in CI if they may contain sensitive fields.
   See `core/test-data.md`.

8. **One scenario per test** — each `test()` block covers exactly one
   user scenario. Compound tests that check multiple unrelated things
   must be split. Use `test.describe()` to group related scenarios.

9. **Trace on for new tests** — run `npx playwright test --trace=on`
   for every new test before committing. Review the trace. Fix any
   implicit waits or timing assumptions before pushing.

10. **Healer owns locator fixes** — when locators break due to UI
    changes, run the Healer agent. Do not manually patch selectors in
    bulk. The Healer acts only on failures `npm run triage` classes as
    test defects, changes only locators, and never mutes a test; a
    product failure is reported as a finding (`npm run heal:check`).

11. **Fixtures inject Page Objects** — never instantiate Page Objects
    with `new` inside a test body or step definition. Receive them
    via Playwright fixtures: `async ({ todosPage }) => { ... }`.
    Add any new Page Object to `fixtures/index.ts` before use.

12. **Application-agnostic core** — the `skills/`, `fixtures/`, `utils/`,
    CI pipelines, and framework docs never reference a specific application
    (no hard-coded application name in core files). Only `pages/`,
    `features/`, and `.env` are project-specific.

---

## Transport layer — MCP vs CLI

Choose the right transport for the task. This decision affects token
consumption and agent effectiveness.

### Use Playwright CLI (`@playwright/cli`) when

- Generating or migrating tests across a large codebase
- Running bulk test scaffolding from user stories or requirements
- Debugging CI failures in a coding agent terminal session
- Context window efficiency is a priority
- Working with Claude Code, GitHub Copilot, Cursor, or Windsurf

```bash
npm install -g @playwright/cli@latest
playwright-cli open https://demo.playwright.dev/todomvc --headed
playwright-cli snapshot
playwright-cli click e21
playwright-cli screenshot
```

Outputs are saved to disk, so the agent reads only what it needs. That is
materially fewer tokens than streaming the whole accessibility tree inline.

### Use Playwright MCP when

- Exploring a new application for the first time
- Running the Planner agent to map user flows
- Self-healing tests with iterative DOM inspection
- Conversational / interactive debugging sessions
- Persistent browser context across multiple reasoning steps

The full accessibility tree is streamed inline, which costs more tokens. It is
justified for exploratory and healing workflows where that context earns its keep.

---

## Agent pipeline — Planner → Generator → Healer

> **These are briefs, not a runtime.** The framework ships prompt briefs
> (`.github/agents/`) that steer Playwright's own agents (`npx playwright init-agents`).
> It includes no agent runtime, and nothing here writes or heals your tests
> automatically. What each brief instructs the agent to do:

Initialise agents once per project:

```bash
npx playwright init-agents
```

Regenerate whenever Playwright is updated.

### The spec-driven pipeline this repo runs

```
requirements/*.md  →  @req:-tagged Gherkin (features/)  →  step definitions + Page Objects
→  run  →  graded coverage matrix (npm run coverage:requirements)
```

| Stage                      | Agent                       | Input                                  | Output                                                                                                                    |
| -------------------------- | --------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 0. Source to requirements  | `source-to-requirements`    | A documentation URL or Confluence page | `requirements/<AREA>.md`, with priorities and where each came from                                                        |
| 1. Requirements to Gherkin | `requirements-to-bdd`       | `requirements/<AREA>.md`               | `features/<area>.feature`, one scenario per acceptance criterion, tagged `@req:`                                          |
| 2. Gherkin to code         | `playwright-test-generator` | The feature file and the live app      | Step definitions in `features/step-definitions/` and Page Objects in `pages/`, each locator verified against the live DOM |
| 3. Explore (optional)      | `playwright-test-planner`   | The live app                           | A Markdown plan of flows worth covering, which becomes requirements in stage 0 or 1                                       |

A person reviews the output of every stage before the next one runs. The UI specs are
generated: `npm run bdd:gen` writes them to `.features-gen/`, which is never edited.
`certance-starter` picks the right first stage for a new engagement.

### Healer agent

**Input:** Failing test suite + accessibility tree snapshots + console logs  
**Output:** Patched locators only; product failures reported as findings  
**When to run:** After `npm run triage` classes a failure as a test defect  
**What the brief instructs:** distinguish a broken locator (replace it with an
equal-or-stronger one) from a real regression (surface it, never silence it).
That is enforced, not left to the brief: triage decides which failures are
healable (ADR-013), and `npm run heal:check` refuses a heal that changes anything
but locators (ADR-014). The human review step above still reads the diff.

---

## Project structure

Every Certance Lens project uses this canonical folder structure.
Do not deviate without documenting the reason in `docs/decisions/`.

```
project-root/
├── AGENTS.md                     # The single instruction file for AI agents
├── .claude/
│   ├── CLAUDE.md                 # Claude Code specifics; imports AGENTS.md
│   └── agents/                   # Playwright's own agents (pristine) + Lens agents
├── .github/
│   ├── agents/                   # Copilot agent briefs
│   └── workflows/                # CI (playwright.yml, security.yml)
├── ci/                           # Azure DevOps and GitLab templates
├── app.config.ts                 # The target layer: the application under test
├── playwright.config.ts          # The core config (projects, reporters, CI rules)
├── .env.example                  # Committed env template, no secrets
├── requirements/                 # <AREA>.md: requirements with priorities
├── features/
│   ├── <area>.feature            # Gherkin, tagged @req:
│   └── step-definitions/         # Steps; UI actions only through Page Objects
├── .features-gen/                # Generated specs, never edited
├── pages/                        # Page Object classes (BasePage + one per page)
├── fixtures/                     # The composed fixture chain (pages, data, network, ...)
├── tests/
│   ├── auth.setup.ts             # Signs in once, saves storageState
│   └── api/                      # API lane: *.api.spec.ts
├── framework-tests/              # Offline tests of the framework's own helpers
├── specs/                        # Spec lane (README explains)
├── utils/                        # App-agnostic helpers (contract, performance, visual, ...)
├── scripts/                      # init, gates, triage, heal-check, provenance, evals
├── evals/                        # Frozen agent eval cases and the scorecard
├── unit/                         # Unit tests of scripts and utils (vitest, Stryker)
├── skills/                       # This knowledge base
└── docs/                         # ARCHITECTURE, GOLDEN_RULES, decisions/ (ADRs)
```

---

## Guide index

Load the relevant guide for the task at hand. Do not load all guides
at once — load only what the current task requires.

### Core guides

| Guide                                            | Load when                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------- |
| [Locator strategy](./core/locators.md)           | Writing any selector or finding elements                                  |
| [Assertions](./core/assertions.md)               | Writing expect() statements                                               |
| [Authentication patterns](./core/auth.md)        | Any test requiring login                                                  |
| [Network mocking](./core/mocking.md)             | Intercepting API calls                                                    |
| [Fixtures and hooks](./core/fixtures.md)         | Setting up shared test state                                              |
| [Test data factory](./core/test-data.md)         | Generating or managing test data                                          |
| [Debugging and tracing](./core/debugging.md)     | Diagnosing test failures, reading traces, and keeping agent context small |
| [Parallel execution](./core/parallel.md)         | Sharding or worker configuration                                          |
| [Visual regression](./core/visual.md)            | Screenshot comparison tests                                               |
| [Accessibility testing](./core/accessibility.md) | WCAG / axe-core checks                                                    |
| [API testing](./core/api.md)                     | Using Playwright request context                                          |

### CI / CD guides

| Guide                                      | Load when                             |
| ------------------------------------------ | ------------------------------------- |
| [GitHub Actions](./ci/github-actions.md)   | Setting up GitHub CI pipeline         |
| [Azure DevOps](./ci/azure-devops.md)       | Setting up Azure pipeline             |
| [GitLab CI](./ci/gitlab.md)                | Setting up a GitLab pipeline          |
| [Docker](./ci/docker.md)                   | Containerising test execution         |
| [Sharding strategy](./ci/sharding.md)      | Splitting large suites across workers |
| [Environment config](./ci/environments.md) | Managing staging / UAT / prod-mirror  |

### Page Object Model guides

| Guide                                    | Load when                          |
| ---------------------------------------- | ---------------------------------- |
| [POM patterns](./pom/patterns.md)        | Creating or extending Page Objects |
| [Component objects](./pom/components.md) | Reusable UI component abstractions |

### Playwright CLI guides

| Guide                                                 | Load when                          |
| ----------------------------------------------------- | ---------------------------------- |
| [CLI reference](./playwright-cli/reference.md)        | Using playwright-cli commands      |
| [YAML flow recording](./playwright-cli/yaml-flows.md) | Recording interactions as YAML     |
| [Session management](./playwright-cli/sessions.md)    | Managing multiple browser sessions |

### Migration guides

| Guide                                         | Load when                      |
| --------------------------------------------- | ------------------------------ |
| [From Selenium](./migration/from-selenium.md) | Migrating Selenium test suites |
| [From Cypress](./migration/from-cypress.md)   | Migrating Cypress test suites  |

### Reporting guides

| Guide                                     | Load when                                                              |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| [Allure reporting](./reporting/allure.md) | Setting up or interpreting Allure reports, tag taxonomy, CI publishing |

### Agent workflow & transport guides

| Guide                                                               | Load when                                                                                     |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [Playwright agent workflows](./playwright-agent-workflows/SKILL.md) | Designing planner / generator / healer / reviewer / library-manager phase and role boundaries |
| [Transport routing](./playwright-transport-routing/SKILL.md)        | Choosing CLI vs MCP vs snapshots for a task; minimizing MCP tool surface                      |

---

## BDD layer — Gherkin + playwright-bdd

Every Certance Lens project uses a Gherkin layer on top of Playwright Test via
[`playwright-bdd`](https://vitalets.github.io/playwright-bdd/). Same runner,
same reporters, same fixtures — no separate Cucumber process.

### Gherkin rules

- Feature = one business capability; Scenario = exactly one user story
- Background replaces BeforeEach; Scenario Outline for data-driven variations
- Given/When/Then only — never raw `page.*` calls in step definitions
- Tag: `@smoke` (CI), `@regression` (nightly), `@wip` (excluded in CI)

### Workflow

```bash
npm run bdd:gen        # compile .feature → .spec.ts (run before every test run)
npm run bdd:test       # run BDD suite on Chromium
npm run bdd:smoke      # @smoke subset (runs in CI)
npm run bdd:regression # @regression subset
```

See `features/` for live examples and `features/step-definitions/` for step patterns.

---

## Sign-in — set up once, reused by every signed-in test

`tests/auth.setup.ts` signs in once and saves `storageState`. Every signed-in project depends
on it, so no test logs in by itself (golden rule 3). `npm run init` writes the sign-in for a
new application, including one-time codes (`--totp`) and SSO redirects (`--sso`). For a
sign-in it cannot automate (push approval, hardware key, CAPTCHA), `npm run auth:capture`
saves a session by hand. See `core/auth.md`.

---

## `playwright.config.ts` — non-negotiable settings

See `playwright.config.ts`. Key decisions:

- `forbidOnly` prevents `test.only()` from reaching CI.
- `retries: 2` in CI, with `failOnFlakyTests`, so a test that passes only on retry fails the
  build instead of hiding.
- `trace: 'retain-on-failure'` keeps the evidence for every failure.
- `workers: 1` in CI for the reference application, because Vikunja on SQLite serialises
  writes; raise it (`PW_WORKERS`) for an application that allows parallel writers.
- Chromium only, by project decision. Add Firefox and WebKit projects when a customer needs
  them.

---

## Agent instruction files

`AGENTS.md` at the repo root is the single instruction file for every agent. Tool-specific
files add only what is specific to that tool: `.claude/CLAUDE.md` imports `AGENTS.md`, and
`.github/copilot-instructions.md` points to it.

---

## Quick-start checklist — new project

Run through this on day one.

- [ ] Clone the template and run `npm install` and `npx playwright install --with-deps chromium`
- [ ] `npm run init -- <url>` against the customer's application (add `--login`, `--totp`,
      `--sso` or `--api` as needed; `--ci azure|gitlab` for those pipelines). The run should
      end green
- [ ] Put a test account in `.env` (never commit it); the signed-in lanes switch on
- [ ] Write or import the first `requirements/<AREA>.md` (`source-to-requirements`)
- [ ] Turn it into Gherkin (`requirements-to-bdd`) and review it with the business owner
- [ ] Generate the steps and Page Objects (`playwright-test-generator`); review the diff
- [ ] `npm test` green, then `npm run coverage:requirements` shows the requirement covered
- [ ] Open a pull request: every CI gate must pass, and the quality report downloads

---

## Versioning

Semantic versioning. Pin the skill version in each project repo.
Upgrades are a deliberate activity — not an automatic dependency update.

**Certance Lens** — UI Automation Framework · Framework v1.0.0 · Playwright ^1.65.0 · Last reviewed: December 2026

<!-- Compatibility floor is ≥1.56: Playwright Agents / `npx playwright init-agents` require it. Pinned in package.json at ^1.65.0. -->
