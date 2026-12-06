<script setup lang="ts">
import { API_BASE } from '@/api/client';
import type { EvidenceResponse } from '@/stores/mission';
import ChatTranscript, { type ChatEntry } from './ChatTranscript.vue';
import EmailViewer, { type EmailRecord } from './EmailViewer.vue';
import SortableLogTable from './SortableLogTable.vue';

const props = defineProps<{
  evidence: EvidenceResponse | undefined;
  loading: boolean;
  error: string | null;
}>();

const emit = defineEmits<{
  refreshUrls: [];
}>();

function isTableBody(body: unknown): body is { columns: string[]; rows: Array<Array<string | number>> } {
  return (
    body !== null &&
    typeof body === 'object' &&
    Array.isArray((body as { columns?: unknown }).columns) &&
    Array.isArray((body as { rows?: unknown }).rows)
  );
}

function isEventsLogBody(body: unknown): body is { events: Array<Record<string, unknown>> } {
  return (
    body !== null &&
    typeof body === 'object' &&
    Array.isArray((body as { events?: unknown }).events)
  );
}

function isEmailsBody(body: unknown): body is { emails: EmailRecord[] } {
  return (
    body !== null &&
    typeof body === 'object' &&
    Array.isArray((body as { emails?: unknown }).emails)
  );
}

function isChatBody(body: unknown): body is {
  messages: ChatEntry[];
  gatewayNote?: string;
  statement?: string;
} {
  return (
    body !== null &&
    typeof body === 'object' &&
    Array.isArray((body as { messages?: unknown }).messages)
  );
}

function badgeIcon(integrity: string): string {
  if (integrity === 'verified') return '✓';
  if (integrity === 'partial') return '◐';
  if (integrity === 'failed') return '✕';
  return '';
}

function eventsToTable(events: Array<Record<string, unknown>>) {
  const cols = Array.from(new Set(events.flatMap((e) => Object.keys(e))));
  const rows = events.map((e) => cols.map((c) => (e[c] as string | number | null) ?? ''));
  return { cols, rows };
}

let refreshedOnce = false;
function onAssetError() {
  if (!refreshedOnce) {
    refreshedOnce = true;
    emit('refreshUrls');
  }
}
</script>

<template>
  <section aria-label="Stage evidence">
    <p v-if="loading">Loading stage evidence…</p>
    <p v-else-if="error" class="err-text" role="alert">{{ error }}</p>
    <p v-else-if="!props.evidence || props.evidence.items.length === 0">
      No evidence items available.
    </p>

    <div v-else class="evidence-list">
      <article v-for="item in props.evidence.items" :key="item.id" class="card evidence-card">
        <header class="ev-header">
          <h3>{{ item.title }}</h3>
          <div class="ev-badges">
            <span class="badge">{{ item.roleVisibility }}</span>
            <span
              v-if="item.integrity !== 'none'"
              class="badge"
              :class="`badge-${item.integrity}`"
            >
              <span aria-hidden="true">{{ badgeIcon(item.integrity) }}</span>
              {{ item.integrity.toUpperCase() }}
            </span>
          </div>
        </header>

        <p v-if="item.clockNotice" class="clock-banner" role="note">
          ⏱ Clock Notice: {{ item.clockNotice }}
        </p>

        <SortableLogTable
          v-if="isTableBody(item.body)"
          :columns="item.body.columns"
          :rows="item.body.rows"
        />

        <SortableLogTable
          v-else-if="isEventsLogBody(item.body)"
          :columns="eventsToTable(item.body.events).cols"
          :rows="eventsToTable(item.body.events).rows"
        />

        <EmailViewer v-else-if="isEmailsBody(item.body)" :emails="item.body.emails" />

        <ChatTranscript
          v-else-if="isChatBody(item.body)"
          :messages="item.body.messages"
          :gateway-note="item.body.gatewayNote"
          :statement="item.body.statement"
        />

        <div v-else-if="item.signedUrl" class="ev-image-wrap">
          <img
            :src="`${API_BASE}${item.signedUrl}`"
            :alt="item.title"
            class="ev-image"
            @error="onAssetError"
          />
        </div>

        <pre v-else class="ev-json">{{ JSON.stringify(item.body, null, 2) }}</pre>
      </article>
    </div>
  </section>
</template>

<style scoped>
.evidence-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.ev-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}

.ev-header h3 {
  margin: 0;
  font-size: var(--text-lg);
}

.ev-badges {
  display: flex;
  gap: var(--space-2);
}

.clock-banner {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  border-left: 3px solid var(--status-partial);
  color: var(--text-primary);
  font-size: var(--text-sm);
  margin-bottom: var(--space-3);
}

.ev-json {
  margin: 0;
  padding: var(--space-3);
  background: var(--bg-canvas);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  overflow-x: auto;
  white-space: pre-wrap;
}

.ev-image {
  max-width: 100%;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
}

.err-text {
  color: var(--status-failed);
}
</style>
