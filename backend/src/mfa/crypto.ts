// Project: Via Nostra
// File: backend/src/mfa/crypto.ts
// Purpose: Encrypts and decrypts the authenticator secret before it is stored, so a
//          leaked database alone cannot be used to make login codes. The key comes
//          from MFA_ENCRYPTION_KEY, or from JWT_SECRET when that is not set.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { config } from '../config.js';

function key(): Buffer {
  const own = process.env.MFA_ENCRYPTION_KEY ?? '';
  if (own && own.length < 32) {
    throw new Error('MFA_ENCRYPTION_KEY must be at least 32 characters');
  }
  const material = own || config.jwtSecret;
  return Buffer.from(hkdfSync('sha256', material, 'via-nostra-mfa', 'totp-secret-v1', 32));
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [
    'v1',
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    data.toString('base64url'),
  ].join('.');
}

export function decryptSecret(blob: string): string {
  const [version, iv, tag, data] = blob.split('.');
  if (version !== 'v1' || !iv || !tag || !data) {
    throw new Error('The stored secret cannot be read');
  }
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

// File: backend/src/mfa/crypto.ts
// END OF FILE