<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { apiClient } from '@/api/client';
import AdminAnalyticsPanel from '@/components/admin/AdminAnalyticsPanel.vue';
import AdminContentEditor from '@/components/admin/AdminContentEditor.vue';
import AdminPeopleAndCsv from '@/components/admin/AdminPeopleAndCsv.vue';
import AdminSecurityAuditPanel from '@/components/admin/AdminSecurityAuditPanel.vue';
import VirtualTable from '@/components/VirtualTable.vue';
import { useAdminStore } from '@/stores/admin';
import { useAuthStore } from '@/stores/auth';
import { useMissionStore } from '@/stores/mission';
import { useToastStore } from '@/stores/toast';

type AdminTab = 'progress' | 'submissions' | 'analytics' | 'people' | 'content' | 'security';

const auth = useAuthStore();
const admin = useAdminStore();
const mission = useMissionStore();
const toast = useToastStore();

const activeTab = ref<AdminTab>('progress');
const lockdown = ref(false);
const missionIdInput = ref('');
const pendingConfirm = ref<{ label: string; action: () => Promise<unknown> } | null>(null);
const subStageFilter = ref<number | undefined>(undefined);

const isReadOnlyJudge = computed(() => auth.user?.role === 'judge');
const effectiveMissionId = computed(() => missionIdInput.value || mission.missionId || '');

async function refreshAll() {
  await Promise.all([
    mission.fetchPublicMission(),
    admin.fetchProgress(),
    admin.fetchSubmissions({ stage: subStageFilter.value }),
    admin.fetchAnalytics(),
    admin.fetchUsers(),
    admin.fetchTeams(),
    admin.fetchFlags(),
    admin.fetchAudit(),
  ]);
}

function askConfirm(label: string, action: () => Promise<unknown>) {
  if (isReadOnlyJudge.value) return;
  pendingConfirm.value = { label, action };
}

async function runConfirmed() {
  if (!pendingConfirm.value) return;
  const act = pendingConfirm.value.action;
  pendingConfirm.value = null;
  await act();
}

async function createSpectatorLink() {
  const token = await admin.generateSpectatorToken();
  if (token) {
    toast.push({ message: 'Signed spectator token generated', kind: 'success' });
  }
}

async function resetRehearsal() {
  if (!effectiveMissionId.value || isReadOnlyJudge.value) return;
  await admin.runSafely(() =>
    apiClient.rawRequest(`/admin/missions/${encodeURIComponent(effectiveMissionId.value)}/reset-rehearsal`, 'POST'),
  );
  toast.push({ message: 'Rehearsal mission reset', kind: 'success' });
  await refreshAll();
}

onMounted(refreshAll);
</script>

<template>
  <main class="page-wrap">
    <header class="admin-header">
      <div>
        <h1>Organizer Control Console</h1>
        <p v-if="isReadOnlyJudge" class="judge-badge" role="status">
          Judge Mode — Read-Only Access
        </p>
      </div>
      <div class="action-row wrap">
        <RouterLink class="btn" to="/2fa">2FA Security</RouterLink>
        <button type="button" class="btn" @click="refreshAll">Refresh All</button>
        <button
          v-if="!isReadOnlyJudge"
          type="button"
          class="btn"
          @click="askConfirm('Start Live Mission', () => admin.transitionMission(effectiveMissionId, 'live'))"
        >
          Start Live
        </button>
        <button
          v-if="!isReadOnlyJudge"
          type="button"
          class="btn"
          @click="askConfirm('Pause Mission', () => admin.transitionMission(effectiveMissionId, 'paused'))"
        >
          Pause
        </button>
        <button
          v-if="!isReadOnlyJudge"
          type="button"
          class="btn"
          @click="askConfirm('End Mission', () => admin.transitionMission(effectiveMissionId, 'ended'))"
        >
          End Mission
        </button>
        <button
          v-if="!isReadOnlyJudge"
          type="button"
          class="btn btn-primary"
          @click="
            askConfirm(lockdown ? 'Disable Emergency Lockdown' : 'Enable Emergency Lockdown', async () => {
              lockdown = !lockdown;
              await admin.setLockdown(lockdown);
            })
          "
        >
          {{ lockdown ? 'Disable Lockdown' : 'Emergency Lockdown' }}
        </button>
      </div>
    </header>

    <section class="card controls-strip" aria-label="Leaderboard and Spectator Controls">
      <div class="row wrap">
        <label class="inline-field">
          <span>Mission ID</span>
          <input v-model="missionIdInput" class="input" :placeholder="mission.missionId ?? 'active-mission-id'" />
        </label>
        <button type="button" class="btn" :disabled="isReadOnlyJudge" @click="admin.rebuildLeaderboard()">
          Rebuild Leaderboard
        </button>
        <button
          type="button"
          class="btn"
          :disabled="isReadOnlyJudge"
          @click="askConfirm(admin.resultsRevealed ? 'Freeze Leaderboard' : 'Reveal Final Results', () => admin.setResultsReveal(!admin.resultsRevealed))"
        >
          {{ admin.resultsRevealed ? 'Freeze Results' : 'Reveal Results' }}
        </button>
        <button type="button" class="btn" :disabled="isReadOnlyJudge" @click="createSpectatorLink">
          Generate Spectator Token
        </button>
        <button type="button" class="btn" :disabled="isReadOnlyJudge" @click="askConfirm('Reset Rehearsal Mission', resetRehearsal)">
          Reset Rehearsal
        </button>
      </div>
      <p v-if="admin.spectatorToken" class="spec-token">
        Spectator URL:
        <RouterLink :to="`/spectator?token=${encodeURIComponent(admin.spectatorToken)}`">
          /spectator?token={{ admin.spectatorToken }}
        </RouterLink>
      </p>
    </section>

    <div v-if="pendingConfirm" class="confirm-dialog card" role="alertdialog" aria-label="Confirm Organizer Action">
      <p>Confirm action: <strong>{{ pendingConfirm.label }}</strong>?</p>
      <div class="row">
        <button type="button" class="btn btn-primary" @click="runConfirmed">Confirm</button>
        <button type="button" class="btn" @click="pendingConfirm = null">Cancel</button>
      </div>
    </div>

    <nav class="tabs" aria-label="Console Sections">
      <button type="button" class="tab" :class="{ active: activeTab === 'progress' }" @click="activeTab = 'progress'">
        Live Progress
      </button>
      <button type="button" class="tab" :class="{ active: activeTab === 'submissions' }" @click="activeTab = 'submissions'">
        Submissions
      </button>
      <button type="button" class="tab" :class="{ active: activeTab === 'analytics' }" @click="activeTab = 'analytics'">
        Analytics
      </button>
      <button type="button" class="tab" :class="{ active: activeTab === 'people' }" @click="activeTab = 'people'">
        Users, Teams &amp; CSV
      </button>
      <button type="button" class="tab" :class="{ active: activeTab === 'content' }" @click="activeTab = 'content'">
        Content Editor
      </button>
      <button type="button" class="tab" :class="{ active: activeTab === 'security' }" @click="activeTab = 'security'">
        Security, Audit &amp; Exports
      </button>
    </nav>

    <p v-if="admin.error" class="err-text" role="alert">{{ admin.error }}</p>

    <section v-if="activeTab === 'progress'" class="card stack">
      <VirtualTable
        :columns="['Team', 'Status', 'Stage', 'Solved', 'Hints', 'Score', 'Online', 'Replay']"
        :rows="
          admin.progress.map((t) => [
            t.teamName,
            t.status,
            t.currentStagePosition,
            t.solvedCount,
            t.hintsUsed,
            t.finalScore,
            t.onlineCount,
            t.teamId,
          ])
        "
      />
      <div v-if="admin.progress.length" class="row wrap">
        <RouterLink
          v-for="t in admin.progress.slice(0, 10)"
          :key="t.teamId"
          class="btn btn-sm"
          :to="`/replay/${encodeURIComponent(t.teamId)}`"
        >
          Replay: {{ t.teamName }}
        </RouterLink>
      </div>
    </section>

    <section v-else-if="activeTab === 'submissions'" class="card stack">
      <div class="row">
        <input v-model.number="subStageFilter" type="number" min="1" max="5" class="input small" placeholder="Stage #" />
        <button type="button" class="btn" @click="admin.fetchSubmissions({ stage: subStageFilter })">
          Filter Submissions
        </button>
      </div>
      <VirtualTable
        :columns="['Time', 'Team', 'Stage', 'Correct', 'Points Δ']"
        :rows="
          admin.submissions.map((s) => [
            s.createdAt,
            s.teamName ?? s.teamId,
            s.stagePosition,
            s.isCorrect ? 'YES' : 'NO',
            s.pointsDelta,
          ])
        "
      />
    </section>

    <AdminAnalyticsPanel v-else-if="activeTab === 'analytics'" :stages="admin.analytics" />
    <AdminPeopleAndCsv v-else-if="activeTab === 'people'" :readonly="isReadOnlyJudge" />
    <AdminContentEditor v-else-if="activeTab === 'content'" :mission-id="effectiveMissionId" :readonly="isReadOnlyJudge" />
    <AdminSecurityAuditPanel v-else :readonly="isReadOnlyJudge" />
  </main>
</template>

<style scoped>
.page-wrap { max-width: 1200px; margin: 0 auto; padding: var(--space-5); display: flex; flex-direction: column; gap: var(--space-4); }
.admin-header { display: flex; justify-content: space-between; align-items: flex-start; gap: var(--space-3); flex-wrap: wrap; }
.action-row, .row { display: flex; gap: var(--space-2); align-items: center; }
.wrap { flex-wrap: wrap; }
.stack { display: flex; flex-direction: column; gap: var(--space-3); }
.judge-badge {
  display: inline-block;
  background: var(--bg-elevated);
  border: 1px solid var(--status-partial);
  color: var(--status-partial);
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  margin: var(--space-1) 0 0;
}
.controls-strip { display: flex; flex-direction: column; gap: var(--space-2); }
.inline-field { display: flex; align-items: center; gap: var(--space-2); font-size: var(--text-xs); color: var(--text-secondary); }
.spec-token { margin: 0; font-size: var(--text-xs); font-family: var(--font-mono); }
.confirm-dialog { border: 1px solid var(--status-partial); display: flex; justify-content: space-between; align-items: center; }
.tabs { display: flex; gap: var(--space-2); flex-wrap: wrap; border-bottom: 1px solid var(--border-subtle); padding-bottom: var(--space-2); }
.tab {
  background: var(--bg-surface);
  color: var(--text-secondary);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  cursor: pointer;
}
.tab.active {
  background: var(--accent-primary);
  color: var(--text-inverse);
  border-color: var(--accent-primary);
}
.small { width: 110px; }
.btn-sm { padding: var(--space-1) var(--space-2); font-size: var(--text-xs); }
.err-text { color: var(--status-failed); }
</style>
