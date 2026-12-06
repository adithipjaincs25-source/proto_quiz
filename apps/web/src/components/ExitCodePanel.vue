<script setup lang="ts">
import { ref } from 'vue';
import { apiClient, type ApiClient } from '@/api/client';

const props = withDefaults(
  defineProps<{
    unlocked: boolean;
    client?: ApiClient;
  }>(),
  { client: () => apiClient },
);

const exitCode = ref('');
const submitting = ref(false);
const error = ref<string | null>(null);
const completedResult = ref<{ finalScore: number } | null>(null);

async function submitExitCode() {
  if (!props.unlocked || submitting.value) return;
  submitting.value = true;
  error.value = null;
  const code = exitCode.value.trim();
  exitCode.value = '';

  try {
    const res = await props.client.rawRequest<{ ok: boolean; finalScore: number }>(
      '/mission/exit-code',
      'POST',
      { body: { exitCode: code } },
    );
    if (res.ok) {
      completedResult.value = { finalScore: res.finalScore };
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Invalid exit code';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section class="card exit-card" aria-label="Final exit code gate">
    <h3>Final Exit Code Gate</h3>
    <p v-if="!unlocked" class="muted">Solve all 5 stages to unlock the final exit code.</p>

    <div v-else-if="completedResult" class="ok-box" role="status">
      <p>Mission Complete! Final Score: <strong>{{ completedResult.finalScore }}</strong></p>
      <router-link to="/leaderboard" class="btn btn-primary">View Standings</router-link>
    </div>

    <form v-else class="inline-form" @submit.prevent="submitExitCode">
      <input
        v-model="exitCode"
        class="input"
        type="text"
        placeholder="Enter 5-char exit code"
        aria-label="Final exit code"
        required
      />
      <button type="submit" class="btn btn-primary" :disabled="submitting">
        {{ submitting ? 'Checking…' : 'Submit Exit Code' }}
      </button>
    </form>
    <p v-if="error" class="err-text" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.exit-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.exit-card h3 {
  margin: 0;
}

.inline-form {
  display: flex;
  gap: var(--space-2);
}

.ok-box {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-3);
}

.muted {
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.err-text {
  color: var(--status-failed);
  margin: 0;
}
</style>
