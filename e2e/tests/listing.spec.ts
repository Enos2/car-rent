// Project: Via Nostra
// File: e2e/tests/listing.spec.ts
// Purpose: A browser test of listing a car: the owner adds it, uploads the three documents
//          and three photos and sends it for review, staff approve the documents and pass
//          the hub inspection, and the car is live. It adds a car to the demo database.

import { expect, test } from '@playwright/test';
import { ACCOUNTS, isoDay, login } from './helpers';

// The smallest real PNG picture.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const picture = (name: string) => ({ name: `${name}.png`, mimeType: 'image/png', buffer: PNG });

test('an owner lists a car and staff put it live', async ({ browser }) => {
  test.setTimeout(150_000);
  const plate = `T${String(Date.now()).slice(-8)}`;

  const owner = await (await browser.newContext()).newPage();
  await login(owner, ACCOUNTS.owner);
  await owner.goto('/owner/cars/new');
  await owner.getByLabel('Make').fill('Mazda');
  await owner.getByLabel('Model').fill('Demio');
  await owner.getByLabel('Year').fill('2020');
  await owner.getByLabel('Plate number').fill(plate);
  await owner.getByLabel('Seats').fill('5');
  await owner.getByLabel('Currency (3 letters)').fill('KES');
  await owner.getByLabel('Price per day').fill('3500');
  await owner.locator('form:has([name="plateNumber"]) button[type="submit"]').click();
  await expect(owner).toHaveURL(/\/owner\/cars\/[0-9a-f-]{36}/);
  const carId = /cars\/([0-9a-f-]{36})/.exec(owner.url())?.[1] ?? '';

  for (const type of ['logbook', 'registration', 'insurance']) {
    const form = owner.locator(`form:has(input[name="docType"][value="${type}"])`);
    if (type === 'insurance') {
      await form.getByLabel('Insurance valid until').fill(isoDay(365));
    }
    await form.locator('input[type="file"]').setInputFiles(picture(type));
    await form.locator('button[type="submit"]').click();
    await expect(form.getByRole('button', { name: 'Replace' })).toBeVisible();
  }

  await owner.locator('input[name="photos"]').setInputFiles([picture('a'), picture('b'), picture('c')]);
  await owner.getByRole('button', { name: 'Upload photos' }).click();
  await expect(owner.getByText('3 photos uploaded.')).toBeVisible();

  await owner.getByLabel('Drop-off hub').selectOption({ index: 1 });
  await owner.getByRole('button', { name: 'Submit for review' }).click();
  await expect(owner.getByText('Submitted for review.')).toBeVisible();

  const staff = await (await browser.newContext()).newPage();
  await login(staff, ACCOUNTS.admin);
  await staff.goto(`/admin/cars/${carId}`);
  await staff.getByRole('button', { name: 'Approve documents' }).click();
  await expect(staff.getByRole('heading', { name: 'Hub inspection' })).toBeVisible();

  // A car cannot pass inspection without at least 4 inspection photos.
  const inspection = staff.locator('form:has(input[name="photos"])');
  await inspection.locator('input[name="photos"]').setInputFiles(['w', 'x', 'y', 'z'].map(picture));
  await inspection.getByRole('button', { name: 'Upload photos' }).click();
  await expect(staff.getByText('4 so far.')).toBeVisible();

  await staff.getByLabel('Odometer (km)').fill('42000');
  await staff.getByLabel('Fuel level (%)').fill('60');
  await staff.getByLabel('Condition notes').fill('Clean and in good working order');
  await staff.getByRole('button', { name: 'Record inspection' }).click();
  await expect(staff.getByRole('heading', { name: 'Suspend this car' })).toBeVisible();

  await owner.goto(`/owner/cars/${carId}`);
  await expect(owner.getByText('Your car is live and can be booked.')).toBeVisible();
});

// File: e2e/tests/listing.spec.ts
// END OF FILE