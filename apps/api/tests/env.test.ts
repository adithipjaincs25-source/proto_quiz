import { describe, expect, it } from 'vitest';
import { parseEnv } from '@/config/env.js';

function makeValidEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'development',
    PORT: '3000',
    LOG_LEVEL: 'info',
    DATABASE_URL: 'postgresql://nexacorp:password@localhost:5432/nexacorp',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: '1'.repeat(32),
    JWT_REFRESH_SECRET: '2'.repeat(32),
    COOKIE_SECRET: '3'.repeat(32),
    ANSWER_HMAC_PEPPER: '4'.repeat(32),
    ASSET_SIGNING_SECRET: '5'.repeat(32),
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173,https://mission.nexacorp.edu',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-2026',
    AI_ENABLED: 'false',
    AI_DAILY_BUDGET_CALLS: '500',
    ...overrides,
  };
}

describe('env validation', () => {
  it('parses a valid environment configuration', () => {
    const env = parseEnv(makeValidEnv());
    expect(env.PORT).toBe(3000);
    expect(env.CORS_ORIGINS).toEqual([
      'http://localhost:5173',
      'https://mission.nexacorp.edu',
    ]);
    expect(env.AI_ENABLED).toBe(false);
    expect(env.AI_DAILY_BUDGET_CALLS).toBe(500);
  });

  it('rejects missing required variables', () => {
    const raw = makeValidEnv();
    delete raw.DATABASE_URL;
    expect(() => parseEnv(raw)).toThrow(/DATABASE_URL/);
  });

  it('rejects secrets shorter than 32 characters', () => {
    expect(() =>
      parseEnv(makeValidEnv({ JWT_ACCESS_SECRET: 'short_secret' })),
    ).toThrow(/JWT_ACCESS_SECRET.*32/);
  });

  it('rejects identical JWT access and refresh secrets', () => {
    const same = 'x'.repeat(32);
    expect(() =>
      parseEnv(
        makeValidEnv({
          JWT_ACCESS_SECRET: same,
          JWT_REFRESH_SECRET: same,
        }),
      ),
    ).toThrow(/JWT_REFRESH_SECRET must be distinct/);
  });

  it('rejects invalid FIELD_ENCRYPTION_KEY byte length', () => {
    expect(() =>
      parseEnv(
        makeValidEnv({
          FIELD_ENCRYPTION_KEY: Buffer.alloc(16, 1).toString('base64'),
        }),
      ),
    ).toThrow(/FIELD_ENCRYPTION_KEY/);
  });

  it('rejects placeholder secrets in production', () => {
    expect(() =>
      parseEnv(
        makeValidEnv({
          NODE_ENV: 'production',
          JWT_ACCESS_SECRET: 'replace_with_something_longer_than_32_chars',
        }),
      ),
    ).toThrow(/placeholder/);
  });

  it('requires ANTHROPIC_API_KEY when AI_ENABLED=true', () => {
    expect(() =>
      parseEnv(
        makeValidEnv({
          AI_ENABLED: 'true',
        }),
      ),
    ).toThrow(/ANTHROPIC_API_KEY/);
  });
});
