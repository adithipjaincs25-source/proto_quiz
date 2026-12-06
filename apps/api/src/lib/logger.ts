import pino, { type Logger, type LoggerOptions } from 'pino';
import type { Env } from '@/config/env.js';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.currentPassword',
  '*.newPassword',
  '*.token',
  '*.refresh',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
  '*.key',
  '*.totpSecret',
  '*.totpCode',
  '*.answer',
  '*.answers',
  '*.answerKey',
  '*.answerHash',
  '*.exitCode',
  'body.password',
  'body.token',
  'body.refresh',
  'body.secret',
  'body.key',
  'body.answers',
  'body.answer',
  'body.exitCode',
  'body.totpCode',
];

export function buildLoggerOptions(env: Pick<Env, 'LOG_LEVEL' | 'NODE_ENV'>): LoggerOptions {
  const isDev = env.NODE_ENV === 'development';

  return {
    level: env.LOG_LEVEL,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    serializers: {
      err: pino.stdSerializers.err,
      req(req) {
        return {
          method: req.method,
          url: req.url,
          remoteAddress: req.ip,
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
    ...(isDev
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'SYS:HH:MM:ss.l',
              ignore: 'pid,hostname',
            },
          },
        }
      : {}),
  };
}

export function createLogger(env: Pick<Env, 'LOG_LEVEL' | 'NODE_ENV'>): Logger {
  return pino(buildLoggerOptions(env));
}
