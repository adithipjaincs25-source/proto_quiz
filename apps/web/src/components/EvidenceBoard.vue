<script setup lang="ts">
import { computed, ref } from 'vue';
import { useCollabStore } from '@/stores/collab';

const collab = useCollabStore();
const newLabel = ref('');
const newTag = ref<'none' | 'verified' | 'partial' | 'failed'>('none');
const draggingId = ref<string | null>(null);
const connectFromId = ref<string | null>(null);
const connections = ref<Array<[string, string]>>([]);

async function addPin() {
  if (!newLabel.value.trim()) return;
  await collab.addBoardItem({
    kind: 'clue',
    label: newLabel.value.trim(),
    x: 40 + (collab.boardItems.length % 5) * 40,
    y: 40 + (collab.boardItems.length % 4) * 40,
    tag: newTag.value,
  });
  newLabel.value = '';
}

async function onKeyMove(
  item: { id: string; x: number; y: number; version: number },
  e: KeyboardEvent,
) {
  const step = e.shiftKey ? 20 : 8;
  let dx = 0;
  let dy = 0;
  if (e.key === 'ArrowLeft') dx = -step;
  else if (e.key === 'ArrowRight') dx = step;
  else if (e.key === 'ArrowUp') dy = -step;
  else if (e.key === 'ArrowDown') dy = step;
  else return;

  e.preventDefault();
  await collab.moveOrTagBoardItem(item.id, {
    x: Math.max(0, Math.min(520, item.x + dx)),
    y: Math.max(0, Math.min(260, item.y + dy)),
    version: item.version,
  });
}

function onDrop(e: DragEvent) {
  if (!draggingId.value) return;
  const item = collab.boardItems.find((b) => b.id === draggingId.value);
  draggingId.value = null;
  if (!item) return;
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const x = Math.max(0, Math.min(520, Math.round(e.clientX - rect.left)));
  const y = Math.max(0, Math.min(260, Math.round(e.clientY - rect.top)));
  void collab.moveOrTagBoardItem(item.id, { x, y, version: item.version });
}

function toggleConnect(id: string) {
  if (!connectFromId.value) {
    connectFromId.value = id;
    return;
  }
  if (connectFromId.value !== id) {
    connections.value.push([connectFromId.value, id]);
  }
  connectFromId.value = null;
}

const lineCoords = computed(() =>
  connections.value
    .map(([aId, bId]) => {
      const a = collab.boardItems.find((i) => i.id === aId);
      const b = collab.boardItems.find((i) => i.id === bId);
      if (!a || !b) return null;
      return { x1: a.x + 50, y1: a.y + 16, x2: b.x + 50, y2: b.y + 16 };
    })
    .filter(Boolean) as Array<{ x1: number; y1: number; x2: number; y2: number }>,
);
</script>

<template>
  <section class="card board-wrap" aria-label="Evidence pinboard">
    <h3>Evidence Board</h3>
    <form class="inline-form" @submit.prevent="addPin">
      <input
        v-model="newLabel"
        class="input"
        type="text"
        placeholder="Pin clue label…"
        aria-label="New pin label"
      />
      <select v-model="newTag" class="select" aria-label="Pin integrity tag">
        <option value="none">none</option>
        <option value="verified">verified</option>
        <option value="partial">partial</option>
        <option value="failed">failed</option>
      </select>
      <button type="submit" class="btn btn-primary">Pin</button>
    </form>

    <div
      class="pinboard"
      role="region"
      aria-label="Draggable clue canvas (use arrow keys on a pin to move)"
      @dragover.prevent
      @drop="onDrop"
    >
      <svg class="conn-svg" viewBox="0 0 600 300" aria-hidden="true">
        <line
          v-for="(l, idx) in lineCoords"
          :key="idx"
          :x1="l.x1"
          :y1="l.y1"
          :x2="l.x2"
          :y2="l.y2"
          class="conn-line"
        />
      </svg>

      <div
        v-for="item in collab.boardItems"
        :key="item.id"
        class="pin"
        :style="{ left: `${item.x}px`, top: `${item.y}px` }"
        tabindex="0"
        draggable="true"
        role="button"
        :aria-label="`Pin ${item.label}, tag ${item.tag}`"
        @dragstart="draggingId = item.id"
        @keydown="onKeyMove(item, $event)"
      >
        <span>{{ item.label }}</span>
        <span v-if="item.tag !== 'none'" class="badge" :class="`badge-${item.tag}`">
          {{ item.tag }}
        </span>
        <button type="button" class="pin-btn" @click="toggleConnect(item.id)">
          {{ connectFromId === item.id ? '…' : 'Link' }}
        </button>
        <button type="button" class="pin-btn" @click="collab.removeBoardItem(item.id)">×</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.board-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.board-wrap h3 {
  margin: 0;
}

.inline-form {
  display: grid;
  grid-template-columns: 2fr 1fr auto;
  gap: var(--space-2);
}

.pinboard {
  position: relative;
  height: 300px;
  background: var(--bg-canvas);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  overflow: hidden;
}

.conn-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.conn-line {
  stroke: var(--accent-primary);
  stroke-width: 2;
}

.pin {
  position: absolute;
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1) var(--space-2);
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  cursor: grab;
}

.pin-btn {
  background: transparent;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: var(--text-xs);
}
</style>
