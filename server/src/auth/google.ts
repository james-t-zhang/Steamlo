// "Sign in with Google" via OpenID Connect. The client gets an ID token (a JWT signed by Google)
// from Google's button and sends it here. We verify the signature against Google's published
// keys and check it was issued for our client ID before trusting anything in it.
//
// Scopes are limited to `openid email profile`: identity only, no access to Gmail, Drive, etc.

import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { HttpError } from '../lib/errors';

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export interface GoogleProfile {
  /** Stable Google account id. Use this, not the email, to recognize returning users. */
  googleId: string;
  email: string;
  emailVerified: boolean;
  firstName: string | null;
  lastName: string | null;
  avatarUrl: string | null;
}

export type GoogleVerifier = (idToken: string) => Promise<GoogleProfile>;

const invalidToken = () => new HttpError(401, 'invalid_google_token', 'Google sign-in failed. Please try again.');

const str = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);

/**
 * Builds a verifier for ID tokens issued to `clientId`. Google's signing keys are fetched
 * once and cached (and refetched when Google rotates them).
 */
export function createGoogleVerifier(clientId: string, keys: JWTVerifyGetKey = createRemoteJWKSet(new URL(GOOGLE_JWKS_URL))): GoogleVerifier {
  return async (idToken) => {
    let payload;
    try {
      ({ payload } = await jwtVerify(idToken, keys, {
        issuer: GOOGLE_ISSUERS,
        audience: clientId,
        algorithms: ['RS256'],
      }));
    } catch {
      throw invalidToken();
    }

    const googleId = str(payload.sub);
    const email = str(payload.email);
    if (!googleId || !email) throw invalidToken();

    return {
      googleId,
      email: email.toLowerCase(),
      emailVerified: payload.email_verified === true,
      firstName: str(payload.given_name),
      lastName: str(payload.family_name),
      avatarUrl: str(payload.picture),
    };
  };
}
