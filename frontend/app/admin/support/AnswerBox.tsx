// Project: Via Nostra
// File: frontend/app/admin/support/AnswerBox.tsx
// Purpose: The box where staff write an answer, with ready-made answers to common
//          questions that they can insert and then edit.

'use client';

import { useState } from 'react';

const READY_ANSWERS = [
  {
    label: 'Deposit',
    text: 'Your deposit is held until the car is returned and inspected. It is then refunded, less any amount kept for damage, with a written reason.',
  },
  {
    label: 'Cancelling',
    text: 'You can cancel from your booking. More than 48 hours before the start date you get everything back. The rental rules explain the other cases.',
  },
  {
    label: 'Verification',
    text: 'Open your account and choose identity verification to send your documents, or to see what needs changing. You need a confirmed email address first.',
  },
  {
    label: 'Need the booking',
    text: 'So that we can check this, please reply with the car and the dates of your booking.',
  },
];

export default function AnswerBox({ id }: { id: string }) {
  const [answer, setAnswer] = useState('');

  return (
    <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
      <select
        aria-label="Insert a ready-made answer"
        value=""
        onChange={(event) => {
          const text = READY_ANSWERS.find((entry) => entry.label === event.target.value)?.text;
          if (text) {
            setAnswer((current) => (current ? `${current}\n\n${text}` : text));
          }
        }}
      >
        <option value="">Insert a ready-made answer</option>
        {READY_ANSWERS.map((entry) => (
          <option key={entry.label} value={entry.label}>
            {entry.label}
          </option>
        ))}
      </select>
      <label htmlFor={`reply-${id}`}>Your answer</label>
      <textarea
        id={`reply-${id}`}
        name="reply"
        rows={5}
        maxLength={3000}
        value={answer}
        onChange={(event) => setAnswer(event.target.value)}
      />
    </div>
  );
}

// File: frontend/app/admin/support/AnswerBox.tsx
// END OF FILE