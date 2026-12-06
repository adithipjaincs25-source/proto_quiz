import { createMemoryHistory, createRouter, createWebHistory, type RouteLocationNormalized } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

export type AppRole = 'participant' | 'organizer' | 'admin' | 'judge';

export function createAppRouter(memory = false) {
  const router = createRouter({
    history: memory ? createMemoryHistory() : createWebHistory('/r2/'),
    routes: [
      { path: '/', redirect: '/lobby' },
      { path: '/login', component: () => import('@/views/LoginView.vue') },
      { path: '/register', component: () => import('@/views/RegisterView.vue') },
      {
        path: '/change-password',
        meta: { requiresAuth: true, allowMustChangePassword: true },
        component: () => import('@/views/ChangePasswordView.vue'),
      },
      {
        path: '/lobby',
        meta: { requiresAuth: true, roles: ['participant'] as AppRole[] },
        component: () => import('@/views/LobbyView.vue'),
      },
      {
        path: '/mission/:stage?',
        meta: { requiresAuth: true, roles: ['participant'] as AppRole[] },
        component: () => import('@/views/MissionView.vue'),
      },
      {
        path: '/leaderboard',
        meta: { requiresAuth: true },
        component: () => import('@/views/LeaderboardView.vue'),
      },
      {
        path: '/admin',
        meta: { requiresAuth: true, roles: ['organizer', 'admin', 'judge'] as AppRole[] },
        component: () => import('@/views/AdminView.vue'),
      },
      {
        path: '/replay/:teamId',
        meta: { requiresAuth: true, roles: ['organizer', 'admin', 'judge'] as AppRole[] },
        component: () => import('@/views/ReplayView.vue'),
      },
      {
        path: '/2fa',
        meta: { requiresAuth: true },
        component: () => import('@/views/TwoFactorEnrollView.vue'),
      },
      {
        path: '/achievements',
        meta: { requiresAuth: true, roles: ['participant'] as AppRole[] },
        component: () => import('@/views/AchievementsView.vue'),
      },
      {
        path: '/spectator',
        component: () => import('@/views/SpectatorView.vue'),
      },
      {
        path: '/tutorial',
        component: () => import('@/views/TutorialView.vue'),
      },
      {
        path: '/walkthrough',
        component: () => import('@/views/WalkthroughView.vue'),
      },
      {
        path: '/error',
        component: () => import('@/views/ErrorView.vue'),
      },
      {
        path: '/:pathMatch(.*)*',
        name: 'not-found',
        component: () => import('@/views/NotFoundView.vue'),
      },
    ],
  });

  router.beforeEach(async (to: RouteLocationNormalized) => {
    const auth = useAuthStore();
    if (!auth.user && to.meta.requiresAuth) {
      await auth.fetchMe();
    }
    if (to.meta.requiresAuth && !auth.isAuthenticated) {
      return '/login';
    }
    if (
      auth.user?.mustChangePassword &&
      !to.meta.allowMustChangePassword &&
      to.path !== '/login'
    ) {
      return '/change-password';
    }
    const allowedRoles = to.meta.roles as AppRole[] | undefined;
    if (allowedRoles && auth.user && !allowedRoles.includes(auth.user.role)) {
      return auth.isOrganizerOrAdmin ? '/admin' : '/lobby';
    }
    return true;
  });

  return router;
}

const router = createAppRouter();
export default router;
