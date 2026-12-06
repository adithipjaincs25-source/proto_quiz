<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { apiClient, ApiClientError, type ApiClient } from '@/api/client';

export interface AnswerFieldDef {
  key: string;
  label: string;
  points: number;
  matchType: 'exact' | 'set' | 'ordered_set';
  position: number;
}

export interface SubmitStageResult {
  isCorrect: boolean;
  correctFields: string[];
  pointsDelta: number;
  attemptsRemaining?: number;
  stageSolved?: boolean;
}

const props = withDefaults(
  defineProps<{
    stagePosition: number;
    fields?: AnswerFieldDef[];
    client?: ApiClient;
  }>(),
  {
    client: () => apiClient,
  },
);

const emit = defineEmits<{
  solved: [result: SubmitStageResult];
}>();

const fieldDefs = ref<AnswerFieldDef[]>(props.fields ?? []);
const inputs = ref<Record<string, string>>({});
const idempotencyKey = ref<string>(crypto.randomUUID());
const submitting = ref(false);
const loadingFields = ref(false);
const error = ref<string | null>(null);
const lastResult = ref<SubmitStageResult | null>(null);
const cooldownSeconds = ref(0);
let cooldownTimer: number | null = null;

function startCooldown(seconds: number) {
  if (seconds <= 0) return;
  cooldownSeconds.value = Math.ceil(seconds);
  if (cooldownTimer !== null) clearInterval(cooldownTimer);
  cooldownTimer = window.setInterval(() => {
    cooldownSeconds.value = Math.max(0, cooldownSeconds.value - 1);
    if (cooldownSeconds.value === 0 && cooldownTimer !== null) {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
  }, 1000);
}

async function loadFields() {
  if (props.fields) {
    fieldDefs.value = props.fields;
    return;
  }
  loadingFields.value = true;
  error.value = null;
  try {
    const res = await props.client.rawRequest<{ fields: AnswerFieldDef[] }>(
      `/stages/${props.stagePosition}/answer-fields`,
      'GET',
    );
    fieldDefs.value = res.fields ?? [];
  } catch {
    fieldDefs.value = [];
  } finally {
    loadingFields.value = false;
  }
}

watch(
  () => props.stagePosition,
  () => {
    inputs.value = {};
    lastResult.value = null;
    error.value = null;
    idempotencyKey.value = crypto.randomUUID();
    void loadFields();
  },
);

onMounted(() => {
  void loadFields();
});

onUnmounted(() => {
  if (cooldownTimer !== null) clearInterval(cooldownTimer);
});

async function submit() {
  if (submitting.value || cooldownSeconds.value > 0) return;
  submitting.value = true;
  error.value = null;

  try {
    const payloadAnswers: Record<string, string | string[]> = {};
    for (const f of fieldDefs.value) {
      const raw = (inputs.value[f.key] ?? '').trim();
      payloadAnswers[f.key] =
        f.matchType === 'set' || f.matchType === 'ordered_set'
          ? raw
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : raw;
    }

    const res = await props.client.rawRequest<SubmitStageResult>(
      `/stages/${props.stagePosition}/submit`,
      'POST',
      {
        body: {
          idempotencyKey: idempotencyKey.value,
          answers: payloadAnswers,
        },
        maxRetries: 0,
      },
    );

    lastResult.value = res;
    // Rotate idempotency key only after a completed server response
    idempotencyKey.value = crypto.randomUUID();

    if (res.isCorrect || res.stageSolved) {
      inputs.value = {};
      emit('solved', res);
    }
  } catch (err) {
    if (err instanceof ApiClientError) {
      error.value = err.message;
      const details = err.details as { retryAfterSeconds?: number } | undefined;
      if (err.status === 429 && details?.retryAfterSeconds) {
        startCooldown(details.retryAfterSeconds);
      } else if (err.status === 429) {
        startCooldown(10);
      }
      // Keep same idempotencyKey on transient/429 failure so retry is idempotent!
    } else {
      error.value = 'Submission failed; retry safely';
    }
  } finally {
    submitting.value = false;
  }
}

defineExpose({ idempotencyKey, cooldownSeconds });
</script>

<template>
  <form class="card answer-form" @submit.prevent="submit">
    <h3>Submit Stage {{ stagePosition }} Findings</h3>
    <p v-if="loadingFields">Loading answer fields…</p>
    <p v-else-if="fieldDefs.length === 0" class="muted">
      No answer fields configured for this stage yet.
    </p>

    <template v-else>
      <div v-for="field in fieldDefs" :key="field.key" class="field-row">
        <label :for="`ans-${field.key}`">
          <span>{{ field.label }} ({{ field.points }} pts)</span>
          <span v-if="field.matchType !== 'exact'" class="muted"> — comma-separated</span>
        </label>
        <input
          :id="`ans-${field.key}`"
          v-model="inputs[field.key]"
          class="input"
          type="text"
          autocomplete="off"
          required
        />
        <p
          v-if="lastResult"
          class="field-feedback"
          :class="lastResult.correctFields.includes(field.key) ? 'ok-text' : 'err-text'"
        >
          {{ lastResult.correctFields.includes(field.key) ? '✓ Correct' : '✕ Incorrect' }}
        </p>
      </div>

      <p v-if="error" class="err-text" role="alert">{{ error }}</p>
      <p v-if="cooldownSeconds > 0" class="cooldown-text" role="status">
        Cooldown: wait {{ cooldownSeconds }}s before next attempt
      </p>

      <div v-if="lastResult" class="result-summary" role="status">
        <span>Points delta: {{ lastResult.pointsDelta >= 0 ? `+${lastResult.pointsDelta}` : lastResult.pointsDelta }}</span>
        <span v-if="lastResult.attemptsRemaining !== undefined">
          Attempts remaining: {{ lastResult.attemptsRemaining }}
        </span>
      </div>

      <button
        type="submit"
        class="btn btn-primary"
        :disabled="submitting || cooldownSeconds > 0"
      >
        {{
          submitting
            ? 'Verifying…'
            : cooldownSeconds > 0
              ? `Wait ${cooldownSeconds}s`
              : 'Submit Answers'
        }}
      </button>
    </template>
  </form>
</template>

<style scoped>
.answer-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.answer-form h3 {
  margin: 0;
}

.field-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.field-feedback {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 600;
}

.result-summary {
  display: flex;
  justify-content: space-between;
  font-size: var(--text-sm);
  padding: var(--space-2) var(--space-3);
  background: var(--bg-elevated);
  border-radius: var(--radius-sm);
}

.ok-text {
  color: var(--status-verified);
}

.err-text {
  color: var(--status-failed);
  margin: 0;
}

.cooldown-text {
  color: var(--status-partial);
  margin: 0;
  font-size: var(--text-sm);
}

.muted {
  color: var(--text-secondary);
  font-size: var(--text-xs);
}
</style>
