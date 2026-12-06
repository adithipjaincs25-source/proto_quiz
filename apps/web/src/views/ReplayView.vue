<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { apiClient } from '@/api/client';

interface ReplayStep {
  timestamp: string;
  eventType: string;
  summary: string;
  stagePosition?: number;
  pointsDelta?: number;
}

const route = useRoute();
const teamId = computed(() => String(route.params.teamId ?? ''));
const steps = ref<ReplayStep[]>([]);
const cursor = ref(0);
const playing = ref(false);
const error = ref<string | null>(null);
let playTimer: number | null = null;

const visibleSteps = computed(() => steps.value.slice(0, cursor.value + 1));

function stepForward() {
  if (cursor.value < steps.value.length - 1) {
    cursor.value += 1;
  } else {
    stopPlay();
  }
}

function stepBack() {
  if (cursor.value > 0) cursor.value -= 1;
}

function stopPlay() {
  playing.value = false;
  if (playTimer !== null) {
    window.clearInterval(playTimer);
    playTimer = null;
  }
}

function togglePlay() {
  if (playing.value) {
    stopPlay();
    return;
  }
  playing.value = true;
  playTimer = window.setInterval(stepForward, 1200);
}

onMounted(async () => {
  try {
    const res = await apiClient.rawRequest<{ timeline: ReplayStep[] }>(
      `/admin/teams/${encodeURIComponent(teamId.value)}/replay`,
      'GET',
    );
    steps.value = res.timeline ?? [];
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to load investigation replay';
  }
});

onUnmounted(stopPlay);
</script>

<template>
  <main class="page-wrap">
    <header class="row between">
      <h1>Investigation Replay</h1>
      <div class="row">
        <button type="button" class="btn" :disabled="cursor <= 0" @click="stepBack">Prev</button>
        <button type="button" class="btn btn-primary" :disabled="!steps.length" @click="togglePlay">
          {{ playing ? 'Pause' : 'Play' }}
        </button>
        <button type="button" class="btn" :disabled="cursor >= steps.length - 1" @click="stepForward">
          Next
        </button>
      </div>
    </header>

    <p v-if="error" class="err" role="alert">{{ error }}</p>
    <p v-else-if="!steps.length" class="muted">No replay events recorded for this team.</p>

    <ol v-else class="replay-list">
      <li v-for="(s, idx) in visibleSteps" :key="idx" class="card replay-item">
        <div class="row between">
          <strong>{{ s.eventType }}</strong>
          <span class="mono">{{ s.timestamp }}</span>
        </div>
        <p>{{ s.summary }}</p>
        <span v-if="s.pointsDelta" class="mono">Points Δ: {{ s.pointsDelta }}</span>
      </li>
    </ol>
  </main>
</template>

<style scoped>
.page-wrap { max-width: 880px; margin: 0 auto; padding: var(--space-5); display: flex; flex-direction: column; gap: var(--space-4); }
.row { display: flex; gap: var(--space-2); align-items: center; }
.between { justify-content: space-between; }
.replay-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: var(--space-2); }
.replay-item p { margin: var(--space-1) 0 0; }
.mono { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--text-secondary); }
.err { color: var(--status-failed); }
.muted { color: var(--text-muted); }
</style>
