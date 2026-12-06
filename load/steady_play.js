import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

export const options = {
  vus: 500,
  duration: '20m',
  thresholds: {
    'http_req_duration{type:read}': ['p(95)<400'],
    'http_req_duration{type:write}': ['p(95)<800'],
    http_req_failed: ['rate<0.005'],
  },
};

export default function () {
  const headers = { Cookie: `access_token=${__ENV.ACCESS_TOKEN || ''}` };
  const p = http.get(`${BASE_URL}/me/progress`, { headers, tags: { type: 'read' } });
  check(p, { 'progress ok': (r) => r.status === 200 || r.status === 401 });

  sleep(2 + Math.random() * 3);

  const lb = http.get(`${BASE_URL}/leaderboard`, { headers, tags: { type: 'read' } });
  check(lb, { 'leaderboard ok': (r) => r.status === 200 || r.status === 401 });

  sleep(3 + Math.random() * 5);
}
