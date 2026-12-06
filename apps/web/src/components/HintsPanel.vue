<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { apiClient, type ApiClient } from '@/api/client';

export interface HintItem {
  level: 1 | 2 | 3;
  costPoints: number;
  cooldownSeconds: number;
  purchased: boolean;
  text: string | null;
}

const props = withDefaults(
  defineProps<{
    stagePosition: number;
    client?: ApiClient;
  }>(),
  { client: () => apiClient },
);

const hints = ref<HintItem[]>([]);
const confirmLevel = ref<number | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

async function loadHints() {
  loading.value = true;
  error.value = null;
  try {
    const res = await props.client.rawRequest<{ hints: HintItem[] }>(
      `/stages/${props.stagePosition}/hints`,
      'GET',
    );
    hints.value = res.hints ?? [];
  } catch {
    hints.value = [];
  } finally {
    loading.value = false;
  }
}

async function buyHint(level: number) {
  error.value = null;
  try {
    const res = await props.client.rawRequest<{ hint: HintItem }>(
      `/stages/${props.stagePosition}/hints/${level}`,
      'POST',
    );
    const idx = hints.value.findIndex((h) => h.level === level);
    if (idx !== -1) hints.value[idx] = res.hint;
    confirmLevel.value = null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not unlock hint';
  }
}

watch(() => props.stagePosition, loadHints);
onMounted(loadHints);
</script>

<template>
  <section class="card hints-panel" aria-label="Stage hints">
    <h3>Hints</h3>
    <p v-if="loading">Loading hints…</p>
    <p v-else-if="error" class="err-text" role="alert">{{ error }}</p>
    <p v-else-if="hints.length === 0" class="muted">No hints available for this stage.</p>

    <ul v-else class="hints-list">
      <li v-for="h in hints" :key="h.level" class="hint-row">
        <div class="hint-head">
          <strong>Level {{ h.level }}</strong>
          <span class="muted">Cost: {{ h.costPoints }} pts</span>
        </div>

        <p v-if="h.purchased && h.text" class="hint-text">{{ h.text }}</p>

        <div v-else-if="confirmLevel === h.level" class="confirm-row">
          <span>Spend {{ h.costPoints }} pts?</span>
          <button type="button" class="btn btn-primary" @click="buyHint(h.level)">Confirm</button>
          <button type="button" class="btn" @click="confirmLevel = null">Cancel</button>
        </div>

        <button v-else type="button" class="btn" @click="confirmLevel = h.level">
          Unlock Hint (-{{ h.costPoints }} pts)
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.hints-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.hints-panel h3 {
  margin: 0;
}

.hints-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.hint-row {
  padding: var(--space-2) var(--space-3);
  background: var(--bg-elevated);
  border-radius: var(--radius-md);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.hint-head {
  display: flex;
  justify-content: space-between;
  font-size: var(--text-sm);
}

.hint-text {
  margin: 0;
  font-size: var(--text-sm);
}

.confirm-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-xs);
}

.muted {
  color: var(--text-secondary);
  font-size: var(--text-xs);
}

.err-text {
  color: var(--status-failed);
}
</style>
