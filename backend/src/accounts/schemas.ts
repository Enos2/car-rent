// Project: Via Nostra
// File: backend/src/accounts/schemas.ts
// Purpose: Describes and validates what the API accepts for account security: the
//          password rules, email links, resetting and changing a password, editing a
//          profile, and deleting an account.

import { z } from 'zod';

export const passwordSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/[A-Za-z]/, 'must contain at least one letter')
  .regex(/\d/, 'must contain at least one number');

export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, 'is not a valid link');

const email = z.string().trim().toLowerCase().max(255).pipe(z.email());

const PHONE_PATTERN = /^\+?[0-9][0-9 ()-]{5,18}[0-9]$/;

export const forgotSchema = z.strictObject({ email });

export const resetSchema = z.strictObject({ token: tokenSchema, password: passwordSchema });

export const verifyEmailSchema = z.strictObject({ token: tokenSchema });

export const changePasswordSchema = z
  .strictObject({
    currentPassword: z.string().min(1).max(64),
    newPassword: passwordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ['newPassword'],
    message: 'must be different from the current password',
  });

export const profileSchema = z
  .strictObject({
    fullName: z.string().trim().min(1).max(255).optional(),
    // An empty text clears the phone number.
    phone: z
      .union([z.literal(''), z.string().trim().regex(PHONE_PATTERN, 'must be a valid phone number')])
      .optional(),
  })
  .refine((changes) => Object.keys(changes).length > 0, {
    message: 'Send at least one field to change',
  });

export const deleteAccountSchema = z.strictObject({
  password: z.string().min(1).max(64),
  confirm: z.literal('DELETE', 'Type DELETE to confirm'),
});

// File: backend/src/accounts/schemas.ts
// END OF FILE