<script setup lang="ts">
export interface EmailRecord {
  id?: string;
  from: string;
  replyTo?: string;
  relay?: string;
  subject: string;
  attachment?: string | null;
  attachmentHash?: string | null;
  body?: string;
}

defineProps<{
  emails: EmailRecord[];
}>();

function extractDomain(email: string): string {
  const parts = email.split('@');
  return parts[1] ?? email;
}
</script>

<template>
  <div class="email-list">
    <article v-for="(mail, idx) in emails" :key="mail.id ?? idx" class="email-item">
      <header class="email-headers">
        <div><strong>ID:</strong> {{ mail.id ?? `#${idx + 1}` }}</div>
        <div>
          <strong>From:</strong> {{ mail.from }}
          <span class="highlight-pill">Domain: {{ extractDomain(mail.from) }}</span>
        </div>
        <div v-if="mail.replyTo"><strong>Reply-To:</strong> {{ mail.replyTo }}</div>
        <div v-if="mail.relay"><strong>Relay:</strong> {{ mail.relay }}</div>
        <div><strong>Subject:</strong> {{ mail.subject }}</div>
        <div v-if="mail.attachment">
          <strong>Attachment:</strong> {{ mail.attachment }}
          <span v-if="mail.attachmentHash" class="highlight-pill">
            Hash: {{ mail.attachmentHash }}
          </span>
        </div>
      </header>
      <p v-if="mail.body" class="email-body">{{ mail.body }}</p>
    </article>
  </div>
</template>

<style scoped>
.email-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.email-item {
  padding: var(--space-3);
  background: var(--bg-canvas);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.email-headers {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
}

.highlight-pill {
  display: inline-block;
  margin-left: var(--space-2);
  padding: 1px var(--space-2);
  background: var(--bg-elevated);
  border: 1px solid var(--status-partial);
  border-radius: var(--radius-sm);
  color: var(--status-partial);
}

.email-body {
  margin: var(--space-2) 0 0;
  font-size: var(--text-sm);
  white-space: pre-wrap;
}
</style>
