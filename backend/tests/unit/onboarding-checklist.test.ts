// Project: Via Nostra
// File: backend/tests/unit/onboarding-checklist.test.ts
// Purpose: Tests the owner's getting-started checklist without a database, following an owner's
//          whole journey: a brand-new owner, one who confirmed the email and is waiting for the
//          identity check, an owner with a draft car and what is missing from it, a car sent for
//          review, a car sent back with the reason, an approved car waiting for the hub, a live car,
//          a paused car, and that the most advanced car decides the steps.

import { describe, expect, it } from 'vitest';
import { buildChecklist, missingMaterials, pickMainCar } from '../../src/onboarding/checklist.js';
import type { ChecklistCar } from '../../src/onboarding/checklist.js';

function car(overrides: Partial<ChecklistCar> = {}): ChecklistCar {
  return {
    id: 'car-1',
    make: 'Toyota',
    model: 'Corolla',
    status: 'draft',
    hubName: null,
    documents: [],
    photos: 0,
    rejectionReason: null,
    ...overrides,
  };
}

const ALL_DOCS = ['logbook', 'registration', 'insurance'];

function stepOf(list: ReturnType<typeof buildChecklist>, key: string) {
  const step = list.steps.find((item) => item.key === key);
  if (!step) {
    throw new Error(`No step ${key}`);
  }
  return step;
}

describe('buildChecklist', () => {
  it('starts a brand-new owner at the email, with nothing done', () => {
    const list = buildChecklist({ emailConfirmed: false, verification: 'unverified', cars: [] });
    expect(list.total).toBe(8);
    expect(list.doneCount).toBe(0);
    expect(list.next).toBe('email');
    expect(list.complete).toBe(false);
    expect(list.car).toBeNull();
    expect(stepOf(list, 'car').link).toBe('/owner/cars/new');
  });

  it('moves on to the identity check, and shows when our team is checking it', () => {
    const waiting = buildChecklist({ emailConfirmed: true, verification: 'pending', cars: [] });
    expect(waiting.next).toBe('identity');
    expect(stepOf(waiting, 'identity')).toMatchObject({ done: false, waiting: true });
    expect(stepOf(waiting, 'identity').detail).toContain('checking');
    const rejected = buildChecklist({ emailConfirmed: true, verification: 'rejected', cars: [] });
    expect(stepOf(rejected, 'identity')).toMatchObject({ done: false, waiting: false });
    expect(stepOf(rejected, 'identity').detail).toContain('not accepted');
  });

  it('asks a verified owner to add a car, then to upload what is missing', () => {
    const noCar = buildChecklist({ emailConfirmed: true, verification: 'verified', cars: [] });
    expect(noCar.next).toBe('car');

    const draft = buildChecklist({ emailConfirmed: true, verification: 'verified', cars: [car({ documents: ['logbook'], photos: 1 })] });
    expect(draft.next).toBe('materials');
    expect(stepOf(draft, 'car').done).toBe(true);
    expect(stepOf(draft, 'materials')).toMatchObject({ done: false, link: '/owner/cars/car-1' });
    expect(stepOf(draft, 'materials').detail).toBe('Still needed: the registration, the insurance and 2 more photos (at least 3 are needed).');
    expect(draft.car).toEqual({ id: 'car-1', label: 'Toyota Corolla' });
  });

  it('asks to send the car for review once everything is uploaded', () => {
    const ready = buildChecklist({ emailConfirmed: true, verification: 'verified', cars: [car({ documents: ALL_DOCS, photos: 3 })] });
    expect(ready.next).toBe('review');
    expect(stepOf(ready, 'materials').done).toBe(true);
    expect(stepOf(ready, 'review').detail).toContain('Choose a hub');
  });

  it('shows that our team is checking a car that was sent, with nothing for the owner to do', () => {
    const sent = buildChecklist({ emailConfirmed: true, verification: 'verified', cars: [car({ status: 'submitted', documents: ALL_DOCS, photos: 4, hubName: 'Westlands Hub' })] });
    expect(stepOf(sent, 'review').done).toBe(true);
    expect(sent.next).toBe('approval');
    expect(stepOf(sent, 'approval')).toMatchObject({ done: false, waiting: true });
  });

  it('shows why a car was sent back, and goes back a step', () => {
    const back = buildChecklist({
      emailConfirmed: true,
      verification: 'verified',
      cars: [car({ status: 'rejected', documents: ALL_DOCS, photos: 4, rejectionReason: 'The logbook photo is blurry' })],
    });
    expect(stepOf(back, 'review').done).toBe(false);
    expect(stepOf(back, 'review').detail).toBe('Our team sent it back: The logbook photo is blurry. Fix it and send it again.');
    expect(back.next).toBe('review');
  });

  it('asks the owner to bring the car to the named hub once the documents are approved', () => {
    const approved = buildChecklist({
      emailConfirmed: true,
      verification: 'verified',
      cars: [car({ status: 'awaiting_dropoff', documents: ALL_DOCS, photos: 4, hubName: 'Westlands Hub' })],
    });
    expect(stepOf(approved, 'approval').done).toBe(true);
    expect(approved.next).toBe('dropoff');
    expect(stepOf(approved, 'dropoff')).toMatchObject({ done: false, waiting: false });
    expect(stepOf(approved, 'dropoff').detail).toContain('Westlands Hub');
  });

  it('is complete once a car is live', () => {
    const live = buildChecklist({
      emailConfirmed: true,
      verification: 'verified',
      cars: [car({ status: 'live', documents: ALL_DOCS, photos: 5, hubName: 'Westlands Hub' })],
    });
    expect(live.complete).toBe(true);
    expect(live.doneCount).toBe(8);
    expect(live.next).toBeNull();
  });

  it('is not complete for a paused or suspended car, and says what to do', () => {
    const paused = buildChecklist({ emailConfirmed: true, verification: 'verified', cars: [car({ status: 'paused', documents: ALL_DOCS, photos: 5 })] });
    expect(paused.complete).toBe(false);
    expect(paused.next).toBe('live');
    expect(stepOf(paused, 'live').detail).toContain('paused');
    const suspended = buildChecklist({ emailConfirmed: true, verification: 'verified', cars: [car({ status: 'suspended', documents: ALL_DOCS, photos: 5 })] });
    expect(stepOf(suspended, 'live').detail).toContain('suspended');
  });
});

describe('pickMainCar', () => {
  it('follows the most advanced car', () => {
    const cars = [car({ id: 'draft', status: 'draft' }), car({ id: 'live', status: 'live' }), car({ id: 'sent', status: 'submitted' })];
    expect(pickMainCar(cars)?.id).toBe('live');
    expect(pickMainCar([car({ id: 'a', status: 'rejected' }), car({ id: 'b', status: 'awaiting_dropoff' })])?.id).toBe('b');
    expect(pickMainCar([])).toBeNull();
  });
});

describe('missingMaterials', () => {
  it('lists the documents and photos that are missing', () => {
    expect(missingMaterials(car({ documents: ALL_DOCS, photos: 3 }))).toEqual([]);
    expect(missingMaterials(car({ documents: [], photos: 0 }))).toEqual(['the logbook', 'the registration', 'the insurance', '3 more photos (at least 3 are needed)']);
    expect(missingMaterials(car({ documents: ALL_DOCS, photos: 2 }))).toEqual(['1 more photo (at least 3 are needed)']);
  });
});

// File: backend/tests/unit/onboarding-checklist.test.ts
// END OF FILE