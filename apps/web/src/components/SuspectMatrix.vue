<script setup lang="ts">
import { ref, watch } from 'vue';
import { useCollabStore, type SuspectEntry } from '@/stores/collab';

const DEFAULT_SUSPECTS = ['Kabir', 'Nisha', 'Omar', 'Raj', 'Meera', 'Zara'];

const collab = useCollabStore();
const rows = ref<SuspectEntry[]>(
  DEFAULT_SUSPECTS.map((person) => ({
    person,
    status: 'undecided',
    reason: '',
  })),
);
const saved = ref(false);

watch(
  () => collab.suspects,
  (incoming) => {
    if (incoming.length > 0) {
      rows.value = incoming.map((s) => ({ ...s }));
    }
  },
  { immediate: true },
);

async function saveMatrix() {
  saved.value = false;
  await collab.saveSuspects(rows.value);
  saved.value = true;
}
</script>

<template>
  <section class="card matrix-wrap" aria-label="Suspect matrix">
    <header class="matrix-head">
      <h3>Suspect Matrix (Working Surface)</h3>
      <button type="button" class="btn btn-primary" @click="saveMatrix">
        Save Matrix (v{{ collab.suspectsVersion }})
      </button>
    </header>
    <p v-if="saved" class="ok-text" role="status">Suspect matrix saved.</p>

    <div class="matrix-rows">
      <div v-for="row in rows" :key="row.person" class="matrix-row">
        <strong>{{ row.person }}</strong>
        <select
          v-model="row.status"
          class="select"
          :aria-label="`Status for ${row.person}`"
        >
          <option value="undecided">Undecided</option>
          <option value="keep">Keep</option>
          <option value="remove">Remove</option>
        </select>
        <input
          v-model="row.reason"
          class="input"
          type="text"
          maxlength="300"
          placeholder="Reason (max 300 chars)"
          :aria-label="`Reason for ${row.person}`"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.matrix-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.matrix-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.matrix-head h3 {
  margin: 0;
}

.matrix-rows {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.matrix-row {
  display: grid;
  grid-template-columns: 90px 130px 1fr;
  gap: var(--space-2);
  align-items: center;
}

.ok-text {
  color: var(--status-verified);
  margin: 0;
  font-size: var(--text-xs);
}
</style>
