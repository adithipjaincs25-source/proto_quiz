import { AppError } from '@/lib/errors.js';
import type { EventBus } from '@/lib/events.js';
import type { RedisLike } from '@/plugins/redis.js';
import {
  MissionRepo,
  purchaseHintInTx,
  submitExitCodeInTx,
  submitStageInTx,
  type MissionRecord,
} from './repo.js';
import type { MissionStatus } from './schema.js';

const LOCKDOWN_CACHE_KEY = 'mission:lockdown';
const LOCKDOWN_TTL_SECONDS = 1;

export function toAdminMission(m: MissionRecord) {
  return {
    id: m.id,
    name: m.name,
    status: m.status,
    scheduledStart: m.scheduledStart?.toISOString() ?? null,
    startedAt: m.startedAt?.toISOString() ?? null,
    endsAt: m.endsAt?.toISOString() ?? null,
    pausedAt: m.pausedAt?.toISOString() ?? null,
    totalPausedSeconds: m.totalPausedSeconds,
    durationSeconds: m.durationSeconds,
    everWentLive: m.everWentLive,
    lockdown: m.lockdown,
    resultsRevealed: m.resultsRevealed,
    version: m.version,
  };
}

export class MissionService {
  constructor(
    private readonly repo: MissionRepo,
    private readonly redis: RedisLike,
    private readonly eventBus: EventBus,
  ) {}

  async isLockdownActive(): Promise<boolean> {
    try {
      const cached = await this.redis.get(LOCKDOWN_CACHE_KEY);
      if (cached !== null) {
        return cached === '1';
      }
    } catch {
      // Fallback to DB
    }

    const mission = await this.repo.getLatestMission();
    const lockdown = mission?.lockdown ?? false;
    try {
      await this.redis.set(LOCKDOWN_CACHE_KEY, lockdown ? '1' : '0', 'EX', LOCKDOWN_TTL_SECONDS);
    } catch {
      // Non-fatal
    }
    return lockdown;
  }

  async assertMissionWritable(now = new Date()): Promise<MissionRecord> {
    if (await this.isLockdownActive()) {
      throw new AppError(
        423,
        'LOCKDOWN_ACTIVE',
        'Emergency lockdown is active; submissions and writes are temporarily frozen',
      );
    }

    const mission = await this.repo.getLatestMission();
    if (!mission) {
      throw new AppError(409, 'NO_ACTIVE_MISSION', 'No mission is configured');
    }

    if (mission.status === 'live' && mission.endsAt && mission.endsAt.getTime() <= now.getTime()) {
      await this.repo
        .transitionMission({
          missionId: mission.id,
          to: 'ended',
          now,
          actorId: null,
          actorRole: 'system',
          ip: null,
        })
        .catch(() => undefined);
      await this.eventBus.publishGlobalEvent('mission.ended', { missionId: mission.id });
      throw new AppError(409, 'MISSION_ENDED', 'Mission time has expired');
    }

    if (mission.status !== 'live') {
      throw new AppError(
        409,
        'MISSION_NOT_LIVE',
        `Mission is currently ${mission.status}; writes are not permitted`,
      );
    }

    return mission;
  }

  async getPublicMission() {
    const mission = await this.repo.getLatestMission();
    const serverNowMs = Date.now();
    if (!mission) return null;
    return {
      id: mission.id,
      name: mission.name,
      status: mission.status,
      scheduledStart: mission.scheduledStart?.toISOString() ?? null,
      serverNowMs,
    };
  }

  async createMission(input: {
    name: string;
    durationSeconds: number;
    scheduledStart?: string | undefined;
    stages?:
      | Array<{
          position: number;
          title: string;
          objective: string;
          points: number;
          timeBudgetSeconds: number;
          unlockRequiresPrevious: boolean;
        }>
      | undefined;
  }) {
    const m = await this.repo.createMission({
      name: input.name,
      durationSeconds: input.durationSeconds,
      scheduledStart: input.scheduledStart ? new Date(input.scheduledStart) : null,
      ...(input.stages ? { stages: input.stages } : {}),
    });
    return toAdminMission(m);
  }

  async updateMission(
    id: string,
    patch: {
      name?: string | undefined;
      durationSeconds?: number | undefined;
      scheduledStart?: string | null | undefined;
      resultsRevealed?: boolean | undefined;
    },
  ) {
    const updated = await this.repo.updateMission(id, {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.durationSeconds !== undefined ? { durationSeconds: patch.durationSeconds } : {}),
      ...(patch.scheduledStart !== undefined
        ? { scheduledStart: patch.scheduledStart ? new Date(patch.scheduledStart) : null }
        : {}),
      ...(patch.resultsRevealed !== undefined ? { resultsRevealed: patch.resultsRevealed } : {}),
    });

    if (!updated) {
      throw new AppError(404, 'MISSION_NOT_FOUND', 'Mission not found');
    }
    return toAdminMission(updated);
  }

  async upsertStages(
    missionId: string,
    stageList: Array<{
      position: number;
      title: string;
      objective: string;
      points: number;
      timeBudgetSeconds: number;
      unlockRequiresPrevious: boolean;
    }>,
  ) {
    const mission = await this.repo.getMissionById(missionId);
    if (!mission) throw new AppError(404, 'MISSION_NOT_FOUND', 'Mission not found');
    await this.repo.upsertStages(missionId, stageList);
  }

  async transitionMission(input: {
    missionId: string;
    to: MissionStatus;
    actorId: string;
    actorRole: string;
    ip: string;
    now?: Date;
  }) {
    try {
      const { mission } = await this.repo.transitionMission({
        missionId: input.missionId,
        to: input.to,
        now: input.now ?? new Date(),
        actorId: input.actorId,
        actorRole: input.actorRole,
        ip: input.ip,
      });

      await this.eventBus.publishGlobalEvent(`mission.${mission.status}`, {
        missionId: mission.id,
        status: mission.status,
        endsAt: mission.endsAt?.toISOString() ?? null,
      });

      return toAdminMission(mission);
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'MISSION_NOT_FOUND') {
          throw new AppError(404, 'MISSION_NOT_FOUND', 'Mission not found');
        }
        if (err.message.startsWith('ILLEGAL_TRANSITION:')) {
          throw new AppError(409, 'ILLEGAL_TRANSITION', `Illegal mission transition (${err.message})`);
        }
      }
      throw err;
    }
  }

  async setLockdown(lockdown: boolean) {
    const latest = await this.repo.getLatestMission();
    if (!latest) throw new AppError(404, 'MISSION_NOT_FOUND', 'No mission found');

    const updated = await this.repo.setLockdown(latest.id, lockdown);
    try {
      await this.redis.set(LOCKDOWN_CACHE_KEY, lockdown ? '1' : '0', 'EX', LOCKDOWN_TTL_SECONDS);
    } catch {
      // Non-fatal
    }
    await this.eventBus.publishGlobalEvent('mission.lockdown', {
      missionId: latest.id,
      lockdown,
    });
    return toAdminMission(updated!);
  }

  async startSingleTeam(missionId: string, teamId: string) {
    try {
      await this.repo.startSingleTeam(missionId, teamId, new Date());
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'MISSION_NOT_LIVE') {
          throw new AppError(409, 'MISSION_NOT_LIVE', 'Mission must be live to start a team');
        }
        if (err.message === 'TEAM_NOT_FOUND') {
          throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
        }
        if (err.message === 'INVALID_TEAM_STATE') {
          throw new AppError(409, 'INVALID_TEAM_STATE', 'Team cannot be started in its current state');
        }
      }
      throw err;
    }
  }

  async getMyProgress(teamId: string) {
    const res = await this.repo.getTeamProgress(teamId);
    if (!res) {
      throw new AppError(404, 'PROGRESS_NOT_FOUND', 'No active mission or team progress found');
    }

    const stagesOut = res.stages.map((s) => ({
      id: s.id,
      position: s.position,
      title: s.title,
      objective: s.objective,
      points: s.points,
      status: s.status ?? ('locked' as const),
      openedAt: s.openedAt?.toISOString() ?? null,
      solvedAt: s.solvedAt?.toISOString() ?? null,
    }));

    const exitCodeUnlocked =
      stagesOut.length === 5 && stagesOut.every((s) => s.status === 'solved');

    return {
      mission: {
        id: res.mission.id,
        name: res.mission.name,
        status: res.mission.status,
        endsAt: res.mission.endsAt?.toISOString() ?? null,
        pausedAt: res.mission.pausedAt?.toISOString() ?? null,
        lockdown: res.mission.lockdown,
        serverNowMs: Date.now(),
      },
      team: {
        id: res.team.id,
        status: res.team.status,
        finalScore: res.team.finalScore,
      },
      stages: stagesOut,
      exitCodeUnlocked,
    };
  }

  async cloneMission(missionId: string) {
    try {
      const cloned = await this.repo.cloneMission(missionId);
      return toAdminMission(cloned);
    } catch (err) {
      if (err instanceof Error && err.message === 'MISSION_NOT_FOUND') {
        throw new AppError(404, 'MISSION_NOT_FOUND', 'Mission not found');
      }
      throw err;
    }
  }

  async resetRehearsal(input: {
    missionId: string;
    confirm?: string | undefined;
    actorRole: string;
  }) {
    const mission = await this.repo.getMissionById(input.missionId);
    if (!mission) throw new AppError(404, 'MISSION_NOT_FOUND', 'Mission not found');

    if (mission.everWentLive) {
      if (input.actorRole !== 'admin' || input.confirm !== 'RESET_LIVE_MISSION') {
        throw new AppError(
          403,
          'LIVE_MISSION_RESET_FORBIDDEN',
          'Resetting a mission that went live requires admin role and confirm="RESET_LIVE_MISSION"',
        );
      }
    }

    await this.repo.resetRehearsal(input.missionId);
  }

  async submitStage(input: {
    teamId: string;
    userId: string;
    position: number;
    answers: Record<string, string>;
    idempotencyKey: string;
    pepper: string;
    db: import('@/db/index.js').DbClient;
  }) {
    const mission = await this.assertMissionWritable();
    const result = await submitStageInTx({
      db: input.db,
      missionId: mission.id,
      teamId: input.teamId,
      userId: input.userId,
      position: input.position,
      answers: input.answers,
      idempotencyKey: input.idempotencyKey,
      pepper: input.pepper,
      now: new Date(),
    });
    try {
      await this.redis.zadd('leaderboard:global', result.totalScore, input.teamId);
    } catch {
      // Redis fallback: Postgres teams.finalScore remains authoritative
    }
    if (result.pointsDelta !== 0) {
      await this.eventBus.publishGlobalEvent('leaderboard.updated', {
        teamId: input.teamId,
        totalScore: result.totalScore,
      });
    }
    return result;
  }

  async purchaseHint(input: {
    teamId: string;
    position: number;
    level: number;
    db: import('@/db/index.js').DbClient;
  }) {
    const mission = await this.assertMissionWritable();
    const result = await purchaseHintInTx({
      db: input.db,
      missionId: mission.id,
      teamId: input.teamId,
      position: input.position,
      level: input.level,
    });
    try {
      await this.redis.zadd('leaderboard:global', result.totalScore, input.teamId);
    } catch {
      // Non-fatal
    }
    return result;
  }

  async submitExitCode(input: {
    teamId: string;
    code: string;
    pepper: string;
    db: import('@/db/index.js').DbClient;
  }) {
    const mission = await this.assertMissionWritable();
    const result = await submitExitCodeInTx({
      db: input.db,
      missionId: mission.id,
      teamId: input.teamId,
      code: input.code,
      pepper: input.pepper,
      now: new Date(),
    });
    try {
      await this.redis.zadd('leaderboard:global', result.totalScore, input.teamId);
    } catch {
      // Non-fatal
    }
    return result;
  }
}

export function recomputeTeamScore(events: Array<{ delta: number }>): number {
  return events.reduce((acc, ev) => acc + ev.delta, 0);
}

export function rankTeams<T extends { id: string; finalScore: number; endedAt: Date | string | null }>(
  list: T[],
): T[] {
  return [...list].sort((a, b) => {
    if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
    const ta = a.endedAt ? new Date(a.endedAt).getTime() : Number.MAX_SAFE_INTEGER;
    const tb = b.endedAt ? new Date(b.endedAt).getTime() : Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });
}
