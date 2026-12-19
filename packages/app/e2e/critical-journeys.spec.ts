/**
 * Critical user journeys: sign-in, search, and tip (issue #2073).
 *
 * Determinism rules for this suite:
 *  - Data comes from the seeded test backend (see `docker-compose.test.yml`
 *    and `packages/api/src/database/seed.ts`). Only the seeded credentials are
 *    used, and assertions only rely on seeded shape (a category name exists,
 *    at least one worker card is listed), never on volatile values.
 *  - The Stellar wallet is the deterministic Freighter mock (`freighter-mock.ts`).
 *  - No live Stellar network: Horizon calls are intercepted and fulfilled.
 *  - No sleeps: every wait is a web-first assertion that auto-retries.
 */
import { test, expect, type Page } from '@playwright/test';
import { injectFreighterMock, MOCK_WALLET_ADDRESS } from './freighter-mock';

const SEED_EMAIL = process.env.E2E_SEED_EMAIL ?? 'curator1@bluecollar.dev';
const SEED_PASSWORD = process.env.E2E_SEED_PASSWORD ?? 'Curator1234!';

// A category the seed always creates (see SEED categories in seed.ts).
const SEEDED_CATEGORY = 'Plumber';
// A query that no seeded worker, category or bio can match.
const NO_MATCH_QUERY = 'zz-no-such-skill-e2e';

/**
 * Fulfil every Horizon call the tip journey makes, without touching the live
 * network. The account payload carries the minimum fields the Stellar SDK needs
 * to build a transaction; the submit call returns a fixed hash.
 */
async function mockHorizon(page: Page): Promise<void> {
  await page.route(/horizon[^/]*\.stellar\.org\//, async (route) => {
    const request = route.request();
    const url = request.url();

    if (request.method() === 'POST' && url.includes('/transactions')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ hash: 'e2e-tip-tx-hash', successful: true }),
      });
    }

    if (url.includes('/accounts/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: MOCK_WALLET_ADDRESS,
          account_id: MOCK_WALLET_ADDRESS,
          sequence: '1',
          balances: [{ asset_type: 'native', balance: '1000.0000000' }],
        }),
      });
    }

    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
}

test.describe('Critical journey: sign-in', () => {
  test('a seeded user can sign in and is redirected away from the login page', async ({ page }) => {
    await page.goto('/en/auth/login');

    await page.getByLabel('Email').fill(SEED_EMAIL);
    await page.getByLabel('Password').fill(SEED_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).not.toHaveURL(/\/auth\/login/);
  });

  test('a rejected sign-in shows an error and stays on the login page', async ({ page }) => {
    // Deterministic failure: the API rejection is fulfilled, not produced by a real backend.
    await page.route('**/api/auth/login', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Invalid email or password' }),
      }),
    );

    await page.goto('/en/auth/login');
    await page.getByLabel('Email').fill('nobody@example.com');
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/\/auth\/login/);
  });
});

test.describe('Critical journey: search', () => {
  test('searching for a seeded skill lists matching workers', async ({ page }) => {
    await page.goto('/en/workers');

    const search = page.getByRole('searchbox', { name: 'Search workers' });
    await search.fill(SEEDED_CATEGORY);

    // The query is debounced into the URL; the assertion retries until it lands.
    await expect(page).toHaveURL(/search=Plumber/);
    await expect(page.locator('a[href^="/workers/"]').first()).toBeVisible();
  });

  test('a query with no matches shows no worker cards', async ({ page }) => {
    await page.goto('/en/workers');

    await page.getByRole('searchbox', { name: 'Search workers' }).fill(NO_MATCH_QUERY);

    await expect(page).toHaveURL(new RegExp(`search=${NO_MATCH_QUERY}`));
    await expect(page.locator('a[href^="/workers/"]')).toHaveCount(0);
  });
});

test.describe('Critical journey: tip', () => {
  test.beforeEach(async ({ page }) => {
    await injectFreighterMock(page);
    await mockHorizon(page);
  });

  test('a signed-in user can send a tip to a worker with a mock wallet', async ({ page }) => {
    // Sign in through the seeded backend so the tip is attributed to a real session.
    await page.goto('/en/auth/login');
    await page.getByLabel('Email').fill(SEED_EMAIL);
    await page.getByLabel('Password').fill(SEED_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).not.toHaveURL(/\/auth\/login/);

    // Open the first seeded worker's profile from the discovery list.
    await page.goto('/en/workers');
    await page.locator('a[href^="/workers/"]').first().click();
    await expect(page).toHaveURL(/\/workers\/[^/]+/);

    await page.getByRole('button', { name: 'Send Tip' }).first().click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('spinbutton', { name: /Amount/ }).fill('1');
    await dialog.getByRole('button', { name: 'Send Tip' }).click();

    await expect(page.getByText('Tip sent successfully!')).toBeVisible();
  });
});
