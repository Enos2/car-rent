-- Project: Via Nostra
-- File: backend/migrations/007_notifications_disputes.sql
-- Purpose: Adds notifications (the in-app bell) and disputes: a dispute on a booking,
--          the messages in it and the photo evidence people attach to it.

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

CREATE TYPE dispute_category AS ENUM (
  'car_damage', 'car_condition', 'no_show_or_late', 'extra_charges', 'safety', 'other'
);
CREATE TYPE dispute_status AS ENUM ('open', 'resolved', 'withdrawn');
CREATE TYPE dispute_outcome AS ENUM (
  'in_favour_of_opener', 'in_favour_of_other_party', 'no_fault'
);

CREATE TABLE disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  opened_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  category dispute_category NOT NULL,
  description text NOT NULL,
  status dispute_status NOT NULL DEFAULT 'open',
  outcome dispute_outcome,
  resolution text,
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- A booking can have only one open dispute at a time.
CREATE UNIQUE INDEX disputes_one_open_per_booking ON disputes (booking_id) WHERE status = 'open';
CREATE INDEX disputes_status_idx ON disputes (status, created_at);

CREATE TABLE dispute_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  author_role text NOT NULL CHECK (author_role IN ('renter', 'owner', 'staff')),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX dispute_messages_idx ON dispute_messages (dispute_id, created_at);

CREATE TABLE dispute_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  uploader_role text NOT NULL CHECK (uploader_role IN ('renter', 'owner', 'staff')),
  storage_key text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX dispute_attachments_idx ON dispute_attachments (dispute_id, created_at);

-- File: backend/migrations/007_notifications_disputes.sql
-- END OF FILE