import crypto from 'node:crypto';
import argon2 from 'argon2';
import { AppError } from '@/lib/errors.js';

export interface Argon2Options {
  memoryCost?: number; // KiB, >= 19456 (19 MiB)
  timeCost?: number;
  parallelism?: number;
}

const DEFAULT_ARGON2_OPTIONS: Required<Argon2Options> = {
  memoryCost: Number(process.env.ARGON_MEMORY_COST ?? 19456),
  timeCost: Number(process.env.ARGON_TIME_COST ?? 2),
  parallelism: Number(process.env.ARGON_PARALLELISM ?? 1),
};

class Argon2Semaphore {
  private active = 0;
  private queue: Array<() => void> = [];
  public maxConcurrency = Number(process.env.ARGON_CONCURRENCY ?? 4);
  public maxQueue = Number(process.env.ARGON_QUEUE_MAX ?? 600);

  configure(opts: { concurrency?: number; queueMax?: number }) {
    if (opts.concurrency !== undefined) this.maxConcurrency = Math.max(1, opts.concurrency);
    if (opts.queueMax !== undefined) this.maxQueue = Math.max(1, opts.queueMax);
  }

  stats() {
    return { active: this.active, queued: this.queue.length, maxConcurrency: this.maxConcurrency, maxQueue: this.maxQueue };
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrency) {
      if (this.queue.length >= this.maxQueue) {
        const retrySec = 2 + Math.floor(Math.random() * 4);
        throw new AppError(
          503,
          'AUTH_QUEUE_FULL',
          `Authentication queue busy; retry after ${retrySec}s`,
          { retryAfterSeconds: retrySec },
        );
      }
      await new Promise<void>((resolve) => {
        this.queue.push(resolve);
      });
    }

    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

export const argon2Semaphore = new Argon2Semaphore();

export function getArgonPeakMemoryMiB(): number {
  return Math.round((argon2Semaphore.maxConcurrency * DEFAULT_ARGON2_OPTIONS.memoryCost) / 1024);
}

// Valid Argon2id hash used to equalize timing when a login email does not exist.
let cachedDummyHash: string | null = null;

export async function getDummyPasswordHash(): Promise<string> {
  if (!cachedDummyHash) {
    cachedDummyHash = await hashPassword('nexacorp-dummy-timing-equalizer-secret');
  }
  return cachedDummyHash;
}

export async function hashPassword(
  password: string,
  options: Argon2Options = {},
): Promise<string> {
  const cfg = { ...DEFAULT_ARGON2_OPTIONS, ...options };
  return argon2Semaphore.run(() =>
    argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: cfg.memoryCost,
      timeCost: cfg.timeCost,
      parallelism: cfg.parallelism,
    }),
  );
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  return argon2Semaphore.run(async () => {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  });
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function randomTokenBase64Url(numBytes = 32): string {
  return crypto.randomBytes(numBytes).toString('base64url');
}

export function generateTempPassword(numBytes = 12): string {
  return crypto.randomBytes(numBytes).toString('base64url');
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function encryptField(plaintext: string, base64Key: string): string {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) {
    throw new Error('FIELD_ENCRYPTION_KEY must decode to 32 bytes');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `k1:v1:${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptField(payload: string, base64Key: string): string {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) {
    throw new Error('FIELD_ENCRYPTION_KEY must decode to 32 bytes');
  }
  const parts = payload.split(':');
  let ivB64: string;
  let tagB64: string;
  let ctB64: string;

  if (parts.length === 5 && parts[0] === 'k1' && parts[1] === 'v1') {
    ivB64 = parts[2]!;
    tagB64 = parts[3]!;
    ctB64 = parts[4]!;
  } else if (parts.length === 4 && parts[0] === 'v1') {
    ivB64 = parts[1]!;
    tagB64 = parts[2]!;
    ctB64 = parts[3]!;
  } else {
    throw new Error('Invalid encrypted field format');
  }

  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(ctB64, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}

export async function verifyTurnstileToken(
  token: string | undefined,
  secretKey: string,
  remoteIp?: string,
): Promise<boolean> {
  if (!token || token.trim().length === 0) {
    return false;
  }

  try {
    const formData = new URLSearchParams({
      secret: secretKey,
      response: token,
      ...(remoteIp ? { remoteip: remoteIp } : {}),
    });

    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formData.toString(),
      signal: AbortSignal.timeout(4000),
    });

    if (!response.ok) {
      return false;
    }

    const data = (await response.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}
