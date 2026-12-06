import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAppRouter } from '@/router';
import { useAuthStore } from '@/stores/auth';

describe('router role, mustChangePassword, and 404 guards', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('redirects unauthenticated users to /login', async () => {
    const router = createAppRouter(true);
    const auth = useAuthStore();
    auth.fetchMe = async () => null;

    await router.push('/lobby');
    await router.isReady();
    expect(router.currentRoute.value.path).toBe('/login');
  });

  it('blocks participant from /admin and redirects to /lobby', async () => {
    const router = createAppRouter(true);
    const auth = useAuthStore();
    auth.user = {
      id: 'u1',
      email: 'p@nexacorp.edu',
      displayName: 'Agent 1',
      rollNo: '22CS001',
      role: 'participant',
      totpEnabled: false,
      mustChangePassword: false,
      isActive: true,
      disqualified: false,
      createdAt: new Date().toISOString(),
    };

    await router.push('/admin');
    await router.isReady();
    expect(router.currentRoute.value.path).toBe('/lobby');
  });

  it('allows judge to access /admin and enforces mustChangePassword', async () => {
    const router = createAppRouter(true);
    const auth = useAuthStore();
    auth.user = {
      id: 'u2',
      email: 'j@nexacorp.edu',
      displayName: 'Judge',
      rollNo: null,
      role: 'judge',
      totpEnabled: false,
      mustChangePassword: true,
      isActive: true,
      disqualified: false,
      createdAt: new Date().toISOString(),
    };

    await router.push('/admin');
    await router.isReady();
    expect(router.currentRoute.value.path).toBe('/change-password');

    auth.user.mustChangePassword = false;
    await router.push('/admin');
    expect(router.currentRoute.value.path).toBe('/admin');
  });

  it('routes unknown paths to 404 NotFoundView', async () => {
    const router = createAppRouter(true);
    await router.push('/does-not-exist');
    await router.isReady();
    expect(router.currentRoute.value.name).toBe('not-found');
  });
});
