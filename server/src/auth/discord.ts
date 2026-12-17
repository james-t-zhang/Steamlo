// "Sign in with Discord" via OAuth 2.0 (authorization code flow). The browser is sent to Discord,
// which redirects back to the client's callback page with a one-time code. The client posts the
// code here and the server, which holds the client secret, swaps it for an access token.
//
// Scopes are limited to `identify email`: id, username, avatar and email. No servers, friends or
// messages. The access token is used once to read the profile, then revoked; it is never stored.

import { HttpError } from '../lib/errors';

export const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
export const DISCORD_API = 'https://discord.com/api/v10';
export const DISCORD_CALLBACK_PATH = '/auth/callback/discord';
const TIMEOUT_MS = 8_000;

export interface DiscordProfile {
  discordId: string;
  /** Only set when Discord has verified the address. */
  email: string | null;
  displayName: string | null;
  avatarUrl: string | null;
}

export type DiscordExchanger = (code: unknown, redirectUri: unknown) => Promise<DiscordProfile>;

export interface DiscordOptions {
  clientId: string;
  clientSecret: string;
  /** Origins whose callback page may receive Discord logins (the client app's origins). */
  allowedOrigins: readonly string[];
}

interface DiscordUser {
  id?: string;
  username?: string;
  global_name?: string | null;
  avatar?: string | null;
  email?: string | null;
  verified?: boolean;
}

const invalidLogin = () => new HttpError(401, 'invalid_discord_login', 'Discord sign-in failed. Please try again.');
const unavailable = () => new HttpError(502, 'discord_unavailable', 'Could not reach Discord. Try again shortly.');

async function call(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    console.error('Discord request failed:', err);
    throw unavailable();
  }
}

export function createDiscordExchanger({ clientId, clientSecret, allowedOrigins }: DiscordOptions): DiscordExchanger {
  const credentials = { client_id: clientId, client_secret: clientSecret };

  return async (codeInput, redirectInput) => {
    if (typeof codeInput !== 'string' || !/^[\w-]{1,512}$/.test(codeInput)) throw invalidLogin();
    if (typeof redirectInput !== 'string') throw invalidLogin();
    let redirect: URL;
    try {
      redirect = new URL(redirectInput);
    } catch {
      throw invalidLogin();
    }
    if (
      !allowedOrigins.includes(redirect.origin) ||
      redirect.pathname !== DISCORD_CALLBACK_PATH ||
      redirect.search ||
      redirect.hash
    ) {
      throw invalidLogin();
    }

    const tokenRes = await call(`${DISCORD_API}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...credentials, grant_type: 'authorization_code', code: codeInput, redirect_uri: redirect.href }),
    });
    // 400 means the code was wrong, expired or already used.
    if (tokenRes.status === 400 || tokenRes.status === 401) throw invalidLogin();
    if (!tokenRes.ok) throw unavailable();
    const token = (await tokenRes.json()) as { access_token?: string; scope?: string };
    if (!token.access_token || !token.scope?.split(' ').includes('identify')) throw invalidLogin();

    try {
      const userRes = await call(`${DISCORD_API}/users/@me`, {
        headers: { Authorization: `Bearer ${token.access_token}` },
      });
      if (!userRes.ok) throw unavailable();
      const user = (await userRes.json()) as DiscordUser;
      if (!user.id || !/^\d{1,20}$/.test(user.id)) throw invalidLogin();

      return {
        discordId: user.id,
        email: user.verified && user.email ? user.email.toLowerCase() : null,
        displayName: user.global_name || user.username || null,
        avatarUrl: user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128` : null,
      };
    } finally {
      // We only needed the profile once: revoke the token so it can't be used again.
      await call(`${DISCORD_API}/oauth2/token/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ ...credentials, token: token.access_token, token_type_hint: 'access_token' }),
      }).catch(() => undefined);
    }
  };
}
