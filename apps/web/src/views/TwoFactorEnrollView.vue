<script setup lang="ts">
import { ref } from 'vue';
import { apiClient } from '@/api/client';
import { useToastStore } from '@/stores/toast';

const toast = useToastStore();

const enrolling = ref(false);
const secret = ref<string | null>(null);
const otpauthUrl = ref<string | null>(null);
const recoveryCodes = ref<string[]>([]);
const code = ref('');
const verified = ref(false);
const error = ref<string | null>(null);

async function startEnroll() {
  enrolling.value = true;
  error.value = null;
  try {
    const res = await apiClient.rawRequest<{
      secret: string;
      otpauthUrl: string;
      recoveryCodes?: string[];
    }>('/auth/2fa/enroll', 'POST');
    secret.value = res.secret;
    otpauthUrl.value = res.otpauthUrl;
    recoveryCodes.value = res.recoveryCodes ?? [];
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to start 2FA enrollment';
  } finally {
    enrolling.value = false;
  }
}

async function verifyEnrollment() {
  error.value = null;
  try {
    await apiClient.rawRequest('/auth/2fa/verify', 'POST', {
      body: { code: code.value.trim() },
    });
    verified.value = true;
    code.value = '';
    toast.push({ message: 'Two-factor authentication enabled', kind: 'success' });
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Invalid verification code';
  }
}
</script>

<template>
  <main class="page-wrap">
    <section class="card stack">
      <h1>Two-Factor Authentication (TOTP)</h1>
      <p class="muted">
        Required for organizer and admin accounts. Add the secret to your authenticator app, then verify with a 6-digit code.
      </p>

      <div v-if="!secret">
        <button type="button" class="btn btn-primary" :disabled="enrolling" @click="startEnroll">
          {{ enrolling ? 'Generating Secret…' : 'Begin 2FA Enrollment' }}
        </button>
      </div>

      <div v-else class="stack">
        <div class="secret-box">
          <div>
            <strong>Secret Key:</strong>
            <code class="mono">{{ secret }}</code>
          </div>
          <div v-if="otpauthUrl" class="uri-line">
            <strong>OTPAuth URI:</strong>
            <code class="mono">{{ otpauthUrl }}</code>
          </div>
        </div>

        <div v-if="recoveryCodes.length" class="recovery-box">
          <strong>Save these one-time recovery codes offline:</strong>
          <ul>
            <li v-for="rc in recoveryCodes" :key="rc" class="mono">{{ rc }}</li>
          </ul>
        </div>

        <form v-if="!verified" class="row" @submit.prevent="verifyEnrollment">
          <input
            v-model="code"
            inputmode="numeric"
            pattern="[0-9]{6}"
            maxlength="6"
            class="input"
            placeholder="6-digit TOTP code"
            aria-label="6-digit TOTP code"
            required
          />
          <button type="submit" class="btn btn-primary">Verify &amp; Activate</button>
        </form>

        <p v-else class="ok" role="status">2FA is active on your account.</p>
      </div>

      <p v-if="error" class="err" role="alert">{{ error }}</p>
    </section>
  </main>
</template>

<style scoped>
.page-wrap { max-width: 680px; margin: 0 auto; padding: var(--space-5); }
.stack { display: flex; flex-direction: column; gap: var(--space-3); }
.row { display: flex; gap: var(--space-2); align-items: center; }
.secret-box, .recovery-box {
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  padding: var(--space-3);
}
.uri-line { margin-top: var(--space-2); word-break: break-all; }
.mono { font-family: var(--font-mono); font-size: var(--text-sm); }
.muted { color: var(--text-secondary); margin: 0; }
.ok { color: var(--status-verified); font-weight: 600; }
.err { color: var(--status-failed); }
</style>
