import type { RecommendationsResponse } from '@steamlo/shared';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { hashToken, newSessionToken } from '../src/auth/tokens';
import { config } from '../src/config';
import { db } from '../src/db/prisma';
import { CONTRASTS, clearGenreCaches, discoverGenres } from '../src/recommendations/genres';
import { clearSimilarCaches, parseMoreLikeThis } from '../src/steam/similar';
import { clearTagCache } from '../src/steam/tags';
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
const MAPLE = 216150;
const SILKSONG = 1030300;
const ELDEN = 1245620;
const PORTAL = 620;
const DDLC = 698780;
const BALATRO = 2379780;

// Steam tag ids (made up) and which games carry them, most voted first.
const TAG_IDS = { Platformer: 1, RPG: 2, Puzzle: 4, 'Visual Novel': 5, 'Card Game': 6 } as const;
const TAGS: Record<number, number[]> = { [MAPLE]: [TAG_IDS.Platformer, TAG_IDS.RPG] };
/** Popular games per tag, as IStoreQueryService/Query returns them. */
const POPULAR: Record<number, number[]> = {
  [TAG_IDS.Platformer]: [MAPLE, SILKSONG],
  [TAG_IDS.RPG]: [ELDEN, MAPLE],
  [TAG_IDS.Puzzle]: [PORTAL],
  [TAG_IDS['Visual Novel']]: [DDLC],
  [TAG_IDS['Card Game']]: [BALATRO],
};
/** Percent positive; Discover skips games under 80. */
const POSITIVE: Record<number, number> = { [PORTAL]: 98, [DDLC]: 60, [BALATRO]: 97, [SILKSONG]: 90, [ELDEN]: 93 };

const NAMES: Record<number, string> = {
  [CS2]: 'Counter-Strike 2',
  [DOTA]: 'Dota 2',
  [DEADLOCK]: 'Deadlock',
  [APEX]: 'Apex Legends',
  [ROB_RUN]: 'ROB RUN',
  [WALLPAPER]: 'Wallpaper Engine',
  [OBSCURE]: 'Obscure Gem',
  [MAPLE]: 'MapleStory',
  [SILKSONG]: 'Hollow Knight: Silksong',
  [ELDEN]: 'ELDEN RING',
  [PORTAL]: 'Portal',
  [DDLC]: 'Doki Doki Literature Club',
  [BALATRO]: 'Balatro',
};

const storeItem = (id: number) => ({
  id,
  type: id === WALLPAPER ? 6 : 0,
  name: NAMES[id],
  visible: true,
  assets: { asset_url_format: `steam/apps/${id}/\${FILENAME}`, small_capsule: 'capsule.jpg', header: 'header.jpg' },
  best_purchase_option: { formatted_final_price: '$9.99' },
  tagids: TAGS[id],
  reviews: POSITIVE[id]
    ? { summary_filtered: { review_count: 500, percent_positive: POSITIVE[id], review_score_label: 'Positive' } }
    : undefined,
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
    if (url.pathname === '/IStoreService/GetTagList/v1/') {
      return { body: { response: { tags: Object.entries(TAG_IDS).map(([name, tagid]) => ({ tagid, name })) } } };
    }
    if (url.pathname === '/IStoreQueryService/Query/v1/') {
      const input = JSON.parse(url.searchParams.get('input_json')!) as { query: { filters: { tagids_must_match: { tagids: number[] }[] } } };
      const ids = input.query.filters.tagids_must_match[0]!.tagids.flatMap((t) => POPULAR[t] ?? []);
      return { body: { response: { store_items: ids.map(storeItem) } } };
    }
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

describe('discoverGenres', () => {
  it('skips genres the user already plays and pairs each pick with what it contrasts', () => {
    // 10 games: shooters dominate, puzzles are 3 of 10 (played), card games 1 of 10 (not).
    const picks = discoverGenres(
      [
        ['Shooter', 8],
        ['Puzzle', 3],
        ['Card Game', 1],
      ],
      10,
    );
    expect(picks.slice(0, 3)).toEqual([
      { genre: 'Visual Novel', insteadOf: 'Shooter' },
      { genre: 'Card Game', insteadOf: 'Shooter' },
      { genre: 'Simulation', insteadOf: 'Shooter' },
    ]);
    expect(picks.some((p) => p.genre === 'Puzzle' || p.genre === 'Shooter')).toBe(false);
  });

  it('never contrasts a genre with itself', () => {
    for (const [genre, contrasts] of Object.entries(CONTRASTS)) expect(contrasts).not.toContain(genre);
  });
});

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
    clearTagCache();
    clearGenreCaches();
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
    expect(res.body).toEqual({ basedOn: null, rows: [], discover: [] });
  });

  it('fills a thin row by genre, adds the next genre with few games, and suggests contrasting genres', async () => {
    mockSteam();
    // MapleStory has no close matches at all: no similar players and nothing from Steam.
    const res = await getRecs(await signedIn([MAPLE]));
    const body = res.body as RecommendationsResponse;

    // Its main genre fills the row (MapleStory itself is owned, so left out), then its next genre.
    expect(body.rows.map((r) => [r.game.appId, r.genre, r.recommendations.map((g) => [g.appId, g.source])])).toEqual([
      [MAPLE, 'Platformer', [[SILKSONG, 'genre']]],
      [MAPLE, 'RPG', [[ELDEN, 'genre']]],
    ]);
    // Platformer's contrasts: Strategy and Simulation have no games here, Card Game does, and
    // Visual Novel is too poorly reviewed. Then RPG's: Racing, Sports and Rhythm are empty, Puzzle has one.
    expect(body.discover.map((d) => [d.genre, d.insteadOf, d.games.map((g) => g.appId)])).toEqual([
      ['Card Game', 'Platformer', [BALATRO]],
      ['Puzzle', 'RPG', [PORTAL]],
    ]);
  });

  it('marks no genre on rows with enough close matches', async () => {
    mockSteam();
    const res = await getRecs(await signedIn([CS2, DOTA]));
    expect(row(res.body, CS2)!.genre).toBeNull();
  });

  it('requires sign-in', async () => {
    expect((await request(app).get('/api/recommendations')).status).toBe(401);
  });
});
