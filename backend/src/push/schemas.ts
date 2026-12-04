// Project: Via Nostra
// File: backend/src/push/schemas.ts
// Purpose: Describes and validates what a phone sends to turn push notifications on or
//          off: its Expo push address and its platform.

import { z } from 'zod';

export const pushTokenSchema = z
  .string()
  .regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,60}\]$/, 'is not a valid push address');

export const registerPushSchema = z.strictObject({
  token: pushTokenSchema,
  platform: z.enum(['ios', 'android']),
});

export const removePushSchema = z.strictObject({ token: pushTokenSchema });

// File: backend/src/push/schemas.ts
// END OF FILE