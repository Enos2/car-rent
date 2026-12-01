-- Project: Via Nostra
-- File: backend/migrations/010_two_factor.sql
-- Purpose: Adds two-factor login: the encrypted authenticator secret, the single-use
--          recovery codes, and the short-lived "password was right, now the code"
--          challenges. Deleting an account erases its two-factor data.

ALTER TABLE users
  ADD COLUMN totp_secret_enc text,
  ADD COLUMN totp_enabled_at timestamptz,
  ADD COLUMN totp_last_step integer;

CREATE TABLE mfa_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_hash)
);

CREATE INDEX mfa_recovery_codes_open_idx ON mfa_recovery_codes (user_id) WHERE used_at IS NULL;

CREATE TABLE mfa_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  attempts smallint NOT NULL DEFAULT 0,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX mfa_challenges_user_idx ON mfa_challenges (user_id, created_at DESC);

CREATE FUNCTION erase_mfa_on_account_deletion() RETURNS trigger AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    NEW.totp_secret_enc := NULL;
    NEW.totp_enabled_at := NULL;
    NEW.totp_last_step := NULL;
    DELETE FROM mfa_recovery_codes WHERE user_id = NEW.id;
    DELETE FROM mfa_challenges WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_erase_mfa
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION erase_mfa_on_account_deletion();

-- File: backend/migrations/010_two_factor.sql
-- END OF FILE