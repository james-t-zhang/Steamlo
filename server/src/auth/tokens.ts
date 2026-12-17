import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** 256 bits from the OS CSPRNG, URL-safe. Given to the client as its session token. */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Session tokens are already high-entropy random values, so a fast SHA-256 is enough
 * (no salt or slow hash needed, unlike passwords).
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const EMAIL_CODE_LENGTH = 6;

/** Uniformly random 6-digit code, leading zeros allowed. */
export function newEmailCode(): string {
  return randomInt(0, 10 ** EMAIL_CODE_LENGTH)
    .toString()
    .padStart(EMAIL_CODE_LENGTH, '0');
}

/**
 * Codes are bound to their email in the hash. A 6-digit code is guessable offline, so the
 * real protection is the short expiry and attempt limit, not the hash itself.
 */
export function hashEmailCode(email: string, code: string): string {
  return createHash('sha256').update(`${email}:${code}`).digest('hex');
}

/** Constant-time comparison of two hex digests. */
export function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}
