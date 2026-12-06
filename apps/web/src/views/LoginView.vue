<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();

const email = ref('');
const password = ref('');
const totpCode = ref('');
const step2 = ref(false);

async function onSubmit() {
  if (!step2.value) {
    const pw = password.value;
    password.value = '';
    const res = await auth.login(email.value, pw);
    if (res === '2fa') {
      step2.value = true;
    } else if (res === 'ok') {
      await router.push(auth.isOrganizerOrAdmin ? '/admin' : '/lobby');
    }
  } else {
    const ok = await auth.complete2fa({ code: totpCode.value });
    if (ok) {
      await router.push(auth.isOrganizerOrAdmin ? '/admin' : '/lobby');
    }
  }
}
</script>

<template>
  <main class="auth-wrap">
    <form class="card auth-card" @submit.prevent="onSubmit">
      <h1>NexaCorp Round 2 Login</h1>
      <p v-if="auth.error" class="err-text" role="alert">{{ auth.error }}</p>

      <template v-if="!step2">
        <label>
          <span>Email</span>
          <input v-model="email" class="input" type="email" required autocomplete="email" />
        </label>
        <label>
          <span>Password</span>
          <input
            v-model="password"
            class="input"
            type="password"
            required
            autocomplete="current-password"
          />
        </label>
      </template>

      <template v-else>
        <label>
          <span>6-Digit Authenticator Code</span>
          <input v-model="totpCode" class="input" type="text" pattern="\d{6}" required />
        </label>
      </template>

      <button type="submit" class="btn btn-primary" :disabled="auth.loading">
        {{ auth.loading ? 'Signing in…' : step2 ? 'Verify 2FA' : 'Sign In' }}
      </button>
      <router-link to="/register" class="link-muted">Need an account? Register</router-link>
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
  gap: var(--space-4);
}

.auth-card h1 {
  margin: 0;
  font-size: var(--text-xl);
}

.err-text {
  color: var(--status-failed);
  margin: 0;
}

.link-muted {
  color: var(--text-secondary);
  font-size: var(--text-sm);
}
</style>
