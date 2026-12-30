-- Project: Via Nostra
-- File: backend/migrations/030_agreement_acceptance.sql
-- Purpose: Records when the renter accepted the rental agreement online, and which wording.

ALTER TABLE bookings
  ADD COLUMN agreement_accepted_at timestamptz,
  ADD COLUMN agreement_version text;

-- File: backend/migrations/030_agreement_acceptance.sql
-- END OF FILE