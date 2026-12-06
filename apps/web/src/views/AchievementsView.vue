<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { apiClient } from '@/api/client';
import { useToastStore } from '@/stores/toast';

interface Achievement {
  id: string;
  title: string;
  description: string;
  unlockedAt?: string | null;
}

const toast = useToastStore();
const achievements = ref<Achievement[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const res = await apiClient.rawRequest<{ achievements: Achievement[] }>('/me/achievements', 'GET');
    achievements.value = res.achievements ?? [];
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Unable to load achievements';
  } finally {
    loading.value = false;
  }
}

async function downloadCertificate() {
  try {
    await apiClient.downloadBlob('/me/certificate.pdf', 'nexacorp-certificate.pdf');
    toast.push({ message: 'Certificate downloaded', kind: 'success' });
  } catch (err) {
    toast.push({ message: err instanceof Error ? err.message : 'Certificate unavailable', kind: 'error' });
  }
}

onMounted(load);
</script>

<template>
  <main class="page-wrap">
    <header class="row between">
      <h1>Achievements &amp; Certificate</h1>
      <button type="button" class="btn btn-primary" @click="downloadCertificate">
        Download Certificate (PDF)
      </button>
    </header>

    <p v-if="loading">Loading achievements…</p>
    <p v-else-if="error" class="err" role="alert">{{ error }}</p>

    <div v-else class="ach-grid">
      <article
        v-for="a in achievements"
        :key="a.id"
        class="card ach-card"
        :class="{ unlocked: Boolean(a.unlockedAt) }"
      >
        <h3>{{ a.title }}</h3>
        <p>{{ a.description }}</p>
        <span class="mono">{{ a.unlockedAt ? `Unlocked ${a.unlockedAt}` : 'Locked' }}</span>
      </article>
      <p v-if="!achievements.length" class="muted">Complete mission stages to unlock achievements.</p>
    </div>
  </main>
</template>

<style scoped>
.page-wrap { max-width: 960px; margin: 0 auto; padding: var(--space-5); display: flex; flex-direction: column; gap: var(--space-4); }
.row { display: flex; gap: var(--space-2); align-items: center; }
.between { justify-content: space-between; }
.ach-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: var(--space-3); }
.ach-card { opacity: 0.7; }
.ach-card.unlocked { opacity: 1; border-color: var(--status-verified); }
.mono { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--text-secondary); }
.err { color: var(--status-failed); }
.muted { color: var(--text-muted); }
</style>
