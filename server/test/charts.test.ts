import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { clearChartCaches, getTrending } from '../src/steam/charts';
import { isGetItemsUrl, mockFetch } from './helpers';

const isChartUrl = (url: URL) => url.pathname === '/ISteamChartsService/GetMostPlayedGames/v1/';

const chart = {
  response: {
    rollup_date: 1797379200,
    ranks: [
      { rank: 2, appid: 431960, last_week_rank: 4, peak_in_game: 104865 }, // Wallpaper Engine: software
      { rank: 1, appid: 730, last_week_rank: 1, peak_in_game: 1216964 },
      { rank: 3, appid: 2694490, last_week_rank: 82, peak_in_game: 544095 },
      { rank: 4, appid: 999, peak_in_game: 5000 }, // new this week, missing from GetItems
      { rank: 5, appid: 4262460, peak_in_game: 380925 }, // new this week
    ],
  },
};

const item = (id: number, name: string, type = 0) => ({
  id,
  type,
  name,
  visible: true,
  is_free: id === 730,
  assets: { asset_url_format: `steam/apps/${id}/\${FILENAME}`, small_capsule: 'capsule.jpg', header: 'header.jpg' },
  platforms: { windows: true },
  reviews: { summary_filtered: { review_count: 100, percent_positive: 90, review_score_label: 'Very Positive' } },
  best_purchase_option: { formatted_final_price: '$29.99' },
});

const items = {
  response: {
    store_items: [
      item(730, 'Counter-Strike 2'),
      item(431960, 'Wallpaper Engine', 6),
      item(2694490, 'Path of Exile 2'),
      item(4262460, 'ROB RUN'),
    ],
  },
};

function mockSteam() {
  return mockFetch((url) => {
    if (isChartUrl(url)) return { body: chart };
    if (isGetItemsUrl(url)) return { body: items };
    return undefined;
  });
}

beforeEach(() => clearChartCaches());
afterEach(() => vi.unstubAllGlobals());

describe('getTrending', () => {
  it('returns chart games in order with movement, dropping software and unknown apps', async () => {
    mockSteam();
    const res = await getTrending('us');

    expect(res.updatedAt).toBe('2026-12-16T00:00:00.000Z');
    expect(res.games.map((g) => [g.rank, g.name, g.rankChange, g.peakPlayers])).toEqual([
      [1, 'Counter-Strike 2', 0, 1216964],
      [2, 'Path of Exile 2', 79, 544095],
      [3, 'ROB RUN', null, 380925],
    ]);
    expect(res.games[0]).toMatchObject({
      appId: 730,
      price: 'Free to Play',
      headerImageUrl: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/header.jpg',
      reviews: { label: 'Very Positive', percentPositive: 90, count: 100 },
    });
  });

  it('looks up all chart apps in one batched request and caches per country', async () => {
    const fetch = mockSteam();
    await getTrending('us');
    await getTrending('us');
    expect(fetch).toHaveBeenCalledTimes(2);

    const itemsUrl = new URL(String(fetch.mock.calls[1]![0]));
    const input = JSON.parse(itemsUrl.searchParams.get('input_json')!);
    expect(input.ids).toHaveLength(5);
    expect(input.context.country_code).toBe('US');
  });

  it('handles an empty chart without a second request', async () => {
    const fetch = mockFetch((url) => (isChartUrl(url) ? { body: { response: {} } } : undefined));
    expect((await getTrending('us')).games).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('GET /api/games/trending', () => {
  const app = createApp();

  it('serves the chart', async () => {
    mockSteam();
    const res = await request(app).get('/api/games/trending?cc=gb');
    expect(res.status).toBe(200);
    expect(res.body.games).toHaveLength(3);
  });

  it('502 when Steam is down', async () => {
    mockFetch(() => ({ status: 503 }));
    expect((await request(app).get('/api/games/trending')).status).toBe(502);
  });

  it('400 on a bad country code', async () => {
    expect((await request(app).get('/api/games/trending?cc=usa')).status).toBe(400);
  });
});
