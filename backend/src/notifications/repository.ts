// Project: Via Nostra
// File: backend/src/notifications/repository.ts
// Purpose: Database queries for reading notifications: list a person's notifications,
//          count the unread ones, and mark one or all of them as read.

import { pool } from '../db.js';

export type NotificationRow = {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
};

export async function listNotifications(
  userId: string,
  options: { unreadOnly: boolean; limit: number; offset: number },
): Promise<{ items: NotificationRow[]; total: number }> {
  const where = options.unreadOnly ? 'user_id = $1 AND read_at IS NULL' : 'user_id = $1';
  const total = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM notifications WHERE ${where}`,
    [userId],
  );
  const items = await pool.query<NotificationRow>(
    `SELECT id, kind, title, body, link, read_at AS "readAt", created_at AS "createdAt"
     FROM notifications WHERE ${where}
     ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
    [userId, options.limit, options.offset],
  );
  return { items: items.rows, total: total.rows[0]?.count ?? 0 };
}

export async function countUnread(userId: string): Promise<number> {
  const result = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
    [userId],
  );
  return result.rows[0]?.count ?? 0;
}

export async function markRead(userId: string, id: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE notifications SET read_at = COALESCE(read_at, now())
     WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function markAllRead(userId: string): Promise<number> {
  const result = await pool.query(
    `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`,
    [userId],
  );
  return result.rowCount ?? 0;
}

// File: backend/src/notifications/repository.ts
// END OF FILE