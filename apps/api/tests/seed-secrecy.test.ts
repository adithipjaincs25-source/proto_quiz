import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { argon2Semaphore, getArgonPeakMemoryMiB } from '@/lib/crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

describe('seed secrecy & argon2 storm protection', () => {
  it('ignores seed/mission.private.json & load/credentials.json and leaks zero private answers in docs/web/env', () => {
    const gitignore = fs.readFileSync(path.join(repoRoot, '.gitignore'), 'utf8');
    expect(gitignore).toContain('seed/mission.private.json');
    expect(gitignore).toContain('load/credentials.json');

    let candidateFiles: string[] = ['.env.example'];
    if (fs.existsSync(path.join(repoRoot, '.git'))) {
      const trackedRaw = execFileSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' });
      const trackedFiles = trackedRaw.split('\n').filter(Boolean);
      expect(trackedFiles).not.toContain('seed/mission.private.json');
      expect(trackedFiles).not.toContain('load/credentials.json');
      candidateFiles = trackedFiles.filter(
        (f) => f.startsWith('docs/') || f.startsWith('apps/web/') || f === '.env.example',
      );
    }

    const privatePath = path.join(repoRoot, 'seed/mission.private.json');
    if (fs.existsSync(privatePath)) {
      const priv = JSON.parse(fs.readFileSync(privatePath, 'utf8')) as {
        exitCode?: string;
        stages?: Array<{ fields?: Array<{ answer?: string }> }>;
      };
      const secretTokens: string[] = [];
      if (priv.exitCode && priv.exitCode.length >= 4) secretTokens.push(priv.exitCode);
      for (const s of priv.stages ?? []) {
        for (const f of s.fields ?? []) {
          if (f.answer && f.answer.length >= 6) secretTokens.push(f.answer);
        }
      }

      for (const rel of candidateFiles) {
        const full = path.join(repoRoot, rel);
        if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) continue;
        const content = fs.readFileSync(full, 'utf8');
        for (const token of secretTokens) {
          expect(content.includes(token), `Secret answer ${token} leaked in ${rel}`).toBe(false);
        }
      }
    }
  });

  it('bounds concurrent Argon2 operations and rejects with 503 when queue exceeds maxQueue', async () => {
    const prevConc = argon2Semaphore.maxConcurrency;
    const prevQueue = argon2Semaphore.maxQueue;
    argon2Semaphore.configure({ concurrency: 1, queueMax: 1 });

    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      releaseFirst = r;
    });

    const p1 = argon2Semaphore.run(() => firstGate);
    const p2 = argon2Semaphore.run(async () => 'second');
    await expect(argon2Semaphore.run(async () => 'overflow')).rejects.toMatchObject({
      statusCode: 503,
      code: 'AUTH_QUEUE_FULL',
    });

    releaseFirst();
    await expect(p1).resolves.toBeUndefined();
    await expect(p2).resolves.toBe('second');
    expect(getArgonPeakMemoryMiB()).toBeGreaterThan(0);

    argon2Semaphore.configure({ concurrency: prevConc, queueMax: prevQueue });
  });
});
