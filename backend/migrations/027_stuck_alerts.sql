-- Project: Via Nostra
-- File: backend/migrations/027_stuck_alerts.sql
-- Purpose: Remembers which "stuck work" alerts were already sent, so staff and owners are told once
--          per item and per level (a first warning, and a stronger one later) and never
--          again for the same thing.

CREATE TABLE stuck_alerts (
  kind text NOT NULL,
  entity_id uuid NOT NULL,
  level smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, entity_id, level)
);

CREATE INDEX stuck_alerts_created_idx ON stuck_alerts (created_at);

-- File: backend/migrations/027_stuck_alerts.sql
-- END OF FILE