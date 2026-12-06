<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';

const isOffline = ref(typeof navigator !== 'undefined' ? !navigator.onLine : false);

function onOnline() {
  isOffline.value = false;
}

function onOffline() {
  isOffline.value = true;
}

onMounted(() => {
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
});

onUnmounted(() => {
  window.removeEventListener('online', onOnline);
  window.removeEventListener('offline', onOffline);
});
</script>

<template>
  <div v-if="isOffline" class="offline-banner" role="alert">
    You are offline. Changes will not sync until your connection is restored.
  </div>
</template>

<style scoped>
.offline-banner {
  background: var(--status-partial);
  color: var(--text-inverse);
  text-align: center;
  padding: var(--space-2) var(--space-4);
  font-size: var(--text-sm);
  font-weight: 600;
}
</style>
