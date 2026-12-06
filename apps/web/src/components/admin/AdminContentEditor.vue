<script setup lang="ts">
import { ref } from 'vue';
import { apiClient, ApiClientError } from '@/api/client';
import { useToastStore } from '@/stores/toast';

const props = defineProps<{
  missionId: string;
  readonly: boolean;
}>();

const toast = useToastStore();

const stageId = ref('');
const version = ref(1);
const conflictInfo = ref<string | null>(null);

// Evidence item form
const evidenceTitle = ref('');
const evidenceType = ref<'log' | 'email' | 'chat' | 'note' | 'file'>('log');
const evidenceRole = ref<'agent1' | 'agent2' | 'both'>('both');
const evidenceBody = ref('');
const evidenceIdToDelete = ref('');

// Write-only answer field form (never prefilled, cleared after submit)
const fieldKey = ref('suspect');
const fieldLabel = ref('Primary Suspect');
const fieldPoints = ref(100);
const writeOnlyAnswer = ref('');

// Accepted variant form
const variantFieldId = ref('');
const writeOnlyVariant = ref('');

// Hint form
const hintLevel = ref<1 | 2 | 3>(1);
const hintCost = ref(25);
const hintText = ref('');

// Exit code write-only form
const writeOnlyExitCode = ref('');

// Rollback version
const rollbackVersion = ref(1);

async function handleVersionConflict(err: unknown) {
  if (err instanceof ApiClientError && err.status === 409) {
    conflictInfo.value = `Version conflict (409): ${err.message}. Refresh or bump version before retrying.`;
  } else {
    toast.push({ message: err instanceof Error ? err.message : 'Content update failed', kind: "error" });
  }
}

async function addEvidence() {
  if (props.readonly || !props.missionId || !stageId.value) return;
  conflictInfo.value = null;
  try {
    await apiClient.rawRequest(
      `/admin/missions/${encodeURIComponent(props.missionId)}/stages/${encodeURIComponent(stageId.value)}/evidence`,
      'POST',
      {
        body: {
          title: evidenceTitle.value,
          kind: evidenceType.value,
          visibleToRole: evidenceRole.value,
          content: evidenceBody.value,
          version: version.value,
        },
      },
    );
    evidenceTitle.value = '';
    evidenceBody.value = '';
    version.value += 1;
    toast.push({ message: 'Evidence draft added', kind: "success" });
  } catch (err) {
    await handleVersionConflict(err);
  }
}

async function deleteEvidence() {
  if (props.readonly || !evidenceIdToDelete.value) return;
  try {
    await apiClient.rawRequest(`/admin/evidence/${encodeURIComponent(evidenceIdToDelete.value)}`, 'DELETE');
    evidenceIdToDelete.value = '';
    toast.push({ message: 'Evidence deleted', kind: "success" });
  } catch (err) {
    await handleVersionConflict(err);
  }
}

async function saveWriteOnlyAnswerField() {
  if (props.readonly || !stageId.value || !writeOnlyAnswer.value) return;
  const answerPayload = writeOnlyAnswer.value;
  writeOnlyAnswer.value = ''; // clear immediately from UI state
  try {
    await apiClient.rawRequest(`/admin/stages/${encodeURIComponent(stageId.value)}/answer-fields`, 'PUT', {
      body: {
        version: version.value,
        fields: [
          {
            key: fieldKey.value,
            label: fieldLabel.value,
            points: fieldPoints.value,
            expectedAnswer: answerPayload,
          },
        ],
      },
    });
    version.value += 1;
    toast.push({ message: 'Answer field updated (write-only)', kind: "success" });
  } catch (err) {
    await handleVersionConflict(err);
  }
}

async function addAcceptedVariant() {
  if (props.readonly || !variantFieldId.value || !writeOnlyVariant.value) return;
  const variant = writeOnlyVariant.value;
  writeOnlyVariant.value = '';
  try {
    await apiClient.rawRequest(
      `/admin/answer-fields/${encodeURIComponent(variantFieldId.value)}/variants`,
      'POST',
      { body: { variant } },
    );
    toast.push({ message: 'Accepted variant added', kind: "success" });
  } catch (err) {
    await handleVersionConflict(err);
  }
}

async function saveHint() {
  if (props.readonly || !stageId.value || !hintText.value) return;
  try {
    await apiClient.rawRequest(`/admin/stages/${encodeURIComponent(stageId.value)}/hints`, 'PUT', {
      body: {
        version: version.value,
        hints: [{ level: hintLevel.value, cost: hintCost.value, text: hintText.value }],
      },
    });
    hintText.value = '';
    version.value += 1;
    toast.push({ message: 'Hint saved', kind: "success" });
  } catch (err) {
    await handleVersionConflict(err);
  }
}

async function saveExitCode() {
  if (props.readonly || !props.missionId || !writeOnlyExitCode.value) return;
  const code = writeOnlyExitCode.value;
  writeOnlyExitCode.value = '';
  try {
    await apiClient.rawRequest(`/admin/missions/${encodeURIComponent(props.missionId)}/exit-code`, 'PUT', {
      body: { exitCode: code, version: version.value },
    });
    version.value += 1;
    toast.push({ message: 'Exit code updated (write-only)', kind: "success" });
  } catch (err) {
    await handleVersionConflict(err);
  }
}

async function publishContent() {
  if (props.readonly) return;
  conflictInfo.value = null;
  try {
    await apiClient.rawRequest('/admin/content/publish', 'POST', {
      body: { missionId: props.missionId, version: version.value },
    });
    version.value += 1;
    toast.push({ message: 'Content published', kind: "success" });
  } catch (err) {
    await handleVersionConflict(err);
  }
}

async function rollbackContent() {
  if (props.readonly) return;
  conflictInfo.value = null;
  try {
    await apiClient.rawRequest(`/admin/content/rollback/${rollbackVersion.value}`, 'POST', {
      body: { missionId: props.missionId },
    });
    toast.push({ message: `Rolled back to version ${rollbackVersion.value}`, kind: "success" });
  } catch (err) {
    await handleVersionConflict(err);
  }
}
</script>

<template>
  <section class="editor-wrap" aria-label="Content Editor">
    <div v-if="conflictInfo" class="conflict-banner" role="alert">
      <strong>Version Conflict:</strong> {{ conflictInfo }}
    </div>

    <div class="meta-bar card">
      <label class="field">
        <span>Target Stage ID</span>
        <input v-model="stageId" class="input" placeholder="stage-uuid" :disabled="readonly" />
      </label>
      <label class="field">
        <span>Draft Version</span>
        <input v-model.number="version" type="number" min="1" class="input" :disabled="readonly" />
      </label>
      <div class="pub-actions">
        <button type="button" class="btn btn-primary" :disabled="readonly" @click="publishContent">
          Publish Draft
        </button>
        <input v-model.number="rollbackVersion" type="number" min="1" class="input small-num" aria-label="Rollback version" :disabled="readonly" />
        <button type="button" class="btn" :disabled="readonly" @click="rollbackContent">
          Rollback
        </button>
      </div>
    </div>

    <div class="editor-grid">
      <form class="card stack" @submit.prevent="addEvidence">
        <h3>Evidence Draft</h3>
        <input v-model="evidenceTitle" class="input" placeholder="Evidence title" required :disabled="readonly" />
        <div class="row">
          <select v-model="evidenceType" class="input" aria-label="Evidence type" :disabled="readonly">
            <option value="log">Log</option>
            <option value="email">Email</option>
            <option value="chat">Chat</option>
            <option value="note">Note</option>
            <option value="file">File</option>
          </select>
          <select v-model="evidenceRole" class="input" aria-label="Visible role" :disabled="readonly">
            <option value="both">Both Agents</option>
            <option value="agent1">Agent 1 Only</option>
            <option value="agent2">Agent 2 Only</option>
          </select>
        </div>
        <textarea v-model="evidenceBody" class="input" rows="3" placeholder="Evidence content (plain text/JSON)" required :disabled="readonly" />
        <button type="submit" class="btn btn-primary" :disabled="readonly">Add Evidence</button>
        <div class="row">
          <input v-model="evidenceIdToDelete" class="input" placeholder="Evidence ID to delete" :disabled="readonly" />
          <button type="button" class="btn" :disabled="readonly" @click="deleteEvidence">Delete</button>
        </div>
      </form>

      <form class="card stack" @submit.prevent="saveWriteOnlyAnswerField">
        <h3>Write-Only Answer Field &amp; Variants</h3>
        <p class="muted">Answer values are write-only and never returned by the server.</p>
        <div class="row">
          <input v-model="fieldKey" class="input" placeholder="Field key" required :disabled="readonly" />
          <input v-model="fieldLabel" class="input" placeholder="Label" required :disabled="readonly" />
          <input v-model.number="fieldPoints" type="number" class="input small-num" aria-label="Points" :disabled="readonly" />
        </div>
        <input
          v-model="writeOnlyAnswer"
          type="password"
          autocomplete="off"
          class="input"
          placeholder="Expected answer (write-only)"
          required
          :disabled="readonly"
        />
        <button type="submit" class="btn btn-primary" :disabled="readonly">Save Answer Field</button>

        <div class="row">
          <input v-model="variantFieldId" class="input" placeholder="Answer Field ID" :disabled="readonly" />
          <input
            v-model="writeOnlyVariant"
            type="password"
            autocomplete="off"
            class="input"
            placeholder="Accepted variant"
            :disabled="readonly"
          />
          <button type="button" class="btn" :disabled="readonly" @click="addAcceptedVariant">Add Variant</button>
        </div>
      </form>

      <form class="card stack" @submit.prevent="saveHint">
        <h3>Stage Hints</h3>
        <div class="row">
          <select v-model.number="hintLevel" class="input" aria-label="Hint level" :disabled="readonly">
            <option :value="1">Level 1</option>
            <option :value="2">Level 2</option>
            <option :value="3">Level 3</option>
          </select>
          <input v-model.number="hintCost" type="number" min="0" class="input small-num" aria-label="Hint cost" :disabled="readonly" />
        </div>
        <textarea v-model="hintText" class="input" rows="2" placeholder="Hint text" required :disabled="readonly" />
        <button type="submit" class="btn btn-primary" :disabled="readonly">Save Hint</button>
      </form>

      <form class="card stack" @submit.prevent="saveExitCode">
        <h3>Final Exit Code (Write-Only)</h3>
        <input
          v-model="writeOnlyExitCode"
          type="password"
          autocomplete="off"
          class="input"
          placeholder="New mission exit code"
          required
          :disabled="readonly"
        />
        <button type="submit" class="btn btn-primary" :disabled="readonly">Update Exit Code</button>
      </form>
    </div>
  </section>
</template>

<style scoped>
.editor-wrap { display: flex; flex-direction: column; gap: var(--space-4); }
.meta-bar { display: flex; flex-wrap: wrap; gap: var(--space-3); align-items: flex-end; justify-content: space-between; }
.pub-actions { display: flex; gap: var(--space-2); align-items: center; }
.editor-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: var(--space-4); }
.stack { display: flex; flex-direction: column; gap: var(--space-2); }
.row { display: flex; gap: var(--space-2); }
.field { display: flex; flex-direction: column; gap: var(--space-1); font-size: var(--text-xs); color: var(--text-secondary); }
.small-num { width: 84px; }
.conflict-banner {
  background: var(--bg-elevated);
  border: 1px solid var(--status-failed);
  color: var(--status-failed);
  padding: var(--space-3);
  border-radius: var(--radius-md);
}
.muted { color: var(--text-muted); font-size: var(--text-xs); margin: 0; }
</style>
