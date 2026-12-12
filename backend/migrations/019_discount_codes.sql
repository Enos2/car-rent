-- Project: Via Nostra
-- File: backend/migrations/019_discount_codes.sql
-- Purpose: Adds discount codes: the codes finance staff create (a percentage or a fixed
--          amount, with dates and limits), a record of every booking that used one, and
--          on each booking the discount it got and the code used. Via Nostra pays for a
--          discount out of its own commission, so the owner's share never changes.

CREATE TYPE promo_kind AS ENUM ('percent', 'fixed');

CREATE TABLE promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK (code ~ '^[A-Z0-9]{4,20}$'),
  description text CHECK (description IS NULL OR char_length(description) <= 200),
  kind promo_kind NOT NULL,
  percent_bps integer CHECK (percent_bps BETWEEN 1 AND 5000),
  amount_minor integer CHECK (amount_minor > 0),
  currency char(3),
  starts_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  per_user_limit integer NOT NULL DEFAULT 1 CHECK (per_user_limit > 0),
  min_days integer NOT NULL DEFAULT 1 CHECK (min_days > 0),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > starts_at),
  CHECK (
    (kind = 'percent' AND percent_bps IS NOT NULL AND amount_minor IS NULL AND currency IS NULL)
    OR (kind = 'fixed' AND amount_minor IS NOT NULL AND currency IS NOT NULL AND percent_bps IS NULL)
  )
);

CREATE UNIQUE INDEX promo_codes_code_key ON promo_codes (code);

CREATE TABLE promo_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_id uuid NOT NULL REFERENCES promo_codes(id) ON DELETE RESTRICT,
  booking_id uuid NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  discount_minor integer NOT NULL CHECK (discount_minor > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX promo_redemptions_promo_idx ON promo_redemptions (promo_id);
CREATE INDEX promo_redemptions_user_idx ON promo_redemptions (user_id, promo_id);

ALTER TABLE bookings
  ADD COLUMN discount_minor integer NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  ADD COLUMN promo_code text;

-- File: backend/migrations/019_discount_codes.sql
-- END OF FILE