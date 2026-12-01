# Network Mocking

Load this guide when: intercepting API calls, mocking third-party services,
or writing tests that must not make real external requests.

---

## Why mock at the network layer?

- **Speed** — no real network round trips; deterministic timing
- **Isolation** — tests don't depend on third-party uptime
- **Security** — no real API keys or payment tokens in tests
- **Edge cases** — simulate error responses that are hard to trigger in staging

---

## Implementation — the `network` fixture

`fixtures/network.fixture.ts` provides two things to every test:

- **`mockThirdParties`** (option, default **true**) — aborts requests to known
  analytics/telemetry/session-replay/ads hosts (`THIRD_PARTY_HOSTS`). Turn off per
  test with `test.use({ mockThirdParties: false })`.
- **`mock(pattern, handler)`** — a thin `page.route` wrapper for stubbing your own
  endpoints (fulfil / modify / abort).

```typescript
import { test, expect } from '../fixtures';

test('shows the empty state when the list API returns nothing', async ({ page, mock }) => {
  await mock('**/api/tasks', (route) => route.fulfill({ json: { tasks: [] } }));
  await page.goto('/app/list');
  await expect(page.getByText('No tasks yet')).toBeVisible();
});
```

See `framework-tests/foundation.spec.ts` for a runnable offline example.

### Fault injection — `degrade()` (prove graceful degradation)

`mockThirdParties` only _aborts_ a dependency (proves the app survives a **missing**
one). `degrade(pattern, opts)` injects the harder faults — **latency**, an **error
status**, or a **connection failure** — so a test can assert the app degrades
gracefully when a critical dependency is slow, rate-limited, or down.
Operational-resilience reviews expect exactly this evidence.

```typescript
test('checkout still works when the pricing API is slow', async ({ page, degrade }) => {
  await degrade('**/api/pricing', { delay: 3000 }); // 3s latency
  await page.goto('/checkout');
  await expect(page.getByRole('button', { name: 'Pay' })).toBeEnabled();
});

await degrade('**/api/inventory', { status: 503 }); // rate-limited / down
await degrade('**/api/inventory', { delay: 2000, status: 429 }); // slow AND throttled
await degrade('**/api/inventory', { abort: 'connectionrefused' }); // hard failure
```

Proven by `framework-tests/network.spec.ts` (503 · latency · connection failure · selective targeting).

---

## The rule: specs and steps never call `page.route()`

Lint rule 6 rejects `page.route()`, `page.unroute()` and `page.routeFromHAR()` in specs and step
definitions. Every stub goes through the `network` fixture's `mock()` or `degrade()`, which
removes its routes on teardown. Only code inside `fixtures/` may call `page.route()` itself.

---

## 1. Stub an endpoint: `mock()`

```typescript
test('lists the stubbed tasks', async ({ page, mock }) => {
  await mock('**/api/tasks', (route) =>
    route.fulfill({
      json: [
        { id: '1', title: 'Task 1', status: 'todo' },
        { id: '2', title: 'Task 2', status: 'in-progress' },
      ],
    }),
  );
  await page.goto('/app/list');
  await expect(page.getByRole('listitem')).toHaveCount(2);
});
```

---

## 2. Modify a real response

`mock()` hands over Playwright's `Route`, so the real response can be fetched and changed:

```typescript
await mock('**/api/tasks', async (route) => {
  const response = await route.fetch();
  const json = await response.json();
  json.push({ id: 'extra', title: 'Injected Task', status: 'todo' });
  await route.fulfill({ response, json });
});
```

---

## 3. Simulate errors, latency and outages: `degrade()`

Use `degrade()` rather than a hand-written route with a timer:

```typescript
await degrade('**/api/tasks', { status: 500 }); // server error
await degrade('**/api/tasks', { abort: 'connectionrefused' }); // network failure
await degrade('**/api/tasks', { delay: 3000 }); // slow response, to test loading states
```

---

## 4. Third-party services that must always be mocked

`mockThirdParties` (on by default) already aborts known analytics, telemetry, session-replay
and ads hosts (`THIRD_PARTY_HOSTS` in `fixtures/network.fixture.ts`). Add a host there, not in
a spec. For services a test needs to answer rather than abort:

| Service type       | Examples                     | Strategy                                                         |
| ------------------ | ---------------------------- | ---------------------------------------------------------------- |
| Payment gateways   | Stripe, Braintree            | `mock('**/api/stripe/**', …)` with a static reply                |
| Identity providers | Auth0, Okta, Google SSO      | Skip the redirect; inject `storageState` (`skills/core/auth.md`) |
| Analytics          | Amplitude, Mixpanel, Segment | Covered by `mockThirdParties`                                    |
| Email / SMS        | SendGrid, Twilio             | `mock()` the outbound call; assert on the request                |
| Push notifications | FCM, APNS                    | Grant permission; never send a real push                         |
| CRMs               | Salesforce, HubSpot          | `mock()` with static JSON                                        |

---

## 5. Static JSON stubs

Keep static responses in `test-data/api-responses/`:

```typescript
import tasks from '../test-data/api-responses/tasks.json';

await mock('**/api/tasks', (route) => route.fulfill({ json: tasks }));
```

---

## 6. Assert that an API call was made

```typescript
const [request] = await Promise.all([
  page.waitForRequest((req) => req.url().includes('/api/tasks') && req.method() === 'POST'),
  taskCreateModal.submit(),
]);

expect(request.postDataJSON()).toMatchObject({ title: 'My Task' });
```

---

## 7. A mock many scenarios share: a fixture

When many scenarios need the same stub, put it in a fixture under `fixtures/` (the only place
`page.route()` is allowed), built on `mock`:

```typescript
// fixtures/search.fixture.ts
export const test = networkTest.extend<{ withEmptySearch: void }>({
  withEmptySearch: async ({ mock }, use) => {
    await mock('**/api/search**', (route) => route.fulfill({ json: { results: [] } }));
    await use();
  },
});
```

Then a step asks for it by name:

```typescript
Given('the search API returns empty results', async ({ withEmptySearch }) => {
  // the fixture has set up the stub
});
```
