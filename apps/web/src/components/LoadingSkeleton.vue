<script setup lang="ts">
withDefaults(
  defineProps<{
    lines?: number;
  }>(),
  { lines: 3 },
);
</script>

<template>
  <div class="skeleton-wrap" aria-busy="true" aria-label="Loading">
    <div v-for="n in lines" :key="n" class="skeleton-line" />
  </div>
</template>

<style scoped>
.skeleton-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.skeleton-line {
  height: 16px;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  opacity: 0.7;
}
</style>
