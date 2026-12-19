-- Project: Via Nostra
-- File: backend/migrations/021_booking_photos.sql
-- Purpose: Adds condition photos on a booking: the photos a hub manager takes of the car
--          when it is handed over and when it comes back, kept as evidence for the renter
--          and the owner.

CREATE TYPE booking_photo_stage AS ENUM ('handover', 'return');

CREATE TABLE booking_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  stage booking_photo_stage NOT NULL,
  storage_key text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX booking_photos_booking_idx ON booking_photos (booking_id, stage, created_at);

-- File: backend/migrations/021_booking_photos.sql
-- END OF FILE