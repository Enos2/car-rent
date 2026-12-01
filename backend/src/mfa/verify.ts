// Project: Via Nostra
// File: backend/src/mfa/verify.ts
// Purpose: Checks the second factor a person typed: either the 6-digit code from their
//          authenticator app (each code works once) or one of their recovery codes
//          (each works once).

import { decryptSecret } from './crypto.js';
import { hashRecoveryCode } from './recovery.js';
import { consumeRecoveryCode, getSecretRecord, markStepUsed } from './repository.js';
import { verifyTotp } from './totp.js';

export async function checkSecondFactor(userId: string, code: string): Promise<boolean> {
  const record = await getSecretRecord(userId);
  if (!record.secretEnc || !record.enabledAt) {
    return false;
  }
  const text = code.trim();
  if (/^\d{6}$/.test(text)) {
    const step = verifyTotp(decryptSecret(record.secretEnc), text, { lastStep: record.lastStep });
    return step !== null && (await markStepUsed(userId, step));
  }
  return consumeRecoveryCode(userId, hashRecoveryCode(text));
}

// File: backend/src/mfa/verify.ts
// END OF FILE