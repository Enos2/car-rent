// Project: Via Nostra
// File: backend/src/onboarding/checklist.ts
// Purpose: Works out an owner's "getting started" checklist from where they are: the email they
//          confirmed, their identity check, and their most advanced car (a car that is live counts
//          before one waiting for the hub, one being reviewed, one sent back, or a draft). Each of
//          the eight steps says whether it is done, whether it is only waiting for our team, what to
//          do about it and where to go. The steps are plain text for people, never codes.

export type StepKey = 'email' | 'identity' | 'car' | 'materials' | 'review' | 'approval' | 'dropoff' | 'live';

export type ChecklistStep = {
  key: StepKey;
  title: string;
  done: boolean;
  // Nothing for the owner to do: our team has to act.
  waiting: boolean;
  detail: string;
  link: string;
};

export type ChecklistCar = {
  id: string;
  make: string;
  model: string;
  status: string;
  hubName: string | null;
  // The kinds of document uploaded: logbook, registration, insurance.
  documents: string[];
  // The listing photos uploaded.
  photos: number;
  rejectionReason: string | null;
};

export type Checklist = {
  steps: ChecklistStep[];
  doneCount: number;
  total: number;
  // The first step that is not done, or null when everything is.
  next: StepKey | null;
  complete: boolean;
  car: { id: string; label: string } | null;
};

const REQUIRED_DOCUMENTS = ['logbook', 'registration', 'insurance'];
const MIN_PHOTOS = 3;

// How far along a car is, so the checklist follows the most advanced one.
const RANK: Record<string, number> = {
  live: 7,
  paused: 6,
  awaiting_dropoff: 5,
  submitted: 4,
  rejected: 3,
  draft: 2,
  suspended: 1,
};

const SENT = ['submitted', 'awaiting_dropoff', 'live', 'paused', 'suspended'];
const APPROVED = ['awaiting_dropoff', 'live', 'paused'];

export function pickMainCar(cars: ChecklistCar[]): ChecklistCar | null {
  let best: ChecklistCar | null = null;
  for (const car of cars) {
    if (best === null || (RANK[car.status] ?? 0) > (RANK[best.status] ?? 0)) {
      best = car;
    }
  }
  return best;
}

// What is still missing before a car can be sent for review.
export function missingMaterials(car: ChecklistCar): string[] {
  const missing = REQUIRED_DOCUMENTS.filter((type) => !car.documents.includes(type));
  const parts: string[] = missing.map((type) => (type === 'logbook' ? 'the logbook' : type === 'registration' ? 'the registration' : 'the insurance'));
  const photosShort = Math.max(0, MIN_PHOTOS - car.photos);
  if (photosShort > 0) {
    parts.push(`${photosShort} more ${photosShort === 1 ? 'photo' : 'photos'} (at least ${MIN_PHOTOS} are needed)`);
  }
  return parts;
}

function joinList(parts: string[]): string {
  if (parts.length <= 1) {
    return parts[0] ?? '';
  }
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function buildChecklist(input: {
  emailConfirmed: boolean;
  verification: string;
  cars: ChecklistCar[];
}): Checklist {
  const car = pickMainCar(input.cars);
  const status = car?.status ?? null;
  const sent = status !== null && SENT.includes(status);
  const approved = status !== null && APPROVED.includes(status);
  const inspected = status === 'live' || status === 'paused';
  const carLink = car ? `/owner/cars/${car.id}` : '/owner/cars/new';
  const missing = car ? missingMaterials(car) : [];
  const identityDone = input.verification === 'verified';

  const identityDetail = identityDone
    ? 'Your identity is verified.'
    : input.verification === 'pending'
      ? 'Our team is checking your documents. We will tell you the result.'
      : input.verification === 'rejected'
        ? 'Your last attempt was not accepted. Open it to see why, and send it again.'
        : 'Upload your ID so renters can trust who they rent from.';

  const reviewDetail = sent
    ? 'Your car was sent for review.'
    : status === 'rejected'
      ? `Our team sent it back${car?.rejectionReason ? `: ${car.rejectionReason}` : ''}. Fix it and send it again.`
      : car
        ? missing.length > 0
          ? 'First add the documents and photos, then choose a hub and send it.'
          : 'Everything is ready. Choose a hub and send your car for review.'
        : 'After you have added your car.';

  const steps: ChecklistStep[] = [
    {
      key: 'email',
      title: 'Confirm your email address',
      done: input.emailConfirmed,
      waiting: false,
      detail: input.emailConfirmed
        ? 'Your email address is confirmed.'
        : 'Open the link we emailed you, or ask for a new one on your account page.',
      link: '/account',
    },
    {
      key: 'identity',
      title: 'Verify your identity',
      done: identityDone,
      waiting: input.verification === 'pending',
      detail: identityDetail,
      link: '/verify',
    },
    {
      key: 'car',
      title: 'Add your car',
      done: car !== null,
      waiting: false,
      detail: car ? `${car.make} ${car.model} is added.` : 'Tell us about your car: make, model, year, plate and price.',
      link: '/owner/cars/new',
    },
    {
      key: 'materials',
      title: 'Upload its documents and photos',
      done: car !== null && (sent || approved || missing.length === 0) && status !== 'rejected' ? true : car !== null && missing.length === 0,
      waiting: false,
      detail: !car
        ? 'After you have added your car.'
        : missing.length === 0
          ? 'The logbook, registration, insurance and photos are all uploaded.'
          : `Still needed: ${joinList(missing)}.`,
      link: carLink,
    },
    {
      key: 'review',
      title: 'Send it for review',
      done: sent,
      waiting: false,
      detail: reviewDetail,
      link: carLink,
    },
    {
      key: 'approval',
      title: 'We check your documents',
      done: approved,
      waiting: status === 'submitted',
      detail: approved
        ? 'Your documents are approved.'
        : status === 'submitted'
          ? 'Our team is checking your documents, usually within one working day.'
          : 'After you have sent your car for review.',
      link: carLink,
    },
    {
      key: 'dropoff',
      title: 'Bring the car to the hub',
      done: inspected,
      waiting: false,
      detail: inspected
        ? 'The hub inspected your car.'
        : status === 'awaiting_dropoff'
          ? `Bring the car to ${car?.hubName ?? 'the hub you chose'}. The hub checks it and puts it live.`
          : 'After your documents are approved.',
      link: carLink,
    },
    {
      key: 'live',
      title: 'Your car is live',
      done: status === 'live',
      waiting: false,
      detail:
        status === 'live'
          ? 'Your car is live and renters can book it.'
          : status === 'paused'
            ? 'Your car is paused. Open it and make it live again.'
            : status === 'suspended'
              ? 'Our team suspended this car. Contact support.'
              : 'The last step. Renters can book your car once the hub has checked it.',
      link: carLink,
    },
  ];

  const doneCount = steps.filter((step) => step.done).length;
  const first = steps.find((step) => !step.done);
  return {
    steps,
    doneCount,
    total: steps.length,
    next: first ? first.key : null,
    complete: doneCount === steps.length,
    car: car ? { id: car.id, label: `${car.make} ${car.model}` } : null,
  };
}

// File: backend/src/onboarding/checklist.ts
// END OF FILE