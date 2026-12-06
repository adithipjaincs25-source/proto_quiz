<script setup lang="ts">
import { computed, ref } from 'vue';
import { useCollabStore } from '@/stores/collab';
import { applyClockOffset } from '@/utils/tools';

const CLOCK_OFFSETS: Record<string, number> = {
  utc: 0,
  server: -6, // server is +6 ahead of UTC
  building: 2, // building is -2 behind UTC
  cctv: 1, // CCTV is -1 behind UTC
};

const collab = useCollabStore();
const label = ref('');
const rawTime = ref('02:20');
const sourceClock = ref<'utc' | 'server' | 'building' | 'cctv'>('server');

const sortedEntries = computed(() =>
  [...collab.timeline].sort((a, b) => a.correctedTime.localeCompare(b.correctedTime)),
);

async function addEvent() {
  if (!label.value.trim()) return;
  const corrected = applyClockOffset(rawTime.value, CLOCK_OFFSETS[sourceClock.value] ?? 0);
  if (!corrected) return;

  const next = [
    ...collab.timeline,
    {
      label: label.value.trim(),
      rawTime: rawTime.value.trim(),
      sourceClock: sourceClock.value,
      correctedTime: corrected,
    },
  ];
  await collab.saveTimeline(next);
  label.value = '';
}

function exportAsText() {
  const text = sortedEntries.value
    .map((e) => `${e.correctedTime} UTC (${e.sourceClock} ${e.rawTime}) — ${e.label}`)
    .join('\n');
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'nexacorp-timeline.txt';
  a.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <section class="card timeline-wrap" aria-label="Corrected timeline builder">
    <header class="tl-head">
      <h3>Timeline Builder</h3>
      <button type="button" class="btn" @click="exportAsText">Export .txt</button>
    </header>

    <form class="tl-form" @submit.prevent="addEvent">
      <input
        v-model="label"
        class="input"
        type="text"
        placeholder="Event description"
        aria-label="Timeline event label"
        required
      />
      <input
        v-model="rawTime"
        class="input"
        type="text"
        placeholder="HH:MM"
        aria-label="Raw event time"
        required
      />
      <select v-model="sourceClock" class="select" aria-label="Source clock">
        <option value="server">Server (+6m)</option>
        <option value="building">Building (-2m)</option>
        <option value="cctv">CCTV (-1m)</option>
        <option value="utc">UTC (0m)</option>
      </select>
      <button type="submit" class="btn btn-primary">Add</button>
    </form>

    <ol class="tl-list">
      <li v-for="(e, idx) in sortedEntries" :key="idx" class="tl-row">
        <span class="tl-time">{{ e.correctedTime }} UTC</span>
        <span>{{ e.label }}</span>
        <span class="muted">({{ e.sourceClock }} {{ e.rawTime }})</span>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.timeline-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.tl-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.tl-head h3 {
  margin: 0;
}

.tl-form {
  display: grid;
  grid-template-columns: 2fr 1fr 1fr auto;
  gap: var(--space-2);
}

.tl-list {
  margin: 0;
  padding-left: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.tl-row {
  display: flex;
  gap: var(--space-2);
  font-size: var(--text-sm);
}

.tl-time {
  font-family: var(--font-mono);
  font-weight: 700;
}

.muted {
  color: var(--text-secondary);
  font-size: var(--text-xs);
}
</style>
