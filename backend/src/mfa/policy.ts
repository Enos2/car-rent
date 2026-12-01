// Project: Via Nostra
// File: backend/src/mfa/policy.ts
// Purpose: Decides whether a person is required to use two-factor login. Staff must in
//          production; in development it is optional unless STAFF_MFA=required is set
//          in backend/.env.

import { isStaff } from '../auth/permissions.js';
import { config } from '../config.js';
import type { UserRole } from '../users/repository.js';

export function staffMfaMode(): 'required' | 'optional' {
  const setting = process.env.STAFF_MFA;
  if (setting === 'required' || setting === 'optional') {
    return setting;
  }
  return config.isProduction ? 'required' : 'optional';
}

export function mfaRequiredFor(roles: readonly UserRole[]): boolean {
  return staffMfaMode() === 'required' && isStaff(roles);
}

// File: backend/src/mfa/policy.ts
// END OF FILE