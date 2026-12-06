import { defineStore } from 'pinia';
import { ref } from 'vue';
import { apiClient, ApiClientError } from '@/api/client';

export interface AdminTeamProgress {
  teamId: string;
  teamName: string;
  status: string;
  currentStagePosition: number;
  solvedCount: number;
  hintsUsed: number;
  finalScore: number;
  onlineCount: number;
}

export interface AdminSubmissionRow {
  id: string;
  teamId: string;
  teamName?: string;
  stagePosition: number;
  userId: string;
  isCorrect: boolean;
  pointsDelta: number;
  createdAt: string;
}

export interface StageAnalytics {
  stagePosition: number;
  title?: string;
  solveRate: number; // 0..100 or 0..1
  medianTimeSec: number;
  hintsUsed: number;
}

export interface AdminUserRow {
  id: string;
  email: string;
  displayName: string;
  role: string;
  isActive?: boolean;
}

export interface AdminTeamRow {
  id: string;
  name: string;
  status: string;
  inviteCode?: string;
  memberCount?: number;
}

export interface SecurityFlagRow {
  id: string;
  teamId?: string;
  userId?: string;
  flagType: string;
  severity: string;
  status: string;
  createdAt: string;
  details?: string;
}

export interface AuditLogRow {
  id: string;
  actorId?: string;
  action: string;
  targetType?: string;
  targetId?: string;
  hash?: string;
  createdAt: string;
}

export const useAdminStore = defineStore('admin', () => {
  const progress = ref<AdminTeamProgress[]>([]);
  const submissions = ref<AdminSubmissionRow[]>([]);
  const analytics = ref<StageAnalytics[]>([]);
  const users = ref<AdminUserRow[]>([]);
  const teams = ref<AdminTeamRow[]>([]);
  const flags = ref<SecurityFlagRow[]>([]);
  const auditLogs = ref<AuditLogRow[]>([]);
  const auditVerifyResult = ref<{ valid: boolean; checkedCount?: number; brokenAt?: string | null } | null>(null);
  const spectatorToken = ref<string | null>(null);
  const resultsRevealed = ref(false);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function runSafely<T>(fn: () => Promise<T>): Promise<T | null> {
    loading.value = true;
    error.value = null;
    try {
      return await fn();
    } catch (err) {
      error.value = err instanceof ApiClientError
        ? `${err.message}${err.requestId ? ` (ref: ${err.requestId})` : ''}`
        : err instanceof Error
          ? err.message
          : 'Admin request failed';
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function fetchProgress() {
    const res = await runSafely(() =>
      apiClient.rawRequest<{ teams: AdminTeamProgress[] }>('/admin/progress', 'GET'),
    );
    if (res) progress.value = res.teams ?? [];
  }

  async function fetchSubmissions(params?: { stage?: number; teamId?: string }) {
    const qs = new URLSearchParams();
    if (params?.stage) qs.set('stage', String(params.stage));
    if (params?.teamId) qs.set('teamId', params.teamId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await runSafely(() =>
      apiClient.rawRequest<{ submissions: AdminSubmissionRow[] }>(`/admin/submissions${suffix}`, 'GET'),
    );
    if (res) submissions.value = res.submissions ?? [];
  }

  async function fetchAnalytics() {
    const res = await runSafely(() =>
      apiClient.rawRequest<{ stages: StageAnalytics[] }>('/admin/analytics', 'GET'),
    );
    if (res) analytics.value = res.stages ?? [];
  }

  async function fetchUsers() {
    const res = await runSafely(() =>
      apiClient.rawRequest<{ users: AdminUserRow[] }>('/admin/users', 'GET'),
    );
    if (res) users.value = res.users ?? [];
  }

  async function fetchTeams() {
    const res = await runSafely(() =>
      apiClient.rawRequest<{ teams: AdminTeamRow[] }>('/admin/teams', 'GET'),
    );
    if (res) teams.value = res.teams ?? [];
  }

  async function fetchFlags() {
    const res = await runSafely(() =>
      apiClient.rawRequest<{ flags: SecurityFlagRow[] }>('/admin/flags', 'GET'),
    );
    if (res) flags.value = res.flags ?? [];
  }

  async function fetchAudit() {
    const res = await runSafely(() =>
      apiClient.rawRequest<{ logs: AuditLogRow[] }>('/admin/audit', 'GET'),
    );
    if (res) auditLogs.value = res.logs ?? [];
  }

  async function verifyAuditChain() {
    const res = await runSafely(() =>
      apiClient.rawRequest<{ valid: boolean; checkedCount?: number; brokenAt?: string | null }>(
        '/admin/audit/verify',
        'GET',
      ),
    );
    if (res) auditVerifyResult.value = res;
  }

  async function reviewFlag(flagId: string, resolution: 'dismissed' | 'confirmed', notes?: string) {
    return runSafely(() =>
      apiClient.rawRequest(`/admin/flags/${encodeURIComponent(flagId)}/review`, 'POST', {
        body: { resolution, notes },
      }),
    );
  }

  async function transitionMission(missionId: string, state: 'scheduled' | 'live' | 'paused' | 'ended') {
    return runSafely(() =>
      apiClient.rawRequest(`/admin/missions/${encodeURIComponent(missionId)}/transition`, 'POST', {
        body: { state },
      }),
    );
  }

  async function setLockdown(lockdown: boolean) {
    return runSafely(() =>
      apiClient.rawRequest('/admin/mission/lockdown', 'POST', {
        body: { lockdown },
      }),
    );
  }

  async function setResultsReveal(reveal: boolean) {
    const res = await runSafely(() =>
      apiClient.rawRequest<{ revealed?: boolean }>('/admin/mission/results-reveal', 'POST', {
        body: { reveal },
      }),
    );
    if (res) resultsRevealed.value = reveal;
    return res;
  }

  async function rebuildLeaderboard() {
    return runSafely(() => apiClient.rawRequest('/admin/leaderboard/rebuild', 'POST'));
  }

  async function generateSpectatorToken() {
    const res = await runSafely(() =>
      apiClient.rawRequest<{ token: string }>('/admin/leaderboard/spectator-token', 'POST'),
    );
    if (res?.token) spectatorToken.value = res.token;
    return res?.token ?? null;
  }

  async function disqualifyTeam(teamId: string, reason: string) {
    return runSafely(() =>
      apiClient.rawRequest(`/admin/teams/${encodeURIComponent(teamId)}/disqualify`, 'POST', {
        body: { reason },
      }),
    );
  }

  async function reinstateTeam(teamId: string) {
    return runSafely(() =>
      apiClient.rawRequest(`/admin/teams/${encodeURIComponent(teamId)}/reinstate`, 'POST'),
    );
  }

  async function publishAnnouncement(title: string, message: string, severity: 'info' | 'warning' | 'urgent') {
    return runSafely(() =>
      apiClient.rawRequest('/admin/announcements', 'POST', {
        body: { title, message, severity },
      }),
    );
  }

  async function publishLiveFeedItem(message: string) {
    return runSafely(() =>
      apiClient.rawRequest('/admin/mission/live-feed', 'POST', {
        body: { message },
      }),
    );
  }

  return {
    progress,
    submissions,
    analytics,
    users,
    teams,
    flags,
    auditLogs,
    auditVerifyResult,
    spectatorToken,
    resultsRevealed,
    loading,
    error,
    runSafely,
    fetchProgress,
    fetchSubmissions,
    fetchAnalytics,
    fetchUsers,
    fetchTeams,
    fetchFlags,
    fetchAudit,
    verifyAuditChain,
    reviewFlag,
    transitionMission,
    setLockdown,
    setResultsReveal,
    rebuildLeaderboard,
    generateSpectatorToken,
    disqualifyTeam,
    reinstateTeam,
    publishAnnouncement,
    publishLiveFeedItem,
  };
});
