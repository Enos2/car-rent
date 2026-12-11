-- Project: Via Nostra
-- File: backend/migrations/017_blocked_dates_and_messages.sql
-- Purpose: Adds two features: dates an owner blocks on a car (so it cannot be booked
--          then), and the messages the renter and the owner of a booking send each other.

CREATE TABLE car_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  car_id uuid NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  note text CHECK (note IS NULL OR char_length(note) <= 200),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date),
  CHECK (end_date - start_date <= 366)
);

CREATE INDEX car_blocks_car_idx ON car_blocks (car_id, start_date);

CREATE TABLE booking_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX booking_messages_booking_idx ON booking_messages (booking_id, created_at);

-- File: backend/migrations/017_blocked_dates_and_messages.sql
-- END OF FILE