import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import AiCoachPanel from '../src/components/AiCoachPanel.vue';
import AdminAnalyticsPanel from '../src/components/admin/AdminAnalyticsPanel.vue';
import AdminView from '../src/views/AdminView.vue';
import TutorialView from '../src/views/TutorialView.vue';
import { useAuthStore } from '../src/stores/auth';

vi.mock('../src/api/client', () => ({
  ApiClientError: class ApiClientError extends Error {
    status = 400;
    code = 'ERR';
    requestId?: string;
  },
  apiClient: {
    rawRequest: vi.fn(async (path: string) => {
      if (path === '/admin/progress') return { teams: [] };
      if (path === '/admin/submissions') return { submissions: [] };
      if (path === '/admin/analytics') return { stages: [] };
      if (path === '/admin/users') return { users: [] };
      if (path === '/admin/teams') return { teams: [] };
      if (path === '/admin/flags') return { flags: [] };
      if (path === '/admin/audit') return { logs: [] };
      if (path === '/mission/public') return { mission: { id: 'm1', state: 'live' } };
      return {};
    }),
    request: vi.fn(async () => ({ mission: { id: 'm1', state: 'live' } })),
    downloadBlob: vi.fn(async () => undefined),
  },
}));

describe('F5 admin, AI coach, analytics, and tutorial', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('hides AiCoachPanel completely when backend reports AI disabled', () => {
    const disabledWrapper = mount(AiCoachPanel, {
      props: { enabled: false, stagePosition: 1 },
    });
    expect(disabledWrapper.text()).toBe('');

    const enabledWrapper = mount(AiCoachPanel, {
      props: { enabled: true, stagePosition: 1 },
    });
    expect(enabledWrapper.text()).toContain('AI Investigation Coach');
  });

  it('renders lightweight SVG analytics bars for solve rate, median time, and hints', () => {
    const wrapper = mount(AdminAnalyticsPanel, {
      props: {
        stages: [
          { stagePosition: 1, solveRate: 0.85, medianTimeSec: 360, hintsUsed: 12 },
          { stagePosition: 2, solveRate: 0.5, medianTimeSec: 540, hintsUsed: 24 },
        ],
      },
    });
    expect(wrapper.findAll('svg').length).toBe(3);
    expect(wrapper.text()).toContain('85%');
    expect(wrapper.text()).toContain('6m');
  });

  it('enforces read-only mode in AdminView for judge role', async () => {
    const auth = useAuthStore();
    auth.user = {
      id: 'judge-1',
      email: 'judge@nexacorp.edu',
      displayName: 'Judge',
      rollNo: null,
      role: 'judge',
      mustChangePassword: false,
      totpEnabled: true,
      isActive: true,
      disqualified: false,
      createdAt: new Date().toISOString(),
    };

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/admin', component: AdminView },
        { path: '/2fa', component: { template: '<div />' } },
      ],
    });
    await router.push('/admin');
    await router.isReady();

    const wrapper = mount(AdminView, {
      global: { plugins: [router] },
    });
    expect(wrapper.text()).toContain('Judge Mode — Read-Only Access');
    expect(wrapper.text()).not.toContain('Emergency Lockdown');
  });

  it('validates the interactive TutorialView clock offset and Base64 puzzle', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/tutorial', component: TutorialView },
        { path: '/lobby', component: { template: '<div />' } },
      ],
    });
    await router.push('/tutorial');
    await router.isReady();

    const wrapper = mount(TutorialView, {
      global: { plugins: [router] },
    });
    const inputs = wrapper.findAll('input');
    await inputs[0]!.setValue('09:10');
    await inputs[1]!.setValue('STAGE0_OK');
    await wrapper.find('form').trigger('submit.prevent');

    expect(wrapper.text()).toContain('Tutorial complete!');
  });
});
