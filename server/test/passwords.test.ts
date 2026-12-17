import { describe, expect, it } from 'vitest';
import { hashPassword, validatePassword, verifyPassword } from '../src/auth/passwords';
import { hashEmailCode, newEmailCode, newSessionToken, safeEqualHex } from '../src/auth/tokens';

describe('password hashing', () => {
  it('uses Argon2id with a unique salt per hash', async () => {
    const a = await hashPassword('hunter22hunter22');
    const b = await hashPassword('hunter22hunter22');
    expect(a).toMatch(/^\$argon2id\$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword(a, 'hunter22hunter22')).toBe(true);
    expect(await verifyPassword(a, 'hunter22hunter23')).toBe(false);
  });

  it('treats a malformed hash as a failed match', async () => {
    expect(await verifyPassword('not-a-hash', 'anything')).toBe(false);
  });

  it('validates length only (NIST 800-63B)', () => {
    expect(validatePassword('alllowercase')).toBe('alllowercase');
    expect(() => validatePassword('1234567')).toThrow(/at least 8/);
    expect(() => validatePassword('x'.repeat(129))).toThrow(/at most 128/);
    expect(() => validatePassword(undefined)).toThrow(/Enter your password/);
  });
});

describe('tokens and codes', () => {
  it('session tokens are 256-bit and unique', () => {
    const tokens = new Set(Array.from({ length: 100 }, newSessionToken));
    expect(tokens.size).toBe(100);
    expect([...tokens][0]).toMatch(/^[\w-]{43}$/);
  });

  it('email codes are 6 digits', () => {
    for (let i = 0; i < 200; i++) expect(newEmailCode()).toMatch(/^\d{6}$/);
  });

  it('code hashes are bound to the email', () => {
    expect(hashEmailCode('a@x.com', '123456')).not.toBe(hashEmailCode('b@x.com', '123456'));
    expect(safeEqualHex(hashEmailCode('a@x.com', '123456'), hashEmailCode('a@x.com', '123456'))).toBe(true);
  });
});
