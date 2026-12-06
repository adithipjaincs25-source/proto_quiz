import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { Env } from '@/config/env.js';
import { serializeCsv, sanitizeCsvCell } from '@/lib/csv.js';
import { AppError } from '@/lib/errors.js';
import type { RealtimeHub } from '@/lib/realtime.js';
import { activeSessionRedisKey } from '@/plugins/auth.js';
import type { RedisLike } from '@/plugins/redis.js';
import { AnalyticsRepo } from './repo.js';

export function leaderboardRedisKey(missionId: string): string {
  return `lb:${missionId}`;
}

export class AnalyticsService {
  private lbMicroCache = new Map<string, { expiresAt: number; data: unknown }>();
  private progressMicroCache = new Map<string, { expiresAt: number; data: unknown }>();
  private analyticsCache: { expiresAt: number; data: unknown } | null = null;

  constructor(
    private readonly repo: AnalyticsRepo,
    private readonly redis: RedisLike,
    private readonly hub: RealtimeHub,
    private readonly env: Env,
  ) {}

  async rebuildLeaderboard(missionId?: string): Promise<{ missionId: string; count: number }> {
    const mission = missionId ? { id: missionId } : await this.repo.getLatestMission();
    if (!mission) throw new AppError(404, 'MISSION_NOT_FOUND', 'No mission found');

    const stats = await this.repo.getAllNonDisqualifiedTeamsWithStats();
    const key = leaderboardRedisKey(mission.id);

    for (const item of stats) {
      await this.redis.zadd(key, item.composite, item.teamId);
    }
    this.lbMicroCache.clear();
    return { missionId: mission.id, count: stats.length };
  }

  async getLeaderboard(params: { role: string; teamId: string | null }) {
    const mission = await this.repo.getLatestMission();
    if (!mission) {
      return { frozen: true, totalTeams: 0, entries: [] };
    }

    const isPrivileged =
      params.role === 'organizer' || params.role === 'admin' || params.role === 'judge' || params.role === 'spectator';
    const isVisible = mission.resultsRevealed || mission.liveBoardEnabled || isPrivileged;

    if (!isVisible) {
      // Freeze mode: participants see their own rank band only
      const key = leaderboardRedisKey(mission.id);
      const total = await this.redis.zcard(key).catch(() => 0);
      let rankBand = 'Unranked';
      if (params.teamId && total > 0) {
        const rank = await this.redis.zrevrank(key, params.teamId).catch(() => null);
        if (rank !== null) {
          const pct = Math.ceil(((rank + 1) / total) * 100);
          rankBand = pct <= 10 ? 'Top 10%' : pct <= 25 ? 'Top 25%' : pct <= 50 ? 'Top 50%' : 'Participant';
        }
      }
      return {
        frozen: true,
        rankBand,
        totalTeams: total,
        entries: [],
      };
    }

    const cacheKey = `lb-view:${mission.id}`;
    const cached = this.lbMicroCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as {
        frozen: boolean;
        totalTeams: number;
        entries: Array<{
          rank: number;
          teamId: string;
          teamName: string;
          score: number;
          hintsUsed: number;
          elapsedSeconds: number;
        }>;
      };
    }

    const key = leaderboardRedisKey(mission.id);
    const rawMembers = await this.redis.zrevrange(key, 0, 499).catch(() => []);

    const allStats = await this.repo.getAllNonDisqualifiedTeamsWithStats();
    const statsMap = new Map(allStats.map((s) => [s.teamId, s]));

    let orderedIds = rawMembers.filter((id) => statsMap.has(id));
    if (orderedIds.length === 0 && allStats.length > 0) {
      // Fallback if Redis sorted set was empty
      orderedIds = [...allStats]
        .sort((a, b) => b.composite - a.composite)
        .map((s) => s.teamId);
    }

    const entries = orderedIds.map((id, idx) => {
      const s = statsMap.get(id)!;
      return {
        rank: idx + 1,
        teamId: s.teamId,
        teamName: s.teamName,
        score: s.score,
        hintsUsed: s.hintsUsed,
        elapsedSeconds: s.elapsedSeconds,
      };
    });

    const out = {
      frozen: false,
      totalTeams: entries.length,
      entries,
    };

    this.lbMicroCache.set(cacheKey, { expiresAt: Date.now() + 2000, data: out });
    return out;
  }

  generateSpectatorToken(ttlSeconds = 7200) {
    const expMs = Date.now() + ttlSeconds * 1000;
    const sig = crypto
      .createHmac('sha256', this.env.ASSET_SIGNING_SECRET)
      .update(`spectator:${expMs}`)
      .digest('hex');
    return {
      token: `${expMs}.${sig}`,
      expiresAt: new Date(expMs).toISOString(),
    };
  }

  verifySpectatorToken(token: string): boolean {
    const [expStr, sig] = token.split('.');
    if (!expStr || !sig) return false;
    const expMs = Number(expStr);
    if (!Number.isFinite(expMs) || expMs <= Date.now()) return false;
    const expected = crypto
      .createHmac('sha256', this.env.ASSET_SIGNING_SECRET)
      .update(`spectator:${expMs}`)
      .digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(sig, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async getAdminProgress(page: number, limit: number) {
    const cacheKey = `prog:${page}:${limit}`;
    const cached = this.progressMicroCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as {
        teams: Array<{
          teamId: string;
          teamName: string;
          status: string;
          currentStagePosition: number;
          solvedCount: number;
          hintsUsed: number;
          finalScore: number;
          lastActivityAt: string | null;
          onlineCount: number;
        }>;
        total: number;
        page: number;
        limit: number;
      };
    }

    const res = await this.repo.getAdminProgress(page, limit);
    const teamsWithOnline = await Promise.all(
      res.rows.map(async (r) => {
        const statuses = await Promise.all(
          r.memberIds.map((uid) => this.hub.isUserOnline(r.teamId, uid)),
        );
        return {
          teamId: r.teamId,
          teamName: r.teamName,
          status: r.status,
          currentStagePosition: r.currentStagePosition,
          solvedCount: r.solvedCount,
          hintsUsed: r.hintsUsed,
          finalScore: r.finalScore,
          lastActivityAt: r.lastActivityAt,
          onlineCount: statuses.filter(Boolean).length,
        };
      }),
    );

    const out = { teams: teamsWithOnline, total: res.total, page, limit };
    this.progressMicroCache.set(cacheKey, { expiresAt: Date.now() + 2000, data: out });
    return out;
  }

  async listSubmissions(filter: Parameters<AnalyticsRepo['listSubmissions']>[0]) {
    const res = await this.repo.listSubmissions(filter);
    return {
      submissions: res.rows,
      total: res.total,
      page: filter.page,
      limit: filter.limit,
    };
  }

  async getAnalytics() {
    if (this.analyticsCache && this.analyticsCache.expiresAt > Date.now()) {
      return this.analyticsCache.data as { stages: Awaited<ReturnType<AnalyticsRepo['getStageAnalytics']>> };
    }
    const mission = await this.repo.getLatestMission();
    if (!mission) return { stages: [] };
    const stages = await this.repo.getStageAnalytics(mission.id);
    const out = { stages };
    this.analyticsCache = { expiresAt: Date.now() + 10_000, data: out };
    return out;
  }

  async disqualifyTeam(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    teamId: string;
    reason: string;
  }) {
    const userIds = await this.repo.disqualifyTeam(input.teamId);
    if (!userIds) throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');

    for (const uid of userIds) {
      await this.redis.del(activeSessionRedisKey(uid)).catch(() => undefined);
    }

    const mission = await this.repo.getLatestMission();
    if (mission) {
      await this.redis.zrem(leaderboardRedisKey(mission.id), input.teamId).catch(() => undefined);
    }
    this.lbMicroCache.clear();

    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.team.disqualify',
      targetType: 'team',
      targetId: input.teamId,
      meta: { reason: input.reason },
      ip: input.ip,
    });
  }

  async reinstateTeam(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    teamId: string;
  }) {
    const ok = await this.repo.reinstateTeam(input.teamId);
    if (!ok) throw new AppError(404, 'TEAM_NOT_FOUND', 'Disqualified team not found');

    await this.rebuildLeaderboard().catch(() => undefined);
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.team.reinstate',
      targetType: 'team',
      targetId: input.teamId,
      meta: {},
      ip: input.ip,
    });
  }

  async exportResultsCsv(): Promise<string> {
    const lb = await this.getLeaderboard({ role: 'admin', teamId: null });
    return serializeCsv(
      ['rank', 'team_name', 'score', 'hints_used', 'elapsed_seconds'],
      lb.entries.map((e) => [e.rank, e.teamName, e.score, e.hintsUsed, e.elapsedSeconds]),
    );
  }

  async exportResultsXlsx(): Promise<Buffer> {
    const lb = await this.getLeaderboard({ role: 'admin', teamId: null });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Results');
    sheet.addRow(['Rank', 'Team Name', 'Score', 'Hints Used', 'Elapsed Seconds']);
    for (const e of lb.entries) {
      sheet.addRow([
        e.rank,
        sanitizeCsvCell(e.teamName),
        e.score,
        e.hintsUsed,
        e.elapsedSeconds,
      ]);
    }
    const buf = await workbook.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  async getShortlist(top: number) {
    const lb = await this.getLeaderboard({ role: 'admin', teamId: null });
    return { shortlist: lb.entries.slice(0, top) };
  }

  async setResultsVisibility(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    resultsRevealed: boolean;
    liveBoardEnabled?: boolean | undefined;
    writeupPublic?: boolean | undefined;
  }) {
    const mission = await this.repo.getLatestMission();
    if (!mission) throw new AppError(404, 'MISSION_NOT_FOUND', 'No mission found');

    await this.repo.setMissionVisibilityFlags(mission.id, {
      resultsRevealed: input.resultsRevealed,
      ...(input.liveBoardEnabled !== undefined ? { liveBoardEnabled: input.liveBoardEnabled } : {}),
      ...(input.writeupPublic !== undefined ? { writeupPublic: input.writeupPublic } : {}),
    });
    this.lbMicroCache.clear();

    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.mission.visibility',
      targetType: 'mission',
      targetId: mission.id,
      meta: input,
      ip: input.ip,
    });
  }

  async listAuditLog(filter: Parameters<AnalyticsRepo['listAuditLog']>[0]) {
    const res = await this.repo.listAuditLog(filter);
    return { ...res, page: filter.page, limit: filter.limit };
  }

  async getTeamReplay(teamId: string) {
    const replay = await this.repo.getTeamReplay(teamId);
    if (!replay) throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
    return replay;
  }

  async getAchievements(teamId: string) {
    const data = await this.repo.getTeamAchievementsData(teamId);
    const badges: Array<{ id: string; title: string; description: string }> = [];

    const solvedCount = data.stageStates.filter((s) => s.status === 'solved').length;
    if (solvedCount === 5 && data.hintsRows.length === 0) {
      badges.push({
        id: 'no_hints',
        title: 'Pure Deduction',
        description: 'Completed all 5 stages without using any hints.',
      });
    }

    const s1 = data.stageStates.find((s) => s.position === 1);
    if (s1?.status === 'solved' && s1.wrongAttempts === 0) {
      badges.push({
        id: 'rejected_fake_fragment',
        title: 'Rejected the Fake Fragment',
        description: 'Solved Stage 1 on the first attempt without falling for Fragment C.',
      });
    }

    if (solvedCount === 5 && data.subs.every((s) => s.isCorrect)) {
      badges.push({
        id: 'clean_sweep',
        title: 'Zero False Positives',
        description: 'Solved all stages with 100% accurate submissions.',
      });
    }

    return { badges };
  }

  async generateCertificatePdf(teamId: string): Promise<Buffer> {
    const mission = await this.repo.getLatestMission();
    if (!mission || !mission.resultsRevealed) {
      throw new AppError(
        403,
        'RESULTS_NOT_REVEALED',
        'Certificates are available only after results are revealed',
      );
    }

    const [team] = await this.repo.getTeamsByIds([teamId]);
    if (!team) throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');

    const lb = await this.getLeaderboard({ role: 'admin', teamId: null });
    const entry = lb.entries.find((e) => e.teamId === teamId);
    const rankBand = entry
      ? `Rank #${entry.rank} of ${lb.totalTeams}`
      : 'Mission Participant';

    const pdf = await PDFDocument.create();
    const page = pdf.addPage([792, 612]);
    const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const fontReg = await pdf.embedFont(StandardFonts.Helvetica);

    page.drawText('NEXACORP ROUND 2 CO-OP MISSION', {
      x: 120,
      y: 470,
      size: 24,
      font: fontBold,
      color: rgb(0.1, 0.2, 0.45),
    });
    page.drawText('Certificate of Investigation Completion', {
      x: 190,
      y: 420,
      size: 16,
      font: fontReg,
      color: rgb(0.25, 0.25, 0.3),
    });
    page.drawText(`Team: ${team.name}`, {
      x: 190,
      y: 340,
      size: 20,
      font: fontBold,
      color: rgb(0.05, 0.05, 0.05),
    });
    page.drawText(`Standing: ${rankBand}`, {
      x: 190,
      y: 300,
      size: 14,
      font: fontReg,
      color: rgb(0.2, 0.2, 0.2),
    });
    page.drawText(`Issued: ${new Date().toISOString().slice(0, 10)}`, {
      x: 190,
      y: 260,
      size: 12,
      font: fontReg,
      color: rgb(0.4, 0.4, 0.4),
    });

    const bytes = await pdf.save();
    return Buffer.from(bytes);
  }

  async getCaseWalkthrough() {
    const mission = await this.repo.getLatestMission();
    if (
      !mission ||
      (mission.status !== 'ended' && mission.status !== 'frozen') ||
      !mission.writeupPublic
    ) {
      throw new AppError(
        403,
        'WALKTHROUGH_LOCKED',
        'Case walkthrough is available only after the mission ends and is published',
      );
    }

    return {
      missionName: mission.name,
      exitCode: 'FAKE_EXIT_00',
      stages: [
        {
          position: 1,
          title: 'Fragment Reconstruction',
          summary: 'Decode Verified fragments A (NRG) and B (HAWK7); reject Failed fragment C.',
          answers: { password: 'FAKE_PASS_1', rejected_fragment: 'C', reason: 'checksum failed' },
        },
        {
          position: 2,
          title: 'Clock-Skewed Intrusion Trace',
          summary: 'Subtract +6 min server offset from 02:20 -> 02:14 UTC login after 2 failed attempts.',
          answers: { login_time: '02:14', failed_attempts: '2', ip: '203.0.113.91', session: 'S-884', workstation: 'WS-17' },
        },
        {
          position: 3,
          title: 'Phishing & Insider Comms',
          summary: 'E-12 from lookalike domain nexacorp-security.com + Meera message M-2.',
          answers: { email: 'E-12', domain: 'nexacorp-security.com', attachment: 'session_audit.html', suspicious_message: 'M-2' },
        },
        {
          position: 4,
          title: 'Exfiltration & Drive Map',
          summary: 'RAVEN-27 points to verified Dock 14; reject failed decoy Dock 41.',
          answers: { reference: 'RAVEN-27', location: 'Dock 14', rejected: 'Dock 41' },
        },
        {
          position: 5,
          title: 'Suspect Shortlist',
          summary: 'Meera, Raj, and Zara remain shortlisted; Kabir, Nisha, Omar cleared.',
          answers: { shortlist: 'Meera, Raj, Zara', removed: 'Kabir, Nisha, Omar' },
        },
      ],
    };
  }
}
