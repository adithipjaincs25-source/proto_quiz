<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import AiCoachPanel from '@/components/AiCoachPanel.vue';
import AnswerForm from '@/components/AnswerForm.vue';
import BootSequenceBanner from '@/components/BootSequenceBanner.vue';
import EvidenceBoard from '@/components/EvidenceBoard.vue';
import EvidenceViewer from '@/components/EvidenceViewer.vue';
import ExitCodePanel from '@/components/ExitCodePanel.vue';
import HintsPanel from '@/components/HintsPanel.vue';
import InvestigatorTools from '@/components/InvestigatorTools.vue';
import MissionOverlay from '@/components/MissionOverlay.vue';
import MissionTimer from '@/components/MissionTimer.vue';
import SuspectMatrix from '@/components/SuspectMatrix.vue';
import TeamCollabPanel from '@/components/TeamCollabPanel.vue';
import TimelineBuilder from '@/components/TimelineBuilder.vue';
import { realtimeService } from '@/services/realtime';
import { useAuthStore } from '@/stores/auth';
import { useCollabStore } from '@/stores/collab';
import { useMissionStore } from '@/stores/mission';
import { useTeamStore } from '@/stores/team';
import { getActiveOverlay, resolveResumeStagePosition } from '@/utils/overlays';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const teamStore = useTeamStore();
const missionStore = useMissionStore();
const collabStore = useCollabStore();

const selectedPosition = ref(1);
let unsubscribe: (() => void) | null = null;

const activeStage = computed(() =>
  missionStore.progress?.stages.find((s) => s.position === selectedPosition.value) ?? null,
);

const myAgentRole = computed(() => {
  const name = authStore.user?.displayName;
  const member = teamStore.team?.members.find((m) => m.displayName === name);
  return member?.agentRole ?? 'agent1';
});

const partnerOnline = computed(() => {
  const myId = authStore.user?.id;
  const partner = teamStore.presence.find((p) => p.userId !== myId);
  return partner?.online ?? false;
});

const activeOverlay = computed(() =>
  getActiveOverlay({
    missionStatus: missionStore.progress?.mission.status,
    lockdown: missionStore.progress?.mission.lockdown,
    teamStatus: missionStore.progress?.team.status ?? teamStore.team?.status,
    userDisqualified: authStore.user?.disqualified,
  }),
);

async function selectStage(pos: number, withJitter = false) {
  selectedPosition.value = pos;
  await router.replace(`/mission/${pos}`);
  await missionStore.fetchStageEvidence(pos, withJitter);
}

async function onStageSolved() {
  await missionStore.fetchProgress();
  const next = resolveResumeStagePosition(missionStore.progress?.stages ?? []);
  if (next !== selectedPosition.value) {
    await selectStage(next);
  }
}

onMounted(async () => {
  await Promise.all([
    teamStore.fetchMyTeam(),
    teamStore.fetchPresence(),
    missionStore.fetchProgress(),
    missionStore.fetchAnnouncements(),
    collabStore.fetchAll(),
  ]);

  const requested = route.params.stage ? Number(route.params.stage) : undefined;
  const resumePos = resolveResumeStagePosition(missionStore.progress?.stages ?? [], requested);
  await selectStage(resumePos, true);

  unsubscribe = realtimeService.subscribe((ev) => {
    if (ev.type.startsWith('mission.')) {
      void missionStore.fetchProgress();
      void missionStore.fetchAnnouncements();
    } else if (ev.type === 'team.notes_updated') {
      void collabStore.fetchNotes();
    } else if (ev.type === 'team.chat_message') {
      void collabStore.fetchChat();
    } else if (ev.type === 'team.finding_received') {
      collabStore.unreadFindings++;
      void collabStore.fetchFindings();
    } else if (ev.type === 'team.presence_changed') {
      void teamStore.fetchPresence();
    }
  });
});

onUnmounted(() => {
  unsubscribe?.();
});
</script>

<template>
  <main class="mission-shell">
    <MissionOverlay :kind="activeOverlay" />

    <header class="card mission-topbar">
      <div>
        <h1>{{ teamStore.team?.name ?? missionStore.progress?.mission.name ?? 'NexaCorp Mission' }}</h1>
        <p class="muted">
          Score: {{ missionStore.progress?.team.finalScore ?? 0 }}
        </p>
      </div>
      <div class="topbar-meta">
        <span class="badge">{{ myAgentRole.toUpperCase() }}</span>
        <span class="badge" :class="partnerOnline ? 'badge-verified' : ''">
          Partner: {{ partnerOnline ? 'ONLINE' : 'OFFLINE' }}
        </span>
        <span class="badge" :class="realtimeService.mode.value === 'sse' ? 'badge-verified' : 'badge-partial'">
          {{ realtimeService.mode.value.toUpperCase() }}
        </span>
        <MissionTimer
          v-if="missionStore.progress"
          :ends-at="(missionStore.progress.mission.endsAt as string | null)"
          :paused-at="(missionStore.progress.mission.pausedAt as string | null)"
          :offset-ms="missionStore.serverOffsetMs"
          :status="missionStore.progress.mission.status"
        />
      </div>
    </header>

    <div
      v-if="missionStore.announcements.length > 0"
      class="card announce-banner"
      aria-live="polite"
    >
      <strong>Announcement:</strong> {{ missionStore.announcements[0]?.body }}
    </div>

    <nav class="stage-bar" aria-label="Mission stages and exit code">
      <button
        v-for="st in missionStore.progress?.stages ?? []"
        :key="st.id"
        type="button"
        class="btn"
        :class="{ 'btn-primary': st.position === selectedPosition }"
        :disabled="st.status === 'locked'"
        @click="selectStage(st.position)"
      >
        Stage {{ st.position }} ({{ st.status }})
      </button>
      <span
        class="badge"
        :class="missionStore.progress?.exitCodeUnlocked ? 'badge-verified' : ''"
      >
        Exit Code: {{ missionStore.progress?.exitCodeUnlocked ? 'UNLOCKED' : 'LOCKED' }}
      </span>
    </nav>

    <div class="mission-grid">
      <div class="main-col">
        <Transition name="stage-fade" mode="out-in">
          <div :key="selectedPosition" class="main-col">
            <section v-if="activeStage" class="card stage-brief">
              <h2>{{ activeStage.title }}</h2>
              <p>{{ activeStage.objective }}</p>
            </section>

            <section v-if="activeStage?.status === 'locked'" class="card">
              <h3>Stage Locked</h3>
              <p>Solve the previous stage to unlock this evidence.</p>
            </section>

            <template v-else>
              <EvidenceViewer
                :evidence="missionStore.stageEvidence[selectedPosition]"
                :loading="missionStore.loadingEvidence"
                :error="missionStore.error"
                @refresh-urls="missionStore.fetchStageEvidence(selectedPosition)"
              />

              <AnswerForm :stage-position="selectedPosition" @solved="onStageSolved" />
            </template>

            <EvidenceBoard />
            <TimelineBuilder />
            <SuspectMatrix />
            <ExitCodePanel :unlocked="Boolean(missionStore.progress?.exitCodeUnlocked)" />
          </div>
        </Transition>
      </div>

      <div class="side-col">
        <BootSequenceBanner />
        <AiCoachPanel :enabled="missionStore.aiEnabled" :stage-position="selectedPosition" />
        <HintsPanel :stage-position="selectedPosition" />
        <TeamCollabPanel :active-stage-id="activeStage?.id ?? null" />
        <InvestigatorTools />
        <RouterLink class="btn" to="/achievements">Achievements &amp; Certificate</RouterLink>
      </div>
    </div>
  </main>
</template>

<style scoped>
.mission-shell {
  max-width: 1320px;
  margin: 0 auto;
  padding: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.mission-topbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-3);
}

.topbar-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.mission-topbar h1,
.muted {
  margin: 0;
}

.muted {
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.announce-banner {
  border-color: var(--status-info);
}

.stage-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.mission-grid {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: var(--space-4);
}

@media (max-width: 960px) {
  .mission-grid {
    grid-template-columns: 1fr;
  }
}

.main-col,
.side-col {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.stage-brief h2,
.stage-brief p {
  margin: 0 0 var(--space-2);
}

.stage-fade-enter-active,
.stage-fade-leave-active {
  transition: opacity var(--transition-fast);
}

.stage-fade-enter-from,
.stage-fade-leave-to {
  opacity: 0;
}
</style>
