-- Project: Via Nostra
-- File: backend/migrations/029_support_replies.sql
-- Purpose: Keeps the answer staff sent to a support message.

ALTER TABLE support_requests ADD COLUMN reply text;

-- File: backend/migrations/029_support_replies.sql
-- END OF FILE