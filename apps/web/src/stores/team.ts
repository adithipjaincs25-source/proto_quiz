import { defineStore } from 'pinia';
import { ref } from 'vue';
import { apiClient, ApiClientError } from '@/api/client';
import type { ApiPaths } from '@/api/generated';

export type TeamView = ApiPaths['/teams/me']['GET']['response']['team'];
export type PresenceMember = ApiPaths['/team/presence']['GET']['response']['members'][number];

export const useTeamStore = defineStore('team', () => {
  const team = ref<TeamView | null>(null);
  const presence = ref<PresenceMember[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function fetchMyTeam(): Promise<TeamView | null> {
    loading.value = true;
    error.value = null;
    try {
      const res = await apiClient.request('/teams/me', 'GET');
      team.value = res.team;
      return res.team;
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'NOT_IN_TEAM') {
        team.value = null;
        return null;
      }
      error.value = err instanceof Error ? err.message : 'Failed to load team';
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function createTeam(name: string): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      const res = await apiClient.request('/teams', 'POST', { body: { name } });
      team.value = res.team;
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to create team';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function joinTeam(code: string): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      const res = await apiClient.request('/teams/join', 'POST', { body: { code } });
      team.value = res.team;
      return true;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to join team';
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function toggleReady(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const res = await apiClient.request('/teams/me/ready', 'POST');
      team.value = res.team;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to toggle ready';
    } finally {
      loading.value = false;
    }
  }

  async function swapRoles(): Promise<'pending' | 'swapped' | null> {
    loading.value = true;
    error.value = null;
    try {
      const res = await apiClient.request('/teams/me/swap-roles', 'POST');
      team.value = res.team;
      return res.status;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to swap roles';
      return null;
    } finally {
      loading.value = false;
    }
  }

  async function leaveTeam(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      await apiClient.request('/teams/leave', 'POST');
      team.value = null;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to leave team';
    } finally {
      loading.value = false;
    }
  }

  async function fetchPresence(): Promise<void> {
    try {
      const res = await apiClient.request('/team/presence', 'GET');
      presence.value = res.members;
    } catch {
      // Non-fatal
    }
  }

  return {
    team,
    presence,
    loading,
    error,
    fetchMyTeam,
    createTeam,
    joinTeam,
    toggleReady,
    swapRoles,
    leaveTeam,
    fetchPresence,
  };
});
