import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type { DiscordExchanger, DiscordProfile } from '../src/auth/discord';
import type { GoogleProfile, GoogleVerifier } from '../src/auth/google';
import type { SteamProfile, SteamVerifier } from '../src/auth/steam';
import type { Email, Mailer } from '../src/auth/mailer';
import { db } from '../src/db/prisma';
import { HttpError } from '../src/lib/errors';

// Integration tests: real Postgres (TEST_DATABASE_URL), real Argon2, real HTTP layer.
const hasDb = Boolean(process.env.TEST_DATABASE_URL);

const sent: Email[] = [];
const mailer: Mailer = { send: async (email) => void sent.push(email) };

// Google tokens are verified by a fake: the "token" is a key into this table.
// Real signature checking is covered in google.test.ts.
const googleProfiles = new Map<string, GoogleProfile>();
const fakeGoogle: GoogleVerifier = async (token) => {
  const profile = googleProfiles.get(token);
  if (!profile) throw new HttpError(401, 'invalid_google_token', 'Google sign-in failed. Please try again.');
  return profile;
};

// Same idea for Steam (keyed by a fake openid param) and Discord (keyed by the code).
// Real verification is covered in steam.test.ts and discord.test.ts.
const steamProfiles = new Map<string, SteamProfile>();
const fakeSteam: SteamVerifier = async (params) => {
  const profile = steamProfiles.get((params as Record<string, string>)['openid.fake'] ?? '');
  if (!profile) throw new HttpError(401, 'invalid_steam_login', 'Steam sign-in failed. Please try again.');
  return profile;
};
const discordProfiles = new Map<string, DiscordProfile>();
const fakeDiscord: DiscordExchanger = async (code) => {
  const profile = discordProfiles.get(String(code));
  if (!profile) throw new HttpError(401, 'invalid_discord_login', 'Discord sign-in failed. Please try again.');
  return profile;
};

const app = createApp({
  db,
  mailer,
  authRateLimit: 1000,
  google: { clientId: 'test-client', verify: fakeGoogle },
  steam: fakeSteam,
  discord: { clientId: 'discord-client', exchange: fakeDiscord },
});

const EMAIL = 'Player@Example.com';
const NORMALIZED = 'player@example.com';
const PASSWORD = 'correct horse battery';

function lastCode(): string {
  const match = sent.at(-1)?.text.match(/\b(\d{6})\b/);
  if (!match?.[1]) throw new Error('no code email sent');
  return match[1];
}

const signUp = (email = EMAIL, password = PASSWORD) => request(app).post('/api/auth/signup').send({ email, password });
const signIn = (email = EMAIL, password = PASSWORD) => request(app).post('/api/auth/signin').send({ email, password });
const requestCode = (email = EMAIL) => request(app).post('/api/auth/code').send({ email });
const verifyCode = (code: string, email = EMAIL) => request(app).post('/api/auth/code/verify').send({ email, code });
const me = (token: string) => request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);

/** Sign up, confirm the emailed code, return the session. */
async function createVerifiedAccount(email = EMAIL, password = PASSWORD) {
  await signUp(email, password);
  const res = await verifyCode(lastCode(), email);
  expect(res.status).toBe(200);
  return res.body as { token: string; user: Record<string, unknown> };
}

const steamSignIn = (key: string) => request(app).post('/api/auth/steam').send({ params: { 'openid.fake': key } });
const discordSignIn = (code: string) =>
  request(app).post('/api/auth/discord').send({ code, redirectUri: 'http://localhost:5173/auth/callback/discord' });
const link = (token: string, provider: string, body: object) =>
  request(app).post(`/api/auth/${provider}/link`).set('Authorization', `Bearer ${token}`).send(body);

const STEAM_ID = '76561197960287930';
const steamProfile = (overrides: Partial<SteamProfile> = {}): SteamProfile => ({
  steamId: STEAM_ID,
  displayName: 'Gabe',
  avatarUrl: 'https://avatars.example.test/gabe.jpg',
  ...overrides,
});
const discordProfile = (overrides: Partial<DiscordProfile> = {}): DiscordProfile => ({
  discordId: '80351110224678912',
  email: NORMALIZED,
  displayName: 'Nelly',
  avatarUrl: 'https://cdn.example.test/nelly.png',
  ...overrides,
});

function googleProfile(overrides: Partial<GoogleProfile> = {}): GoogleProfile {
  return {
    googleId: 'google-123',
    email: NORMALIZED,
    emailVerified: true,
    firstName: 'Ada',
    lastName: 'Lovelace',
    avatarUrl: 'https://example.test/ada.png',
    ...overrides,
  };
}

describe.skipIf(!hasDb)('auth', () => {
  beforeEach(async () => {
    sent.length = 0;
    googleProfiles.clear();
    steamProfiles.clear();
    discordProfiles.clear();
    await db.$executeRawUnsafe('TRUNCATE "Session", "EmailCode", "User" CASCADE');
  });
  afterAll(() => db.$disconnect());

  describe('password sign-up with email verification', () => {
    it('creates the account, emails a code, and does not sign in yet', async () => {
      const res = await signUp();
      expect(res.status).toBe(202);
      expect(res.body).toEqual({ verificationRequired: true, email: NORMALIZED });
      expect(res.body.token).toBeUndefined();
      expect(sent).toHaveLength(1);
      expect(sent[0]!.subject).toMatch(/Confirm your Steamlo email/);
      expect(await db.session.count()).toBe(0);

      const user = await db.user.findUniqueOrThrow({ where: { email: NORMALIZED } });
      expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      expect(user.emailVerifiedAt).toBeNull();
    });

    it('entering the code verifies the email, keeps the password, and signs in', async () => {
      const session = await createVerifiedAccount();
      expect(session.token).toMatch(/^[\w-]{43}$/);
      expect(session.user).toMatchObject({ email: NORMALIZED, hasPassword: true, emailVerified: true });

      // From now on the password alone works.
      const res = await signIn();
      expect(res.status).toBe(200);
      expect(res.body.token).toBeDefined();
    });

    it('signing in before verifying sends a code instead of a session', async () => {
      await signUp();
      await db.emailCode.updateMany({ data: { createdAt: new Date(Date.now() - 61_000) } });
      sent.length = 0;

      const res = await signIn();
      expect(res.status).toBe(202);
      expect(res.body).toEqual({ verificationRequired: true, email: NORMALIZED });
      expect(sent).toHaveLength(1);

      expect((await verifyCode(lastCode())).status).toBe(200);
    });

    it('does not resend within the cooldown when signing in unverified', async () => {
      await signUp();
      expect((await signIn()).status).toBe(202);
      expect(sent).toHaveLength(1);
    });

    it('rejects sign-up for an already verified email', async () => {
      await createVerifiedAccount();
      const res = await signUp('PLAYER@example.com');
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('email_taken');
    });

    it('re-signing up with an unverified email replaces its password (no squatting)', async () => {
      await signUp(EMAIL, 'squatter password');
      await db.emailCode.updateMany({ data: { createdAt: new Date(Date.now() - 61_000) } });
      await signUp(EMAIL, PASSWORD);
      await verifyCode(lastCode());

      expect((await signIn(EMAIL, 'squatter password')).status).toBe(401);
      expect((await signIn(EMAIL, PASSWORD)).status).toBe(200);
    });

    it.each([
      ['short password', { email: EMAIL, password: 'short' }],
      ['long password', { email: EMAIL, password: 'x'.repeat(129) }],
      ['bad email', { email: 'not-an-email', password: PASSWORD }],
      ['missing fields', {}],
    ])('400 on %s', async (_name, payload) => {
      expect((await request(app).post('/api/auth/signup').send(payload)).status).toBe(400);
    });

    it('gives the same error for a wrong password and an unknown email', async () => {
      await createVerifiedAccount();
      const wrong = await signIn(EMAIL, 'wrong password');
      const unknown = await signIn('nobody@example.com');
      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body).toEqual(unknown.body);
    });

    it('a wrong password on an unverified account does not send a code', async () => {
      await signUp();
      sent.length = 0;
      await db.emailCode.updateMany({ data: { createdAt: new Date(Date.now() - 61_000) } });
      expect((await signIn(EMAIL, 'wrong password')).status).toBe(401);
      expect(sent).toHaveLength(0);
    });
  });

  describe('sessions', () => {
    it('stores only a hash of the session token', async () => {
      const { token } = await createVerifiedAccount();
      const sessions = await db.session.findMany();
      expect(sessions).toHaveLength(1);
      expect(sessions[0]!.tokenHash).not.toBe(token);
    });

    it('GET /me works with the token and fails without it', async () => {
      const { token } = await createVerifiedAccount();
      expect((await me(token)).body.email).toBe(NORMALIZED);
      expect((await request(app).get('/api/auth/me')).status).toBe(401);
      expect((await me('x'.repeat(43))).status).toBe(401);
    });

    it('sign out invalidates the token', async () => {
      const { token } = await createVerifiedAccount();
      expect((await request(app).post('/api/auth/signout').set('Authorization', `Bearer ${token}`)).status).toBe(204);
      expect((await me(token)).status).toBe(401);
    });

    it('rejects expired sessions', async () => {
      const { token } = await createVerifiedAccount();
      await db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await me(token)).status).toBe(401);
    });
  });

  describe('passwordless email codes', () => {
    it('emails a code; verifying it creates a verified, passwordless account', async () => {
      expect((await requestCode()).status).toBe(202);
      expect(sent[0]!.to).toBe(NORMALIZED);
      expect(sent[0]!.subject).toMatch(/sign-in code/);

      const res = await verifyCode(lastCode());
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ email: NORMALIZED, hasPassword: false, emailVerified: true });
    });

    it('signs in to an existing verified password account and keeps its password', async () => {
      await createVerifiedAccount();
      await db.emailCode.updateMany({ data: { createdAt: new Date(Date.now() - 61_000) } });
      await requestCode();
      const res = await verifyCode(lastCode());
      expect(res.body.user).toMatchObject({ hasPassword: true, emailVerified: true });
      expect(await db.user.count()).toBe(1);
    });

    it('drops a password someone set on an unverified account (takeover protection)', async () => {
      await signUp(EMAIL, 'attacker password'); // attacker squats the address
      await db.emailCode.updateMany({ data: { createdAt: new Date(Date.now() - 61_000) } });

      await requestCode(); // the real owner signs in with a code
      const res = await verifyCode(lastCode());
      expect(res.body.user).toMatchObject({ hasPassword: false, emailVerified: true });
      expect((await signIn(EMAIL, 'attacker password')).status).toBe(401);
    });

    it('stores only a hash of the code', async () => {
      await requestCode();
      const record = await db.emailCode.findFirstOrThrow();
      expect(record.codeHash).not.toContain(lastCode());
    });

    it('codes are single use', async () => {
      await requestCode();
      const code = lastCode();
      expect((await verifyCode(code)).status).toBe(200);
      expect((await verifyCode(code)).status).toBe(400);
    });

    it('locks the code after 5 wrong attempts', async () => {
      await requestCode();
      const code = lastCode();
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++) {
        expect((await verifyCode(wrong)).body.error.code).toBe('invalid_code');
      }
      expect((await verifyCode(code)).status).toBe(400);
    });

    it('rejects expired codes', async () => {
      await requestCode();
      await db.emailCode.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await verifyCode(lastCode())).status).toBe(400);
    });

    it('reports a send failure and allows an immediate retry', async () => {
      const failing = createApp({ db, mailer: { send: () => Promise.reject(new Error('SMTP down')) }, authRateLimit: 1000 });
      const res = await request(failing).post('/api/auth/code').send({ email: EMAIL });
      expect(res.status).toBe(502);
      expect(res.body.error.code).toBe('email_failed');
      expect(await db.emailCode.count()).toBe(0);
      expect((await requestCode()).status).toBe(202);
    });

    it('enforces a cooldown between codes, and only the newest code works', async () => {
      await requestCode();
      const first = lastCode();
      expect((await requestCode()).status).toBe(429);

      await db.emailCode.updateMany({ data: { createdAt: new Date(Date.now() - 61_000) } });
      expect((await requestCode()).status).toBe(202);
      const second = lastCode();

      if (first !== second) expect((await verifyCode(first)).status).toBe(400);
      expect((await verifyCode(second)).status).toBe(200);
    });
  });

  describe('Google sign-in', () => {
    const google = (idToken: string) => request(app).post('/api/auth/google').send({ idToken });

    it('advertises the client ID so the client can show the button', async () => {
      const res = await request(app).get('/api/auth/providers');
      expect(res.body).toEqual({ google: { clientId: 'test-client' }, steam: true, discord: { clientId: 'discord-client' } });

      const disabled = createApp({ db, mailer, google: null, steam: null, discord: null });
      expect((await request(disabled).get('/api/auth/providers')).body).toEqual({ google: null, steam: false, discord: null });
      expect((await request(disabled).post('/api/auth/google').send({ idToken: 'x' })).status).toBe(503);
      expect((await request(disabled).post('/api/auth/steam').send({ params: {} })).status).toBe(503);
      expect((await request(disabled).post('/api/auth/discord').send({ code: 'x' })).status).toBe(503);
    });

    it('creates a verified account with name and picture, and no password', async () => {
      googleProfiles.set('token-a', googleProfile());
      const res = await google('token-a');
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({
        email: NORMALIZED,
        firstName: 'Ada',
        lastName: 'Lovelace',
        avatarUrl: 'https://example.test/ada.png',
        hasPassword: false,
        hasGoogle: true,
        emailVerified: true,
      });
    });

    it('recognizes a returning user by Google id even if their email changed', async () => {
      googleProfiles.set('token-a', googleProfile());
      googleProfiles.set('token-b', googleProfile({ email: 'new-address@example.com' }));
      const first = await google('token-a');
      const second = await google('token-b');
      expect(second.body.user.id).toBe(first.body.user.id);
      expect(await db.user.count()).toBe(1);
    });

    it('links to an existing verified account with the same email, keeping its password', async () => {
      await createVerifiedAccount();
      googleProfiles.set('token-a', googleProfile());
      const res = await google('token-a');
      expect(res.body.user).toMatchObject({ hasPassword: true, hasGoogle: true, firstName: 'Ada' });
      expect(await db.user.count()).toBe(1);
      expect((await signIn()).status).toBe(200);
    });

    it('drops a password on an unverified account it links to (takeover protection)', async () => {
      await signUp(EMAIL, 'attacker password');
      googleProfiles.set('token-a', googleProfile());
      const res = await google('token-a');
      expect(res.body.user).toMatchObject({ hasPassword: false, hasGoogle: true, emailVerified: true });
    });

    it('refuses to link by an email Google has not verified', async () => {
      await createVerifiedAccount();
      googleProfiles.set('token-a', googleProfile({ emailVerified: false }));
      const res = await google('token-a');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('google_email_unverified');
    });

    it('rejects invalid tokens', async () => {
      const res = await google('forged');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('invalid_google_token');
      expect((await request(app).post('/api/auth/google').send({})).status).toBe(400);
    });
  });

  describe('Steam sign-in', () => {
    it('creates an account with no email, keyed by SteamID', async () => {
      steamProfiles.set('gabe', steamProfile());
      const res = await steamSignIn('gabe');
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({
        email: null,
        emailVerified: false,
        displayName: 'Gabe',
        hasSteam: true,
        steamId: STEAM_ID,
        hasPassword: false,
      });
      expect(await db.user.count()).toBe(1);
    });

    it('recognizes the returning Steam user', async () => {
      steamProfiles.set('gabe', steamProfile());
      const first = await steamSignIn('gabe');
      const second = await steamSignIn('gabe');
      expect(second.body.user.id).toBe(first.body.user.id);
      expect(await db.user.count()).toBe(1);
    });

    it('rejects responses the verifier refuses', async () => {
      const res = await steamSignIn('forged');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('invalid_steam_login');
    });

    it('cannot set a password without an email', async () => {
      steamProfiles.set('gabe', steamProfile());
      const { token } = (await steamSignIn('gabe')).body;
      const res = await request(app)
        .put('/api/auth/password')
        .set('Authorization', `Bearer ${token}`)
        .send({ newPassword: 'a long enough password' });
      expect(res.status).toBe(400);
    });
  });

  describe('Discord sign-in', () => {
    it('links to the existing account with the same verified email', async () => {
      const account = await createVerifiedAccount();
      discordProfiles.set('code-1', discordProfile());
      const res = await discordSignIn('code-1');
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ id: account.user.id, hasDiscord: true, hasPassword: true, displayName: 'Nelly' });
    });

    it('creates a separate account when Discord has not verified the email', async () => {
      await createVerifiedAccount();
      discordProfiles.set('code-1', discordProfile({ email: null }));
      const res = await discordSignIn('code-1');
      expect(res.body.user).toMatchObject({ email: null, hasDiscord: true, hasPassword: false });
      expect(await db.user.count()).toBe(2);
    });

    it('creates a verified account from a verified Discord email', async () => {
      discordProfiles.set('code-1', discordProfile());
      const res = await discordSignIn('code-1');
      expect(res.body.user).toMatchObject({ email: NORMALIZED, emailVerified: true, hasDiscord: true });
    });
  });

  describe('linking providers', () => {
    it('links Steam to a signed-in account, then Steam signs in to it', async () => {
      const account = await createVerifiedAccount();
      steamProfiles.set('gabe', steamProfile());
      const linked = await link(account.token, 'steam', { params: { 'openid.fake': 'gabe' } });
      expect(linked.status).toBe(200);
      expect(linked.body).toMatchObject({ id: account.user.id, hasSteam: true, steamId: STEAM_ID, email: NORMALIZED });

      const res = await steamSignIn('gabe');
      expect(res.body.user.id).toBe(account.user.id);
    });

    it('a Steam-only account picks up a verified email from Google', async () => {
      steamProfiles.set('gabe', steamProfile());
      const { token, user } = (await steamSignIn('gabe')).body;
      googleProfiles.set('tok', googleProfile());
      const linked = await link(token, 'google', { idToken: 'tok' });
      expect(linked.body).toMatchObject({ id: user.id, email: NORMALIZED, emailVerified: true, hasGoogle: true, hasSteam: true });
    });

    it('does not take an email that belongs to another account', async () => {
      await createVerifiedAccount();
      steamProfiles.set('gabe', steamProfile());
      const { token } = (await steamSignIn('gabe')).body;
      discordProfiles.set('code-1', discordProfile());
      const linked = await link(token, 'discord', { code: 'code-1', redirectUri: 'http://localhost:5173/auth/callback/discord' });
      expect(linked.status).toBe(200);
      expect(linked.body).toMatchObject({ email: null, hasDiscord: true });
    });

    it('refuses a provider account already linked to someone else', async () => {
      steamProfiles.set('gabe', steamProfile());
      await steamSignIn('gabe');
      const other = await createVerifiedAccount();
      const res = await link(other.token, 'steam', { params: { 'openid.fake': 'gabe' } });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('linked_elsewhere');
    });

    it('refuses to replace an already linked provider account', async () => {
      const account = await createVerifiedAccount();
      steamProfiles.set('a', steamProfile());
      steamProfiles.set('b', steamProfile({ steamId: '76561197960287931' }));
      expect((await link(account.token, 'steam', { params: { 'openid.fake': 'a' } })).status).toBe(200);
      const res = await link(account.token, 'steam', { params: { 'openid.fake': 'b' } });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('already_linked');
    });

    it('requires a signed-in user', async () => {
      steamProfiles.set('gabe', steamProfile());
      const res = await request(app).post('/api/auth/steam/link').send({ params: { 'openid.fake': 'gabe' } });
      expect(res.status).toBe(401);
    });
  });

  describe('setting a password', () => {
    it('lets a code-only account add a password, then sign in with it', async () => {
      await requestCode();
      const { body } = await verifyCode(lastCode());
      const res = await request(app)
        .put('/api/auth/password')
        .set('Authorization', `Bearer ${body.token}`)
        .send({ newPassword: PASSWORD });
      expect(res.status).toBe(200);
      expect(res.body.hasPassword).toBe(true);
      expect((await signIn()).status).toBe(200);
    });

    it('requires the current password to change it, and signs out other devices', async () => {
      const first = await createVerifiedAccount();
      const second = (await signIn()).body;

      const change = (currentPassword: string) =>
        request(app)
          .put('/api/auth/password')
          .set('Authorization', `Bearer ${first.token}`)
          .send({ currentPassword, newPassword: 'a brand new password' });

      expect((await change('nope')).status).toBe(401);
      expect((await change(PASSWORD)).status).toBe(200);
      expect((await me(first.token)).status).toBe(200);
      expect((await me(second.token)).status).toBe(401);
    });
  });

  it('rate limits auth endpoints per IP', async () => {
    const limited = createApp({ db, mailer, authRateLimit: 2 });
    const attempt = () => request(limited).post('/api/auth/signin').send({ email: EMAIL, password: 'x' });
    expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(401);
    const res = await attempt();
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('too_many_requests');
  });
});
