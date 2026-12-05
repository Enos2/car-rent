-- Project: Via Nostra
-- File: backend/migrations/016_mpesa_and_receipts.sql
-- Purpose: Adds what M-Pesa and receipts need: the phone a renter paid from and the
--          M-Pesa transaction code on each payment attempt (the phone is erased when
--          the account is deleted), and the receipts themselves, each with a permanent
--          sequential number that is issued once and never changes.

ALTER TABLE payment_attempts
  ADD COLUMN phone text,
  ADD COLUMN provider_receipt text;

CREATE FUNCTION erase_payment_phone_on_account_deletion() RETURNS trigger AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    UPDATE payment_attempts SET phone = NULL
    WHERE booking_id IN (SELECT id FROM bookings WHERE renter_id = NEW.id);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_erase_payment_phone
  AFTER UPDATE OF deleted_at ON users
  FOR EACH ROW EXECUTE FUNCTION erase_payment_phone_on_account_deletion();

CREATE SEQUENCE receipt_number_seq START 1001;

CREATE TYPE receipt_kind AS ENUM ('payment', 'owner_statement');

CREATE TABLE receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigint NOT NULL UNIQUE DEFAULT nextval('receipt_number_seq'),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  kind receipt_kind NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, kind)
);

-- File: backend/migrations/016_mpesa_and_receipts.sql
-- END OF FILE