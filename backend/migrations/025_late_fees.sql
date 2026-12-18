-- Project: Via Nostra
-- File: backend/migrations/025_late_fees.sql
-- Purpose: Adds late-return fees: a booking records how much of the amount kept from the
--          renter's deposit was a late-return fee (the rest of it, if any, is a damage
--          deduction), so the receipt and the owner's statement can show them separately.

ALTER TABLE bookings
  ADD COLUMN late_fee_minor integer NOT NULL DEFAULT 0 CHECK (late_fee_minor >= 0),
  ADD CONSTRAINT bookings_late_fee_within_deduction CHECK (late_fee_minor <= deposit_deduction_minor);

-- File: backend/migrations/025_late_fees.sql
-- END OF FILE