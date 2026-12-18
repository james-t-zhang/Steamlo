// Games that are suddenly gaining players, like a small game blowing up overnight.
//
// Steam has no chart for this (its charts rank by size, not growth), so Steamlo counts players
// itself: every hour it records how many are in game for a pool of candidates, then compares
// each game with the count from about a day earlier. Comparing the same hour of the day cancels
// out the daily peak and trough.
//
// Candidates: Steam's top 100 by current players, plus the store's most popular games, which
// catches newer games climbing fast before they reach the top 100.
// Until a day of counts exists, the biggest climbers on Steam's weekly chart stand in.

import type { BrowseResponse, Genre, RisingGame } from '@steamlo/shared';
import type { Db } from '../db/prisma';
import { TtlCache } from '../lib/TtlCache';
import { getTrending } from './charts';
import { getJson } from './http';
import { assetUrl, getStoreItems, mapStoreSearchItem, queryPopularByTags, type RawStoreItem } from './storeService';
import { GENRE_TAGS, getGenreTagIds } from './tags';

const CONCURRENT_URL = 'https://api.steampowered.com/ISteamChartsService/GetGamesByConcurrentPlayers/v1/';
const CURRENT_PLAYERS_URL = 'https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/';

const HOUR = 60 * 60_000;
/** How often counts are taken. */
const INTERVAL_MS = HOUR;
/** A restart within this long of the last count doesn't count again. */
const MIN_GAP_MS = 50 * 60_000;
/** Counts older than this are deleted. */
const KEEP_MS = 8 * 24 * HOUR;
/** Growth is measured against the count from this long before the latest one... */
const COMPARE_MS = 24 * HOUR;
/** ...or the nearest count within this much of it. */
const COMPARE_TOLERANCE_MS = 3 * HOUR;

/** Popular store games added to the pool on top of the top 100. */
const POPULAR_POOL = 200;
/** Parallel player-count requests (one per game). */
const CONCURRENCY = 8;

/** Too small to call a surge below these: 10 to 40 players is noise, not a trend. */
const MIN_PLAYERS_NOW = 1000;
const MIN_PLAYERS_BEFORE = 100;
/** At least 25% more players than a day earlier. */
const MIN_GROWTH = 1.25;
/** Games returned. */
const LIMIT = 30;
/** On the chart fallback: places climbed to count as rising. A new entry always counts. */
const MIN_CLIMB = 5;

const browseCache = new TtlCache<BrowseResponse>(10 * 60_000, 100);

export function clearRisingCaches(): void {
  browseCache.clear();
}

// ---------- Collecting ----------

interface RawConcurrent {
  response?: { ranks?: { appid?: number; concurrent_in_game?: number }[] };
}

async function currentPlayers(appId: number): Promise<number | null> {
  const url = new URL(CURRENT_PLAYERS_URL);
  url.searchParams.set('appid', String(appId));
  try {
    const raw = await getJson<{ response?: { player_count?: number; result?: number } }>(url);
    return raw.response?.result === 1 && typeof raw.response.player_count === 'number' ? raw.response.player_count : null;
  } catch {
    return null; // One game failing shouldn't lose the rest of the hour's counts.
  }
}

/** Runs `fn` over `items`, at most `limit` at a time. */
async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Records one count for every candidate game. Returns how many were saved. */
export async function collectPlayerCounts(db: Db, now = new Date()): Promise<number> {
  const chart = await getJson<RawConcurrent>(new URL(CONCURRENT_URL));
  const counts = new Map<number, number>();
  for (const entry of chart.response?.ranks ?? []) {
    if (typeof entry.appid === 'number' && typeof entry.concurrent_in_game === 'number') {
      counts.set(entry.appid, entry.concurrent_in_game);
    }
  }

  const popular = await queryPopularByTags([], 'us', POPULAR_POOL).catch(() => [] as RawStoreItem[]);
  const extra = popular.map((item) => item.id).filter((id): id is number => typeof id === 'number' && !counts.has(id));
  const extraCounts = await mapLimited(extra, CONCURRENCY, currentPlayers);
  extra.forEach((appId, i) => {
    const players = extraCounts[i];
    if (players !== null && players !== undefined) counts.set(appId, players);
  });

  const { count } = await db.playerCount.createMany({
    data: [...counts].map(([appId, players]) => ({ appId, players, takenAt: now })),
    skipDuplicates: true,
  });
  await db.playerCount.deleteMany({ where: { takenAt: { lt: new Date(now.getTime() - KEEP_MS) } } });
  browseCache.clear();
  return count;
}

/** Counts players now (unless a recent count exists) and then every hour. Stops with the process. */
export function startPlayerCountCollector(db: Db): void {
  const run = async () => {
    try {
      const last = await db.playerCount.findFirst({ orderBy: { takenAt: 'desc' }, select: { takenAt: true } });
      if (last && Date.now() - last.takenAt.getTime() < MIN_GAP_MS) return;
      const saved = await collectPlayerCounts(db);
      console.log(`Player counts: saved ${saved}`);
    } catch (err) {
      console.warn('Player counts: skipped this hour,', err instanceof Error ? err.message : err);
    }
  };
  void run();
  setInterval(() => void run(), INTERVAL_MS).unref();
}

// ---------- Reading ----------

function toRisingGame(item: RawStoreItem, players: number | null, growth: number | null): RisingGame | null {
  const game = mapStoreSearchItem(item);
  if (!game) return null;
  return { ...game, headerImageUrl: assetUrl(item, item.assets?.header), players, growth };
}

/** Growth over the last day, fastest first, or null without counts from a day back. */
async function risingFromCounts(db: Db, cc: string): Promise<BrowseResponse | null> {
  const latest = await db.playerCount.findFirst({ orderBy: { takenAt: 'desc' }, select: { takenAt: true } });
  if (!latest) return null;
  const target = latest.takenAt.getTime() - COMPARE_MS;
  const earlier = await db.playerCount.findFirst({
    where: {
      takenAt: { gte: new Date(target - COMPARE_TOLERANCE_MS), lte: new Date(target + COMPARE_TOLERANCE_MS) },
    },
    orderBy: { takenAt: 'desc' },
    select: { takenAt: true },
  });
  if (!earlier) return null;

  const [now, before] = await Promise.all([
    db.playerCount.findMany({ where: { takenAt: latest.takenAt } }),
    db.playerCount.findMany({ where: { takenAt: earlier.takenAt } }),
  ]);
  const beforeById = new Map(before.map((c) => [c.appId, c.players]));
  const surging = now
    .flatMap((c) => {
      const prev = beforeById.get(c.appId);
      if (prev === undefined || prev < MIN_PLAYERS_BEFORE || c.players < MIN_PLAYERS_NOW) return [];
      const growth = c.players / prev;
      return growth >= MIN_GROWTH ? [{ appId: c.appId, players: c.players, growth }] : [];
    })
    .sort((a, b) => b.growth - a.growth)
    .slice(0, LIMIT * 2); // Spare ones for the non-games dropped below.

  const items = surging.length > 0 ? await getStoreItems(surging.map((s) => s.appId), cc) : new Map<number, RawStoreItem>();
  const games = surging
    .map((s) => {
      const item = items.get(s.appId);
      return item ? toRisingGame(item, s.players, Math.round(s.growth * 100) / 100) : null;
    })
    .filter((g): g is RisingGame => g !== null)
    .slice(0, LIMIT);
  return { mode: 'rising', updatedAt: latest.takenAt.toISOString(), games, genres: [...GENRE_TAGS] };
}

/** Stand-in: games new to Steam's weekly most-played chart or climbing it fastest. */
async function risingFromChart(cc: string): Promise<BrowseResponse> {
  const chart = await getTrending(cc);
  const climb = (change: number | null) => change ?? Number.POSITIVE_INFINITY; // New entries first.
  const games = chart.games
    .filter((g) => g.rankChange === null || g.rankChange >= MIN_CLIMB)
    .sort((a, b) => climb(b.rankChange) - climb(a.rankChange) || a.rank - b.rank)
    .slice(0, LIMIT)
    .map(({ rank: _rank, rankChange: _change, peakPlayers, ...game }) => ({ ...game, players: peakPlayers, growth: null }));
  return { mode: 'chart', updatedAt: chart.updatedAt, games, genres: [...GENRE_TAGS] };
}

/** Rising games, or with `genres`, the most popular games in any of them. */
export async function browseGames(db: Db, cc: string, genres: Genre[]): Promise<BrowseResponse> {
  const key = `${cc}:${[...genres].sort().join(',')}`;
  return browseCache.getOrLoad(key, async () => {
    if (genres.length === 0) return (await risingFromCounts(db, cc)) ?? (await risingFromChart(cc));

    const tagIds = await getGenreTagIds();
    const ids = genres.map((g) => tagIds.get(g)).filter((id): id is number => id !== undefined);
    const items = await queryPopularByTags(ids, cc, LIMIT * 2);
    const games = items
      .map((item) => toRisingGame(item, null, null))
      .filter((g): g is RisingGame => g !== null)
      .slice(0, LIMIT);
    return { mode: 'genre', updatedAt: new Date().toISOString(), games, genres: [...GENRE_TAGS] };
  });
}
