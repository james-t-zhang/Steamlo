// "Sign in through Steam" via OpenID 2.0, the only login Steam offers. The browser is sent to
// Steam, which redirects back to the client's callback page with signed openid.* parameters.
// The client posts those here, and we ask Steam directly whether they are genuine.
//
// Steam shares only the SteamID64: no email, no password, no access to the account.

import { HttpError, upstreamError } from '../lib/errors';
import { TtlCache } from '../lib/TtlCache';

export const STEAM_OPENID_URL = 'https://steamcommunity.com/openid/login';
export const STEAM_CALLBACK_PATH = '/auth/callback/steam';
const OPENID_NS = 'http://specs.openid.net/auth/2.0';
const CLAIMED_ID = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
const REQUIRED_SIGNED = ['op_endpoint', 'claimed_id', 'identity', 'return_to', 'response_nonce', 'assoc_handle'];
/** How old a Steam response may be. Also how long used nonces are remembered. */
const NONCE_MAX_AGE_MS = 5 * 60_000;
const TIMEOUT_MS = 8_000;

export interface SteamProfile {
  steamId: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export type SteamVerifier = (params: unknown) => Promise<SteamProfile>;

export interface SteamVerifierOptions {
  /** Origins whose callback page may receive Steam logins (the client app's origins). */
  allowedOrigins: readonly string[];
  /** Fetches persona name and avatar. Optional: failures just leave them empty. */
  lookupProfile?: (steamId: string) => Promise<{ personaName: string; avatarUrl: string }>;
  now?: () => number;
}

const invalidLogin = () => new HttpError(401, 'invalid_steam_login', 'Steam sign-in failed. Please try again.');

function readParams(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object') throw invalidLogin();
  const entries = Object.entries(input);
  if (entries.length > 30) throw invalidLogin();
  const params: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (!key.startsWith('openid.') || typeof value !== 'string' || value.length > 2048) throw invalidLogin();
    params[key] = value;
  }
  return params;
}

export function createSteamVerifier({ allowedOrigins, lookupProfile, now = Date.now }: SteamVerifierOptions): SteamVerifier {
  const usedNonces = new TtlCache<true>(NONCE_MAX_AGE_MS * 2, 10_000, now);

  return async (input) => {
    const params = readParams(input);
    const get = (name: string) => params[`openid.${name}`] ?? '';

    if (get('ns') !== OPENID_NS || get('mode') !== 'id_res' || get('op_endpoint') !== STEAM_OPENID_URL) {
      throw invalidLogin();
    }

    const steamId = CLAIMED_ID.exec(get('claimed_id'))?.[1];
    if (!steamId || get('identity') !== get('claimed_id')) throw invalidLogin();

    // The login must have been made for this app. Otherwise a Steam login that some other site
    // received (with its own return_to) could be replayed here to sign in as that user.
    let returnTo: URL;
    try {
      returnTo = new URL(get('return_to'));
    } catch {
      throw invalidLogin();
    }
    if (!allowedOrigins.includes(returnTo.origin) || returnTo.pathname !== STEAM_CALLBACK_PATH) throw invalidLogin();

    const signed = new Set(get('signed').split(','));
    if (!REQUIRED_SIGNED.every((field) => signed.has(field))) throw invalidLogin();

    // Nonces start with the UTC time Steam issued them: reject stale and reused responses.
    const nonce = get('response_nonce');
    const issuedAt = Date.parse(nonce.slice(0, 20));
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/.test(nonce) || Number.isNaN(issuedAt)) throw invalidLogin();
    if (Math.abs(now() - issuedAt) > NONCE_MAX_AGE_MS || usedNonces.get(nonce)) throw invalidLogin();
    usedNonces.set(nonce, true);

    // Ask Steam to confirm the signature (OpenID "direct verification").
    let text: string;
    try {
      const res = await fetch(STEAM_OPENID_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ ...params, 'openid.mode': 'check_authentication' }),
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Steam returned ${res.status}`);
      text = await res.text();
    } catch (err) {
      console.error('Steam OpenID verification failed:', err);
      throw upstreamError("Steam didn't respond while confirming your sign-in. Try again in a moment.");
    }
    if (!/^is_valid:true$/m.test(text)) throw invalidLogin();

    let profile = null;
    try {
      profile = (await lookupProfile?.(steamId)) ?? null;
    } catch {
      // Name and avatar are nice to have; sign-in still works without them.
    }
    return {
      steamId,
      displayName: profile?.personaName || null,
      avatarUrl: profile?.avatarUrl || null,
    };
  };
}
