import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { ApiClient } from '@/api/client';
import AnswerForm, { type AnswerFieldDef } from '@/components/AnswerForm.vue';
import EvidenceViewer from '@/components/EvidenceViewer.vue';

describe('AnswerForm schema rendering, idempotency reuse, and cooldown UI', () => {
  const fields: AnswerFieldDef[] = [
    { key: 'ip', label: 'Attacker IP', points: 50, matchType: 'exact', position: 0 },
    { key: 'shortlist', label: 'Shortlist', points: 100, matchType: 'set', position: 1 },
  ];

  it('renders fields from schema, reuses idempotencyKey on 429 retry, and shows cooldown', async () => {
    const seenKeys: string[] = [];
    let attempt = 0;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/csrf')) {
        return new Response(JSON.stringify({ csrfToken: 'csrf-tok-1234567890' }), { status: 200 });
      }
      if (url.endsWith('/stages/2/submit')) {
        attempt++;
        const body = JSON.parse(String(init?.body)) as { idempotencyKey: string };
        seenKeys.push(body.idempotencyKey);

        if (attempt === 1) {
          return new Response(
            JSON.stringify({
              error: {
                code: 'RATE_LIMITED',
                message: 'Too fast',
                details: { retryAfterSeconds: 5 },
              },
            }),
            { status: 429, headers: { 'content-type': 'application/json' } },
          );
        }

        return new Response(
          JSON.stringify({
            isCorrect: true,
            correctFields: ['ip', 'shortlist'],
            pointsDelta: 150,
            attemptsRemaining: 4,
            stageSolved: true,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 200 });
    };

    const client = new ApiClient('/api', fakeFetch);
    const wrapper = mount(AnswerForm, {
      props: { stagePosition: 2, fields, client },
    });

    expect(wrapper.find('#ans-ip').exists()).toBe(true);
    expect(wrapper.find('#ans-shortlist').exists()).toBe(true);

    await wrapper.find('#ans-ip').setValue('203.0.113.91');
    await wrapper.find('#ans-shortlist').setValue('Raj, Meera, Zara');

    // First submit -> 429 with 5s cooldown
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(wrapper.text()).toContain('Cooldown: wait 5s');
    const submitBtn = wrapper.find('button[type="submit"]');
    expect((submitBtn.element as HTMLButtonElement).disabled).toBe(true);

    // Clear cooldown manually to simulate timer expiry and retry
    (wrapper.vm as unknown as { cooldownSeconds: number }).cooldownSeconds = 0;
    await flushPromises();

    await wrapper.find('form').trigger('submit');
    await flushPromises();

    // Same idempotency key was reused across retry, then rotated after success!
    expect(seenKeys).toHaveLength(2);
    expect(seenKeys[0]).toBe(seenKeys[1]);
    expect(wrapper.text()).toContain('+150');
  });
});

describe('EvidenceViewer XSS safety across all renderers', () => {
  it('renders script/HTML payloads strictly as escaped text with zero injected DOM nodes', () => {
    const xssPayload = '<script>alert(1)</script><img src=x onerror=alert(1)>';

    const wrapper = mount(EvidenceViewer, {
      props: {
        loading: false,
        error: null,
        evidence: {
          stagePosition: 3,
          contentVersion: 1,
          items: [
            {
              id: 'ev-1',
              kind: 'table',
              title: xssPayload,
              roleVisibility: 'both',
              integrity: 'verified',
              clockNotice: xssPayload,
              position: 0,
              body: {
                columns: ['Col1'],
                rows: [[xssPayload]],
              },
            },
            {
              id: 'ev-2',
              kind: 'email',
              title: 'Email',
              roleVisibility: 'both',
              integrity: 'partial',
              clockNotice: null,
              position: 1,
              body: {
                emails: [
                  {
                    id: 'E-1',
                    from: `attacker@${xssPayload}`,
                    replyTo: xssPayload,
                    relay: xssPayload,
                    subject: xssPayload,
                    attachment: xssPayload,
                    attachmentHash: xssPayload,
                    body: xssPayload,
                  },
                ],
              },
            },
            {
              id: 'ev-3',
              kind: 'chat',
              title: 'Chat',
              roleVisibility: 'both',
              integrity: 'failed',
              clockNotice: null,
              position: 2,
              body: {
                gatewayNote: xssPayload,
                messages: [{ id: 'M-1', sender: xssPayload, text: xssPayload }],
                statement: xssPayload,
              },
            },
            {
              id: 'ev-4',
              kind: 'note',
              title: 'Note',
              roleVisibility: 'both',
              integrity: 'none',
              clockNotice: null,
              position: 3,
              body: { text: xssPayload },
            },
          ],
        },
      },
    });

    expect(wrapper.element.querySelectorAll('script')).toHaveLength(0);
    expect(wrapper.element.querySelectorAll('img')).toHaveLength(0);
    expect(wrapper.text()).toContain('<script>alert(1)</script>');
    expect(wrapper.text()).toContain('✓ VERIFIED');
    expect(wrapper.text()).toContain('◐ PARTIAL');
    expect(wrapper.text()).toContain('✕ FAILED');
  });
});
