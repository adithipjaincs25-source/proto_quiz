<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { useDebouncedCallback } from '@/composables/useDebouncedAutosave';
import { useCollabStore } from '@/stores/collab';
import { resolveNotesConflict, type MergeStrategy } from '@/utils/notes-merge';

const props = defineProps<{
  activeStageId: string | null;
}>();

const collab = useCollabStore();
const chatInput = ref('');
const findingInput = ref('');
const chatBoxRef = ref<HTMLElement | null>(null);

const { trigger: triggerAutosave } = useDebouncedCallback(async (val: string) => {
  await collab.saveNotes(val);
}, 1000);

function onNotesInput(e: Event) {
  const val = (e.target as HTMLTextAreaElement).value;
  collab.notesContent = val;
  triggerAutosave(val);
}

async function applyMerge(strategy: MergeStrategy) {
  if (!collab.notesConflict) return;
  const resolved = resolveNotesConflict({
    strategy,
    mine: collab.notesContent,
    theirs: collab.notesConflict.currentContent,
    theirVersion: collab.notesConflict.currentVersion,
  });
  collab.notesContent = resolved.content;
  collab.notesVersion = resolved.nextVersion;
  collab.notesConflict = null;
  if (strategy !== 'take_theirs') {
    await collab.saveNotes(resolved.content);
  }
}

async function submitChat() {
  if (!chatInput.value.trim()) return;
  const ok = await collab.sendChat(chatInput.value);
  if (ok) chatInput.value = '';
}

async function submitFinding() {
  if (!props.activeStageId || !findingInput.value.trim()) return;
  const ok = await collab.sendFinding(props.activeStageId, findingInput.value);
  if (ok) findingInput.value = '';
}

function clearUnread() {
  collab.unreadFindings = 0;
}

// Smart auto-scroll: only scroll if already near bottom so we never hijack reading
watch(
  () => collab.chatMessages.length,
  async () => {
    const el = chatBoxRef.value;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    await nextTick();
    if (nearBottom) {
      el.scrollTop = el.scrollHeight;
    }
  },
);
</script>

<template>
  <section class="card collab-panel" aria-label="Team collaboration">
    <header class="notes-head">
      <h3>Shared Notes (v{{ collab.notesVersion }})</h3>
      <span class="save-badge">
        {{
          collab.notesSaveState === 'saving'
            ? 'Saving…'
            : collab.notesSaveState === 'saved'
              ? 'Saved'
              : collab.notesSaveState === 'conflict'
                ? 'Conflict'
                : 'Ready'
        }}
      </span>
    </header>

    <div v-if="collab.notesConflict" class="conflict-dialog" role="alertdialog" aria-label="Notes conflict">
      <p>Teammate saved v{{ collab.notesConflict.currentVersion }}. Choose how to merge:</p>
      <div class="merge-actions">
        <button type="button" class="btn" @click="applyMerge('keep_mine')">Keep Mine</button>
        <button type="button" class="btn" @click="applyMerge('take_theirs')">Take Theirs</button>
        <button type="button" class="btn btn-primary" @click="applyMerge('combine')">Combine</button>
      </div>
    </div>

    <textarea
      :value="collab.notesContent"
      rows="5"
      class="textarea"
      aria-label="Shared team notes"
      @input="onNotesInput"
    />

    <header class="notes-head" @click="clearUnread">
      <h3>
        Findings Inbox
        <span v-if="collab.unreadFindings > 0" class="badge badge-partial">
          {{ collab.unreadFindings }} unread
        </span>
      </h3>
    </header>
    <form class="inline-form" @submit.prevent="submitFinding">
      <input
        v-model="findingInput"
        class="input"
        type="text"
        placeholder="Share a clue with your teammate"
        aria-label="Finding message"
      />
      <button type="submit" class="btn btn-primary" :disabled="!activeStageId">Send</button>
    </form>
    <ul class="feed-list">
      <li v-for="f in collab.findings.slice(0, 5)" :key="f.id">{{ f.body }}</li>
    </ul>

    <h3>Team Chat</h3>
    <ul ref="chatBoxRef" class="feed-list chat-box" aria-live="polite">
      <li v-for="m in collab.chatMessages" :key="m.id">
        <strong>{{ m.displayName }}:</strong> {{ m.body }}
      </li>
    </ul>
    <p v-if="collab.error" class="err-text" role="alert">{{ collab.error }}</p>
    <form class="inline-form" @submit.prevent="submitChat">
      <input
        v-model="chatInput"
        class="input"
        type="text"
        maxlength="500"
        placeholder="Message teammate (max 500 chars)…"
        aria-label="Chat message"
      />
      <button type="submit" class="btn">Send</button>
    </form>
  </section>
</template>

<style scoped>
.collab-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.notes-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.notes-head h3,
.collab-panel h3 {
  margin: var(--space-2) 0 0;
  font-size: var(--text-base);
}

.save-badge {
  font-size: var(--text-xs);
  color: var(--text-secondary);
}

.conflict-dialog {
  padding: var(--space-3);
  border: 1px solid var(--status-partial);
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  font-size: var(--text-xs);
}

.conflict-dialog p {
  margin: 0;
}

.merge-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.inline-form {
  display: flex;
  gap: var(--space-2);
}

.feed-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  font-size: var(--text-sm);
}

.chat-box {
  max-height: 160px;
  overflow-y: auto;
  padding: var(--space-2);
  background: var(--bg-canvas);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}

.err-text {
  color: var(--status-failed);
  margin: 0;
  font-size: var(--text-xs);
}
</style>
