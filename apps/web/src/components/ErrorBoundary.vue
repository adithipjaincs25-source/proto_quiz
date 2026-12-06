<script setup lang="ts">
import { onErrorCaptured, ref } from 'vue';

const capturedError = ref<string | null>(null);

onErrorCaptured((err) => {
  capturedError.value = err instanceof Error ? err.message : 'An unexpected UI error occurred';
  return false;
});

function reset() {
  capturedError.value = null;
}
</script>

<template>
  <div v-if="capturedError" class="card error-box" role="alert">
    <h2>Something went wrong</h2>
    <p>{{ capturedError }}</p>
    <button type="button" class="btn btn-primary" @click="reset">Try Again</button>
  </div>
  <slot v-else />
</template>

<style scoped>
.error-box {
  max-width: 520px;
  margin: var(--space-6) auto;
  border-color: var(--status-failed);
}
</style>
