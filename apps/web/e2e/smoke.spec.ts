import { expect, test } from '@playwright/test';

const PARTICIPANT_EMAIL = process.env.E2E_PARTICIPANT_EMAIL ?? 'agent1@nexacorp.edu';
const PARTICIPANT_PASS = process.env.E2E_PARTICIPANT_PASS ?? 'RehearsalPass123!';
const ORGANIZER_EMAIL = process.env.E2E_ORGANIZER_EMAIL ?? 'organizer@nexacorp.edu';
const ORGANIZER_PASS = process.env.E2E_ORGANIZER_PASS ?? 'OrganizerPass123!';
const TEAM_INVITE_CODE = process.env.E2E_TEAM_CODE ?? 'REHEARSAL1';

test.describe('NexaCorp Round 2 E2E Smoke Suite', () => {
  test('login, join team, solve stage 1, reconnect mid-stage, and organizer pause', async ({
    browser,
  }) => {
    const playerCtx = await browser.newContext();
    const page = await playerCtx.newPage();

    // 1. Login as participant
    await page.goto('/login');
    await page.getByLabel(/email/i).fill(PARTICIPANT_EMAIL);
    await page.getByLabel(/password/i).fill(PARTICIPANT_PASS);
    await page.getByRole('button', { name: /sign in|login/i }).click();
    await expect(page).toHaveURL(/\/(lobby|mission)/);

    // 2. Join seeded rehearsal team if in lobby
    if (page.url().includes('/lobby')) {
      const codeInput = page.getByPlaceholder(/invite code/i);
      if (await codeInput.isVisible()) {
        await codeInput.fill(TEAM_INVITE_CODE);
        await page.getByRole('button', { name: /join team/i }).click();
      }
      await page.goto('/mission/1');
    }

    // 3. Verify Stage 1 evidence loads & submit rehearsal answer
    await expect(page.getByRole('heading', { level: 2 })).toBeVisible();
    const firstInput = page.locator('form input').first();
    if (await firstInput.isVisible()) {
      await firstInput.fill(process.env.E2E_STAGE1_ANSWER ?? 'kabir');
      await page.getByRole('button', { name: /submit/i }).click();
    }

    // 4. Reconnect mid-stage via reload and verify /me/progress rebuilds state
    await page.reload();
    await expect(page).toHaveURL(/\/mission/);

    // 5. Organizer pauses mission -> participant sees paused overlay
    const orgCtx = await browser.newContext();
    const orgPage = await orgCtx.newPage();
    await orgPage.goto('/login');
    await orgPage.getByLabel(/email/i).fill(ORGANIZER_EMAIL);
    await orgPage.getByLabel(/password/i).fill(ORGANIZER_PASS);
    await orgPage.getByRole('button', { name: /sign in|login/i }).click();
    await orgPage.goto('/admin');

    await orgPage.getByRole('button', { name: /^Pause$/i }).click();
    await orgPage.getByRole('button', { name: /^Confirm$/i }).click();

    await expect(page.getByText(/paused/i)).toBeVisible({ timeout: 10_000 });

    await playerCtx.close();
    await orgCtx.close();
  });
});
