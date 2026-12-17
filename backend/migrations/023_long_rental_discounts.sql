-- Project: Via Nostra
-- File: backend/migrations/023_long_rental_discounts.sql
-- Purpose: Adds long-rental discounts: each car can offer a percentage off for rentals of 7
--          days or more and a larger one for 28 days or more (at most 50%, and the longer
--          rental never gets a smaller discount), and each booking records how much of its
--          price this discount took off, for the receipt and the owner's statement.

ALTER TABLE cars
  ADD COLUMN weekly_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (weekly_discount_percent BETWEEN 0 AND 50),
  ADD COLUMN monthly_discount_percent smallint NOT NULL DEFAULT 0
    CHECK (monthly_discount_percent BETWEEN 0 AND 50),
  ADD CONSTRAINT cars_monthly_at_least_weekly CHECK (monthly_discount_percent >= weekly_discount_percent);

ALTER TABLE bookings
  ADD COLUMN long_stay_discount_minor integer NOT NULL DEFAULT 0
    CHECK (long_stay_discount_minor >= 0);

-- File: backend/migrations/023_long_rental_discounts.sql
-- END OF FILE