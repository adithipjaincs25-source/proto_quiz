import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

export const options = {
  scenarios: {
    launch_herd: {
      executor: 'shared-iterations',
      vus: 500,
      iterations: 500,
      maxDuration: '10s',
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<400'],
    http_req_failed: ['rate<0.005'],
  },
};

export default function () {
  // Recommended client jitter 0-1500 ms
  sleep(Math.random() * 1.5);
  const res = http.get(`${BASE_URL}/stages/1/evidence`, {
    headers: { Cookie: `access_token=${__ENV.ACCESS_TOKEN || ''}` },
  });
  check(res, { 'stage 1 status 200 or 401': (r) => r.status === 200 || r.status === 401 });
}
