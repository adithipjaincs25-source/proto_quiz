<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { apiClient } from '@/api/client';
import type { ApiPaths } from '@/api/generated';
import VirtualTable from '@/components/VirtualTable.vue';

type LeaderboardData = ApiPaths['/leaderboard']['GET']['response'];

const data = ref<LeaderboardData | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  loading.value = true;
  try {
    data.value = await apiClient.request('/leaderboard', 'GET');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load leaderboard';
  } finally {
    loading.value = false;
  }
});

const maxScore = computed(() =>
  Math.max(1, ...(data.value?.entries.map((e) => e.score) ?? [1])),
);

const tableRows = computed(() =>
  (data.value?.entries ?? []).map((e) => [
    e.rank,
    e.teamName,
    e.score,
    e.hintsUsed,
    `${e.elapsedSeconds}s`,
  ]),
);
</script>

<template>
  <main class="page-wrap">
    <h1>Leaderboard</h1>
    <p v-if="loading">Loading standings…</p>
    <p v-else-if="error" class="err-text" role="alert">{{ error }}</p>

    <div v-else-if="data?.frozen" class="card">
      <h2>Results Frozen</h2>
      <p>Your standing band: <strong>{{ data.rankBand ?? 'Pending' }}</strong></p>
      <p>Total teams: {{ data.totalTeams }}</p>
    </div>

    <div v-else-if="data" class="stack">
      <div class="card">
        <h2>Top Teams (SVG)</h2>
        <svg viewBox="0 0 600 180" class="chart-svg" role="img" aria-label="Top team scores">
          <g v-for="(entry, idx) in data.entries.slice(0, 5)" :key="entry.teamId">
            <text x="8" :y="26 + idx * 32" class="chart-label">{{ entry.teamName }}</text>
            <rect
              x="160"
              :y="12 + idx * 32"
              :width="Math.max(4, (entry.score / maxScore) * 380)"
              height="18"
              rx="4"
              class="chart-bar"
            />
            <text
              :x="168 + Math.max(4, (entry.score / maxScore) * 380)"
              :y="26 + idx * 32"
              class="chart-label"
            >
              {{ entry.score }}
            </text>
          </g>
        </svg>
      </div>

      <div class="card">
        <VirtualTable
          :columns="['Rank', 'Team', 'Score', 'Hints', 'Elapsed']"
          :rows="tableRows"
        />
      </div>
    </div>
  </main>
</template>

<style scoped>
.page-wrap {
  max-width: 960px;
  margin: 0 auto;
  padding: var(--space-5);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.chart-svg {
  width: 100%;
  height: auto;
}

.chart-label {
  fill: var(--text-primary);
  font-size: 12px;
  font-family: var(--font-mono);
}

.chart-bar {
  fill: var(--accent-primary);
}

.err-text {
  color: var(--status-failed);
}
</style>
