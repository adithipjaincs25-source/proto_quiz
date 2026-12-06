<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { apiClient } from '@/api/client';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();

const currentPassword = ref('');
const newPassword = ref('');
const loading = ref(false);
const error = ref<string | null>(null);

async function onSubmit() {
  loading.value = true;
  error.value = null;
  const cur = currentPassword.value;
  const next = newPassword.value;
  currentPassword.value = '';
  newPassword.value = '';

  try {
    await apiClient.request('/auth/change-password', 'POST', {
      body: { currentPassword: cur, newPassword: next },
    });
    await auth.logout();
    await router.push('/login');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Password change failed';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <main class="auth-wrap">
    <form class="card auth-card" @submit.prevent="onSubmit">
      <h1>Change Password Required</h1>
      <p class="muted">You must set a new password before continuing.</p>
      <p v-if="error" class="err-text" role="alert">{{ error }}</p>

      <label>
        <span>Current Password</span>
        <input v-model="currentPassword" class="input" type="password" required />
      </label>
      <label>
        <span>New Password (min 10 chars)</span>
        <input v-model="newPassword" class="input" type="password" required minlength="10" />
      </label>

      <button type="submit" class="btn btn-primary" :disabled="loading">
        {{ loading ? 'Updating…' : 'Update Password' }}
      </button>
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

.auth-card h1,
.muted {
  margin: 0;
}

.muted {
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.err-text {
  color: var(--status-failed);
}
</style>
