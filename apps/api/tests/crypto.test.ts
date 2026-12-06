import { describe, expect, it } from 'vitest';
import { decryptField, encryptField, hashPassword, verifyPassword } from '@/lib/crypto.js';
import { validatePasswordPolicy } from '@/lib/passwords.js';

describe('crypto & password policy', () => {
  const key = Buffer.alloc(32, 42).toString('base64');

  it('encrypts and decrypts fields with AES-256-GCM and random IVs', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const enc1 = encryptField(secret, key);
    const enc2 = encryptField(secret, key);

    expect(enc1).not.toBe(enc2);
    expect(enc1.startsWith('k1:v1:')).toBe(true);
    expect(decryptField(enc1, key)).toBe(secret);
    expect(decryptField(enc2, key)).toBe(secret);
  });

  it('rejects tampered AES-256-GCM ciphertext', () => {
    const enc = encryptField('sensitive-totp-secret', key);
    const parts = enc.split(':');
    const tamperedCt = Buffer.from(parts[3]!, 'base64');
    tamperedCt[0] = (tamperedCt[0]! ^ 0xff) & 0xff;
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${tamperedCt.toString('base64')}`;

    expect(() => decryptField(tampered, key)).toThrow();
  });

  it('hashes and verifies passwords with Argon2id', async () => {
    const hash = await hashPassword('Correct-Horse-Battery-99!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'Correct-Horse-Battery-99!')).toBe(true);
    expect(await verifyPassword(hash, 'Wrong-Password-99!')).toBe(false);
  });

  it('enforces minimum length and rejects common passwords', () => {
    expect(validatePasswordPolicy('short').ok).toBe(false);
    expect(validatePasswordPolicy('password123').ok).toBe(false);
    expect(validatePasswordPolicy('nexacorp2026').ok).toBe(false);
    expect(validatePasswordPolicy('UniqueInvestigator!2026').ok).toBe(true);
  });
});
