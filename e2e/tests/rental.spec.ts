// Project: Via Nostra
// File: e2e/tests/rental.spec.ts
// Purpose: A browser test of a whole rental: the renter books and pays with the test
//          payment provider and opens the agreement, hub staff open theirs and hand the car
//          over, the renter confirms receiving it, and staff record the return. It creates a
//          real booking in the demo database.

import { expect, test } from '@playwright/test';
import { ACCOUNTS, API_URL, isoDay, login } from './helpers';

test('a car is booked, paid, handed over, confirmed and returned', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const start = isoDay(0);
  const end = isoDay(1);
  const search = await request.get(`${API_URL}/cars?startDate=${start}&endDate=${end}`);
  const cars = (await search.json()) as { items: Array<{ id: string }> };
  const car = cars.items[0];
  // Each run uses up one car for today.
  test.skip(!car, 'No demo car is free today');

  const renter = await (await browser.newContext()).newPage();
  await login(renter, ACCOUNTS.renter);
  await renter.goto(`/cars/${car?.id}?start=${start}&end=${end}`);
  await renter.getByRole('button', { name: 'Book this car' }).click();
  await expect(renter).toHaveURL(/\/bookings\/[0-9a-f-]{36}/);
  const bookingId = /bookings\/([0-9a-f-]{36})/.exec(renter.url())?.[1] ?? '';

  await renter.getByRole('button', { name: /^Pay/ }).click();
  await expect(renter.getByText('Payment received').first()).toBeVisible();

  await renter.getByRole('link', { name: 'Rental agreement', exact: true }).click();
  await expect(renter.getByRole('heading', { name: 'Via Nostra rental agreement' })).toBeVisible();

  const staff = await (await browser.newContext()).newPage();
  await login(staff, ACCOUNTS.admin);
  await staff.goto(`/admin/bookings/${bookingId}`);
  await staff.getByRole('link', { name: 'Rental agreement (to print)' }).click();
  await expect(staff.getByRole('heading', { name: 'Via Nostra rental agreement' })).toBeVisible();
  await staff.goto(`/admin/bookings/${bookingId}`);

  await staff.getByLabel('Odometer (km)').fill('1000');
  await staff.getByLabel('Fuel level (%)').fill('80');
  await staff.getByLabel('Condition notes').fill('Clean, no damage');
  await staff.getByRole('button', { name: 'Hand over the car' }).click();
  await expect(staff.getByRole('heading', { name: 'Hand-over record' })).toBeVisible();

  await renter.goto(`/bookings/${bookingId}`);
  await renter.getByRole('button', { name: 'Yes, I received the car' }).click();
  await expect(renter.getByRole('button', { name: 'Yes, I received the car' })).toBeHidden();

  await staff.goto(`/admin/bookings/${bookingId}`);
  await staff.getByLabel('Odometer (km)').fill('1100');
  await staff.getByLabel('Fuel level (%)').fill('75');
  await staff.getByLabel('Condition notes').fill('Returned in good condition');
  await staff.getByRole('button', { name: 'Record the return' }).click();
  await expect(staff.getByRole('button', { name: 'Record the return' })).toBeHidden();

  await renter.goto(`/bookings/${bookingId}`);
  await expect(renter.getByText('Completed').first()).toBeVisible();
});

// File: e2e/tests/rental.spec.ts
// END OF FILE