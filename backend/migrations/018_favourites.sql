-- Project: Via Nostra
-- File: backend/migrations/018_favourites.sql
-- Purpose: Adds saved cars: the cars a person marked to come back to. A saved car is
--          removed when the car is deleted, and a person's list is erased when their
--          account is deleted.

CREATE TABLE favourites (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  car_id uuid NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, car_id)
);

CREATE INDEX favourites_user_idx ON favourites (user_id, created_at DESC);

CREATE FUNCTION erase_favourites_on_account_deletion() RETURNS trigger AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    DELETE FROM favourites WHERE user_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_erase_favourites
  AFTER UPDATE OF deleted_at ON users
  FOR EACH ROW EXECUTE FUNCTION erase_favourites_on_account_deletion();

-- File: backend/migrations/018_favourites.sql
-- END OF FILE