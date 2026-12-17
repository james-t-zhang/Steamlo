import type { AuthSession, AuthUser, OAuthProvider, UpdatePreferencesRequest, VerificationRequired } from '@steamlo/shared';
import type { Db } from '../db/prisma';
import { EmailCodePurpose, Prisma, type User } from '../generated/prisma/client';
import { badRequest, HttpError, notConfigured } from '../lib/errors';
import type { DiscordExchanger } from './discord';
import type { GoogleVerifier } from './google';
import { signInCodeEmail, verifyEmailEmail, type Mailer } from './mailer';
import { hashPassword, validatePassword, verifyDummyPassword, verifyPassword } from './passwords';
import type { SteamVerifier } from './steam';
import { EMAIL_CODE_LENGTH, hashEmailCode, hashToken, newEmailCode, newSessionToken, safeEqualHex } from './tokens';

const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
/** Only touch lastUsedAt this often, so authenticated reads don't each cost a write. */
const SESSION_TOUCH_INTERVAL_MS = 60 * 60_000;
const CODE_TTL_MINUTES = 10;
const CODE_MAX_ATTEMPTS = 5;
const CODE_RESEND_COOLDOWN_MS = 60_000;
const EMAIL_MAX_LENGTH = 254;

const invalidCredentials = () => new HttpError(401, 'invalid_credentials', "That email and password don't match. Check them, or use a one-time code instead.");
const invalidCode = () => new HttpError(400, 'invalid_code', "That code doesn't match or has expired. Check the latest email, or resend a new code.");

export function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('Enter your email address.');
  const email = value.trim().toLowerCase();
  if (email.length > EMAIL_MAX_LENGTH || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw badRequest('Enter a valid email, like name@example.com.');
  }
  return email;
}

export function toAuthUser(user: User): AuthUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    hasPassword: user.passwordHash !== null,
    hasGoogle: user.googleId !== null,
    hasSteam: user.steamId !== null,
    hasDiscord: user.discordId !== null,
    steamId: user.steamId,
    emailVerified: user.emailVerifiedAt !== null,
    createdAt: user.createdAt.toISOString(),
    onboardingDone: user.onboardingDone,
    rankSetupPending: user.rankSetupPending,
    skipRankConfirmation: user.skipRankConfirmation,
  };
}

/** A person as a sign-in provider identified them. */
interface ExternalIdentity {
  provider: OAuthProvider;
  /** The provider's stable account id. */
  id: string;
  /** Only an email the provider has verified, so it can be trusted for linking. */
  email: string | null;
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
}

const PROVIDERS = {
  google: { name: 'Google', field: 'googleId' },
  steam: { name: 'Steam', field: 'steamId' },
  discord: { name: 'Discord', field: 'discordId' },
} as const;

function byProviderId(provider: OAuthProvider, id: string): Prisma.UserWhereUniqueInput {
  switch (provider) {
    case 'google':
      return { googleId: id };
    case 'steam':
      return { steamId: id };
    case 'discord':
      return { discordId: id };
  }
}

export interface AuthServiceDeps {
  db: Db;
  mailer: Mailer;
  /** Each provider is null when it isn't configured. */
  google?: GoogleVerifier | null;
  steam?: SteamVerifier | null;
  discord?: DiscordExchanger | null;
  now?: () => Date;
}

export function createAuthService({
  db,
  mailer,
  google = null,
  steam = null,
  discord = null,
  now = () => new Date(),
}: AuthServiceDeps) {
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

  /** Fills in profile fields from a provider without overwriting anything the user already has. */
  function profileUpdates(user: User | null, identity: ExternalIdentity) {
    return {
      firstName: user?.firstName ?? identity.firstName ?? null,
      lastName: user?.lastName ?? identity.lastName ?? null,
      displayName: user?.displayName ?? identity.displayName ?? null,
      avatarUrl: user?.avatarUrl ?? identity.avatarUrl ?? null,
    };
  }

  /** Checks the provider's proof (token, signed response or code) and returns who it identifies. */
  async function identify(provider: OAuthProvider, body: Record<string, unknown>): Promise<ExternalIdentity> {
    const notEnabled = () => notConfigured(`${PROVIDERS[provider].name} sign-in is not configured on the server`);
    switch (provider) {
      case 'google': {
        if (!google) throw notEnabled();
        const { idToken } = body;
        if (typeof idToken !== 'string' || idToken.length === 0 || idToken.length > 4096) {
          throw badRequest('idToken is required');
        }
        const profile = await google(idToken);
        // Only trust the email for linking if Google has verified it.
        if (!profile.emailVerified) {
          throw new HttpError(403, 'google_email_unverified', 'Your Google account’s email isn’t verified. Verify it with Google, or sign in another way.');
        }
        return { provider, id: profile.googleId, ...profile };
      }
      case 'steam': {
        if (!steam) throw notEnabled();
        const profile = await steam(body.params);
        return { provider, id: profile.steamId, email: null, ...profile };
      }
      case 'discord': {
        if (!discord) throw notEnabled();
        const profile = await discord(body.code, body.redirectUri);
        return { provider, id: profile.discordId, ...profile };
      }
    }
  }

  /**
   * Returning users are matched by provider account id. Otherwise a verified email links to
   * (or creates) the account with that email, and a provider without one creates a new account.
   */
  async function signInWithIdentity(identity: ExternalIdentity): Promise<AuthSession> {
    const { name, field } = PROVIDERS[identity.provider];
    const linked = await db.user.findUnique({ where: byProviderId(identity.provider, identity.id) });
    if (linked) {
      return startSession(await db.user.update({ where: { id: linked.id }, data: profileUpdates(linked, identity) }));
    }

    const byEmail = identity.email ? await db.user.findUnique({ where: { email: identity.email } }) : null;
    if (byEmail?.[field]) {
      throw new HttpError(409, `${identity.provider}_conflict`, `This email is already linked to a different ${name} account.`);
    }
    if (byEmail) {
      const updated = await db.user.update({
        where: { id: byEmail.id },
        data: {
          [field]: identity.id,
          ...profileUpdates(byEmail, identity),
          // Same takeover protection as email codes: an unverified password came from someone
          // who never proved they own the inbox.
          ...(byEmail.emailVerifiedAt ? {} : { emailVerifiedAt: now(), passwordHash: null }),
        },
      });
      return startSession(updated);
    }

    const created = await db.user.create({
      data: {
        [field]: identity.id,
        email: identity.email,
        emailVerifiedAt: identity.email ? now() : null,
        ...profileUpdates(null, identity),
      },
    });
    return startSession(created);
  }

  /** Adds a provider to the signed-in user's account, so either can be used to sign in. */
  async function linkIdentity(user: User, identity: ExternalIdentity): Promise<AuthUser> {
    const { name, field } = PROVIDERS[identity.provider];
    if (user[field] === identity.id) return toAuthUser(user);
    if (user[field]) {
      throw new HttpError(409, 'already_linked', `Your account is already linked to a different ${name} account.`);
    }
    const owner = await db.user.findUnique({ where: byProviderId(identity.provider, identity.id) });
    if (owner) {
      throw new HttpError(409, 'linked_elsewhere', `That ${name} account is already linked to another Steamlo account.`);
    }

    // A Steam-only account can pick up a verified email from Google or Discord, if it's free.
    const adoptEmail =
      !user.email && identity.email && !(await db.user.findUnique({ where: { email: identity.email } }));

    try {
      const updated = await db.user.update({
        where: { id: user.id },
        data: {
          [field]: identity.id,
          ...profileUpdates(user, identity),
          ...(adoptEmail ? { email: identity.email, emailVerifiedAt: now() } : {}),
        },
      });
      return toAuthUser(updated);
    } catch (err) {
      // Lost a race with someone else linking the same account or email.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new HttpError(409, 'linked_elsewhere', `That ${name} account is already linked to another Steamlo account.`);
      }
      throw err;
    }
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

    /** Signs in (or signs up) with Google, Steam or Discord. */
    async signInWith(provider: OAuthProvider, body: Record<string, unknown>): Promise<AuthSession> {
      return signInWithIdentity(await identify(provider, body));
    },

    /** Links Google, Steam or Discord to the signed-in account. */
    async linkProvider(user: User, provider: OAuthProvider, body: Record<string, unknown>): Promise<AuthUser> {
      return linkIdentity(user, await identify(provider, body));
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
      // Passwords sign in with an email, so an account without one has no use for a password.
      if (!user.email) throw badRequest('Link Google or Discord to add an email before setting a password.');
      if (user.passwordHash) {
        const current = typeof currentInput === 'string' ? currentInput : '';
        if (!(await verifyPassword(user.passwordHash, current))) {
          throw new HttpError(401, 'invalid_credentials', "Your current password doesn't match. Re-enter it and try again.");
        }
      }
      const [updated] = await db.$transaction([
        db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword) } }),
        db.session.deleteMany({ where: { userId: user.id, id: { not: sessionId } } }),
      ]);
      return toAuthUser(updated);
    },

    /** Onboarding and ranking-setup flags. Only true/false values for known fields are taken. */
    async updatePreferences(user: User, input: unknown): Promise<AuthUser> {
      const body = (input ?? {}) as Record<string, unknown>;
      const data: UpdatePreferencesRequest = {};
      for (const key of ['onboardingDone', 'rankSetupPending', 'skipRankConfirmation'] as const) {
        if (body[key] === undefined) continue;
        if (typeof body[key] !== 'boolean') throw badRequest(`${key} must be true or false`);
        data[key] = body[key];
      }
      return toAuthUser(await db.user.update({ where: { id: user.id }, data }));
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
