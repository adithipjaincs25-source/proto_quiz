<script setup lang="ts">
import { computed, ref } from 'vue';

const props = withDefaults(
  defineProps<{
    columns: string[];
    rows: Array<Array<string | number | boolean | null>>;
    rowHeight?: number;
    viewportHeight?: number;
  }>(),
  {
    rowHeight: 38,
    viewportHeight: 320,
  },
);

const scrollTop = ref(0);

function onScroll(e: Event) {
  const el = e.target as HTMLElement;
  scrollTop.value = el.scrollTop;
}

const visibleRange = computed(() => {
  const start = Math.max(0, Math.floor(scrollTop.value / props.rowHeight) - 3);
  const visibleCount = Math.ceil(props.viewportHeight / props.rowHeight) + 6;
  const end = Math.min(props.rows.length, start + visibleCount);
  return { start, end };
});

const visibleRows = computed(() =>
  props.rows.slice(visibleRange.value.start, visibleRange.value.end).map((row, idx) => ({
    index: visibleRange.value.start + idx,
    cells: row,
  })),
);

const topSpacerHeight = computed(() => visibleRange.value.start * props.rowHeight);
const bottomSpacerHeight = computed(
  () => Math.max(0, props.rows.length - visibleRange.value.end) * props.rowHeight,
);
</script>

<template>
  <div
    class="vtable-wrap"
    :style="{ maxHeight: `${viewportHeight}px` }"
    tabindex="0"
    role="region"
    aria-label="Evidence data table"
    @scroll="onScroll"
  >
    <table class="vtable">
      <thead>
        <tr>
          <th v-for="col in columns" :key="col" scope="col">{{ col }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-if="topSpacerHeight > 0" aria-hidden="true">
          <td :colspan="columns.length" :style="{ height: `${topSpacerHeight}px`, padding: 0 }" />
        </tr>
        <tr v-for="item in visibleRows" :key="item.index" :style="{ height: `${rowHeight}px` }">
          <td v-for="(cell, cIdx) in item.cells" :key="cIdx">
            {{ cell ?? '' }}
          </td>
        </tr>
        <tr v-if="bottomSpacerHeight > 0" aria-hidden="true">
          <td :colspan="columns.length" :style="{ height: `${bottomSpacerHeight}px`, padding: 0 }" />
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.vtable-wrap {
  overflow: auto;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.vtable {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--font-mono);
  font-size: var(--text-xs);
}

.vtable th {
  position: sticky;
  top: 0;
  background: var(--bg-elevated);
  text-align: left;
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--border-strong);
  color: var(--text-secondary);
}

.vtable td {
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--border-subtle);
  color: var(--text-primary);
}
</style>
