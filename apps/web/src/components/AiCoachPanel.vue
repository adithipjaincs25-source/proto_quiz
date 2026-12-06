<script setup lang="ts">
import { ref } from 'vue';
import { apiClient } from '@/api/client';

const props = defineProps<{
  enabled: boolean;
  stagePosition: number;
}>();

const question = ref('');
const reply = ref<string | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

async function askCoach() {
  if (!props.enabled || !question.value.trim() || loading.value) return;
  loading.value = true;
  error.value = null;
  try {
    const res = await apiClient.rawRequest<{ guidance: string }>('/ai/coach', 'POST', {
      body: {
        stagePosition: props.stagePosition,
        question: question.value.trim(),
      },
    });
    reply.value = res.guidance;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'AI Coach unavailable';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <section v-if="enabled" class="card coach-box" aria-label="AI Investigation Coach">
    <h3>AI Investigation Coach</h3>
    <p class="muted">Guidance only — never reveals answers.</p>
    <form class="row" @submit.prevent="askCoach">
      <input
        v-model="question"
        class="input"
        maxlength="300"
        placeholder="Ask for investigative direction…"
        aria-label="Question for AI Coach"
      />
      <button type="submit" class="btn btn-primary" :disabled="loading || !question.trim()">
        {{ loading ? 'Thinking…' : 'Ask' }}
      </button>
    </form>
    <p v-if="error" class="err" role="alert">{{ error }}</p>
    <p v-if="reply" class="reply">{{ reply }}</p>
  </section>
</template>

<style scoped>
.coach-box { display: flex; flex-direction: column; gap: var(--space-2); }
.row { display: flex; gap: var(--space-2); }
.muted { color: var(--text-muted); font-size: var(--text-xs); margin: 0; }
.reply { background: var(--bg-elevated); padding: var(--space-3); border-radius: var(--radius-sm); margin: 0; }
.err { color: var(--status-failed); margin: 0; }
</style>
