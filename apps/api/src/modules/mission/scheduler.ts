import type { EventBus } from '@/lib/events.js';
import { MissionRepo } from './repo.js';

export class MissionScheduler {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly repo: MissionRepo,
    private readonly eventBus: EventBus,
  ) {}

  async tick(now = new Date()): Promise<{
    startedMissionIds: string[];
    endedMissionIds: string[];
  }> {
    const res = await this.repo.runSchedulerTick(now);

    for (const id of res.startedMissionIds) {
      await this.eventBus.publishGlobalEvent('mission.live', { missionId: id });
    }
    for (const id of res.endedMissionIds) {
      await this.eventBus.publishGlobalEvent('mission.ended', { missionId: id });
    }

    return res;
  }

  start(intervalMs = 1000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick().catch(() => undefined);
    }, intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
