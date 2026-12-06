import { defineStore } from 'pinia';
import { ref } from 'vue';
import { apiClient } from '@/api/client';
import { computeClockOffsetMs, getAuthoritativeNowMs } from '@/utils/timer';

const SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

export const useTimeStore = defineStore('time', () => {
  const offsetMs = ref(0);
  const lastSyncedAt = ref<number | null>(null);
  let timerId: number | null = null;

  function setOffsetFromServerMs(serverNowMs: number): void {
    offsetMs.value = computeClockOffsetMs(serverNowMs);
    lastSyncedAt.value = Date.now();
  }

  function serverNow(): number {
    return getAuthoritativeNowMs(offsetMs.value);
  }

  async function sync(): Promise<void> {
    try {
      const res = await apiClient.request('/time', 'GET', { maxRetries: 1 });
      setOffsetFromServerMs(res.serverNowMs);
    } catch {
      // Keep prior offset if offline
    }
  }

  function startAutoSync(): void {
    if (timerId !== null || typeof window === 'undefined') return;
    void sync();
    timerId = window.setInterval(() => {
      void sync();
    }, SYNC_INTERVAL_MS);
  }

  function stopAutoSync(): void {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  return {
    offsetMs,
    lastSyncedAt,
    setOffsetFromServerMs,
    serverNow,
    sync,
    startAutoSync,
    stopAutoSync,
  };
});
