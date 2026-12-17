import type { AuthSession, AuthUser, VerificationRequired } from '@steamlo/shared';
import type { Db } from '../db/prisma';
import { EmailCodePurpose, Prisma, type User } from '../generated/prisma/client';
import { badRequest, HttpError, notConfigured } from '../lib/errors';
import type { GoogleProfile, GoogleVerifier } from './google';
import { signInCodeEmail, verifyEmailEmail, type Mailer } from './mailer';
import { hashPassword, validatePassword, verifyDummyPassword, verifyPassword } from './passwords';
import { EMAIL_CODE_LENGTH, hashEmailCode, hashToken, newEmailCode, newSessionToken, safeEqualHex } from './tokens';

const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
/** Only touch lastUsedAt this often, so authenticated reads don't each cost a write. */
const SESSION_TOUCH_INTERVAL_MS = 60 * 60_000;
const CODE_TTL_MINUTES = 10;
const CODE_MAX_ATTEMPTS = 5;
const CODE_RESEND_COOLDOWN_MS = 60_000;
const EMAIL_MAX_LENGTH = 254;

const invalidCredentials = () => new HttpError(401, 'invalid_credentials', 'Incorrect email or password');
const invalidCode = () => new HttpError(400, 'invalid_code', 'That code is incorrect or has expired');

export function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('Email is required');
  const email = value.trim().toLowerCase();
  if (email.length > EMAIL_MAX_LENGTH || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw badRequest('Enter a valid email address');
  }
  return email;
}

export function toAuthUser(user: User): AuthUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    avatarUrl: user.avatarUrl,
    hasPassword: user.passwordHash !== null,
    hasGoogle: user.googleId !== null,
    emailVerified: user.emailVerifiedAt !== null,
    createdAt: user.createdAt.toISOString(),
  };
}

export interface AuthServiceDeps {
  db: Db;
  mailer: Mailer;
  /** Null when Google sign-in isn't configured. */
  google?: GoogleVerifier | null;
  now?: () => Date;
}

export function createAuthService({ db, mailer, google = null, now = () => new Date() }: AuthServiceDeps) {
  async function startSession(user: User): Promise<AuthSession> {
    const token = newSessionToken();
    const expiresAt = new Date(now().getTime() + SESSION_TTL_MS);
    await db.session.create({ data: { tokenHash: hashToken(token), userId: user.id, expiresAt } });
    return { token, expiresAt: expiresAt.toISOString(), user: toAuthUser(user) };
  }

  /**
   * Emails a fresh code and invalidates older ones. Within the resend cooldown it either
   * throws 429 (an explicit "send me a code") or does nothing (a code is already on its way).
   */
  async function sendCode(email: string, purpose: EmailCodePurpose, onCooldown: 'throw' | 'skip'): Promise<void> {
    const latest = await db.emailCode.findFirst({ where: { email }, orderBy: { createdAt: 'desc' } });
    if (latest && now().getTime() - latest.createdAt.getTime() < CODE_RESEND_COOLDOWN_MS) {
      if (onCooldown === 'skip') return;
      throw new HttpError(429, 'too_many_requests', 'A code was just sent. Wait a minute before requesting another.');
    }

    const code = newEmailCode();
    const [, record] = await db.$transaction([
      // Only the newest code works.
      db.emailCode.updateMany({ where: { email, consumedAt: null }, data: { consumedAt: now() } }),
      db.emailCode.create({
        data: {
          email,
          purpose,
          codeHash: hashEmailCode(email, code),
          expiresAt: new Date(now().getTime() + CODE_TTL_MINUTES * 60_000),
          createdAt: now(),
        },
      }),
    ]);

    const message =
      purpose === EmailCodePurpose.VERIFY_EMAIL
        ? verifyEmailEmail(email, code, CODE_TTL_MINUTES)
        : signInCodeEmail(email, code, CODE_TTL_MINUTES);
    try {
      await mailer.send(message);
    } catch (err) {
      // Drop the unsent code so the resend cooldown doesn't block an immediate retry.
      await db.emailCode.deleteMany({ where: { id: record.id } });
      console.error('Failed to send code email:', err);
      throw new HttpError(502, 'email_failed', "We couldn't send the email. Check the address and try again.");
    }
  }

  function verificationRequired(email: string): VerificationRequired {
    return { verificationRequired: true, email };
  }

  /** Fills in profile fields from Google without overwriting anything the user already has. */
  function profileUpdates(user: User | null, profile: GoogleProfile) {
    return {
      firstName: user?.firstName ?? profile.firstName,
      lastName: user?.lastName ?? profile.lastName,
      avatarUrl: user?.avatarUrl ?? profile.avatarUrl,
    };
  }

  return {
    /**
     * Creates a password account and emails a verification code. The account can't sign in
     * until the code is entered. Re-signing up with an unverified email replaces its password,
     * so nobody can squat an address they don't own.
     */
    async signUp(emailInput: unknown, passwordInput: unknown): Promise<VerificationRequired> {
      const email = normalizeEmail(emailInput);
      const passwordHash = await hashPassword(validatePassword(passwordInput));

      const existing = await db.user.findUnique({ where: { email } });
      if (existing?.emailVerifiedAt) {
        throw new HttpError(409, 'email_taken', 'An account with this email already exists. Sign in instead.');
      }
      try {
        if (existing) await db.user.update({ where: { id: existing.id }, data: { passwordHash } });
        else await db.user.create({ data: { email, passwordHash } });
      } catch (err) {
        // Lost a race with a parallel sign-up for the same email.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new HttpError(409, 'email_taken', 'An account with this email already exists. Sign in instead.');
        }
        throw err;
      }

      await sendCode(email, EmailCodePurpose.VERIFY_EMAIL, 'skip');
      return verificationRequired(email);
    },

    async signInWithPassword(emailInput: unknown, passwordInput: unknown): Promise<AuthSession | VerificationRequired> {
      const email = normalizeEmail(emailInput);
      if (typeof passwordInput !== 'string' || passwordInput.length === 0) throw invalidCredentials();
      const password = passwordInput.slice(0, 1024);

      const user = await db.user.findUnique({ where: { email } });
      // Same work and same error whether the account is missing, has no password, or the password is wrong.
      if (!user?.passwordHash) {
        await verifyDummyPassword(password);
        throw invalidCredentials();
      }
      if (!(await verifyPassword(user.passwordHash, password))) throw invalidCredentials();

      // Correct password, but the email was never confirmed: send (or reuse) a code first.
      if (!user.emailVerifiedAt) {
        await sendCode(email, EmailCodePurpose.VERIFY_EMAIL, 'skip');
        return verificationRequired(email);
      }
      return startSession(user);
    },

    /**
     * Emails a passwordless sign-in code. Responds the same whether or not an account exists:
     * verifying the code creates the account if needed.
     */
    async requestEmailCode(emailInput: unknown): Promise<void> {
      await sendCode(normalizeEmail(emailInput), EmailCodePurpose.SIGN_IN, 'throw');
    },

    async verifyEmailCode(emailInput: unknown, codeInput: unknown): Promise<AuthSession> {
      const email = normalizeEmail(emailInput);
      const code = typeof codeInput === 'string' ? codeInput.replace(/\s/g, '') : '';
      if (!new RegExp(`^\\d{${EMAIL_CODE_LENGTH}}$`).test(code)) throw invalidCode();

      const record = await db.emailCode.findFirst({
        where: { email, consumedAt: null, expiresAt: { gt: now() } },
        orderBy: { createdAt: 'desc' },
      });
      if (!record) throw invalidCode();

      // Count the attempt before checking, atomically, so parallel guesses can't exceed the limit.
      const counted = await db.emailCode.updateMany({
        where: { id: record.id, attempts: { lt: CODE_MAX_ATTEMPTS } },
        data: { attempts: { increment: 1 } },
      });
      if (counted.count === 0) throw invalidCode();
      if (!safeEqualHex(record.codeHash, hashEmailCode(email, code))) throw invalidCode();

      // Single use: only one concurrent request can consume it.
      const consumed = await db.emailCode.updateMany({
        where: { id: record.id, consumedAt: null },
        data: { consumedAt: now() },
      });
      if (consumed.count === 0) throw invalidCode();

      // A correct code proves the user controls the inbox.
      const existing = await db.user.findUnique({ where: { email } });
      let user: User;
      if (!existing) {
        user = await db.user.create({ data: { email, emailVerifiedAt: now() } });
      } else if (!existing.emailVerifiedAt) {
        user = await db.user.update({
          where: { id: existing.id },
          data: {
            emailVerifiedAt: now(),
            // Passwordless sign-in to an unverified password account: that password was set by
            // someone who never proved they own this inbox (possibly an attacker), so drop it.
            ...(record.purpose === EmailCodePurpose.SIGN_IN ? { passwordHash: null } : {}),
          },
        });
      } else {
        user = existing;
      }
      return startSession(user);
    },

    /**
     * Signs in with a Google ID token. Returning users are matched by Google account id;
     * otherwise a verified Google email links to (or creates) the account with that email.
     */
    async signInWithGoogle(idTokenInput: unknown): Promise<AuthSession> {
      if (!google) throw notConfigured('Google sign-in is not configured on the server');
      if (typeof idTokenInput !== 'string' || idTokenInput.length === 0 || idTokenInput.length > 4096) {
        throw badRequest('idToken is required');
      }
      const profile = await google(idTokenInput);

      const linked = await db.user.findUnique({ where: { googleId: profile.googleId } });
      if (linked) {
        const updated = await db.user.update({ where: { id: linked.id }, data: profileUpdates(linked, profile) });
        return startSession(updated);
      }

      // Only trust the email for linking if Google has verified it.
      if (!profile.emailVerified) {
        throw new HttpError(403, 'google_email_unverified', 'Your Google account’s email isn’t verified.');
      }

      const byEmail = await db.user.findUnique({ where: { email: profile.email } });
      if (byEmail?.googleId) {
        throw new HttpError(409, 'google_conflict', 'This email is already linked to a different Google account.');
      }
      if (byEmail) {
        const updated = await db.user.update({
          where: { id: byEmail.id },
          data: {
            googleId: profile.googleId,
            ...profileUpdates(byEmail, profile),
            // Same takeover protection as email codes: an unverified password came from someone
            // who never proved they own the inbox.
            ...(byEmail.emailVerifiedAt ? {} : { emailVerifiedAt: now(), passwordHash: null }),
          },
        });
        return startSession(updated);
      }

      const created = await db.user.create({
        data: { email: profile.email, googleId: profile.googleId, emailVerifiedAt: now(), ...profileUpdates(null, profile) },
      });
      return startSession(created);
    },

    /** Resolves a bearer token to its session and user, or null if invalid or expired. */
    async authenticate(token: string): Promise<{ user: User; sessionId: string } | null> {
      const session = await db.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
      if (!session) return null;
      if (session.expiresAt <= now()) {
        await db.session.deleteMany({ where: { id: session.id } });
        return null;
      }
      if (now().getTime() - session.lastUsedAt.getTime() > SESSION_TOUCH_INTERVAL_MS) {
        await db.session.update({ where: { id: session.id }, data: { lastUsedAt: now() } });
      }
      return { user: session.user, sessionId: session.id };
    },

    async signOut(sessionId: string): Promise<void> {
      await db.session.deleteMany({ where: { id: sessionId } });
    },

    /**
     * Sets or changes the password. Changing one requires the current password.
     * Signs out every other device, in case the old password was compromised.
     */
    async setPassword(user: User, sessionId: string, currentInput: unknown, newInput: unknown): Promise<AuthUser> {
      const newPassword = validatePassword(newInput);
      if (user.passwordHash) {
        const current = typeof currentInput === 'string' ? currentInput : '';
        if (!(await verifyPassword(user.passwordHash, current))) {
          throw new HttpError(401, 'invalid_credentials', 'Current password is incorrect');
        }
      }
      const [updated] = await db.$transaction([
        db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword) } }),
        db.session.deleteMany({ where: { userId: user.id, id: { not: sessionId } } }),
      ]);
      return toAuthUser(updated);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
