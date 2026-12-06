<script setup lang="ts">
import { useToastStore } from '@/stores/toast';

const toast = useToastStore();
</script>

<template>
  <div class="toast-stack" aria-live="polite" aria-atomic="false">
    <div
      v-for="item in toast.items"
      :key="item.id"
      class="toast-item"
      :class="`toast-${item.kind}`"
      role="status"
    >
      <div class="toast-body">
        <p>{{ item.message }}</p>
        <p v-if="item.requestId" class="toast-reqid">Request ID: {{ item.requestId }}</p>
      </div>
      <button
        type="button"
        class="btn"
        aria-label="Dismiss notification"
        @click="toast.dismiss(item.id)"
      >
        ×
      </button>
    </div>
  </div>
</template>

<style scoped>
.toast-stack {
  position: fixed;
  right: var(--space-4);
  bottom: var(--space-4);
  z-index: 200;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  max-width: 360px;
}

.toast-item {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
}

.toast-error {
  border-color: var(--status-failed);
}

.toast-success {
  border-color: var(--status-verified);
}

.toast-body p {
  margin: 0;
  font-size: var(--text-sm);
}

.toast-reqid {
  margin-top: var(--space-1);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  color: var(--text-muted);
}
</style>
