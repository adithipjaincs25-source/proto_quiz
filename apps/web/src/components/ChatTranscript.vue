<script setup lang="ts">
export interface ChatEntry {
  id?: string;
  sender: string;
  time?: string;
  text: string;
}

defineProps<{
  messages: ChatEntry[];
  gatewayNote?: string;
  statement?: string;
}>();
</script>

<template>
  <div class="transcript-wrap">
    <p v-if="gatewayNote" class="note-box">{{ gatewayNote }}</p>
    <ul class="transcript-list">
      <li v-for="(msg, idx) in messages" :key="msg.id ?? idx" class="transcript-row">
        <span class="tx-meta">{{ msg.id ? `[${msg.id}] ` : '' }}{{ msg.sender }}:</span>
        <span class="tx-text">{{ msg.text }}</span>
      </li>
    </ul>
    <p v-if="statement" class="note-box">{{ statement }}</p>
  </div>
</template>

<style scoped>
.transcript-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.transcript-list {
  list-style: none;
  margin: 0;
  padding: var(--space-3);
  background: var(--bg-canvas);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.tx-meta {
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--accent-primary);
  margin-right: var(--space-2);
}

.tx-text {
  font-size: var(--text-sm);
}

.note-box {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  background: var(--bg-elevated);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  color: var(--text-secondary);
}
</style>
