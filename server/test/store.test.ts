import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearStoreCaches, getGameDetails, searchGames, toPlainText } from '../src/steam/store';
import { hadesDetails, hadesItems, hadesSearch, isAppDetailsUrl, isGetItemsUrl, isSearchUrl, mockFetch } from './helpers';

beforeEach(() => clearStoreCaches());
afterEach(() => vi.unstubAllGlobals());

describe('searchGames', () => {
  it('maps games, drops DLC and hidden items', async () => {
    const fetch = mockFetch((url) => (isSearchUrl(url) ? { body: hadesSearch } : undefined));

    const res = await searchGames('  Hades ', 'gb');

    const input = JSON.parse(new URL(fetch.mock.calls[0]![0].toString()).searchParams.get('input_json')!);
    expect(input).toMatchObject({ search_term: 'Hades', context: { country_code: 'GB' } });
    expect(res.query).toBe('Hades');
    expect(res.results).toEqual([
      {
        appId: 1145360,
        name: 'Hades',
        imageUrl: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/abc/capsule_231x87.jpg?t=1',
        price: '$24.99',
        reviews: { label: 'Overwhelmingly Positive', percentPositive: 98, count: 280000 },
        platforms: { windows: true, mac: true, linux: false },
      },
      {
        appId: 216150,
        name: 'MapleStory',
        imageUrl: '',
        price: 'Free to Play',
        reviews: null,
        platforms: { windows: true, mac: false, linux: true },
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
    mockFetch(() => ({ body: { response: {} } }));
    expect((await searchGames('zzzz')).results).toEqual([]);
  });
});

describe('getGameDetails', () => {
  it('maps store data and review summary into GameDetails', async () => {
    mockFetch((url) => {
      if (isAppDetailsUrl(url) && url.searchParams.get('appids') === '1145360') return { body: hadesDetails };
      if (isGetItemsUrl(url)) return { body: hadesItems };
      return undefined;
    });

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
      reviews: { label: 'Overwhelmingly Positive', percentPositive: 98, count: 280000 },
      releaseDate: 'Sep 17, 2020',
      comingSoon: false,
    });
    expect(game.screenshots).toHaveLength(1);
  });

  it('still returns details when the review lookup fails', async () => {
    mockFetch((url) => (isAppDetailsUrl(url) ? { body: hadesDetails } : { status: 500 }));
    const game = await getGameDetails(1145360);
    expect(game.name).toBe('Hades');
    expect(game.reviews).toBeNull();
  });

  it('throws 404 when Steam reports success: false', async () => {
    mockFetch((url) => (isAppDetailsUrl(url) ? { body: { '1': { success: false } } } : { body: { response: {} } }));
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
