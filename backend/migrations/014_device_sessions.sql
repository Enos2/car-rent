-- Project: Via Nostra
-- File: backend/migrations/014_device_sessions.sql
-- Purpose: Adds app sessions for phones: a session per logged-in device, and the
--          refresh tokens that keep it logged in (each is replaced when used). A
--          change of password ends every session of that person, enforced here in the
--          database so no code path can forget it.

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_name text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('ios', 'android', 'web', 'other')),
  ip text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_reason text
);

CREATE INDEX auth_sessions_active_idx ON auth_sessions (user_id, last_used_at DESC)
  WHERE revoked_at IS NULL;

CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES auth_sessions(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz
);

CREATE INDEX refresh_tokens_session_idx ON refresh_tokens (session_id);

CREATE FUNCTION revoke_sessions_on_password_change() RETURNS trigger AS $$
BEGIN
  IF NEW.password_changed_at IS DISTINCT FROM OLD.password_changed_at THEN
    UPDATE auth_sessions
    SET revoked_at = now(), revoked_reason = 'password_changed'
    WHERE user_id = NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_revoke_sessions
  AFTER UPDATE OF password_changed_at ON users
  FOR EACH ROW EXECUTE FUNCTION revoke_sessions_on_password_change();

-- File: backend/migrations/014_device_sessions.sql
-- END OF FILE