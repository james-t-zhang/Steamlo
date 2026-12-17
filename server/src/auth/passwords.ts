// Passwords are hashed, never encrypted: a hash can't be reversed, even by us.
// Argon2id is the algorithm OWASP and RFC 9106 recommend for password storage.
// The output is a PHC string ($argon2id$v=19$m=...,t=...,p=...$salt$hash) that carries
// its own random salt and parameters, so it's the only thing we store.

import { hash, verify, type Algorithm, type Options } from '@node-rs/argon2';
import { badRequest } from '../lib/errors';

/** OWASP Password Storage Cheat Sheet baseline for Argon2id. */
const ARGON2_OPTIONS: Options = {
  algorithm: 2 as Algorithm, // Algorithm.Argon2id (a const enum, so it can't be imported as a value)
  memoryCost: 19_456, // KiB (19 MiB)
  timeCost: 2,
  parallelism: 1,
};

// NIST SP 800-63B: at least 8 characters, allow long passphrases, no composition rules.
// The max keeps a single request from making us hash megabytes.
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export function validatePassword(password: unknown): string {
  if (typeof password !== 'string') throw badRequest('Enter your password.');
  if (password.length < PASSWORD_MIN_LENGTH) {
    throw badRequest(`Use at least ${PASSWORD_MIN_LENGTH} characters for your password.`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw badRequest(`Use at most ${PASSWORD_MAX_LENGTH} characters for your password.`);
  }
  return password;
}

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false; // malformed hash
  }
}

/**
 * Sign-in for an unknown email still runs one verification against this hash, so the
 * response takes as long as for a real account and timing doesn't reveal which emails exist.
 */
let dummyHash: Promise<string> | null = null;
export async function verifyDummyPassword(password: string): Promise<false> {
  dummyHash ??= hashPassword('steamlo-timing-equalizer');
  await verifyPassword(await dummyHash, password);
  return false;
}
