import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

export const options = {
  scenarios: {
    login_storm: {
      executor: 'ramping-arrival-rate',
      startRate: 10,
      timeUnit: '1s',
      preAllocatedVUs: 100,
      maxVUs: 500,
      stages: [
        { target: 25, duration: '10s' },
        { target: 25, duration: '20s' },
      ],
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<800'],
    http_req_failed: ['rate<0.005'],
  },
};

export default function () {
  const idx = (__VU * 1000 + __ITER) % 500;
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({
      email: `student${idx}@nexacorp.edu`,
      password: __ENV.TEST_PASSWORD || 'StudentPassword!2026',
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(res, { 'login status 200 or 401': (r) => r.status === 200 || r.status === 401 });
  sleep(0.2);
}
