<script setup lang="ts">
import { ref } from 'vue';
import { apiClient } from '@/api/client';
import { useAdminStore } from '@/stores/admin';
import { useToastStore } from '@/stores/toast';

const props = defineProps<{
  readonly: boolean;
}>();

const admin = useAdminStore();
const toast = useToastStore();

// CSV Import with dry-run preview
const importTarget = ref<'users' | 'teams'>('users');
const csvText = ref('');
const dryRunPreview = ref<{ validCount: number; errorCount: number; rows: Array<Record<string, unknown>> } | null>(null);

// Team merge / move forms
const sourceTeamId = ref('');
const targetTeamId = ref('');
const moveUserId = ref('');

async function runCsvPreview() {
  if (props.readonly || !csvText.value.trim()) return;
  const endpoint = importTarget.value === 'users' ? '/admin/import/users' : '/admin/import/teams';
  const res = await admin.runSafely(() =>
    apiClient.rawRequest<{ validCount: number; errorCount: number; rows: Array<Record<string, unknown>> }>(
      endpoint,
      'POST',
      { body: { csv: csvText.value, dryRun: true } },
    ),
  );
  if (res) {
    dryRunPreview.value = res;
    toast.push({ message: `Dry-run complete: ${res.validCount} valid, ${res.errorCount} errors`, kind: 'info' });
  }
}

async function commitCsvImport() {
  if (props.readonly || !csvText.value.trim()) return;
  const endpoint = importTarget.value === 'users' ? '/admin/import/users' : '/admin/import/teams';
  const res = await admin.runSafely(() =>
    apiClient.rawRequest<{ importedCount?: number }>(endpoint, 'POST', {
      body: { csv: csvText.value, dryRun: false },
    }),
  );
  if (res) {
    toast.push({ message: `Imported ${res.importedCount ?? 0} ${importTarget.value}`, kind: "success" });
    dryRunPreview.value = null;
    csvText.value = '';
    await Promise.all([admin.fetchUsers(), admin.fetchTeams()]);
  }
}

async function revokeUserSessions(userId: string) {
  if (props.readonly) return;
  await admin.runSafely(() =>
    apiClient.rawRequest(`/admin/users/${encodeURIComponent(userId)}/revoke-sessions`, 'POST'),
  );
  toast.push({ message: 'User sessions revoked', kind: "success" });
}

async function resetUserPassword(userId: string) {
  if (props.readonly) return;
  await admin.runSafely(() =>
    apiClient.rawRequest(`/admin/users/${encodeURIComponent(userId)}/reset-password`, 'POST'),
  );
  toast.push({ message: 'Password reset forced for user', kind: "success" });
}

async function forceReadyTeam(teamId: string) {
  if (props.readonly) return;
  await admin.runSafely(() =>
    apiClient.rawRequest(`/admin/teams/${encodeURIComponent(teamId)}/force-ready`, 'POST'),
  );
  toast.push({ message: 'Team marked ready', kind: "success" });
  await admin.fetchTeams();
}

async function disbandTeam(teamId: string) {
  if (props.readonly) return;
  await admin.runSafely(() =>
    apiClient.rawRequest(`/admin/teams/${encodeURIComponent(teamId)}/disband`, 'POST'),
  );
  toast.push({ message: 'Team disbanded', kind: "info" });
  await admin.fetchTeams();
}

async function mergeTeams() {
  if (props.readonly || !sourceTeamId.value || !targetTeamId.value) return;
  await admin.runSafely(() =>
    apiClient.rawRequest(
      `/admin/teams/${encodeURIComponent(sourceTeamId.value)}/merge-into/${encodeURIComponent(targetTeamId.value)}`,
      'POST',
    ),
  );
  toast.push({ message: 'Teams merged', kind: "success" });
  await admin.fetchTeams();
}

async function moveMember() {
  if (props.readonly || !targetTeamId.value || !moveUserId.value) return;
  await admin.runSafely(() =>
    apiClient.rawRequest(`/admin/teams/${encodeURIComponent(targetTeamId.value)}/move-member`, 'POST', {
      body: { userId: moveUserId.value },
    }),
  );
  toast.push({ message: 'Member moved', kind: "success" });
  await admin.fetchTeams();
}
</script>

<template>
  <section class="people-wrap" aria-label="Users, Teams, and CSV Import">
    <article class="card stack">
      <h3>CSV Import (with Dry-Run Preview)</h3>
      <div class="row">
        <select v-model="importTarget" class="input" aria-label="Import target" :disabled="readonly">
          <option value="users">Users CSV</option>
          <option value="teams">Teams CSV</option>
        </select>
        <button type="button" class="btn" :disabled="readonly || !csvText.trim()" @click="runCsvPreview">
          Dry-Run Preview
        </button>
        <button
          type="button"
          class="btn btn-primary"
          :disabled="readonly || !dryRunPreview || dryRunPreview.errorCount > 0"
          @click="commitCsvImport"
        >
          Confirm Import
        </button>
      </div>
      <textarea
        v-model="csvText"
        rows="4"
        class="input mono"
        placeholder="email,rollNo,displayName,role"
        :disabled="readonly"
      />
      <div v-if="dryRunPreview" class="preview-box">
        <p>
          Preview: <strong>{{ dryRunPreview.validCount }}</strong> valid,
          <strong class="err">{{ dryRunPreview.errorCount }}</strong> errors
        </p>
        <ul class="preview-list">
          <li v-for="(r, idx) in dryRunPreview.rows.slice(0, 10)" :key="idx">
            {{ JSON.stringify(r) }}
          </li>
        </ul>
      </div>
    </article>

    <article class="card stack">
      <h3>Team Operations</h3>
      <div class="row wrap">
        <input v-model="sourceTeamId" class="input" placeholder="Source Team ID" :disabled="readonly" />
        <input v-model="targetTeamId" class="input" placeholder="Target Team ID" :disabled="readonly" />
        <button type="button" class="btn" :disabled="readonly" @click="mergeTeams">Merge Teams</button>
        <input v-model="moveUserId" class="input" placeholder="User ID to move" :disabled="readonly" />
        <button type="button" class="btn" :disabled="readonly" @click="moveMember">Move Member</button>
      </div>

      <table class="data-table">
        <thead>
          <tr>
            <th>Team</th>
            <th>Status</th>
            <th>Code</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="t in admin.teams" :key="t.id">
            <td>{{ t.name }}</td>
            <td>{{ t.status }}</td>
            <td class="mono">{{ t.inviteCode ?? '—' }}</td>
            <td class="row">
              <button type="button" class="btn btn-sm" :disabled="readonly" @click="forceReadyTeam(t.id)">
                Force Ready
              </button>
              <button type="button" class="btn btn-sm" :disabled="readonly" @click="disbandTeam(t.id)">
                Disband
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </article>

    <article class="card stack">
      <h3>Users</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in admin.users" :key="u.id">
            <td>{{ u.displayName }}</td>
            <td>{{ u.email }}</td>
            <td>{{ u.role }}</td>
            <td class="row">
              <button type="button" class="btn btn-sm" :disabled="readonly" @click="revokeUserSessions(u.id)">
                Revoke Sessions
              </button>
              <button type="button" class="btn btn-sm" :disabled="readonly" @click="resetUserPassword(u.id)">
                Reset Password
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </article>
  </section>
</template>

<style scoped>
.people-wrap { display: flex; flex-direction: column; gap: var(--space-4); }
.stack { display: flex; flex-direction: column; gap: var(--space-3); }
.row { display: flex; gap: var(--space-2); align-items: center; }
.wrap { flex-wrap: wrap; }
.mono { font-family: var(--font-mono); font-size: var(--text-xs); }
.preview-box { background: var(--bg-elevated); padding: var(--space-3); border-radius: var(--radius-sm); }
.preview-list { margin: 0; padding-left: var(--space-4); font-family: var(--font-mono); font-size: var(--text-xs); }
.err { color: var(--status-failed); }
.data-table { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }
.data-table th, .data-table td {
  text-align: left;
  padding: var(--space-2);
  border-bottom: 1px solid var(--border-subtle);
}
.btn-sm { padding: var(--space-1) var(--space-2); font-size: var(--text-xs); }
</style>
