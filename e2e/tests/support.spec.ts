// Project: Via Nostra
// File: e2e/tests/support.spec.ts
// Purpose: A browser test of the whole support journey: a visitor sends a message from the
//          Help page, staff answer it in the console, and it moves to the Resolved tab.

import { expect, test } from '@playwright/test';
import { ACCOUNTS, login } from './helpers';

test('a visitor writes to support and staff answer', async ({ browser }) => {
  // A new subject and address each run, so earlier runs do not get in the way.
  const stamp = Date.now();
  const subject = `Browser test ${stamp}`;

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('/help');
  await visitor.getByLabel('Your name').fill('Test Visitor');
  await visitor.getByLabel('Your email').fill(`visitor${stamp}@test.example`);
  await visitor.getByLabel('Subject').fill(subject);
  await visitor.getByLabel('Message').fill('When is my deposit returned?');
  await visitor.getByRole('button', { name: 'Send message' }).click();
  await expect(visitor.getByText('Your message was sent.')).toBeVisible();

  const staff = await (await browser.newContext()).newPage();
  await login(staff, ACCOUNTS.admin);
  await staff.goto('/admin/support');
  const card = staff.locator('form').filter({ has: staff.getByRole('heading', { name: subject }) });
  await card.getByLabel('Insert a ready-made answer').selectOption('Deposit');
  await card.getByRole('button', { name: 'Send answer' }).click();
  await expect(staff.getByText('Your answer was sent.')).toBeVisible();

  await staff.goto('/admin/support?status=resolved');
  await expect(staff.getByRole('heading', { name: subject })).toBeVisible();
});

// File: e2e/tests/support.spec.ts
// END OF FILE