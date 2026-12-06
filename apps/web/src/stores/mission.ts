import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { apiClient } from '@/api/client';
import type { ApiPaths } from '@/api/generated';
import { computeClockOffsetMs, launchJitterMs } from '@/utils/timer';

export type ProgressResponse = ApiPaths['/me/progress']['GET']['response'];
export type PublicMissionResponse = ApiPaths['/mission/public']['GET']['response']['mission'];
export type EvidenceResponse = ApiPaths['/stages/{position}/evidence']['GET']['response'];
export type AnnouncementItem = ApiPaths['/announcements']['GET']['response']['announcements'][number];

export const useMissionStore = defineStore('mission', () => {
  const progress = ref<ProgressResponse | null>(null);
  const publicMission = ref<PublicMissionResponse | null>(null);
  const serverOffsetMs = ref(0);
  const stageEvidence = ref<Record<number, EvidenceResponse>>({});
  const stageEtags = ref<Record<number, string>>({});
  const announcements = ref<AnnouncementItem[]>([]);
  const loadingProgress = ref(false);
  const loadingEvidence = ref(false);
  const error = ref<string | null>(null);

  async function syncTime(): Promise<void> {
    const res = await apiClient.request('/time', 'GET', { maxRetries: 1 });
    serverOffsetMs.value = computeClockOffsetMs(res.serverNowMs);
  }

  async function fetchProgress(): Promise<void> {
    loadingProgress.value = true;
    error.value = null;
    try {
      const res = await apiClient.request('/me/progress', 'GET');
      progress.value = res;
      serverOffsetMs.value = computeClockOffsetMs(res.mission.serverNowMs);
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to load mission progress';
    } finally {
      loadingProgress.value = false;
    }
  }

  async function fetchStageEvidence(position: number, withLaunchJitter = false): Promise<void> {
    loadingEvidence.value = true;
    error.value = null;
    try {
      if (withLaunchJitter) {
        await new Promise((r) => setTimeout(r, launchJitterMs(1500)));
      }
      const etag = stageEtags.value[position];
      const res = await apiClient.rawRequest<EvidenceResponse | undefined>(
        `/stages/${position}/evidence`,
        'GET',
        etag ? { headers: { 'If-None-Match': etag } } : {},
      );
      if (res) {
        stageEvidence.value[position] = res;
        stageEtags.value[position] = `v${res.contentVersion}-s${position}`;
      }
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to load stage evidence';
    } finally {
      loadingEvidence.value = false;
    }
  }

  async function fetchPublicMission(): Promise<void> {
    try {
      const res = await apiClient.request('/mission/public', 'GET', { maxRetries: 1 });
      publicMission.value = res.mission;
      if (res.mission) {
        serverOffsetMs.value = computeClockOffsetMs(res.mission.serverNowMs);
      }
    } catch {
      // Non-fatal
    }
  }

  async function fetchAnnouncements(): Promise<void> {
    try {
      const res = await apiClient.request('/announcements', 'GET');
      announcements.value = res.announcements;
    } catch {
      // Non-fatal
    }
  }

  const missionId = computed(
    () => progress.value?.mission?.id ?? publicMission.value?.id ?? null,
  );
  const aiEnabled = computed(
    () => Boolean((progress.value?.mission as { aiEnabled?: boolean } | undefined)?.aiEnabled),
  );

  return {
    progress,
    publicMission,
    missionId,
    aiEnabled,
    serverOffsetMs,
    stageEvidence,
    announcements,
    loadingProgress,
    loadingEvidence,
    error,
    syncTime,
    fetchPublicMission,
    fetchProgress,
    fetchStageEvidence,
    fetchAnnouncements,
  };
});
