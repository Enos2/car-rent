-- Project: Via Nostra
-- File: backend/migrations/024_weekend_pricing.sql
-- Purpose: Adds weekend pricing: each car can charge more (up to double) or less (down to
--          half) for the days that fall on a Saturday or a Sunday. Zero means no change, which
--          is what every existing car gets.

ALTER TABLE cars
  ADD COLUMN weekend_adjust_percent smallint NOT NULL DEFAULT 0
    CHECK (weekend_adjust_percent BETWEEN -50 AND 100);

-- File: backend/migrations/024_weekend_pricing.sql
-- END OF FILE