-- Project: Via Nostra
-- File: backend/migrations/011_email_notifications.sql
-- Purpose: Adds email notifications: each person's choice of which kinds of
--          notification they also want by email, and the markers that make sure each
--          booking reminder (pick-up, return, overdue) is sent only once.

CREATE TABLE notification_preferences (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  email_enabled boolean NOT NULL,
  PRIMARY KEY (user_id, kind)
);

ALTER TABLE bookings
  ADD COLUMN pickup_reminder_sent_at timestamptz,
  ADD COLUMN return_reminder_sent_at timestamptz,
  ADD COLUMN overdue_notified_at timestamptz;

CREATE INDEX bookings_pickup_reminder_idx ON bookings (start_date)
  WHERE status = 'confirmed' AND pickup_reminder_sent_at IS NULL;

CREATE INDEX bookings_return_reminder_idx ON bookings (end_date)
  WHERE status IN ('handed_over', 'in_progress')
    AND return_reminder_sent_at IS NULL AND overdue_notified_at IS NULL;

-- File: backend/migrations/011_email_notifications.sql
-- END OF FILE