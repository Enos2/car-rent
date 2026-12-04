-- Project: Via Nostra
-- File: backend/migrations/015_push_tokens.sql
-- Purpose: Adds push notification addresses: one row per phone that turned notifications
--          on. An address is deleted by the database itself when its device session is
--          ended (logout, password change, stolen-token alert) and when an account is
--          deleted, so a logged-out phone never keeps receiving someone's messages.

CREATE TABLE push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id uuid REFERENCES auth_sessions(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  platform text NOT NULL CHECK (platform IN ('ios', 'android')),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX push_tokens_user_idx ON push_tokens (user_id, last_seen_at DESC);

CREATE FUNCTION delete_push_tokens_on_session_end() RETURNS trigger AS $$
BEGIN
  IF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL THEN
    DELETE FROM push_tokens WHERE session_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER auth_sessions_delete_push_tokens
  AFTER UPDATE OF revoked_at ON auth_sessions
  FOR EACH ROW EXECUTE FUNCTION delete_push_tokens_on_session_end();

CREATE FUNCTION delete_push_tokens_on_account_deletion() RETURNS trigger AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    DELETE FROM push_tokens WHERE user_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_delete_push_tokens
  AFTER UPDATE OF deleted_at ON users
  FOR EACH ROW EXECUTE FUNCTION delete_push_tokens_on_account_deletion();

-- File: backend/migrations/015_push_tokens.sql
-- END OF FILE