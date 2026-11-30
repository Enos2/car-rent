-- Project: Via Nostra
-- File: backend/migrations/008_promotions.sql
-- Purpose: Adds promotions: the posts an owner makes to push one of their live cars
--          to the home feed. A car can have only one active promotion at a time.

CREATE TYPE promotion_status AS ENUM ('active', 'removed', 'hidden');

CREATE TABLE promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  car_id uuid NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  headline text NOT NULL CHECK (char_length(headline) BETWEEN 5 AND 100),
  body text CHECK (body IS NULL OR char_length(body) <= 500),
  status promotion_status NOT NULL DEFAULT 'active',
  hidden_reason text,
  hidden_by uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX promotions_one_active_per_car ON promotions (car_id) WHERE status = 'active';
CREATE INDEX promotions_feed_idx ON promotions (status, expires_at, created_at DESC);
CREATE INDEX promotions_owner_idx ON promotions (owner_id, created_at DESC);

-- File: backend/migrations/008_promotions.sql
-- END OF FILE