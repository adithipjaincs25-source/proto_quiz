<script setup lang="ts">
import { ref } from 'vue';
import { soundEnabled, playTone } from '@/utils/sound';

const visible = ref(true);

function toggleSound() {
  soundEnabled.value = !soundEnabled.value;
  if (soundEnabled.value) playTone('unlock');
}
</script>

<template>
  <div v-if="visible" class="boot-banner" role="region" aria-label="Mission Terminal Status">
    <div class="boot-line">
      <span class="prompt">[NEXACORP-OS v2.0]</span>
      <span>SECURE CO-OP UPLINK ESTABLISHED · AUDIT STREAM ACTIVE</span>
    </div>
    <div class="boot-actions">
      <button type="button" class="btn btn-sm" @click="toggleSound">
        Sound: {{ soundEnabled ? 'ON' : 'OFF' }}
      </button>
      <button type="button" class="btn btn-sm" aria-label="Dismiss boot banner" @click="visible = false">
        Hide
      </button>
    </div>
  </div>
</template>

<style scoped>
.boot-banner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  animation: bootFade 350ms ease-out;
}
.boot-line { display: flex; gap: var(--space-2); align-items: center; flex-wrap: wrap; }
.prompt { color: var(--status-verified); font-weight: 700; }
.boot-actions { display: flex; gap: var(--space-2); }
.btn-sm { padding: var(--space-1) var(--space-2); font-size: var(--text-xs); }
@keyframes bootFade {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) {
  .boot-banner { animation: none; }
}
</style>
