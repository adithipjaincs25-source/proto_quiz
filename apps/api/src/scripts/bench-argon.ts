import { performance } from 'node:perf_hooks';
import { argon2Semaphore, getArgonPeakMemoryMiB, hashPassword, verifyPassword } from '@/lib/crypto.js';

async function main() {
  const totalLogins = 500;
  const hash = await hashPassword('RehearsalPassword123!');
  const latenciesMs: number[] = [];
  let rejected503 = 0;

  const t0 = performance.now();
  await Promise.all(
    Array.from({ length: totalLogins }, async () => {
      const s = performance.now();
      try {
        await verifyPassword(hash, 'RehearsalPassword123!');
        latenciesMs.push(performance.now() - s);
      } catch {
        rejected503 += 1;
      }
    }),
  );
  const totalSec = (performance.now() - t0) / 1000;
  latenciesMs.sort((a, b) => a - b);
  const p95 = latenciesMs[Math.floor(latenciesMs.length * 0.95)] ?? 0;
  const peakRssMiB = Math.round(process.memoryUsage().rss / (1024 * 1024));

  process.stdout.write(
    JSON.stringify(
      {
        totalLogins,
        concurrency: argon2Semaphore.maxConcurrency,
        queueMax: argon2Semaphore.maxQueue,
        theoreticalArgonArenaMiB: getArgonPeakMemoryMiB(),
        completed: latenciesMs.length,
        rejected503,
        totalDurationSec: Number(totalSec.toFixed(2)),
        p95Ms: Number(p95.toFixed(1)),
        peakRssMiB,
      },
      null,
      2,
    ) + '\n',
  );
}

void main();
