// Project: Via Nostra
// File: e2e/tests/helpers.ts
// Purpose: Shared tools for the browser tests: the demo accounts, the address of the API,
//          a login helper that explains clearly when two-factor login is in the way, and
//          a way to make dates a few days from today. Each account logs in through the page
//          once and later tests reuse that login, because the API limits login attempts.

import { expect, type BrowserContext, type Page } from '@playwright/test';

export const API_URL = process.env.E2E_API_URL ?? 'http://127.0.0.1:3001/api/v1';
export const PASSWORD = process.env.E2E_PASSWORD ?? 'Demo-pass-1234';

export const ACCOUNTS = {
  renter: 'renter@demo.vianostra.test',
  owner: 'owner@demo.vianostra.test',
  admin: 'admin@demo.vianostra.test',
} as const;

// A date written YYYY-MM-DD, this many days from today (in this computer's time zone).
export function isoDay(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

type Cookies = Awaited<ReturnType<BrowserContext['cookies']>>;
const savedLogins = new Map<string, Cookies>();

// Logs in through the real login page (or reuses that login) and shows the account page.
export async function login(page: Page, email: string, password: string = PASSWORD): Promise<void> {
  const saved = savedLogins.get(email);
  if (saved) {
    await page.context().addCookies(saved);
    await page.goto('/account');
    await expect(page.getByRole('heading', { name: /^Hello,/ })).toBeVisible();
    return;
  }
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();

  const account = page.getByRole('heading', { name: /^Hello,/ });
  const codeStep = page.getByRole('heading', { name: 'Enter your code' });
  await expect(account.or(codeStep)).toBeVisible({ timeout: 20_000 });
  if (await codeStep.isVisible()) {
    throw new Error(
      `${email} has two-factor login turned on, so the test cannot log in. Turn it off for this demo account (Account, Security), or use another account.`,
    );
  }
  savedLogins.set(email, await page.context().cookies());
}

// File: e2e/tests/helpers.ts
// END OF FILE