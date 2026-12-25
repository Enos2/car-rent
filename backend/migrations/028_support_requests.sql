-- Project: Via Nostra
-- File: backend/migrations/028_support_requests.sql
-- Purpose: Messages people send to the support team from the Help page.

CREATE TABLE support_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL,
  resolved_at timestamptz,
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX support_requests_open_idx ON support_requests (created_at) WHERE resolved_at IS NULL;

-- File: backend/migrations/028_support_requests.sql
-- END OF FILE