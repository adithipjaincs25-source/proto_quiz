<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { apiClient } from '@/api/client';

interface SpectatorRow {
  rank: number;
  teamName: string;
  score: number;
  solvedCount: number;
  currentStage?: number;
}

interface FeedEvent {
  id: string;
  message: string;
  createdAt: string;
}

const route = useRoute();
const token = computed(() => String(route.query.token ?? ''));
const rows = ref<SpectatorRow[]>([]);
const feed = ref<FeedEvent[]>([]);
const lastUpdated = ref<string>('');
const error = ref<string | null>(null);

let timerId: number | null = null;

async function refresh() {
  if (!token.value) {
    error.value = 'Missing signed spectator token (?token=...)';
    return;
  }
  error.value = null;
  try {
    const [lb, publicFeed] = await Promise.all([
      apiClient.rawRequest<{ entries: SpectatorRow[] }>(
        `/spectator/leaderboard?token=${encodeURIComponent(token.value)}`,
        'GET',
      ),
      apiClient.rawRequest<{ events: FeedEvent[] }>('/feed/public', 'GET').catch(() => ({ events: [] })),
    ]);
    rows.value = lb.entries ?? [];
    feed.value = publicFeed.events ?? [];
    lastUpdated.value = new Date().toLocaleTimeString();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Spectator refresh failed';
  }
}

onMounted(() => {
  void refresh();
  timerId = window.setInterval(refresh, 10_000);
});

onUnmounted(() => {
  if (timerId !== null) window.clearInterval(timerId);
});
</script>

<template>
  <main class="war-room">
    <header class="war-header">
      <h1>NEXACORP MISSION — WAR ROOM</h1>
      <p class="meta">Auto-refresh 10s · Updated {{ lastUpdated || '—' }}</p>
    </header>

    <p v-if="error" class="err" role="alert">{{ error }}</p>

    <div class="war-grid">
      <section class="card" aria-label="Live Standings">
        <h2>Standings</h2>
        <table class="big-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Team</th>
              <th>Stages</th>
              <th>Score</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows.slice(0, 15)" :key="r.rank + '-' + r.teamName">
              <td class="mono">{{ r.rank }}</td>
              <td class="team-name">{{ r.teamName }}</td>
              <td class="mono">{{ r.solvedCount }}/5</td>
              <td class="mono score">{{ r.score }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <aside class="card" aria-label="Live Event Feed">
        <h2>Live Event Feed</h2>
        <ul class="feed-list">
          <li v-for="ev in feed.slice(0, 12)" :key="ev.id">
            <span class="mono">{{ ev.createdAt }}</span>
            <span>{{ ev.message }}</span>
          </li>
          <li v-if="!feed.length" class="muted">Awaiting live mission events…</li>
        </ul>
      </aside>
    </div>
  </main>
</template>

<style scoped>
.war-room { max-width: 1360px; margin: 0 auto; padding: var(--space-5); display: flex; flex-direction: column; gap: var(--space-4); }
.war-header { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; }
.war-header h1 { font-size: var(--text-2xl); margin: 0; letter-spacing: 0.04em; }
.meta { color: var(--text-secondary); font-family: var(--font-mono); margin: 0; }
.war-grid { display: grid; grid-template-columns: 2fr 1fr; gap: var(--space-4); }
.big-table { width: 100%; border-collapse: collapse; font-size: var(--text-lg); }
.big-table th, .big-table td { text-align: left; padding: var(--space-3); border-bottom: 1px solid var(--border-subtle); }
.team-name { font-weight: 700; }
.score { color: var(--status-verified); font-weight: 700; }
.mono { font-family: var(--font-mono); }
.feed-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: var(--space-2); }
.feed-list li { display: flex; flex-direction: column; padding-bottom: var(--space-2); border-bottom: 1px solid var(--border-subtle); font-size: var(--text-sm); }
.err { color: var(--status-failed); font-size: var(--text-lg); }
.muted { color: var(--text-muted); }
@media (max-width: 900px) { .war-grid { grid-template-columns: 1fr; } }
</style>
