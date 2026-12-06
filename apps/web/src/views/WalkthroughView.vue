<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { apiClient } from '@/api/client';
import type { ApiPaths } from '@/api/generated';

type Walkthrough = ApiPaths['/public/case-walkthrough']['GET']['response'];

const walkthrough = ref<Walkthrough | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  loading.value = true;
  try {
    walkthrough.value = await apiClient.request('/public/case-walkthrough', 'GET');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Walkthrough not yet published';
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <main class="page-wrap">
    <h1>Post-Event Case Walkthrough</h1>
    <p v-if="loading">Loading walkthrough…</p>
    <p v-else-if="error" class="err-text" role="alert">{{ error }}</p>

    <div v-else-if="walkthrough" class="stack">
      <div class="card">
        <h2>{{ walkthrough.missionName }}</h2>
        <p>Final Exit Code: <strong>{{ walkthrough.exitCode }}</strong></p>
      </div>
      <article v-for="st in walkthrough.stages" :key="st.position" class="card">
        <h3>Stage {{ st.position }}: {{ st.title }}</h3>
        <p>{{ st.summary }}</p>
      </article>
    </div>
  </main>
</template>

<style scoped>
.page-wrap {
  max-width: 960px;
  margin: 0 auto;
  padding: var(--space-5);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.err-text {
  color: var(--status-failed);
}
</style>
