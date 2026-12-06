<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import ErrorBoundary from '@/components/ErrorBoundary.vue';
import OfflineBanner from '@/components/OfflineBanner.vue';
import ToastContainer from '@/components/ToastContainer.vue';
import { useAuthStore } from '@/stores/auth';
import { useTimeStore } from '@/stores/time';
import { applyTheme } from '@/styles/theme';

const auth = useAuthStore();
const timeStore = useTimeStore();
applyTheme('dark');

onMounted(() => {
  timeStore.startAutoSync();
});

onUnmounted(() => {
  timeStore.stopAutoSync();
});
</script>

<template>
  <a href="#main-content" class="skip-link">Skip to main content</a>
  <OfflineBanner />
  <header class="app-nav">
    <nav aria-label="Primary navigation" class="nav-inner">
      <span class="brand">NEXACORP R2</span>
      <div class="nav-links">
        <a href="/login.html">R1: Quiz</a>
        <a href="/admin.html">R1: Admin</a>
        <router-link v-if="auth.isAuthenticated && auth.user?.role === 'participant'" to="/lobby">
          Lobby
        </router-link>
        <router-link v-if="auth.isAuthenticated && auth.user?.role === 'participant'" to="/mission">
          Mission
        </router-link>
        <router-link v-if="auth.isAuthenticated" to="/leaderboard">Leaderboard</router-link>
        <router-link v-if="auth.isOrganizerOrAdmin || auth.user?.role === 'judge'" to="/admin">
          Admin
        </router-link>
        <router-link to="/walkthrough">Walkthrough</router-link>
        <button v-if="auth.isAuthenticated" type="button" class="btn" @click="auth.logout()">
          Logout
        </button>
        <router-link v-else to="/login">Login</router-link>
      </div>
    </nav>
  </header>
  <div id="main-content">
    <ErrorBoundary>
      <router-view />
    </ErrorBoundary>
  </div>
  <ToastContainer />
</template>

<style scoped>
.app-nav {
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  padding: var(--space-3) var(--space-4);
}

.nav-inner {
  max-width: 1320px;
  margin: 0 auto;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-4);
}

.brand {
  font-family: var(--font-mono);
  font-weight: 700;
  color: var(--text-primary);
}

.nav-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-4);
}

.nav-links a {
  color: var(--text-secondary);
  text-decoration: none;
  font-size: var(--text-sm);
}

.nav-links a.router-link-active {
  color: var(--text-primary);
  font-weight: 600;
}
</style>
