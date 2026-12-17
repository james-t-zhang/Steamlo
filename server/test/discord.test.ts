import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDiscordExchanger, DISCORD_API } from '../src/auth/discord';
import { mockFetch } from './helpers';

const REDIRECT = 'http://localhost:5173/auth/callback/discord';
const discordUser = {
  id: '80351110224678912',
  username: 'nelly',
  global_name: 'Nelly',
  avatar: 'a1b2c3',
  email: 'Nelly@Example.com',
  verified: true,
};

function setup({ tokenStatus = 200, user = discordUser as object, scope = 'identify email' } = {}) {
  const fetch = mockFetch((url) => {
    switch (url.href) {
      case `${DISCORD_API}/oauth2/token`:
        return tokenStatus === 200
          ? { body: { access_token: 'access-123', token_type: 'Bearer', scope } }
          : { status: tokenStatus, body: { error: 'invalid_grant' } };
      case `${DISCORD_API}/users/@me`:
        return { body: user };
      case `${DISCORD_API}/oauth2/token/revoke`:
        return { body: {} };
    }
    return undefined;
  });
  const exchange = createDiscordExchanger({
    clientId: 'client-1',
    clientSecret: 'secret-1',
    allowedOrigins: ['http://localhost:5173'],
  });
  const bodyOf = (path: string) => {
    const call = fetch.mock.calls.find(([url]) => String(url) === `${DISCORD_API}${path}`);
    return call ? new URLSearchParams(String(call[1]?.body)) : null;
  };
  return { fetch, exchange, bodyOf };
}

afterEach(() => vi.unstubAllGlobals());

describe('Discord code exchange', () => {
  it('swaps the code for a token, reads the profile, then revokes the token', async () => {
    const { fetch, exchange, bodyOf } = setup();
    await expect(exchange('code-1', REDIRECT)).resolves.toEqual({
      discordId: discordUser.id,
      email: 'nelly@example.com',
      displayName: 'Nelly',
      avatarUrl: `https://cdn.discordapp.com/avatars/${discordUser.id}/a1b2c3.png?size=128`,
    });

    const token = bodyOf('/oauth2/token')!;
    expect(token.get('grant_type')).toBe('authorization_code');
    expect(token.get('code')).toBe('code-1');
    expect(token.get('redirect_uri')).toBe(REDIRECT);
    expect(token.get('client_secret')).toBe('secret-1');

    const me = fetch.mock.calls.find(([url]) => String(url).endsWith('/users/@me'))!;
    expect(new Headers(me[1]?.headers).get('authorization')).toBe('Bearer access-123');
    expect(bodyOf('/oauth2/token/revoke')!.get('token')).toBe('access-123');
  });

  it('drops an email Discord has not verified', async () => {
    const { exchange } = setup({ user: { ...discordUser, verified: false } });
    await expect(exchange('code-1', REDIRECT)).resolves.toMatchObject({ email: null });
  });

  it('falls back to the username and no avatar', async () => {
    const { exchange } = setup({ user: { ...discordUser, global_name: null, avatar: null } });
    await expect(exchange('code-1', REDIRECT)).resolves.toMatchObject({ displayName: 'nelly', avatarUrl: null });
  });

  it('rejects a bad or reused code', async () => {
    const { exchange } = setup({ tokenStatus: 400 });
    await expect(exchange('code-1', REDIRECT)).rejects.toMatchObject({ status: 401, code: 'invalid_discord_login' });
  });

  it('rejects a token without the identify scope', async () => {
    const { exchange } = setup({ scope: 'email' });
    await expect(exchange('code-1', REDIRECT)).rejects.toMatchObject({ status: 401 });
  });

  it.each([
    ['another site', 'https://evil.example/auth/callback/discord'],
    ['another path', 'http://localhost:5173/settings'],
    ['extra query', `${REDIRECT}?x=1`],
    ['not a URL', 'nope'],
  ])('rejects a redirect URI on %s without calling Discord', async (_name, redirect) => {
    const { fetch, exchange } = setup();
    await expect(exchange('code-1', redirect)).rejects.toMatchObject({ status: 401 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects malformed codes', async () => {
    const { fetch, exchange } = setup();
    await expect(exchange('', REDIRECT)).rejects.toMatchObject({ status: 401 });
    await expect(exchange('a b', REDIRECT)).rejects.toMatchObject({ status: 401 });
    await expect(exchange(42, REDIRECT)).rejects.toMatchObject({ status: 401 });
    expect(fetch).not.toHaveBeenCalled();
  });
});
