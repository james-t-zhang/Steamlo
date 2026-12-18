import type { BrowseResponse } from '@steamlo/shared';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { db } from '../src/db/prisma';
import { parseGenres } from '../src/routes/browse';
import { clearChartCaches } from '../src/steam/charts';
import { clearRisingCaches, collectPlayerCounts } from '../src/steam/rising';
import { clearTagCache } from '../src/steam/tags';
import { isGetItemsUrl, mockFetch } from './helpers';

const hasDb = Boolean(process.env.TEST_DATABASE_URL);

const HOUR = 60 * 60_000;
const SURGE = 3_000_001;
const STEADY = 3_000_002;
const TINY = 3_000_003;
const SMALL_NOW = 3_000_004;
const NEW_ENTRY = 3_000_005;
const SOFTWARE = 431960;

const item = (id: number, type = 0) => ({
  id,
  type,
  name: `Game ${id}`,
  visible: true,
  assets: { asset_url_format: `steam/apps/${id}/\${FILENAME}`, small_capsule: 'capsule.jpg', header: 'header.jpg' },
  best_purchase_option: { formatted_final_price: '$9.99' },
});

const queries: unknown[] = [];

function mockSteam({ currentPlayers = {} as Record<number, number> } = {}) {
  return mockFetch((url) => {
    const input = () => JSON.parse(url.searchParams.get('input_json')!) as Record<string, unknown>;
    if (isGetItemsUrl(url)) {
      const ids = (input().ids as { appid: number }[]).map((i) => i.appid);
      return { body: { response: { store_items: ids.map((id) => item(id, id === SOFTWARE ? 6 : 0)) } } };
    }
    if (url.pathname === '/IStoreQueryService/Query/v1/') {
      queries.push(input());
      return { body: { response: { store_items: [item(STEADY), item(TINY), item(SOFTWARE, 6)] } } };
    }
    if (url.pathname === '/IStoreService/GetTagList/v1/') {
      return { body: { response: { tags: [{ tagid: 1625, name: 'Platformer' }, { tagid: 122, name: 'RPG' }] } } };
    }
    if (url.pathname === '/ISteamChartsService/GetMostPlayedGames/v1/') {
      return {
        body: {
          response: {
            rollup_date: 1797379200,
            ranks: [
              { rank: 1, appid: STEADY, last_week_rank: 1, peak_in_game: 900_000 },
              { rank: 2, appid: SURGE, last_week_rank: 40, peak_in_game: 50_000 },
              { rank: 3, appid: TINY, last_week_rank: 6, peak_in_game: 9_000 }, // climbed 3: not enough
              { rank: 4, appid: NEW_ENTRY, peak_in_game: 8_000 },
            ],
          },
        },
      };
    }
    if (url.pathname === '/ISteamChartsService/GetGamesByConcurrentPlayers/v1/') {
      return { body: { response: { ranks: [{ rank: 1, appid: STEADY, concurrent_in_game: 800_000 }] } } };
    }
    if (url.pathname === '/ISteamUserStats/GetNumberOfCurrentPlayers/v1/') {
      const players = currentPlayers[Number(url.searchParams.get('appid'))];
      return players === undefined ? { status: 500, body: 'error' } : { body: { response: { player_count: players, result: 1 } } };
    }
    return undefined;
  });
}

const app = createApp({ db, google: null, steam: null, discord: null });
const browse = (query = '') => request(app).get(`/api/games/browse${query}`);

describe('parseGenres', () => {
  it('reads a comma-separated list of known genres', () => {
    expect(parseGenres(undefined)).toEqual([]);
    expect(parseGenres('')).toEqual([]);
    expect(parseGenres('RPG, Platformer,RPG')).toEqual(['RPG', 'Platformer']);
  });

  it('rejects unknown genres and too many', () => {
    expect(() => parseGenres('RPG,Knitting')).toThrow('Unknown genre: Knitting');
    expect(() => parseGenres('RPG,Platformer,Puzzle,Racing,Sports,Horror')).toThrow('at most 5');
    expect(() => parseGenres(['RPG'])).toThrow();
  });
});

describe.skipIf(!hasDb)('GET /api/games/browse', () => {
  beforeEach(async () => {
    clearRisingCaches();
    clearChartCaches();
    clearTagCache();
    queries.length = 0;
    await db.$executeRawUnsafe('TRUNCATE "PlayerCount"');
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(() => db.$disconnect());

  it('falls back to the weekly chart climbers before there is a day of counts', async () => {
    mockSteam();
    const res = await browse();
    const body = res.body as BrowseResponse;
    expect(res.status).toBe(200);
    expect(body.mode).toBe('chart');
    // New entries first, then the biggest climb. Steady and barely-climbing games are left out.
    expect(body.games.map((g) => [g.appId, g.players, g.growth])).toEqual([
      [NEW_ENTRY, 8_000, null],
      [SURGE, 50_000, null],
    ]);
    expect(body.genres).toContain('Platformer');
  });

  it('ranks games by growth over the last day once there are counts', async () => {
    mockSteam();
    const now = new Date('2026-12-18T12:00:00Z');
    const dayAgo = new Date(now.getTime() - 24 * HOUR - 30 * 60_000); // within the tolerance
    await db.playerCount.createMany({
      data: [
        { appId: SURGE, takenAt: dayAgo, players: 1_000 },
        { appId: SURGE, takenAt: now, players: 3_000 }, // x3
        { appId: STEADY, takenAt: dayAgo, players: 500_000 },
        { appId: STEADY, takenAt: now, players: 550_000 }, // x1.1: not a surge
        { appId: TINY, takenAt: dayAgo, players: 20 },
        { appId: TINY, takenAt: now, players: 2_000 }, // too small a day ago to mean anything
        { appId: SMALL_NOW, takenAt: dayAgo, players: 200 },
        { appId: SMALL_NOW, takenAt: now, players: 900 }, // still under 1000
        { appId: SOFTWARE, takenAt: dayAgo, players: 10_000 },
        { appId: SOFTWARE, takenAt: now, players: 40_000 }, // not a game
        { appId: NEW_ENTRY, takenAt: now, players: 50_000 }, // nothing to compare with
      ],
    });

    const body = (await browse()).body as BrowseResponse;
    expect(body.mode).toBe('rising');
    expect(body.updatedAt).toBe(now.toISOString());
    expect(body.games.map((g) => [g.appId, g.players, g.growth])).toEqual([[SURGE, 3_000, 3]]);
  });

  it('lists popular games in any of the chosen genres', async () => {
    mockSteam();
    const res = await browse('?genres=RPG,Platformer');
    const body = res.body as BrowseResponse;
    expect(body.mode).toBe('genre');
    expect(body.games.map((g) => g.appId)).toEqual([STEADY, TINY]); // software dropped
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatchObject({ query: { filters: { tagids_must_match: [{ tagids: [122, 1625] }] } } });
  });

  it('rejects unknown genres', async () => {
    const res = await browse('?genres=Knitting');
    expect(res.status).toBe(400);
  });
});

describe.skipIf(!hasDb)('collectPlayerCounts', () => {
  beforeEach(() => db.$executeRawUnsafe('TRUNCATE "PlayerCount"'));
  afterEach(() => vi.unstubAllGlobals());

  it('counts the top 100 and popular store games, skipping failures, and drops week-old counts', async () => {
    // TINY's count fails; STEADY comes from the top 100, so it isn't looked up again.
    const fetch = mockSteam({ currentPlayers: { [SOFTWARE]: 7 } });
    const now = new Date('2026-12-18T12:00:00Z');
    await db.playerCount.create({ data: { appId: STEADY, takenAt: new Date(now.getTime() - 9 * 24 * HOUR), players: 1 } });

    expect(await collectPlayerCounts(db, now)).toBe(2);
    const rows = await db.playerCount.findMany({ orderBy: { appId: 'asc' } });
    expect(rows.map((r) => [r.appId, r.players, r.takenAt.toISOString()])).toEqual([
      [SOFTWARE, 7, now.toISOString()],
      [STEADY, 800_000, now.toISOString()],
    ]);
    const lookups = fetch.mock.calls.filter(([u]) => String(u).includes('GetNumberOfCurrentPlayers'));
    expect(lookups).toHaveLength(2);
  });
});
