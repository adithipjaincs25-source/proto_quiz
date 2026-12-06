<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink } from 'vue-router';
import { applyClockOffset, decodeBase64 } from '@/utils/tools';

const answerTime = ref('');
const answerToken = ref('');
const feedback = ref<string | null>(null);
const passed = ref(false);

const sampleBase64 = 'U1RBR0UwX09L'; // STAGE0_OK

function checkTutorial() {
  const expectedTime = applyClockOffset('09:16', -6); // Server is +6 min fast
  let decoded = '';
  try {
    decoded = decodeBase64(sampleBase64);
  } catch {
    decoded = '';
  }

  if (answerTime.value.trim() === expectedTime && answerToken.value.trim().toUpperCase() === decoded) {
    passed.value = true;
    feedback.value = 'Tutorial complete! You corrected the +6m server clock and decoded the Base64 token.';
  } else {
    passed.value = false;
    feedback.value = 'Not quite — remember: Server clock is +6 min fast (subtract 6 min), and decode U1RBR0UwX09L.';
  }
}
</script>

<template>
  <main class="page-wrap">
    <section class="card stack">
      <h1>Tutorial Mini-Mission</h1>
      <p>
        Practice before the live 45-minute investigation. Solve both checks below using your investigator rules:
      </p>
      <ol class="clue-list">
        <li>
          <strong>Clock Offset:</strong> A server log shows <code>09:16</code>. Server clocks run
          <code>+6 min</code> fast. What is the true time (<code>HH:MM</code>)?
        </li>
        <li>
          <strong>Encoded Note:</strong> Decode Base64 string <code>{{ sampleBase64 }}</code>.
        </li>
      </ol>

      <form class="stack" @submit.prevent="checkTutorial">
        <label class="field">
          <span>Corrected Time (HH:MM)</span>
          <input v-model="answerTime" class="input" placeholder="09:10" required />
        </label>
        <label class="field">
          <span>Decoded Token</span>
          <input v-model="answerToken" class="input" placeholder="STAGE0_..." required />
        </label>
        <div class="row">
          <button type="submit" class="btn btn-primary">Verify Practice</button>
          <RouterLink class="btn" to="/lobby">Back to Lobby</RouterLink>
        </div>
      </form>

      <p v-if="feedback" :class="passed ? 'ok' : 'err'" role="status">{{ feedback }}</p>
    </section>
  </main>
</template>

<style scoped>
.page-wrap { max-width: 720px; margin: 0 auto; padding: var(--space-5); }
.stack { display: flex; flex-direction: column; gap: var(--space-3); }
.row { display: flex; gap: var(--space-2); }
.field { display: flex; flex-direction: column; gap: var(--space-1); font-size: var(--text-sm); }
.clue-list { margin: 0; padding-left: var(--space-5); display: flex; flex-direction: column; gap: var(--space-2); }
.ok { color: var(--status-verified); font-weight: 600; }
.err { color: var(--status-partial); }
</style>
