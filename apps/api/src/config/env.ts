import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const PLACEHOLDER_PATTERNS = [
  'replace_with',
  'changeme',
  'example',
  'placeholder',
  'secret_here',
  'dev_password',
];

const secretString = (name: string) =>
  z
    .string({ required_error: `${name} is required` })
    .min(32, `${name} must be at least 32 characters long`);

const optionalNonEmpty = z
  .string()
  .optional()
  .transform((val) => {
    const trimmed = val?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  });

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),

    DATABASE_URL: z
      .string({ required_error: 'DATABASE_URL is required' })
      .url('DATABASE_URL must be a valid URL')
      .refine(
        (val) => val.startsWith('postgres://') || val.startsWith('postgresql://'),
        'DATABASE_URL must use postgres:// or postgresql:// scheme',
      ),

    REDIS_URL: z
      .string({ required_error: 'REDIS_URL is required' })
      .url('REDIS_URL must be a valid URL')
      .refine(
        (val) => val.startsWith('redis://') || val.startsWith('rediss://'),
        'REDIS_URL must use redis:// or rediss:// scheme',
      ),

    JWT_ACCESS_SECRET: secretString('JWT_ACCESS_SECRET'),
    JWT_REFRESH_SECRET: secretString('JWT_REFRESH_SECRET'),
    COOKIE_SECRET: secretString('COOKIE_SECRET'),
    ANSWER_HMAC_PEPPER: secretString('ANSWER_HMAC_PEPPER'),
    ASSET_SIGNING_SECRET: secretString('ASSET_SIGNING_SECRET'),

    FIELD_ENCRYPTION_KEY: z
      .string({ required_error: 'FIELD_ENCRYPTION_KEY is required' })
      .refine((val) => {
        try {
          return Buffer.from(val, 'base64').length === 32;
        } catch {
          return false;
        }
      }, 'FIELD_ENCRYPTION_KEY must be a base64-encoded 32-byte (256-bit) key'),

    CORS_ORIGINS: z
      .string({ required_error: 'CORS_ORIGINS is required' })
      .min(1, 'CORS_ORIGINS must contain at least one origin')
      .transform((val) =>
        val
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      )
      .refine((origins) => origins.length > 0, 'CORS_ORIGINS must contain at least one valid origin'),

    ADMIN_BOOTSTRAP_EMAIL: z
      .string({ required_error: 'ADMIN_BOOTSTRAP_EMAIL is required' })
      .email('ADMIN_BOOTSTRAP_EMAIL must be a valid email'),

    ADMIN_BOOTSTRAP_PASSWORD: z
      .string({ required_error: 'ADMIN_BOOTSTRAP_PASSWORD is required' })
      .min(12, 'ADMIN_BOOTSTRAP_PASSWORD must be at least 12 characters long'),

    EVENT_REGISTRATION_CODE: z
      .string({ required_error: 'EVENT_REGISTRATION_CODE is required' })
      .min(4, 'EVENT_REGISTRATION_CODE must be at least 4 characters long'),

    TURNSTILE_SECRET_KEY: optionalNonEmpty,
    ANTHROPIC_API_KEY: optionalNonEmpty,

    AI_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((val) => val === 'true'),

    AI_DAILY_BUDGET_CALLS: z.coerce.number().int().min(0).default(500),
    AI_MODEL: z.string().trim().min(1).default('claude-sonnet-4-20250514'),

    ARGON_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
    ARGON_QUEUE_MAX: z.coerce.number().int().min(10).max(5000).default(600),
    ARGON_MEMORY_COST: z.coerce.number().int().min(19456).default(19456),
    ARGON_TIME_COST: z.coerce.number().int().min(2).default(2),
    ARGON_PARALLELISM: z.coerce.number().int().min(1).max(4).default(1),

    FIELD_ENCRYPTION_KEY_PREV: optionalNonEmpty,
    JWT_ACCESS_SECRET_PREV: optionalNonEmpty,

    SENTRY_DSN: optionalNonEmpty.refine(
      (val) => !val || z.string().url().safeParse(val).success,
      'SENTRY_DSN must be a valid URL when provided',
    ),
  })
  .superRefine((data, ctx) => {
    if (data.JWT_ACCESS_SECRET === data.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET must be distinct from JWT_ACCESS_SECRET',
      });
    }

    const secretEntries: Array<[keyof typeof data, string]> = [
      ['JWT_ACCESS_SECRET', data.JWT_ACCESS_SECRET],
      ['JWT_REFRESH_SECRET', data.JWT_REFRESH_SECRET],
      ['COOKIE_SECRET', data.COOKIE_SECRET],
      ['ANSWER_HMAC_PEPPER', data.ANSWER_HMAC_PEPPER],
      ['ASSET_SIGNING_SECRET', data.ASSET_SIGNING_SECRET],
    ];

    if (data.NODE_ENV === 'production') {
      for (const [key, value] of secretEntries) {
        const lower = value.toLowerCase();
        if (PLACEHOLDER_PATTERNS.some((pattern) => lower.includes(pattern))) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} contains a placeholder value and cannot be used in production`,
          });
        }
      }
      if (data.FIELD_ENCRYPTION_KEY === 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['FIELD_ENCRYPTION_KEY'],
          message: 'FIELD_ENCRYPTION_KEY cannot be the all-zero placeholder in production',
        });
      }
    }

    if (data.AI_ENABLED && !data.ANTHROPIC_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ANTHROPIC_API_KEY'],
        message: 'ANTHROPIC_API_KEY is required when AI_ENABLED=true',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(raw: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'ENV'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Environment validation failed:\n${formatted}`);
  }
  return result.data;
}

export function loadEnv(): Env {
  if (process.env.NODE_ENV !== 'test' && typeof process.loadEnvFile === 'function') {
    for (const candidate of [
      path.resolve(process.cwd(), '.env'),
      path.resolve(process.cwd(), '../../.env'),
    ]) {
      if (fs.existsSync(candidate)) {
        try {
          process.loadEnvFile(candidate);
        } catch {
          // Ignore if already loaded
        }
        break;
      }
    }
  }
  try {
    return parseEnv(process.env);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Write directly to stderr so boot failures are visible even before pino initializes
    process.stderr.write(`\n[BOOT FATAL] ${message}\n\n`);
    process.exit(1);
  }
}
