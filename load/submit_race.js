import http from 'k6/http';
import { check } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

export const options = {
  scenarios: {
    submit_race: {
      executor: 'shared-iterations',
      vus: 50,
      iterations: 50,
      maxDuration: '5s',
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<800'],
  },
};

export default function () {
  const res = http.put(
    `${BASE_URL}/team/notes`,
    JSON.stringify({ content: `race-${__VU}`, version: 0 }),
    {
      headers: {
        'Content-Type': 'application/json',
        Cookie: `access_token=${__ENV.ACCESS_TOKEN || ''}`,
      },
    },
  );
  check(res, { 'status 200/409/401': (r) => r.status === 200 || r.status === 409 || r.status === 401 });
}
