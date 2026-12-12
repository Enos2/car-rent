-- Project: Via Nostra
-- File: backend/migrations/020_insurance_watch.sql
-- Purpose: Adds the insurance expiry watch: a flag that tells a car paused because its
--          insurance ended from one the owner paused themselves, the renewals an owner
--          uploads for staff to check, and a record of which expiry warnings were already
--          sent so each is sent only once.

ALTER TABLE cars ADD COLUMN insurance_paused boolean NOT NULL DEFAULT false;

CREATE TYPE renewal_status AS ENUM ('pending', 'approved', 'rejected');

CREATE TABLE insurance_renewals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  car_id uuid NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  storage_key text NOT NULL UNIQUE,
  original_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  expires_on date NOT NULL,
  status renewal_status NOT NULL DEFAULT 'pending',
  rejection_reason text,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- A car can have only one renewal waiting for review at a time.
CREATE UNIQUE INDEX insurance_renewals_one_pending ON insurance_renewals (car_id) WHERE status = 'pending';
CREATE INDEX insurance_renewals_status_idx ON insurance_renewals (status, created_at);

CREATE TABLE insurance_warnings (
  car_id uuid NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  expires_on date NOT NULL,
  threshold smallint NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (car_id, expires_on, threshold)
);

-- File: backend/migrations/020_insurance_watch.sql
-- END OF FILE