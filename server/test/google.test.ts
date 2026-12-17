import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { createGoogleVerifier, type GoogleVerifier } from '../src/auth/google';

// Real signature verification against a local key set standing in for Google's.
const CLIENT_ID = 'steamlo-test.apps.googleusercontent.com';

let privateKey: CryptoKey;
let otherKey: CryptoKey;
let verify: GoogleVerifier;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  otherKey = (await generateKeyPair('RS256')).privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' };
  verify = createGoogleVerifier(CLIENT_ID, createLocalJWKSet({ keys: [jwk] }));
});

function token(
  claims: JWTPayload = {},
  { key = privateKey, expiresIn = '1h', issuer = 'https://accounts.google.com', audience = CLIENT_ID } = {},
) {
  return new SignJWT({
    email: 'Ada@Example.com',
    email_verified: true,
    given_name: 'Ada',
    family_name: 'Lovelace',
    picture: 'https://example.test/ada.png',
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject('1234567890')
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key);
}

describe('createGoogleVerifier', () => {
  it('accepts a valid token and extracts only the basic profile', async () => {
    expect(await verify(await token())).toEqual({
      googleId: '1234567890',
      email: 'ada@example.com',
      emailVerified: true,
      firstName: 'Ada',
      lastName: 'Lovelace',
      avatarUrl: 'https://example.test/ada.png',
    });
  });

  it('handles missing optional profile fields', async () => {
    const profile = await verify(await token({ given_name: undefined, family_name: undefined, picture: undefined }));
    expect(profile).toMatchObject({ firstName: null, lastName: null, avatarUrl: null });
  });

  it.each([
    ['signed by another key', () => token({}, { key: otherKey })],
    ['expired', () => token({}, { expiresIn: '-1m' })],
    ['issued for another app', () => token({}, { audience: 'someone-else.apps.googleusercontent.com' })],
    ['from another issuer', () => token({}, { issuer: 'https://evil.example.com' })],
    ['without an email', () => token({ email: undefined })],
    ['garbage', async () => 'not.a.jwt'],
  ])('rejects a token %s', async (_name, make) => {
    await expect(verify(await make())).rejects.toMatchObject({ status: 401, code: 'invalid_google_token' });
  });
});
