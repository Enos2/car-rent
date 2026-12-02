-- Project: Via Nostra
-- File: backend/migrations/013_staff_operations.sql
-- Purpose: Adds requests to reset two-factor login for a person who lost their phone
--          and their recovery codes. A different super admin decides each request.
--          The requests are erased when the account is deleted.

CREATE TYPE mfa_reset_status AS ENUM ('pending', 'approved', 'rejected', 'expired');

CREATE TABLE mfa_reset_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status mfa_reset_status NOT NULL DEFAULT 'pending',
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  decided_by uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- A person can have only one waiting request at a time.
CREATE UNIQUE INDEX mfa_reset_one_pending ON mfa_reset_requests (user_id) WHERE status = 'pending';
CREATE INDEX mfa_reset_queue_idx ON mfa_reset_requests (status, created_at);

CREATE FUNCTION erase_mfa_requests_on_account_deletion() RETURNS trigger AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    DELETE FROM mfa_reset_requests WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_erase_mfa_requests
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION erase_mfa_requests_on_account_deletion();

-- File: backend/migrations/013_staff_operations.sql
-- END OF FILE