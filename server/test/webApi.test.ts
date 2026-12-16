import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import {
  clearWebApiCaches,
  getOwnedGames,
  getPlayerSummary,
  isSteamId64,
  parseProfileRef,
  resolveSteamId,
} from '../src/steam/webApi';
import { mockFetch } from './helpers';

vi.mock('../src/config', () => ({
  config: { port: 0, corsOrigins: [], steamApiKey: 'test-key' as string | null },
}));

const STEAM_ID = '76561197960287930';

beforeEach(() => {
  clearWebApiCaches();
  (config as { steamApiKey: string | null }).steamApiKey = 'test-key';
});
afterEach(() => vi.unstubAllGlobals());

describe('isSteamId64', () => {
  it.each([
    [STEAM_ID, true],
    ['7656119796028793', false],
    ['12345678901234567', false],
    ['7656119796028793a', false],
  ])('%s -> %s', (id, ok) => expect(isSteamId64(id)).toBe(ok));
});

describe('parseProfileRef', () => {
  it.each([
    [STEAM_ID, { kind: 'steamId', steamId: STEAM_ID }],
    [`https://steamcommunity.com/profiles/${STEAM_ID}/`, { kind: 'steamId', steamId: STEAM_ID }],
    [`steamcommunity.com/profiles/${STEAM_ID}`, { kind: 'steamId', steamId: STEAM_ID }],
    ['https://steamcommunity.com/id/GabeLoganNewell/', { kind: 'vanity', name: 'GabeLoganNewell' }],
    ['https://www.steamcommunity.com/id/gaben?l=en', { kind: 'vanity', name: 'gaben' }],
    ['  gaben  ', { kind: 'vanity', name: 'gaben' }],
    ['https://steamcommunity.com/profiles/123', null],
    ['https://example.com/id/gaben', null],
    ['has spaces', null],
    ['x', null],
  ])('%s', (input, expected) => expect(parseProfileRef(input)).toEqual(expected));
});

describe('resolveSteamId', () => {
  it('returns a SteamID64 without calling Steam', async () => {
    const fetch = mockFetch(() => undefined);
    expect(await resolveSteamId(STEAM_ID)).toBe(STEAM_ID);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('resolves a custom profile name', async () => {
    const fetch = mockFetch(() => ({ body: { response: { success: 1, steamid: STEAM_ID } } }));
    expect(await resolveSteamId('https://steamcommunity.com/id/gaben')).toBe(STEAM_ID);
    const url = new URL(fetch.mock.calls[0]![0].toString());
    expect(url.pathname).toBe('/ISteamUser/ResolveVanityURL/v1/');
    expect(url.searchParams.get('vanityurl')).toBe('gaben');
  });

  it('throws 404 when the name does not exist', async () => {
    mockFetch(() => ({ body: { response: { success: 42, message: 'No match' } } }));
    await expect(resolveSteamId('nobody_here')).rejects.toMatchObject({ status: 404 });
  });

  it('throws 400 on unrecognizable input', async () => {
    await expect(resolveSteamId('not a profile!')).rejects.toMatchObject({ status: 400 });
  });
});

describe('getPlayerSummary', () => {
  it('sends the key and maps the player', async () => {
    const fetch = mockFetch(() => ({
      body: {
        response: {
          players: [
            {
              steamid: STEAM_ID,
              personaname: 'Rabscuttle',
              profileurl: 'https://steamcommunity.com/id/rabscuttle/',
              avatarfull: 'https://example.test/avatar.jpg',
              communityvisibilitystate: 3,
            },
          ],
        },
      },
    }));

    const player = await getPlayerSummary(STEAM_ID);

    const url = new URL(fetch.mock.calls[0]![0].toString());
    expect(url.pathname).toBe('/ISteamUser/GetPlayerSummaries/v2/');
    expect(url.searchParams.get('key')).toBe('test-key');
    expect(player).toEqual({
      steamId: STEAM_ID,
      personaName: 'Rabscuttle',
      profileUrl: 'https://steamcommunity.com/id/rabscuttle/',
      avatarUrl: 'https://example.test/avatar.jpg',
      isPublic: true,
    });
  });

  it('throws 404 for an unknown user', async () => {
    mockFetch(() => ({ body: { response: { players: [] } } }));
    await expect(getPlayerSummary(STEAM_ID)).rejects.toMatchObject({ status: 404 });
  });

  it('throws 503 without an API key and does not call Steam', async () => {
    (config as { steamApiKey: string | null }).steamApiKey = null;
    const fetch = mockFetch(() => undefined);
    await expect(getPlayerSummary(STEAM_ID)).rejects.toMatchObject({ status: 503, code: 'not_configured' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('getOwnedGames', () => {
  it('maps and sorts games by playtime', async () => {
    mockFetch(() => ({
      body: {
        response: {
          game_count: 2,
          games: [
            { appid: 10, name: 'Counter-Strike', playtime_forever: 30, img_icon_url: 'abc', rtime_last_played: 0 },
            { appid: 1145360, name: 'Hades', playtime_forever: 4000, rtime_last_played: 1700000000 },
          ],
        },
      },
    }));

    const res = await getOwnedGames(STEAM_ID);

    expect(res.gameCount).toBe(2);
    expect(res.games.map((g) => g.appId)).toEqual([1145360, 10]);
    expect(res.games[1]).toEqual({
      appId: 10,
      name: 'Counter-Strike',
      playtimeMinutes: 30,
      iconUrl: 'https://media.steampowered.com/steamcommunity/public/images/apps/10/abc.jpg',
      lastPlayed: null,
    });
  });

  it('returns an empty library for private profiles', async () => {
    mockFetch(() => ({ body: { response: {} } }));
    expect(await getOwnedGames(STEAM_ID)).toEqual({ steamId: STEAM_ID, gameCount: 0, games: [] });
  });
});
