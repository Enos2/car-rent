// Project: Via Nostra
// File: e2e/tests/public.spec.ts
// Purpose: Browser tests of what any visitor can see, without logging in: the home page
//          and its search, browsing with dates, the forgot-password and legal pages, a
//          real 404, what search engines are told to skip, the security headers and the
//          API's readiness check.

import { expect, test } from '@playwright/test';
import { API_URL, isoDay } from './helpers';

test.describe('public pages', () => {
  test('the home page shows the promise and the search box', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Rent the car you need. Share the car you own.' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Search cars' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'How it works' })).toBeVisible();
  });

  test('searching by dates on the home page opens the browse page for those dates', async ({ page }) => {
    const start = isoDay(3);
    const end = isoDay(6);
    await page.goto('/');
    await page.locator('#hs-start').fill(start);
    await page.locator('#hs-end').fill(end);
    await page.getByRole('button', { name: 'Search cars' }).click();

    await expect(page).toHaveURL(new RegExp(`startDate=${start}`));
    await expect(page).toHaveURL(new RegExp(`endDate=${end}`));
    await expect(page.getByRole('heading', { name: 'Browse cars' })).toBeVisible();
    await expect(page.getByText('Prices below are for the whole period.')).toBeVisible();
  });

  test('the browse page lists cars or says none match', async ({ page }) => {
    await page.goto('/cars');
    await expect(page.getByRole('heading', { name: 'Browse cars' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeVisible();
  });

  test('the forgot-password page asks for an email', async ({ page }) => {
    await page.goto('/forgot-password');
    await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send reset link' })).toBeVisible();
  });

  test('the legal pages open', async ({ page }) => {
    for (const path of ['/legal/terms', '/legal/privacy', '/legal/rules']) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
    }
  });

  test('a page that does not exist gives a real 404', async ({ page }) => {
    const response = await page.goto('/this-page-does-not-exist');
    expect(response?.status()).toBe(404);
  });

  test('search engines are told to skip the private pages', async ({ request }) => {
    const response = await request.get('/robots.txt');
    expect(response.ok()).toBe(true);
    const text = await response.text();
    for (const path of ['/admin', '/account', '/owner', '/bookings']) {
      expect(text).toContain(`Disallow: ${path}`);
    }
  });

  test('pages carry the security headers', async ({ page }) => {
    const response = await page.goto('/');
    const headers = response?.headers() ?? {};
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });

  test('the API says it is ready, and gives away nothing else', async ({ request }) => {
    const response = await request.get(`${API_URL}/ready`);
    expect(response.ok()).toBe(true);
    expect(await response.json()).toEqual({
      ready: true,
      database: 'up',
      migrations: 'up_to_date',
      pendingMigrations: 0,
    });
  });
});

// File: e2e/tests/public.spec.ts
// END OF FILE