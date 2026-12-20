-- Project: Via Nostra
-- File: backend/migrations/026_availability_alerts.sql
-- Purpose: Adds availability alerts: a renter can ask to be told when a car that is booked on
--          the dates they want becomes free on those dates. An alert is kept until its dates
--          pass, and is marked once the renter has been told, so they are told only once.

CREATE TABLE availability_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  car_id uuid NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date),
  UNIQUE (user_id, car_id, start_date, end_date)
);

CREATE INDEX availability_alerts_waiting_idx ON availability_alerts (car_id, start_date) WHERE notified_at IS NULL;
CREATE INDEX availability_alerts_user_idx ON availability_alerts (user_id, start_date);

-- File: backend/migrations/026_availability_alerts.sql
-- END OF FILE