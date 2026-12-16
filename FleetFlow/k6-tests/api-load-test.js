import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const manifest = JSON.parse(open('./api-cases.json'));
const MODE = (__ENV.K6_MODE || 'coverage').toLowerCase();
const BASE_URL = (__ENV.BASE_URL || 'http://localhost:5000').replace(/\/+$/, '');
const CASES = manifest.cases || [];

const casePass = new Counter('api_case_pass');
const caseFail = new Counter('api_case_fail');
const caseSkip = new Counter('api_case_skipped');
const caseDuration = new Trend('api_case_duration_ms', true);
const caseSuccessRate = new Rate('api_case_success_rate');

export const options = MODE === 'coverage'
  ? {
      scenarios: {
        complete_api_coverage: {
          executor: 'shared-iterations',
          vus: 1,
          iterations: 1,
          maxDuration: __ENV.MAX_COVERAGE_DURATION || '30m',
        },
      },
      thresholds: {
        api_case_fail: ['count==0'],
      },
    }
  : {
      vus: Number(__ENV.VUS || 5),
      duration: __ENV.DURATION || '1m',
      thresholds: {
        http_req_failed: ['rate<0.05'],
        http_req_duration: ['p(95)<1500'],
      },
    };

function tokenFor(testCase) {
  if (!testCase.requiresAuth) return null;
  const roles = Array.isArray(testCase.authRole)
    ? testCase.authRole
    : [testCase.authRole || 'DEFAULT'];

  for (const role of roles) {
    const key = `K6_TOKEN_${String(role).replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}`;
    if (__ENV[key]) return __ENV[key];
  }
  // Generic token is allowed only when the case has no known role.
  if ((roles.length === 0 || roles[0] === 'DEFAULT') && __ENV.K6_TOKEN) {
    return __ENV.K6_TOKEN;
  }
  return null;
}

function parameterEnvName(testCase, paramName) {
  const upper = paramName.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
  if (paramName !== 'id') return `K6_${upper}`;

  // Prefer resource-specific IDs, e.g. K6_TRIP_ID or K6_EXPENSE_ID.
  const before = testCase.path.split('/:id')[0].split('/').filter(Boolean);
  let resource = before[before.length - 1] || 'ID';
  const singular = {
    trips: 'TRIP', trip: 'TRIP', 'trip-requests': 'TRIP_REQUEST',
    vehicles: 'VEHICLE', vehicle: 'VEHICLE', drivers: 'DRIVER', driver: 'DRIVER',
    users: 'USER', user: 'USER', expenses: 'EXPENSE', invoices: 'INVOICE',
    payments: 'PAYMENT', budgets: 'BUDGET', leaves: 'LEAVE', shifts: 'SHIFT',
    emergencies: 'EMERGENCY', alerts: 'ALERT', inspections: 'INSPECTION',
    assignments: 'ASSIGNMENT', sessions: 'SESSION', notifications: 'NOTIFICATION',
    issues: 'ISSUE', 'work-orders': 'WORK_ORDER', requests: 'REQUEST',
  };
  resource = singular[resource] || resource.replace(/s$/, '').replace(/-/g, '_').toUpperCase();
  return `K6_${resource}_ID`;
}

function resolvePath(testCase) {
  let path = testCase.path;
  const params = [...path.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)/g)].map(m => m[1]);
  for (const param of params) {
    const specificName = parameterEnvName(testCase, param);
    const value = __ENV[specificName] || __ENV[`K6_${param.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()}`];
    if (!value) return { error: `missing path parameter :${param}; set ${specificName}` };
    path = path.replace(`:${param}`, encodeURIComponent(value));
  }
  return { path };
}

function runCase(testCase) {
  if (testCase.enabled !== true) {
    caseSkip.add(1, { endpoint: testCase.id, reason: 'disabled_or_requires_fixture' });
    console.warn(`[SKIP] ${testCase.id} — disabled in api-cases.json; configure a safe fixture before enabling.`);
    return;
  }
  if (testCase.method !== 'GET' && __ENV.K6_ALLOW_MUTATIONS !== 'true') {
    caseSkip.add(1, { endpoint: testCase.id, reason: 'mutations_not_allowed' });
    console.warn(`[SKIP] ${testCase.id} — set K6_ALLOW_MUTATIONS=true only after configuring its payload and disposable test data.`);
    return;
  }
  if (testCase.method !== 'GET' && (!testCase.mutationConfigured || testCase.body === undefined)) {
    caseSkip.add(1, { endpoint: testCase.id, reason: 'missing_mutation_fixture' });
    console.warn(`[SKIP] ${testCase.id} — configure body, expectedStatuses, path/query parameters, and set mutationConfigured=true.`);
    return;
  }

  const resolved = resolvePath(testCase);
  if (resolved.error) {
    caseSkip.add(1, { endpoint: testCase.id, reason: 'missing_path_parameter' });
    console.warn(`[SKIP] ${testCase.id} — ${resolved.error}`);
    return;
  }

  const token = tokenFor(testCase);
  if (testCase.requiresAuth && !token) {
    caseSkip.add(1, { endpoint: testCase.id, reason: 'missing_token' });
    console.warn(`[SKIP] ${testCase.id} — missing token for role ${JSON.stringify(testCase.authRole)}.`);
    return;
  }

  const headers = Object.assign(
    { Accept: 'application/json' },
    testCase.headers || {}
  );
  let body;
  if (testCase.body !== undefined && testCase.body !== null) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    body = typeof testCase.body === 'string' ? testCase.body : JSON.stringify(testCase.body);
  }
  if (token) headers.Authorization = `Bearer ${token}`;

  const query = testCase.query
    ? `?${Object.entries(testCase.query).map(([k, v]) =>
        `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&')}`
    : '';
  const url = `${BASE_URL}${resolved.path}${query}`;
  const response = http.request(testCase.method, url, body, {
    headers,
    timeout: testCase.timeout || '15s',
    tags: { endpoint: testCase.id, method: testCase.method, routeFile: testCase.routeFile },
    redirects: 0,
  });

  const expected = testCase.expectedStatuses || [200, 201, 202, 204];
  const passed = check(response, {
    [`${testCase.id}: expected status`]: r => expected.includes(r.status),
    [`${testCase.id}: received response`]: r => r.status > 0,
    ...(testCase.responseContains ? {
      [`${testCase.id}: expected response text`]: r => r.body && r.body.includes(testCase.responseContains),
    } : {}),
  });

  caseDuration.add(response.timings.duration, { endpoint: testCase.id, method: testCase.method });
  caseSuccessRate.add(passed, { endpoint: testCase.id, method: testCase.method });
  if (passed) {
    casePass.add(1, { endpoint: testCase.id, method: testCase.method });
  } else {
    caseFail.add(1, { endpoint: testCase.id, method: testCase.method });
    console.error(`[FAIL] ${testCase.id} — HTTP ${response.status}; expected ${expected.join(', ')}.`);
  }
}

export default function () {
  for (const testCase of CASES) {
    runCase(testCase);
  }
  if (MODE !== 'coverage') sleep(Number(__ENV.THINK_TIME_SECONDS || 1));
}

export function handleSummary(data) {
  const summaryPath = __ENV.SUMMARY_FILE || 'results/k6-summary.json';
  const textSummary = [
    'Fleet Flow k6 API test summary',
    `Mode: ${MODE}`,
    `Manifest route definitions: ${manifest.totalRouteDefinitions || CASES.length}`,
    `Configured test cases: ${CASES.filter(c => c.enabled === true).length}`,
    `Passed cases: ${data.metrics.api_case_pass ? data.metrics.api_case_pass.values.count : 0}`,
    `Failed cases: ${data.metrics.api_case_fail ? data.metrics.api_case_fail.values.count : 0}`,
    `Skipped cases: ${data.metrics.api_case_skipped ? data.metrics.api_case_skipped.values.count : 0}`,
    '',
    'Review api-cases.json and console output for skipped cases, missing role tokens, and required fixtures.',
    '',
  ].join('\n');
  return {
    [summaryPath]: JSON.stringify(data, null, 2),
    stdout: textSummary,
  };
}
