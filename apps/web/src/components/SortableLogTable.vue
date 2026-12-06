<script setup lang="ts">
import { computed, ref } from 'vue';
import VirtualTable from './VirtualTable.vue';

const props = defineProps<{
  columns: string[];
  rows: Array<Array<string | number | boolean | null>>;
}>();

const filterText = ref('');
const sortCol = ref<number | null>(null);
const sortAsc = ref(true);

function toggleSort(colIdx: number) {
  if (sortCol.value === colIdx) {
    sortAsc.value = !sortAsc.value;
  } else {
    sortCol.value = colIdx;
    sortAsc.value = true;
  }
}

const processedRows = computed(() => {
  const q = filterText.value.trim().toLowerCase();
  let list = props.rows;
  if (q) {
    list = list.filter((row) =>
      row.some((cell) => String(cell ?? '').toLowerCase().includes(q)),
    );
  }
  if (sortCol.value !== null) {
    const idx = sortCol.value;
    const dir = sortAsc.value ? 1 : -1;
    list = [...list].sort((a, b) =>
      String(a[idx] ?? '').localeCompare(String(b[idx] ?? ''), undefined, { numeric: true }) * dir,
    );
  }
  return list;
});
</script>

<template>
  <div class="log-table-wrap">
    <div class="log-controls">
      <input
        v-model="filterText"
        class="input"
        type="search"
        placeholder="Filter rows…"
        aria-label="Filter evidence table"
      />
      <div class="sort-btns" role="group" aria-label="Sort columns">
        <button
          v-for="(col, idx) in columns"
          :key="col"
          type="button"
          class="btn"
          @click="toggleSort(idx)"
        >
          {{ col }} {{ sortCol === idx ? (sortAsc ? '↑' : '↓') : '' }}
        </button>
      </div>
    </div>

    <VirtualTable :columns="columns" :rows="processedRows" />
  </div>
</template>

<style scoped>
.log-table-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.log-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.sort-btns {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
}
</style>
