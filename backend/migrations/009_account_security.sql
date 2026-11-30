-- Project: Via Nostra
-- File: backend/migrations/009_account_security.sql
-- Purpose: Adds account security: phone number, email verification, the moment a
--          password last changed (to end old sessions), failed-login counting and
--          locking, the deleted-account marker, and the one-time tokens used for
--          confirming an email and resetting a password.

ALTER TABLE users
  ADD COLUMN phone text,
  ADD COLUMN email_verified_at timestamptz,
  ADD COLUMN password_changed_at timestamptz,
  ADD COLUMN failed_logins smallint NOT NULL DEFAULT 0,
  ADD COLUMN locked_until timestamptz,
  ADD COLUMN deleted_at timestamptz;

-- Everyone who signed up before this change keeps working: their email is trusted.
UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL;

CREATE TYPE account_token_kind AS ENUM ('email_verify', 'password_reset');

CREATE TABLE account_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind account_token_kind NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX account_tokens_open_idx ON account_tokens (user_id, kind) WHERE used_at IS NULL;

-- File: backend/migrations/009_account_security.sql
-- END OF FILE