// Project: Via Nostra
// File: backend/tests/unit/security.test.ts
// Purpose: Tests the security building blocks that need no database: password hashing,
//          which staff rank may do what, and the check of an uploaded file's real type.

import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/auth/password.js';
import { PERMISSIONS, hasPermission, isStaff, permissionsFor } from '../../src/auth/permissions.js';
import { detectMime } from '../../src/storage/files.js';

describe('passwords', () => {
  it('never stores the password itself, and checks it correctly', async () => {
    const stored = await hashPassword('Correct-horse-1');
    expect(stored).not.toContain('Correct-horse-1');
    expect(await verifyPassword('Correct-horse-1', stored)).toBe(true);
    expect(await verifyPassword('Wrong-horse-1', stored)).toBe(false);
  });

  it('gives the same password a different hash each time', async () => {
    const first = await hashPassword('Same-password-1');
    const second = await hashPassword('Same-password-1');
    expect(first).not.toBe(second);
  });

  it('rejects a damaged stored hash instead of crashing', async () => {
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false);
    expect(await verifyPassword('anything', 'scrypt$1$2$3')).toBe(false);
    expect(await verifyPassword('anything', '')).toBe(false);
  });
});

describe('permissions', () => {
  it('gives renters and owners no staff permissions', () => {
    expect(permissionsFor(['renter', 'owner'])).toEqual([]);
    expect(hasPermission(['renter'], 'users.read')).toBe(false);
    expect(isStaff(['renter', 'owner'])).toBe(false);
  });

  it('gives each staff rank only its own permissions', () => {
    expect(hasPermission(['finance_admin'], 'finance.manage')).toBe(true);
    expect(hasPermission(['finance_admin'], 'verification.review')).toBe(false);
    expect(hasPermission(['verification_officer'], 'verification.review')).toBe(true);
    expect(hasPermission(['verification_officer'], 'finance.read')).toBe(false);
    expect(hasPermission(['hub_manager'], 'cars.inspect')).toBe(true);
    expect(hasPermission(['hub_manager'], 'staff.manage')).toBe(false);
    expect(isStaff(['support_agent'])).toBe(true);
  });

  it('gives a super admin every permission', () => {
    for (const permission of PERMISSIONS) {
      expect(hasPermission(['super_admin'], permission)).toBe(true);
    }
  });

  it('adds up the permissions of several roles', () => {
    const combined = permissionsFor(['finance_admin', 'content_moderator']);
    expect(combined).toContain('finance.manage');
    expect(combined).toContain('content.manage');
    expect(combined).not.toContain('staff.manage');
  });
});

describe('detectMime', () => {
  it('recognises a JPEG, a PNG and a PDF by their first bytes', () => {
    expect(detectMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]))).toBe('image/jpeg');
    expect(
      detectMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])),
    ).toBe('image/png');
    expect(detectMime(Buffer.from('%PDF-1.7\n1 0 obj'))).toBe('application/pdf');
  });

  it('rejects programs, text and files that are too short', () => {
    expect(detectMime(Buffer.from('MZ\x90\x00\x03'))).toBeNull();
    expect(detectMime(Buffer.from('hello world'))).toBeNull();
    expect(detectMime(Buffer.from('%PDF'))).toBeNull();
    expect(detectMime(Buffer.alloc(0))).toBeNull();
  });
});

// File: backend/tests/unit/security.test.ts
// END OF FILE