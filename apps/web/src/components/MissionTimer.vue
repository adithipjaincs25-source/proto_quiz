<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { computeRemainingSeconds, formatCountdown } from '@/utils/timer';

const props = defineProps<{
  endsAt: string | null;
  pausedAt: string | null;
  offsetMs: number;
  status: string;
}>();

const nowTick = ref(Date.now());
let intervalId: number | null = null;

onMounted(() => {
  intervalId = window.setInterval(() => {
    nowTick.value = Date.now();
  }, 500);
});

onUnmounted(() => {
  if (intervalId !== null) clearInterval(intervalId);
});

const remainingSeconds = computed(() =>
  computeRemainingSeconds(props.endsAt, props.offsetMs, props.pausedAt, nowTick.value),
);

const formatted = computed(() => formatCountdown(remainingSeconds.value));

const isLastFiveMinutes = computed(
  () => remainingSeconds.value > 0 && remainingSeconds.value <= 300,
);

const announcement = computed(() => {
  if (props.status === 'paused') return 'Mission is paused';
  if (remainingSeconds.value === 0 && props.status === 'live') return 'Time expired';
  if (remainingSeconds.value > 0 && remainingSeconds.value % 60 === 0) {
    const mins = remainingSeconds.value / 60;
    return `${mins} minute${mins === 1 ? '' : 's'} remaining`;
  }
  return '';
});
</script>

<template>
  <div class="timer-pill" role="timer" aria-label="Mission countdown">
    <span class="timer-status">{{ status.toUpperCase() }}</span>
    <span class="timer-value">{{ formatted }}</span>
    <span class="sr-only" :aria-live="isLastFiveMinutes ? 'assertive' : 'polite'">
      {{ announcement }}
    </span>
  </div>
</template>

<style scoped>
.timer-pill {
  display: inline-flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-4);
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-full);
  font-family: var(--font-mono);
}

.timer-status {
  font-size: var(--text-xs);
  color: var(--text-secondary);
}

.timer-value {
  font-size: var(--text-lg);
  font-weight: 700;
  color: var(--text-primary);
}
</style>
