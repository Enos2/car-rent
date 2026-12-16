-- Project: Via Nostra
-- File: backend/migrations/022_booking_extensions.sql
-- Purpose: Adds rental extensions: when a renter keeps the car for more days, each extension
--          is recorded with its dates and amounts (the extra rental, Via Nostra's commission
--          and the owner's share), and a payment attempt can belong to an extension, so a
--          payment that is confirmed later (M-Pesa) can be matched to it.

CREATE TYPE extension_status AS ENUM ('pending_payment', 'paid', 'cancelled');

CREATE TABLE booking_extensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  old_end_date date NOT NULL,
  new_end_date date NOT NULL,
  extra_days integer NOT NULL CHECK (extra_days > 0),
  rental_minor integer NOT NULL CHECK (rental_minor > 0),
  commission_minor integer NOT NULL CHECK (commission_minor >= 0),
  owner_share_minor integer NOT NULL CHECK (owner_share_minor >= 0),
  currency char(3) NOT NULL,
  status extension_status NOT NULL DEFAULT 'pending_payment',
  cancel_reason text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (new_end_date > old_end_date),
  CHECK (new_end_date - old_end_date = extra_days),
  CHECK (commission_minor + owner_share_minor = rental_minor)
);

-- A booking can have only one extension waiting for payment at a time.
CREATE UNIQUE INDEX booking_extensions_one_pending ON booking_extensions (booking_id) WHERE status = 'pending_payment';
CREATE INDEX booking_extensions_booking_idx ON booking_extensions (booking_id, created_at);

ALTER TABLE payment_attempts
  ADD COLUMN extension_id uuid REFERENCES booking_extensions(id) ON DELETE SET NULL;

-- File: backend/migrations/022_booking_extensions.sql
-- END OF FILE