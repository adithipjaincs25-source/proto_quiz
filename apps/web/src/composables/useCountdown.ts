import { computed, onMounted, onUnmounted, ref, type Ref } from 'vue';
import { useTimeStore } from '@/stores/time';
import { computeRemainingSeconds, formatCountdown } from '@/utils/timer';

export function useCountdown(
  endsAt: Ref<string | null>,
  pausedAt: Ref<string | null>,
) {
  const timeStore = useTimeStore();
  const tick = ref(Date.now());
  let intervalId: number | null = null;

  onMounted(() => {
    intervalId = window.setInterval(() => {
      tick.value = Date.now();
    }, 500);
  });

  onUnmounted(() => {
    if (intervalId !== null) {
      clearInterval(intervalId);
    }
  });

  const remainingSeconds = computed(() =>
    computeRemainingSeconds(endsAt.value, timeStore.offsetMs, pausedAt.value, tick.value),
  );

  const formatted = computed(() => formatCountdown(remainingSeconds.value));

  return {
    remainingSeconds,
    formatted,
  };
}
