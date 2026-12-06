<script setup lang="ts">
import { computed } from 'vue';
import type { StageAnalytics } from '@/stores/admin';

const props = defineProps<{
  stages: StageAnalytics[];
}>();

const normalizedStages = computed(() =>
  props.stages.map((s) => ({
    ...s,
    solvePct: s.solveRate <= 1 ? Math.round(s.solveRate * 100) : Math.round(s.solveRate),
    medianMin: Math.round((s.medianTimeSec / 60) * 10) / 10,
  })),
);

const maxMedianMin = computed(() =>
  Math.max(10, ...normalizedStages.value.map((s) => s.medianMin)),
);

const maxHints = computed(() =>
  Math.max(5, ...normalizedStages.value.map((s) => s.hintsUsed)),
);
</script>

<template>
  <section class="analytics-grid" aria-label="Mission Analytics Charts">
    <p v-if="!normalizedStages.length" class="muted">No stage analytics available yet.</p>

    <template v-else>
      <article class="chart-card">
        <h3>Stage Solve Rate (%)</h3>
        <svg viewBox="0 0 320 150" class="chart-svg" role="img" aria-label="Stage solve rate bar chart">
          <g v-for="(s, idx) in normalizedStages" :key="s.stagePosition">
            <rect
              :x="20 + idx * 56"
              :y="120 - (s.solvePct / 100) * 95"
              width="36"
              :height="Math.max(2, (s.solvePct / 100) * 95)"
              rx="4"
              class="bar-verified"
            />
            <text :x="38 + idx * 56" :y="114 - (s.solvePct / 100) * 95" text-anchor="middle" class="svg-val">
              {{ s.solvePct }}%
            </text>
            <text :x="38 + idx * 56" y="138" text-anchor="middle" class="svg-lbl">
              S{{ s.stagePosition }}
            </text>
          </g>
        </svg>
      </article>

      <article class="chart-card">
        <h3>Median Solve Time (min)</h3>
        <svg viewBox="0 0 320 150" class="chart-svg" role="img" aria-label="Median solve time bar chart">
          <g v-for="(s, idx) in normalizedStages" :key="s.stagePosition">
            <rect
              :x="20 + idx * 56"
              :y="120 - (s.medianMin / maxMedianMin) * 95"
              width="36"
              :height="Math.max(2, (s.medianMin / maxMedianMin) * 95)"
              rx="4"
              class="bar-info"
            />
            <text :x="38 + idx * 56" :y="114 - (s.medianMin / maxMedianMin) * 95" text-anchor="middle" class="svg-val">
              {{ s.medianMin }}m
            </text>
            <text :x="38 + idx * 56" y="138" text-anchor="middle" class="svg-lbl">
              S{{ s.stagePosition }}
            </text>
          </g>
        </svg>
      </article>

      <article class="chart-card">
        <h3>Hint Usage per Stage</h3>
        <svg viewBox="0 0 320 150" class="chart-svg" role="img" aria-label="Hint usage bar chart">
          <g v-for="(s, idx) in normalizedStages" :key="s.stagePosition">
            <rect
              :x="20 + idx * 56"
              :y="120 - (s.hintsUsed / maxHints) * 95"
              width="36"
              :height="Math.max(2, (s.hintsUsed / maxHints) * 95)"
              rx="4"
              class="bar-partial"
            />
            <text :x="38 + idx * 56" :y="114 - (s.hintsUsed / maxHints) * 95" text-anchor="middle" class="svg-val">
              {{ s.hintsUsed }}
            </text>
            <text :x="38 + idx * 56" y="138" text-anchor="middle" class="svg-lbl">
              S{{ s.stagePosition }}
            </text>
          </g>
        </svg>
      </article>
    </template>
  </section>
</template>

<style scoped>
.analytics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: var(--space-4);
}
.chart-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: var(--space-4);
}
.chart-card h3 {
  margin: 0 0 var(--space-2);
  font-size: var(--text-sm);
  color: var(--text-secondary);
}
.chart-svg {
  width: 100%;
  height: auto;
  display: block;
}
.bar-verified { fill: var(--status-verified); }
.bar-info { fill: var(--status-info); }
.bar-partial { fill: var(--status-partial); }
.svg-val { fill: var(--text-primary); font-size: 10px; font-family: var(--font-mono); }
.svg-lbl { fill: var(--text-secondary); font-size: 11px; font-family: var(--font-sans); }
.muted { color: var(--text-muted); }
</style>
