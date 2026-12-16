# Fleet Flow — k6 API coverage and load tests

This folder adds a separate k6 test harness. It does not change Fleet Flow's backend or frontend source.

## What's included

- `api-load-test.js` — one k6 script for coverage and load modes.
- `api-cases.json` — route inventory generated from the Express route declarations mounted by `backend/server.js`.
- `frontend-api-inventory.json` — frontend source locations containing literal `/api/` URL strings, to help cross-check dashboard requests.
- `test-data.example.json` — example non-secret data/ID mapping.
- `results/` — directory for k6 summaries.

The current backend inventory contains **292 route definitions**: 144 GET, 76 POST, 30 PUT, 29 PATCH, and 13 DELETE definitions. These are route templates, not proof that every business workflow has been successfully tested. Some URLs have dynamic parameters and some methods need valid payloads, IDs, and workflow state.

## Before you run

1. Use a local/development environment and a dedicated test MongoDB database. Do not point this at production.
2. Start MongoDB and Fleet Flow backend from the existing `backend` folder:
   ```powershell
   cd ..\backend
   npm start
   ```
   Keep that terminal open.
3. Open a second PowerShell terminal in `k6-tests`.
4. Confirm k6 is installed:
   ```powershell
   k6 version
   ```
5. Confirm the backend is reachable:
   ```powershell
   Invoke-RestMethod http://localhost:5000/
   ```

## Mode A: coverage pass

Coverage mode attempts each enabled case once. By default, GET cases are enabled; write operations are disabled until you configure their test data. This avoids accidentally creating, approving, paying, completing, or deleting records.

From this `k6-tests` directory:

```powershell
$env:K6_MODE = "coverage"
$env:BASE_URL = "http://localhost:5000"
k6 run api-load-test.js
```

A case is counted as skipped if it is disabled, lacks a role token, or has a dynamic path parameter without a matching environment variable. Read the console output and `results/k6-summary.json`; **skipped does not mean passed**. Configure the missing values and rerun until every intended case has a result.

## Authentication tokens

The script expects bearer tokens. Log in through Fleet Flow's normal login flow using dedicated test accounts, then set the access token in PowerShell. Never paste real credentials or tokens into source files or share reports containing secrets.

Set the token variable for the role used by a route. Example variable names:

```powershell
$env:K6_TOKEN_SUPER_ADMIN = "test-access-token"
$env:K6_TOKEN_FLEET_MANAGER = "test-access-token"
$env:K6_TOKEN_TRIP_MANAGER = "test-access-token"
$env:K6_TOKEN_DISPATCHER = "test-access-token"
$env:K6_TOKEN_DRIVER = "test-access-token"
$env:K6_TOKEN_CUSTOMER = "test-access-token"
$env:K6_TOKEN_FINANCE_MANAGER = "test-access-token"
$env:K6_TOKEN_MAINTENANCE_MANAGER = "test-access-token"
$env:K6_TOKEN_VIEWER = "test-access-token"
```

Use a different token for each role, obtained from an account actually assigned to that role. Do not reuse one user's token for all roles. For routes with multiple allowed roles, the script uses the first role token it finds among the allowed roles. If the route's inferred role is `DEFAULT`, set `$env:K6_TOKEN` to a suitable test token.

Login, MFA, refresh, password-reset, logout, and other security routes have special flows and rate limits. Do not stress these repeatedly with ordinary dashboard traffic. Configure dedicated cases and expected outcomes for them separately.

## Dynamic path parameters

The manifest includes templates such as `/api/trips/:id`. Supply IDs from disposable records in the test database. The script looks for resource-specific variables first, for example:

```powershell
$env:K6_TRIP_ID = "ID_OF_A_TEST_TRIP"
$env:K6_VEHICLE_ID = "ID_OF_A_TEST_VEHICLE"
$env:K6_DRIVER_ID = "ID_OF_A_TEST_DRIVER"
$env:K6_USER_ID = "ID_OF_A_TEST_USER"
$env:K6_EXPENSE_ID = "ID_OF_A_TEST_EXPENSE"
$env:K6_INVOICE_ID = "ID_OF_A_TEST_INVOICE"
```

Other `:paramName` placeholders use `K6_PARAM_NAME` (uppercase with underscores). The `:id` fallback uses the resource name where possible. If an ID is missing, that case is skipped rather than sending an invalid placeholder to your application.

## Configure each write operation

In `api-cases.json`, each case has:
- `enabled` — set to `true` only when ready.
- `body` — the actual JSON body (or `null` for no body).
- `query` — optional query parameters.
- `headers` — optional extra headers.
- `expectedStatuses` — the status code(s) considered correct for this exact request.
- `mutationConfigured` — set to `true` only after the fixture and payload are ready.
- `requiresAuth`, `authRole` — authentication requirement and inferred allowed role.
- `path`, `method`, `routeFile`, `line` — source inventory information.

For each POST/PUT/PATCH/DELETE case:
1. Read the route handler and its controller/model validation.
2. Create dedicated disposable test data and prerequisites.
3. Enter a valid request body and required query/path parameters.
4. Set the correct `expectedStatuses` for that route.
5. Set `enabled: true` and `mutationConfigured: true`.
6. Review whether the action is destructive or changes workflow state.
7. Run coverage mode first with one VU.
8. Only after reviewing the test, allow mutations:
   ```powershell
   $env:K6_ALLOW_MUTATIONS = "true"
   k6 run api-load-test.js
   ```

The script refuses to send a non-GET request unless `K6_ALLOW_MUTATIONS=true`, the case is enabled, `mutationConfigured=true`, and a body is present. For DELETE and workflow actions, use disposable records and understand the effect before enabling the case. A `{}` body is not a valid generic payload for all endpoints.

For multipart/file upload endpoints, customize the case and script to use k6's multipart support and a test file; JSON bodies are not a substitute for uploading proof images/documents.

## Mode B: load test

After the coverage pass has correct fixtures, run configured cases repeatedly with concurrent virtual users. Every enabled case is attempted during each iteration, so a large case list can create substantial request volume.

```powershell
$env:K6_MODE = "load"
$env:VUS = "5"
$env:DURATION = "1m"
k6 run api-load-test.js
```

Increase gradually:

```powershell
$env:VUS = "10"
$env:DURATION = "3m"
k6 run api-load-test.js

$env:VUS = "25"
$env:DURATION = "5m"
k6 run api-load-test.js
```

The number of requests can grow quickly because each VU iterates over the entire enabled case list. Do not enable all mutation cases in a repeated load run unless they are designed to be repeatable and safe. Use read-only cases for baseline load tests; test writes with bounded, disposable fixtures.

## Save and compare results

The script writes `results/k6-summary.json` by default. To choose another summary path:

```powershell
$env:SUMMARY_FILE = "results/coverage-10vus.json"
k6 run api-load-test.js
```

Look at:
- `api_case_pass` / `api_case_fail` / `api_case_skipped`
- `http_req_failed`
- `http_req_duration` p(95)
- console messages for missing tokens, missing IDs, and disabled cases

A successful HTTP status alone does not prove the returned business data is correct. Add a `responseContains` value or extend the case assertions when a response must contain specific fields. The default allowed status list is a placeholder; adjust it per endpoint.

## Dashboard coverage and limits

`api-cases.json` is generated from route declarations mounted in `backend/server.js`; `frontend-api-inventory.json` is a source cross-reference for literal API URL occurrences in the frontend. Use both to check the Admin, Fleet Manager, Trip Manager, Driver, Finance Manager, Customer, and shared dashboard flows. The frontend inventory is not itself executed as a separate list because many entries duplicate backend routes or are dynamic strings.

This harness covers HTTP API routes. Socket.IO/WebSocket traffic, browser rendering, and complete user journeys require additional protocol/browser tests. Also review the manifest for route handlers with dynamic IDs, file uploads, special auth/MFA, and state-dependent actions before claiming complete functional coverage.

## Safety

- Never load test production without explicit authorization and a controlled plan.
- Do not commit `.env`, passwords, access tokens, or customer data.
- Keep the test database disposable and back it up if needed.
- The application rate-limits some authentication/contact routes. `429` responses may be expected when intentionally testing those limits.
