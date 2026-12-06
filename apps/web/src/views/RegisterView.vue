<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();

const email = ref('');
const rollNo = ref('');
const displayName = ref('');
const password = ref('');
const registrationCode = ref('');
const created = ref(false);

async function onSubmit() {
  const ok = await auth.register({
    email: email.value,
    rollNo: rollNo.value,
    displayName: displayName.value,
    password: password.value,
    registrationCode: registrationCode.value,
  });
  if (ok) {
    created.value = true;
    setTimeout(() => void router.push('/login'), 1000);
  }
}
</script>

<template>
  <main class="auth-wrap">
    <form class="card auth-card" @submit.prevent="onSubmit">
      <h1>Register Agent Account</h1>
      <p v-if="auth.error" class="err-text" role="alert">{{ auth.error }}</p>
      <p v-if="created" class="ok-text" role="status">Account created. Redirecting to login…</p>

      <label>
        <span>Email</span>
        <input v-model="email" class="input" type="email" required />
      </label>
      <label>
        <span>Roll Number</span>
        <input v-model="rollNo" class="input" type="text" required />
      </label>
      <label>
        <span>Display Name</span>
        <input v-model="displayName" class="input" type="text" required minlength="2" />
      </label>
      <label>
        <span>Password (min 10 chars)</span>
        <input v-model="password" class="input" type="password" required minlength="10" />
      </label>
      <label>
        <span>Event Registration Code</span>
        <input v-model="registrationCode" class="input" type="text" required />
      </label>

      <div class="turnstile-placeholder" aria-label="Bot verification widget placeholder">
        Cloudflare Turnstile Verification (configured in production)
      </div>

      <button type="submit" class="btn btn-primary" :disabled="auth.loading">
        {{ auth.loading ? 'Creating…' : 'Create Account' }}
      </button>
      <router-link to="/login" class="link-muted">Already registered? Sign in</router-link>
    </form>
  </main>
</template>

<style scoped>
.auth-wrap {
  min-height: 80vh;
  display: grid;
  place-items: center;
  padding: var(--space-4);
}

.auth-card {
  width: 100%;
  max-width: 420px;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.auth-card h1 {
  margin: 0;
  font-size: var(--text-xl);
}

.err-text {
  color: var(--status-failed);
  margin: 0;
}

.ok-text {
  color: var(--status-verified);
  margin: 0;
}

.link-muted {
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.turnstile-placeholder {
  padding: var(--space-3);
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-md);
  color: var(--text-muted);
  font-size: var(--text-xs);
  text-align: center;
}
</style>
