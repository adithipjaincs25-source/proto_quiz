<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useCountdown } from '@/composables/useCountdown';
import { realtimeService } from '@/services/realtime';
import { useMissionStore } from '@/stores/mission';
import { useTeamStore } from '@/stores/team';
import { launchJitterMs } from '@/utils/timer';

const teamStore = useTeamStore();
const missionStore = useMissionStore();
const router = useRouter();

const teamName = ref('');
const inviteCode = ref('');
const swapStatus = ref<string | null>(null);
const copied = ref(false);
let unsubscribe: (() => void) | null = null;

const scheduledStartRef = computed(
  () => (missionStore.publicMission?.scheduledStart as string | null) ?? null,
);
const pausedNullRef = ref<string | null>(null);
const { remainingSeconds: launchRemaining, formatted: launchCountdown } = useCountdown(
  scheduledStartRef,
  pausedNullRef,
);

watch(launchRemaining, async (val) => {
  if (
    val === 0 &&
    missionStore.publicMission?.status === 'scheduled' &&
    teamStore.team?.status === 'ready'
  ) {
    await new Promise((r) => setTimeout(r, launchJitterMs(1500)));
    await router.push('/mission');
  }
});

async function copyInviteCode() {
  if (!teamStore.team) return;
  try {
    await navigator.clipboard.writeText(teamStore.team.inviteCode);
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, 2000);
  } catch {
    // Clipboard unavailable
  }
}

onMounted(async () => {
  const [t] = await Promise.all([teamStore.fetchMyTeam(), missionStore.fetchPublicMission()]);
  if (t && t.status === 'playing') {
    await router.push('/mission');
    return;
  }

  unsubscribe = realtimeService.subscribe(async (ev) => {
    if (ev.type.startsWith('team.')) {
      await teamStore.fetchMyTeam();
    } else if (ev.type === 'mission.live') {
      await new Promise((r) => setTimeout(r, launchJitterMs(1500)));
      await router.push('/mission');
    }
  });
});

onUnmounted(() => {
  unsubscribe?.();
});

async function handleCreate() {
  await teamStore.createTeam(teamName.value);
}

async function handleJoin() {
  await teamStore.joinTeam(inviteCode.value);
}

async function handleSwap() {
  swapStatus.value = await teamStore.swapRoles();
}
</script>

<template>
  <main class="page-wrap">
    <section
      v-if="missionStore.publicMission?.status === 'scheduled' && scheduledStartRef"
      class="card prelaunch-banner"
      aria-live="polite"
    >
      <h2>Pre-Launch Countdown: {{ missionStore.publicMission.name }}</h2>
      <p class="countdown-big">{{ launchCountdown }}</p>
    </section>

    <h1>Team Lobby</h1>
    <p v-if="teamStore.error" class="err-text" role="alert">{{ teamStore.error }}</p>
    <p v-if="teamStore.loading">Loading team…</p>

    <div v-else-if="!teamStore.team" class="lobby-grid">
      <form class="card stack" @submit.prevent="handleCreate">
        <h2>Create a 2-Agent Team</h2>
        <label>
          <span>Team Name</span>
          <input v-model="teamName" class="input" type="text" required minlength="3" maxlength="40" />
        </label>
        <button type="submit" class="btn btn-primary">Create Team</button>
      </form>

      <form class="card stack" @submit.prevent="handleJoin">
        <h2>Join Existing Team</h2>
        <label>
          <span>6-Char Invite Code</span>
          <input v-model="inviteCode" class="input" type="text" required maxlength="6" />
        </label>
        <button type="submit" class="btn btn-primary">Join Team</button>
      </form>
    </div>

    <section v-else class="card stack">
      <header class="lobby-header">
        <div>
          <h2>{{ teamStore.team.name }}</h2>
          <div class="invite-row">
            <span class="muted">Invite Code: <strong>{{ teamStore.team.inviteCode }}</strong></span>
            <button type="button" class="btn" @click="copyInviteCode">
              {{ copied ? 'Copied!' : 'Copy Code' }}
            </button>
          </div>
        </div>
        <span class="badge">{{ teamStore.team.status.toUpperCase() }}</span>
      </header>

      <ul class="member-list">
        <li v-for="m in teamStore.team.members" :key="m.agentRole" class="member-row">
          <span>{{ m.displayName }} ({{ m.agentRole }})</span>
          <span class="badge" :class="m.ready ? 'badge-verified' : ''">
            {{ m.ready ? 'READY' : 'NOT READY' }}
          </span>
        </li>
      </ul>

      <p v-if="swapStatus === 'pending'" role="status">Role swap requested; waiting for partner.</p>

      <div class="action-row">
        <button type="button" class="btn btn-primary" @click="teamStore.toggleReady()">
          Toggle Ready
        </button>
        <button
          type="button"
          class="btn"
          :disabled="teamStore.team.members.length < 2"
          @click="handleSwap"
        >
          Swap Agent Roles
        </button>
        <button type="button" class="btn" @click="teamStore.leaveTeam()">Leave Team</button>
        <router-link to="/tutorial" class="btn">Tutorial Mini-Mission</router-link>
        <router-link to="/2fa" class="btn">2FA Security</router-link>
        <router-link v-if="teamStore.team.status === 'playing'" to="/mission" class="btn btn-primary">
          Enter Mission
        </router-link>
      </div>
    </section>
  </main>
</template>

<style scoped>
.page-wrap {
  max-width: 960px;
  margin: 0 auto;
  padding: var(--space-5);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.prelaunch-banner {
  text-align: center;
  border-color: var(--accent-primary);
}

.countdown-big {
  font-family: var(--font-mono);
  font-size: var(--text-2xl);
  font-weight: 700;
  margin: var(--space-2) 0 0;
}

.lobby-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: var(--space-4);
}

.stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.lobby-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.lobby-header h2,
.muted {
  margin: 0;
}

.invite-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-1);
}

.muted {
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.member-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.member-row {
  display: flex;
  justify-content: space-between;
  padding: var(--space-2) var(--space-3);
  background: var(--bg-elevated);
  border-radius: var(--radius-md);
}

.action-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.err-text {
  color: var(--status-failed);
}
</style>
