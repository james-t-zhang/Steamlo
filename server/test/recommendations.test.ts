import type { RecommendationsResponse } from '@steamlo/shared';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { hashToken, newSessionToken } from '../src/auth/tokens';
import { config } from '../src/config';
import { db } from '../src/db/prisma';
import { clearSimilarCaches, parseMoreLikeThis } from '../src/steam/similar';
import { clearWebApiCaches } from '../src/steam/webApi';
import { isGetItemsUrl, mockFetch } from './helpers';

const hasDb = Boolean(process.env.TEST_DATABASE_URL);

// App ids used below.
const CS2 = 730;
const DOTA = 570;
const DEADLOCK = 1422450;
const APEX = 1172470;
const ROB_RUN = 4262460;
const WALLPAPER = 431960; // software, never recommended
const OBSCURE = 999999;

const NAMES: Record<number, string> = {
  [CS2]: 'Counter-Strike 2',
  [DOTA]: 'Dota 2',
  [DEADLOCK]: 'Deadlock',
  [APEX]: 'Apex Legends',
  [ROB_RUN]: 'ROB RUN',
  [WALLPAPER]: 'Wallpaper Engine',
  [OBSCURE]: 'Obscure Gem',
};

const storeItem = (id: number) => ({
  id,
  type: id === WALLPAPER ? 6 : 0,
  name: NAMES[id],
  visible: true,
  assets: { asset_url_format: `steam/apps/${id}/\${FILENAME}`, small_capsule: 'capsule.jpg', header: 'header.jpg' },
  best_purchase_option: { formatted_final_price: '$9.99' },
});

/** Steam's "More like this" page markup, reduced to what the parser reads. */
const moreLikePage = (seed: number, released: number[], upcoming: number[] = []) => `
  <h2 class="pageheader">Game</h2><div data-ds-appid="${seed}"></div>
  <h2>Looking for similar items</h2>
  <div id="released">${released.map((id) => `<a data-ds-appid="${id}"></a>`).join('')}</div>
  <h2 class="morelike_section_divider">Upcoming Releases</h2>
  <div id="comingsoon">${upcoming.map((id) => `<a data-ds-appid="${id}"></a>`).join('')}</div>`;

const similar: Record<number, number[]> = {
  [CS2]: [DEADLOCK, APEX, DOTA, WALLPAPER, ROB_RUN],
  [DOTA]: [CS2],
};

function mockSteam({ steamDown = false, ownedGames = [] as object[] } = {}) {
  return mockFetch((url) => {
    if (isGetItemsUrl(url)) {
      const input = JSON.parse(url.searchParams.get('input_json')!) as { ids: { appid: number }[] };
      return { body: { response: { store_items: input.ids.filter((i) => NAMES[i.appid]).map((i) => storeItem(i.appid)) } } };
    }
    const more = url.pathname.match(/^\/recommended\/morelike\/app\/(\d+)\/$/);
    if (more) return steamDown ? { status: 503, body: 'down' } : { body: moreLikePage(Number(more[1]), similar[Number(more[1])] ?? []) };
    if (url.pathname === '/IPlayerService/GetOwnedGames/v1/') return { body: { response: { game_count: ownedGames.length, games: ownedGames } } };
    return undefined;
  });
}

// The library lookup needs a Steam API key; tests swap in a fake one.
const originalKey = config.steamApiKey;
const setSteamApiKey = (key: string | null) => ((config as { steamApiKey: string | null }).steamApiKey = key);

const app = createApp({ db, google: null, steam: null, discord: null });

async function createUser(rankedAppIds: number[] = [], steamId: string | null = null) {
  const user = await db.user.create({ data: { steamId } });
  await db.ranking.createMany({ data: rankedAppIds.map((appId, i) => ({ userId: user.id, appId, position: i + 1 })) });
  return user;
}

async function signedIn(rankedAppIds: number[] = [], steamId: string | null = null) {
  const user = await createUser(rankedAppIds, steamId);
  const token = newSessionToken();
  await db.session.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
  return token;
}

const getRecs = (token: string) => request(app).get('/api/recommendations').set('Authorization', `Bearer ${token}`);
const row = (body: RecommendationsResponse, appId: number) => body.rows.find((r) => r.game.appId === appId);

describe('parseMoreLikeThis', () => {
  it('reads released games in order, without the game itself, duplicates or upcoming games', () => {
    const html = moreLikePage(CS2, [DEADLOCK, APEX, DEADLOCK, CS2], [ROB_RUN]);
    expect(parseMoreLikeThis(html, CS2)).toEqual([DEADLOCK, APEX]);
  });

  it('falls back to every app id when the page layout changes', () => {
    expect(parseMoreLikeThis('<a data-ds-appid="1"></a><b data-ds-appid="2"></b>', 3)).toEqual([1, 2]);
    expect(parseMoreLikeThis('<html>nothing here</html>', 3)).toEqual([]);
  });
});

describe.skipIf(!hasDb)('GET /api/recommendations', () => {
  beforeEach(async () => {
    clearSimilarCaches();
    clearWebApiCaches();
    await db.$executeRawUnsafe('TRUNCATE "Session", "EmailCode", "Ranking", "User" CASCADE');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setSteamApiKey(originalKey);
  });
  afterAll(() => db.$disconnect());

  it('puts games similar players have in common first, then fills from Steam', async () => {
    mockSteam();
    const token = await signedIn([CS2, DOTA]);
    // Two players rank CS2 in their top 10 and both love Deadlock: a community pick.
    await createUser([CS2, DEADLOCK, APEX]);
    await createUser([DEADLOCK, CS2, DOTA]);
    // Only one of them ranks Apex, so Apex isn't "in common" and comes from Steam instead.
    // This player ranks CS2 too low to count as similar taste.
    await createUser([...Array.from({ length: 10 }, (_, i) => 100 + i), CS2, OBSCURE]);
    await createUser([OBSCURE]);

    const res = await getRecs(token);
    expect(res.status).toBe(200);
    expect(res.body.basedOn).toBe('rankings');

    const cs2 = row(res.body, CS2)!;
    expect(cs2.game).toMatchObject({ appId: CS2, name: 'Counter-Strike 2' });
    expect(cs2.recommendations.map((r) => [r.appId, r.source, r.fans])).toEqual([
      [DEADLOCK, 'community', 2],
      [APEX, 'steam', null],
      [ROB_RUN, 'steam', null],
    ]);
    expect(cs2.recommendations[0]!.headerImageUrl).toBe(
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${DEADLOCK}/header.jpg`,
    );
    // Dota's only similar game is CS2, which the user already ranked, so it gets no row.
    expect(row(res.body, DOTA)).toBeUndefined();
  });

  it('still recommends from the community when Steam is down', async () => {
    mockSteam({ steamDown: true });
    const token = await signedIn([CS2]);
    await createUser([CS2, DEADLOCK]);
    await createUser([CS2, DEADLOCK]);

    const res = await getRecs(token);
    expect(row(res.body, CS2)!.recommendations.map((r) => r.appId)).toEqual([DEADLOCK]);
  });

  it('uses the most played games from a linked Steam library when nothing is ranked yet', async () => {
    setSteamApiKey('test-key');
    mockSteam({
      ownedGames: [
        { appid: WALLPAPER, name: 'Wallpaper Engine', playtime_forever: 9000 },
        { appid: CS2, name: 'Counter-Strike 2', playtime_forever: 600 },
        { appid: APEX, name: 'Apex Legends', playtime_forever: 0 },
      ],
    });
    const token = await signedIn([], '76561197960287930');

    const res = await getRecs(token);
    expect(res.body.basedOn).toBe('library');
    // Wallpaper Engine isn't a game; Apex was never played. Owned games aren't recommended.
    expect(res.body.rows.map((r: { game: { appId: number } }) => r.game.appId)).toEqual([CS2]);
    expect(row(res.body, CS2)!.recommendations.map((r) => r.appId)).toEqual([DEADLOCK, DOTA, ROB_RUN]);
  });

  it('returns nothing to go on without rankings or a linked library', async () => {
    mockSteam();
    const res = await getRecs(await signedIn());
    expect(res.body).toEqual({ basedOn: null, rows: [] });
  });

  it('requires sign-in', async () => {
    expect((await request(app).get('/api/recommendations')).status).toBe(401);
  });
});
