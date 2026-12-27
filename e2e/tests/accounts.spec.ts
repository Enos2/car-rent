// Project: Via Nostra
// File: e2e/tests/accounts.spec.ts
// Purpose: Browser tests of logging in and of who can open what: logged-out visitors are
//          sent to the login page, a wrong password is refused, a renter cannot reach
//          owner tools or the staff console, an owner reaches the owner dashboard, and
//          staff reach the console. The login page allows 10 attempts a minute, so each
//          test logs in at most once.

import { expect, test } from '@playwright/test';
import { ACCOUNTS, login } from './helpers';

test.describe('logged-out visitors', () => {
  for (const path of ['/account', '/owner', '/admin']) {
    test(`${path} sends them to the login page`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    });
  }
});

test.describe('logging in', () => {
  test('a wrong password is refused with a clear message', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill('nobody-here@demo.vianostra.test');
    await page.getByLabel('Password', { exact: true }).fill('Wrong-password-1');
    await page.getByRole('button', { name: 'Log in' }).click();

    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe('who can open what', () => {
  test('a renter has an account but no owner tools and no staff console', async ({ page }) => {
    await login(page, ACCOUNTS.renter);
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByText(ACCOUNTS.renter).first()).toBeVisible();

    await page.goto('/owner');
    await expect(page.getByText('Only owner accounts can list cars')).toBeVisible();

    await page.goto('/admin');
    await expect(page).toHaveURL(/localhost:3000\/$/);
  });

  test('an owner reaches the owner dashboard and promotions', async ({ page }) => {
    await login(page, ACCOUNTS.owner);

    await page.goto('/owner');
    await expect(page.getByRole('heading', { name: 'Owner dashboard' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your cars' })).toBeVisible();

    await page.goto('/owner/promotions');
    await expect(page.getByRole('heading', { name: 'Promotions', exact: true })).toBeVisible();
  });

  test('staff reach the console, the today board and the analytics', async ({ page }) => {
    await login(page, ACCOUNTS.admin);

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Staff console' })).toBeVisible();

    await page.goto('/admin/today');
    await expect(page.getByText(/Today is/)).toBeVisible();

    await page.goto('/admin/analytics');
    await expect(page.getByRole('heading', { name: 'Bookings made per day' })).toBeVisible();
  });
});

// File: e2e/tests/accounts.spec.ts
// END OF FILE