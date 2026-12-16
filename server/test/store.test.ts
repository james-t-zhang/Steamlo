import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearStoreCaches, getGameDetails, searchGames, toPlainText } from '../src/steam/store';
import { hadesDetails, hadesSearch, mockFetch } from './helpers';

beforeEach(() => clearStoreCaches());
afterEach(() => vi.unstubAllGlobals());

describe('searchGames', () => {
  it('maps apps, formats prices and drops non-app results', async () => {
    const fetch = mockFetch((url) => (url.pathname === '/api/storesearch/' ? { body: hadesSearch } : undefined));

    const res = await searchGames('  Hades ');

    expect(fetch.mock.calls[0]?.[0].toString()).toContain('term=Hades');
    expect(res.query).toBe('Hades');
    expect(res.results).toEqual([
      {
        appId: 1145360,
        name: 'Hades',
        imageUrl: 'https://example.test/1145360/capsule.jpg',
        price: '$24.99',
        metascore: 93,
        platforms: { windows: true, mac: true, linux: false },
      },
      {
        appId: 755800,
        name: "Hades' Star",
        imageUrl: 'https://example.test/755800/capsule.jpg',
        price: null,
        metascore: null,
        platforms: { windows: true, mac: false, linux: false },
      },
    ]);
  });

  it('caches repeat queries case-insensitively', async () => {
    const fetch = mockFetch(() => ({ body: hadesSearch }));
    await searchGames('hades');
    await searchGames('HADES');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('handles an empty response', async () => {
    mockFetch(() => ({ body: {} }));
    expect((await searchGames('zzzz')).results).toEqual([]);
  });
});

describe('getGameDetails', () => {
  it('maps store data into GameDetails', async () => {
    mockFetch((url) => (url.searchParams.get('appids') === '1145360' ? { body: hadesDetails } : undefined));

    const game = await getGameDetails(1145360);

    expect(game).toMatchObject({
      appId: 1145360,
      name: 'Hades',
      shortDescription: 'Defy the god of the dead & hack out of the Underworld.',
      storeUrl: 'https://store.steampowered.com/app/1145360',
      price: { final: '$12.49', initial: '$24.99', discountPercent: 50, currency: 'USD' },
      genres: ['Action', 'Indie'],
      categories: ['Single-player'],
      metacritic: { score: 93 },
      recommendations: 280000,
      releaseDate: 'Sep 17, 2020',
      comingSoon: false,
    });
    expect(game.screenshots).toHaveLength(1);
  });

  it('throws 404 when Steam reports success: false', async () => {
    mockFetch(() => ({ body: { '1': { success: false } } }));
    await expect(getGameDetails(1)).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });

  it('throws 502 when Steam errors', async () => {
    mockFetch(() => ({ status: 500 }));
    await expect(getGameDetails(1145360)).rejects.toMatchObject({ status: 502 });
  });

  it('passes through rate limiting as 429', async () => {
    mockFetch(() => ({ status: 429 }));
    await expect(getGameDetails(1145360)).rejects.toMatchObject({ status: 429, code: 'rate_limited' });
  });
});

describe('toPlainText', () => {
  it('strips tags and decodes entities', () => {
    expect(toPlainText('<b>Tom &amp; Jerry&#39;s &quot;game&quot;</b> &#x2014; &copy;')).toBe(
      'Tom & Jerry\'s "game" \u2014 &copy;',
    );
  });
});
