import type { LibraryResponse, RankingsResponse, RankResponse } from '@steamlo/shared';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { hashToken, newSessionToken } from '../src/auth/tokens';
import { config } from '../src/config';
import { db } from '../src/db/prisma';
import { clearTagCache } from '../src/steam/tags';
import { clearWebApiCaches } from '../src/steam/webApi';
import { isGetItemsUrl, mockFetch } from './helpers';

const hasDb = Boolean(process.env.TEST_DATABASE_URL);

const HADES = 1145360;
const CELESTE = 504230;
const PORTAL = 620;
const HOLLOW = 367520;
const DLC = 2530380;

const NAMES: Record<number, string> = {
  [HADES]: 'Hades',
  [CELESTE]: 'Celeste',
  [PORTAL]: 'Portal 2',
  [HOLLOW]: 'Hollow Knight',
  [DLC]: 'Hades Soundtrack',
};

function mockSteam(ownedGames: object[] = []) {
  return mockFetch((url) => {
    if (isGetItemsUrl(url)) {
      const input = JSON.parse(url.searchParams.get('input_json')!) as { ids: { appid: number }[] };
      const items = input.ids
        .filter((i) => NAMES[i.appid])
        .map(({ appid }) => ({
          id: appid,
          type: appid === DLC ? 4 : 0,
          name: NAMES[appid],
          visible: true,
          assets: { asset_url_format: `steam/apps/${appid}/\${FILENAME}`, header: 'header.jpg' },
          tagids: appid === HADES ? [19, 4182] : [1625],
          categories: { supported_player_categoryids: [2], controller_categoryids: appid === HADES ? [28] : [18] },
          platforms: { windows: true, steam_deck_compat_category: appid === HADES ? 3 : 1 },
        }));
      return { body: { response: { store_items: items } } };
    }
    if (url.pathname === '/IStoreService/GetTagList/v1/') {
      return { body: { response: { tags: [{ tagid: 19, name: 'Action' }, { tagid: 4182, name: 'Singleplayer' }, { tagid: 1625, name: 'Platformer' }] } } };
    }
    if (url.pathname === '/IPlayerService/GetOwnedGames/v1/') {
      return { body: { response: { game_count: ownedGames.length, games: ownedGames } } };
    }
    return undefined;
  });
}

const originalKey = config.steamApiKey;
const setSteamApiKey = (key: string | null) => ((config as { steamApiKey: string | null }).steamApiKey = key);

const app = createApp({ db, google: null, steam: null, discord: null });

async function signedIn({ ranked = [] as number[], steamId = null as string | null } = {}) {
  const user = await db.user.create({ data: { steamId } });
  await db.ranking.createMany({ data: ranked.map((appId, i) => ({ userId: user.id, appId, position: i + 1 })) });
  const token = newSessionToken();
  await db.session.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000) } });
  return { token, user };
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const getRankings = (token: string) => request(app).get('/api/rankings').set(auth(token));
const rank = (token: string, body: object) =>
  request(app).post('/api/rankings').set(auth(token)).send({ category: 'okay', ...body });

/** Answers comparisons until the game is placed, preferring games in `taste` order (best first). */
async function rankWithTaste(token: string, appId: number, taste: number[]) {
  const answers: { against: number; verdict: string }[] = [];
  for (;;) {
    const res = await rank(token, { appId, answers });
    const body = res.body as RankResponse;
    if (body.status !== 'compare') return res;
    answers.push({ against: body.against.appId, verdict: taste.indexOf(appId) < taste.indexOf(body.against.appId) ? 'better' : 'worse' });
  }
}

describe.skipIf(!hasDb)('rankings API', () => {
  beforeEach(async () => {
    clearWebApiCaches();
    clearTagCache();
    await db.$executeRawUnsafe('TRUNCATE "Session", "EmailCode", "Ranking", "User" CASCADE');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setSteamApiKey(originalKey);
  });
  afterAll(() => db.$disconnect());

  it('needs a signed-in user', async () => {
    expect((await request(app).get('/api/rankings')).status).toBe(401);
  });

  it('ranks the first game straight away at 100', async () => {
    mockSteam();
    const { token } = await signedIn();
    const res = await rank(token, { appId: HADES });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'ranked', ranking: { appId: HADES, name: 'Hades', position: 1, score: 100 } });
  });

  it('asks comparisons, then saves the game where the answers put it', async () => {
    mockSteam();
    const { token } = await signedIn({ ranked: [HADES, CELESTE, PORTAL] });

    const first = (await rank(token, { appId: HOLLOW })).body as RankResponse;
    expect(first).toMatchObject({ status: 'compare', game: { name: 'Hollow Knight' }, against: { name: 'Celeste' }, step: 1 });

    const res = await rankWithTaste(token, HOLLOW, [HADES, HOLLOW, CELESTE, PORTAL]);
    expect(res.status).toBe(201);
    expect(res.body.ranking).toMatchObject({ appId: HOLLOW, position: 2, score: 67 });

    const list = (await getRankings(token)).body as RankingsResponse;
    expect(list.rankings.map((r) => [r.name, r.score])).toEqual([
      ['Hades', 100],
      ['Hollow Knight', 67],
      ['Celeste', 33],
      ['Portal 2', 0],
    ]);
  });

  it('ties games called "about the same"', async () => {
    mockSteam();
    const { token } = await signedIn({ ranked: [HADES, CELESTE, PORTAL] });
    const res = await rank(token, { appId: HOLLOW, answers: [{ against: CELESTE, verdict: 'same' }] });
    expect(res.status).toBe(201);
    const list = (await getRankings(token)).body as RankingsResponse;
    expect(list.rankings.map((r) => [r.name, r.score])).toEqual([
      ['Hades', 100],
      ['Celeste', 50],
      ['Hollow Knight', 50],
      ['Portal 2', 0],
    ]);
  });

  it('asks to start over when the ranking changed mid-comparison', async () => {
    mockSteam();
    const { token } = await signedIn({ ranked: [HADES, CELESTE, PORTAL] });
    const res = await rank(token, { appId: HOLLOW, answers: [{ against: PORTAL, verdict: 'better' }] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ranking_changed');
  });

  it('refuses games already ranked, DLC and malformed answers', async () => {
    mockSteam();
    const { token } = await signedIn({ ranked: [HADES] });
    expect((await rank(token, { appId: HADES })).body.error.code).toBe('already_ranked');
    expect((await rank(token, { appId: DLC })).status).toBe(400);
    expect((await rank(token, { appId: CELESTE, answers: [{ against: HADES, verdict: 'love' }] })).status).toBe(400);
    expect((await rank(token, { appId: 'x' })).status).toBe(400);
  });

  it('re-ranks a game in place, keeping its review', async () => {
    mockSteam();
    const { token, user } = await signedIn({ ranked: [HADES, CELESTE, PORTAL] });
    await db.ranking.update({ where: { userId_appId: { userId: user.id, appId: PORTAL } }, data: { review: 'Classic' } });

    // The user now prefers Portal 2 over everything: it moves to the top.
    const taste = [PORTAL, HADES, CELESTE];
    const answers: { against: number; verdict: string }[] = [];
    let res;
    for (;;) {
      res = await rank(token, { appId: PORTAL, rerank: true, answers });
      if (res.body.status !== 'compare') break;
      answers.push({ against: res.body.against.appId, verdict: taste.indexOf(PORTAL) < taste.indexOf(res.body.against.appId) ? 'better' : 'worse' });
    }
    expect(res.status).toBe(201);
    expect(res.body.ranking).toMatchObject({ appId: PORTAL, position: 1, score: 100, review: 'Classic' });
    const list = (await getRankings(token)).body as RankingsResponse;
    expect(list.rankings.map((r) => r.name)).toEqual(['Portal 2', 'Hades', 'Celeste']);
  });

  it('starts liked games above okay ones and records the category', async () => {
    mockSteam();
    const { token } = await signedIn({ ranked: [CELESTE] });
    // Celeste is okay; a liked game is first checked against it, the nearest neighbor.
    const first = await rank(token, { appId: HADES, category: 'liked' });
    expect(first.body).toMatchObject({ status: 'compare', against: { appId: CELESTE } });
    const res = await rank(token, { appId: HADES, category: 'liked', answers: [{ against: CELESTE, verdict: 'better' }] });
    expect(res.body.ranking).toMatchObject({ position: 1, category: 'liked' });
    expect((await rank(token, { appId: PORTAL, category: 'great' })).status).toBe(400);
  });

  it('lists the played library with filter details, leaving out unplayed games and non-games', async () => {
    setSteamApiKey('test-key');
    mockSteam([
      { appid: HADES, name: 'Hades', playtime_forever: 600, rtime_last_played: 1_760_000_000 },
      { appid: CELESTE, name: 'Celeste', playtime_forever: 90 },
      { appid: PORTAL, name: 'Portal 2', playtime_forever: 0 },
      { appid: DLC, name: 'Hades Soundtrack', playtime_forever: 30 },
    ]);
    const { token } = await signedIn({ ranked: [CELESTE], steamId: '76561197960287930' });
    const res = await request(app).get('/api/rankings/library').set(auth(token));
    expect(res.status).toBe(200);
    const body = res.body as LibraryResponse;
    expect(body.private).toBe(false);
    expect(body.games.map((g) => [g.name, g.hours, g.ranked])).toEqual([
      ['Hades', 10, false],
      ['Celeste', 2, true],
    ]);
    expect(body.games[0]).toMatchObject({ genres: ['Action'], playModes: ['single'], steamDeck: 'verified', fullController: true });
    expect(body.genres).toEqual(['Action', 'Platformer']);
  });

  it('asks to connect Steam before listing a library', async () => {
    const { token } = await signedIn();
    const res = await request(app).get('/api/rankings/library').set(auth(token));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('steam_not_linked');
  });

  it('saves onboarding and setup preferences on the account', async () => {
    const { token } = await signedIn();
    const res = await request(app).patch('/api/auth/me').set(auth(token)).send({ onboardingDone: true, skipRankConfirmation: true });
    expect(res.body).toMatchObject({ onboardingDone: true, rankSetupPending: false, skipRankConfirmation: true });
    expect((await request(app).patch('/api/auth/me').set(auth(token)).send({ rankSetupPending: 'yes' })).status).toBe(400);
  });

  it('saves, edits and clears a review and typed-in hours', async () => {
    mockSteam();
    const { token } = await signedIn({ ranked: [HADES] });
    const patch = (body: object) => request(app).patch(`/api/rankings/${HADES}`).set(auth(token)).send(body);

    expect((await patch({ review: '  Perfect loop.  ', hours: 40 })).body).toMatchObject({
      review: 'Perfect loop.',
      hours: 40,
      hoursSource: 'user',
    });
    expect((await patch({ review: '' })).body).toMatchObject({ review: null, hours: 40 });
    expect((await patch({ review: 'x'.repeat(2001) })).status).toBe(400);
    expect((await patch({ hours: 1.5 })).status).toBe(400);
    expect((await request(app).patch(`/api/rankings/${CELESTE}`).set(auth(token)).send({ review: 'hi' })).status).toBe(404);
  });

  it('uses Steam playtime when the game is in the linked library', async () => {
    setSteamApiKey('test-key');
    mockSteam([{ appid: HADES, name: 'Hades', playtime_forever: 125 * 60 + 20 }]);
    const { token, user } = await signedIn({ ranked: [HADES, CELESTE], steamId: '76561197960287930' });
    await db.ranking.update({ where: { userId_appId: { userId: user.id, appId: CELESTE } }, data: { hours: 7 } });

    const list = (await getRankings(token)).body as RankingsResponse;
    expect(list.steamLinked).toBe(true);
    expect(list.rankings.map((r) => [r.name, r.hours, r.hoursSource])).toEqual([
      ['Hades', 125, 'steam'],
      ['Celeste', 7, 'user'],
    ]);
  });
});
