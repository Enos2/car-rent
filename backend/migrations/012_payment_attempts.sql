-- Project: Via Nostra
-- File: backend/migrations/012_payment_attempts.sql
-- Purpose: Adds payment attempts: each time a renter starts paying, one attempt is
--          recorded with the payment provider's reference. The provider confirms it
--          later (a webhook), and the attempt remembers whether it succeeded, failed,
--          was refunded because it arrived too late, or needs a person to look at it.

CREATE TYPE payment_attempt_status AS ENUM (
  'pending', 'succeeded', 'failed', 'refunded_late', 'needs_review'
);

CREATE TABLE payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  provider text NOT NULL,
  provider_reference text,
  amount_minor integer NOT NULL CHECK (amount_minor > 0),
  currency char(3) NOT NULL,
  status payment_attempt_status NOT NULL DEFAULT 'pending',
  checkout_url text,
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

-- A provider's reference identifies exactly one attempt.
CREATE UNIQUE INDEX payment_attempts_reference_unique
  ON payment_attempts (provider, provider_reference)
  WHERE provider_reference IS NOT NULL;

CREATE INDEX payment_attempts_booking_idx ON payment_attempts (booking_id, created_at DESC);
CREATE INDEX payment_attempts_pending_idx ON payment_attempts (status, created_at)
  WHERE status = 'pending';

-- File: backend/migrations/012_payment_attempts.sql
-- END OF FILE