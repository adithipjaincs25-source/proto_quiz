<script setup lang="ts">
import type { MissionOverlayKind } from '@/utils/overlays';

defineProps<{
  kind: MissionOverlayKind;
}>();
</script>

<template>
  <div v-if="kind" class="overlay-backdrop" role="dialog" aria-modal="true" aria-live="assertive">
    <div class="card overlay-card">
      <template v-if="kind === 'disqualified'">
        <h2>Team Disqualified</h2>
        <p>Your team has been disqualified. You may view your standings on the Leaderboard.</p>
        <router-link to="/leaderboard" class="btn btn-primary">View Results</router-link>
      </template>

      <template v-else-if="kind === 'ended'">
        <h2>Mission Ended</h2>
        <p>Time has expired and all submissions are locked. View final standings below.</p>
        <router-link to="/leaderboard" class="btn btn-primary">View Leaderboard</router-link>
      </template>

      <template v-else-if="kind === 'lockdown'">
        <h2>Emergency Lockdown Active</h2>
        <p>Organizers have temporarily frozen submissions (423). You can continue reading evidence.</p>
      </template>

      <template v-else-if="kind === 'paused'">
        <h2>Mission Paused</h2>
        <p>The server timer is paused by organizers. Stand by for resume.</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.overlay-backdrop {
  position: fixed;
  inset: 0;
  z-index: 150;
  background: rgba(0, 0, 0, 0.65);
  display: grid;
  place-items: center;
  padding: var(--space-4);
}

.overlay-card {
  max-width: 460px;
  width: 100%;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  border-color: var(--status-partial);
}
</style>
