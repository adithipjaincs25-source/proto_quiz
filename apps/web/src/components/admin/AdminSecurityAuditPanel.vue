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

const announceTitle = ref('');
const announceMsg = ref('');
const announceSeverity = ref<'info' | 'warning' | 'urgent'>('info');
const liveFeedMsg = ref('');

async function sendAnnouncement() {
  if (props.readonly || !announceTitle.value.trim() || !announceMsg.value.trim()) return;
  await admin.publishAnnouncement(announceTitle.value, announceMsg.value, announceSeverity.value);
  announceTitle.value = '';
  announceMsg.value = '';
  toast.push({ message: 'Announcement broadcast sent', kind: "success" });
}

async function sendLiveFeed() {
  if (props.readonly || !liveFeedMsg.value.trim()) return;
  await admin.publishLiveFeedItem(liveFeedMsg.value);
  liveFeedMsg.value = '';
  toast.push({ message: 'Live feed event published', kind: "success" });
}

async function review(flagId: string, resolution: 'dismissed' | 'confirmed') {
  if (props.readonly) return;
  await admin.reviewFlag(flagId, resolution);
  toast.push({ message: `Flag marked ${resolution}`, kind: "info" });
  await admin.fetchFlags();
}

async function downloadExport(path: string, filename: string) {
  try {
    await apiClient.downloadBlob(path, filename);
    toast.push({ message: `Downloaded ${filename}`, kind: "success" });
  } catch (err) {
    toast.push({ message: err instanceof Error ? err.message : 'Export failed', kind: "error" });
  }
}
</script>

<template>
  <section class="sec-wrap" aria-label="Announcements, Security Flags, Audit, and Exports">
    <div class="grid-two">
      <form class="card stack" @submit.prevent="sendAnnouncement">
        <h3>Broadcast Announcement</h3>
        <input v-model="announceTitle" class="input" placeholder="Announcement title" required :disabled="readonly" />
        <select v-model="announceSeverity" class="input" aria-label="Severity" :disabled="readonly">
          <option value="info">Info</option>
          <option value="warning">Warning</option>
          <option value="urgent">Urgent</option>
        </select>
        <textarea v-model="announceMsg" class="input" rows="2" placeholder="Message" required :disabled="readonly" />
        <button type="submit" class="btn btn-primary" :disabled="readonly">Broadcast</button>
      </form>

      <div class="card stack">
        <h3>Live Feed &amp; Exports</h3>
        <form class="row" @submit.prevent="sendLiveFeed">
          <input v-model="liveFeedMsg" class="input" placeholder="Public war-room feed update…" :disabled="readonly" />
          <button type="submit" class="btn" :disabled="readonly">Post</button>
        </form>
        <div class="row wrap">
          <button type="button" class="btn" @click="downloadExport('/admin/export/results.csv', 'nexacorp-results.csv')">
            Export CSV
          </button>
          <button type="button" class="btn" @click="downloadExport('/admin/export/results.xlsx', 'nexacorp-results.xlsx')">
            Export XLSX
          </button>
          <button type="button" class="btn" @click="downloadExport('/admin/export/shortlist', 'nexacorp-shortlist.json')">
            Export Shortlist
          </button>
        </div>
      </div>
    </div>

    <article class="card stack">
      <div class="row between">
        <h3>Security Flags</h3>
        <button type="button" class="btn btn-sm" @click="admin.fetchFlags()">Refresh Flags</button>
      </div>
      <p v-if="!admin.flags.length" class="muted">No security flags recorded.</p>
      <table v-else class="data-table">
        <thead>
          <tr>
            <th>Type</th>
            <th>Severity</th>
            <th>Status</th>
            <th>Details</th>
            <th>Review</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="f in admin.flags" :key="f.id">
            <td>{{ f.flagType }}</td>
            <td>{{ f.severity }}</td>
            <td>{{ f.status }}</td>
            <td>{{ f.details ?? '—' }}</td>
            <td class="row">
              <button type="button" class="btn btn-sm" :disabled="readonly" @click="review(f.id, 'dismissed')">
                Dismiss
              </button>
              <button type="button" class="btn btn-sm" :disabled="readonly" @click="review(f.id, 'confirmed')">
                Confirm
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </article>

    <article class="card stack">
      <div class="row between">
        <h3>Tamper-Evident Audit Log</h3>
        <div class="row">
          <button type="button" class="btn btn-sm" @click="admin.fetchAudit()">Refresh Audit</button>
          <button type="button" class="btn btn-sm btn-primary" @click="admin.verifyAuditChain()">
            Verify Hash Chain
          </button>
        </div>
      </div>
      <p v-if="admin.auditVerifyResult" :class="admin.auditVerifyResult.valid ? 'ok' : 'err'" role="status">
        Chain integrity:
        <strong>{{ admin.auditVerifyResult.valid ? 'VERIFIED' : 'BROKEN' }}</strong>
        <span v-if="admin.auditVerifyResult.checkedCount !== undefined">
          ({{ admin.auditVerifyResult.checkedCount }} entries checked)
        </span>
      </p>
      <table v-if="admin.auditLogs.length" class="data-table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Action</th>
            <th>Target</th>
            <th>Hash</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="log in admin.auditLogs.slice(0, 50)" :key="log.id">
            <td class="mono">{{ log.createdAt }}</td>
            <td>{{ log.action }}</td>
            <td>{{ log.targetType ?? '—' }} {{ log.targetId ?? '' }}</td>
            <td class="mono">{{ (log.hash ?? '').slice(0, 12) }}</td>
          </tr>
        </tbody>
      </table>
    </article>
  </section>
</template>

<style scoped>
.sec-wrap { display: flex; flex-direction: column; gap: var(--space-4); }
.grid-two { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: var(--space-4); }
.stack { display: flex; flex-direction: column; gap: var(--space-3); }
.row { display: flex; gap: var(--space-2); align-items: center; }
.between { justify-content: space-between; }
.wrap { flex-wrap: wrap; }
.mono { font-family: var(--font-mono); font-size: var(--text-xs); }
.data-table { width: 100%; border-collapse: collapse; font-size: var(--text-sm); }
.data-table th, .data-table td {
  text-align: left;
  padding: var(--space-2);
  border-bottom: 1px solid var(--border-subtle);
}
.btn-sm { padding: var(--space-1) var(--space-2); font-size: var(--text-xs); }
.ok { color: var(--status-verified); margin: 0; }
.err { color: var(--status-failed); margin: 0; }
.muted { color: var(--text-muted); margin: 0; }
</style>
