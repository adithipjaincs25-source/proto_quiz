import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { apiClient, ApiClientError } from '@/api/client';
import type { ApiPaths } from '@/api/generated';
import { realtimeService } from '@/services/realtime';

export type UserProfile = ApiPaths['/me']['GET']['response']['user'];

export const useAuthStore = defineStore('auth', () => {
  const user = ref<UserProfile | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);
  const mfaToken = ref<string | null>(null);

  const isAuthenticated = computed(() => user.value !== null);
  const isOrganizerOrAdmin = computed(
    () => user.value?.role === 'organizer' || user.value?.role === 'admin',
  );

  async function fetchMe(): Promise<UserProfile | null> {
    loading.value = true;
    error.value = null;
    try {
      const res = await apiClient.request('/me', 'GET', { maxRetries: 1 });
      user.value = res.user;
      realtimeService.connect();
      return res.user;
    } catch (err) {
      user.value = null;
      if (err instanceof ApiClientError && err.status !== 401) {
        error.value = err.message;
      }
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function login(email: string, password: string): Promise<'ok' | '2fa' | 'error'> {
    loading.value = true;
    error.value = null;
    try {
      const res = await apiClient.request('/auth/login', 'POST', {
        body: { email, password },
      });
      if ('requires2fa' in res && res.requires2fa) {
        mfaToken.value = res.mfaToken;
        return '2fa';
      }
      if ('user' in res) {
        user.value = res.user;
        await apiClient.ensureCsrfToken();
        realtimeService.connect();
      }
      return 'ok';
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Login failed';
      return 'error';
    } finally {
      loading.value = false;
    }
  }

  async function complete2fa(codeOrRecovery: { code?: string; recoveryCode?: string }): Promise<boolean> {
    if (!mfaToken.value) return false;
    loading.value = true;
    error.value = null;
    try {
      const res = await apiClient.request('/auth/2fa/login', 'POST', {
        body: { mfaToken: mfaToken.value, ...codeOrRecovery },
      });
      user.value = res.user;
      mfaToken.value = null;
      await apiClient.ensureCsrfToken();
      realtimeService.connect();
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : '2FA verification failed';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function register(input: {
    email: string;
    rollNo: string;
    displayName: string;
    password: string;
    registrationCode: string;
  }): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      await apiClient.request('/auth/register', 'POST', { body: input });
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Registration failed';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function logout(): Promise<void> {
    try {
      await apiClient.request('/auth/logout', 'POST');
    } finally {
      user.value = null;
      mfaToken.value = null;
      realtimeService.disconnect();
    }
  }

  return {
    user,
    loading,
    error,
    mfaToken,
    isAuthenticated,
    isOrganizerOrAdmin,
    fetchMe,
    login,
    complete2fa,
    register,
    logout,
  };
});
