import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSteamVerifier, STEAM_OPENID_URL } from '../src/auth/steam';
import { mockFetch } from './helpers';

const NOW = Date.parse('2026-12-17T12:00:00Z');
const STEAM_ID = '76561197960287930';
const CLAIMED = `https://steamcommunity.com/openid/id/${STEAM_ID}`;

/** A response as Steam would send it back to our callback page. */
function steamParams(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'id_res',
    'openid.op_endpoint': STEAM_OPENID_URL,
    'openid.claimed_id': CLAIMED,
    'openid.identity': CLAIMED,
    'openid.return_to': 'http://localhost:5173/auth/callback/steam?state=abc',
    'openid.response_nonce': '2026-12-17T11:59:30ZaBcDeF123',
    'openid.assoc_handle': '1234567890',
    'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    'openid.sig': 'c2lnbmF0dXJl',
    ...overrides,
  };
}

function setup(valid = true) {
  const fetch = mockFetch((url) =>
    url.href === STEAM_OPENID_URL ? { body: `ns:http://specs.openid.net/auth/2.0\nis_valid:${valid}\n` } : undefined,
  );
  const verify = createSteamVerifier({
    allowedOrigins: ['http://localhost:5173'],
    lookupProfile: async () => ({ personaName: 'Gabe', avatarUrl: 'https://avatars.example.test/g.jpg' }),
    now: () => NOW,
  });
  return { fetch, verify };
}

afterEach(() => vi.unstubAllGlobals());

describe('Steam OpenID verification', () => {
  it('confirms the response with Steam and returns the SteamID and profile', async () => {
    const { fetch, verify } = setup();
    await expect(verify(steamParams())).resolves.toEqual({
      steamId: STEAM_ID,
      displayName: 'Gabe',
      avatarUrl: 'https://avatars.example.test/g.jpg',
    });

    const [, init] = fetch.mock.calls[0]!;
    const sent = new URLSearchParams(String(init?.body));
    expect(init?.method).toBe('POST');
    expect(sent.get('openid.mode')).toBe('check_authentication');
    expect(sent.get('openid.sig')).toBe('c2lnbmF0dXJl');
  });

  it('rejects a response Steam says is not valid', async () => {
    const { verify } = setup(false);
    await expect(verify(steamParams())).rejects.toMatchObject({ status: 401, code: 'invalid_steam_login' });
  });

  it.each([
    ['a login made for another site', { 'openid.return_to': 'https://evil.example/auth/callback/steam' }],
    ['a different callback path', { 'openid.return_to': 'http://localhost:5173/settings' }],
    ['a non-Steam provider', { 'openid.op_endpoint': 'https://evil.example/openid/login' }],
    ['identity not matching claimed_id', { 'openid.identity': 'https://steamcommunity.com/openid/id/76561197960287931' }],
    ['a malformed claimed_id', { 'openid.claimed_id': 'https://evil.example/openid/id/76561197960287930' }],
    ['a stale nonce', { 'openid.response_nonce': '2026-12-17T11:50:00Zold' }],
    ['unsigned return_to', { 'openid.signed': 'signed,op_endpoint,claimed_id,identity,response_nonce,assoc_handle' }],
    ['a cancelled login', { 'openid.mode': 'cancel' }],
  ])('rejects %s without asking Steam', async (_name, overrides) => {
    const { fetch, verify } = setup();
    await expect(verify(steamParams(overrides))).rejects.toMatchObject({ status: 401 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a replayed response', async () => {
    const { verify } = setup();
    await verify(steamParams());
    await expect(verify(steamParams())).rejects.toMatchObject({ status: 401 });
  });

  it('rejects non-openid or oversized parameters', async () => {
    const { verify } = setup();
    await expect(verify({ ...steamParams(), extra: 'x' })).rejects.toMatchObject({ status: 401 });
    await expect(verify(steamParams({ 'openid.sig': 'x'.repeat(3000) }))).rejects.toMatchObject({ status: 401 });
    await expect(verify('nope')).rejects.toMatchObject({ status: 401 });
  });

  it('still signs in when the profile lookup fails', async () => {
    mockFetch((url) => (url.href === STEAM_OPENID_URL ? { body: 'is_valid:true\n' } : undefined));
    const verify = createSteamVerifier({
      allowedOrigins: ['http://localhost:5173'],
      lookupProfile: async () => {
        throw new Error('no key');
      },
      now: () => NOW,
    });
    await expect(verify(steamParams())).resolves.toEqual({ steamId: STEAM_ID, displayName: null, avatarUrl: null });
  });

  it('reports Steam being unreachable as 502', async () => {
    mockFetch(() => ({ status: 503, body: 'down' }));
    const verify = createSteamVerifier({ allowedOrigins: ['http://localhost:5173'], now: () => NOW });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(verify(steamParams())).rejects.toMatchObject({ status: 502 });
  });
});
