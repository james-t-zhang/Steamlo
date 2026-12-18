// "Because you play X: consider ..." recommendations, then "Discover".
//
// For each of the user's top games (from their Steamlo ranking, or else their most played Steam
// games), recommendations come from two sources:
//   1. Community: Steamlo players who rank that game in their own top 10 have similar taste.
//      The games those players most often also have in their top 10 are recommended, up to 5.
//   2. Steam: the rest of the row is filled from Steam's "More like this" list for the game.
// A row with few of those is topped up with popular games of the seed game's main genre, and a
// user with only a game or two also gets a row for each game's next genre.
// Discover suggests well-reviewed games from genres unlike the ones the user mostly plays.
// Games the user already ranked or owns are never recommended.

import type {
  DiscoverRow,
  Genre,
  RecommendationRow,
  RecommendationSource,
  RecommendationsResponse,
  RecommendedGame,
} from '@steamlo/shared';
import type { Db } from '../db/prisma';
import type { User } from '../generated/prisma/client';
import { getSimilarApps } from '../steam/similar';
import { assetUrl, getStoreItems, mapStoreSearchItem, type RawStoreItem } from '../steam/storeService';
import { getGenreTagIds, getTagNames } from '../steam/tags';
import { getOwnedGames } from '../steam/webApi';
import { discoverGenres, genreProfile, keyGenres, popularInGenre } from './genres';

/** How many of the user's games get a row. */
const SEED_COUNT = 5;
/** A player's "top games" are their top this-many ranked games. */
const TASTE_DEPTH = 10;
/** Community picks per row, as in "the top 5 games those players have in common". */
const COMMUNITY_PICKS = 5;
/** A community pick needs at least this many similar players, so one person's taste isn't "in common". */
const MIN_FANS = 2;
/** Games per row in total; Steam fills whatever the community doesn't. */
const ROW_SIZE = 12;
/** Library games considered as seeds (some turn out to be tools or delisted). */
const LIBRARY_CANDIDATES = 20;
/** A row with fewer close matches than this is topped up by genre. */
const MIN_CLOSE_MATCHES = 6;
/** Under this many games to go on, each also gets a row for its next genre. */
const FEW_GAMES = 3;
/** Discover rows, each a different genre. */
const DISCOVER_ROWS = 2;
/** Discover only suggests games at least this well reviewed (percent positive). */
const DISCOVER_MIN_POSITIVE = 80;

interface CommunityPick {
  appId: number;
  fans: number;
}

interface Seed {
  appId: number;
  item: RawStoreItem;
}

export function createRecommender(db: Db) {
  /** Games that players who rank `seed` in their top 10 also rank in their top 10, most shared first. */
  async function communityPicks(seed: number, userId: string, exclude: Set<number>): Promise<CommunityPick[]> {
    const fans = await db.ranking.findMany({
      where: { appId: seed, position: { lte: TASTE_DEPTH }, userId: { not: userId } },
      select: { userId: true },
      take: 1000,
    });
    if (fans.length < MIN_FANS) return [];

    const groups = await db.ranking.groupBy({
      by: ['appId'],
      where: {
        userId: { in: fans.map((f) => f.userId) },
        position: { lte: TASTE_DEPTH },
        appId: { notIn: [seed, ...exclude] },
      },
      _count: { appId: true },
      orderBy: [{ _count: { appId: 'desc' } }, { appId: 'asc' }],
      take: COMMUNITY_PICKS,
    });
    return groups.filter((g) => g._count.appId >= MIN_FANS).map((g) => ({ appId: g.appId, fans: g._count.appId }));
  }

  /** The user's most played games, or null if there's no linked, public, readable library. */
  async function libraryOf(user: User) {
    if (!user.steamId) return null;
    try {
      return (await getOwnedGames(user.steamId)).games;
    } catch {
      return null; // No API key configured, or Steam is unavailable.
    }
  }

  async function recommend(user: User, cc: string): Promise<RecommendationsResponse> {
    const [ranked, library] = await Promise.all([
      db.ranking.findMany({ where: { userId: user.id }, orderBy: { position: 'asc' }, select: { appId: true } }),
      libraryOf(user),
    ]);
    const exclude = new Set([...ranked.map((r) => r.appId), ...(library ?? []).map((g) => g.appId)]);

    const basedOn = ranked.length > 0 ? 'rankings' : library?.some((g) => g.playtimeMinutes > 0) ? 'library' : null;
    if (!basedOn) return { basedOn, rows: [], discover: [] };
    const candidates =
      basedOn === 'rankings'
        ? ranked.slice(0, SEED_COUNT * 2).map((r) => r.appId)
        : library!
            .filter((g) => g.playtimeMinutes > 0)
            .slice(0, LIBRARY_CANDIDATES)
            .map((g) => g.appId);

    // Only actual games make sense as "you played": skips tools like Wallpaper Engine.
    // Genre names are optional: without them there's just no genre fill or Discover.
    const [seedItems, tagNames, genreIds] = await Promise.all([
      getStoreItems(candidates, cc, { tags: true }),
      getTagNames().catch(() => new Map<number, string>()),
      getGenreTagIds().catch(() => new Map<Genre, number>()),
    ]);
    const games = candidates
      .map((appId) => ({ appId, item: seedItems.get(appId)! }))
      .filter((s) => s.item && mapStoreSearchItem(s.item));
    const seeds: Seed[] = games.slice(0, SEED_COUNT);

    const sources = await Promise.all(
      seeds.map(async (seed) => ({
        seed,
        community: await communityPicks(seed.appId, user.id, exclude),
        // Steam being unreachable just means fewer fill-ins, not a failed page.
        steam: (await getSimilarApps(seed.appId).catch(() => [] as number[]))
          .filter((id) => !exclude.has(id))
          .slice(0, ROW_SIZE * 2),
      })),
    );

    const wanted = new Set(sources.flatMap((s) => [...s.community.map((c) => c.appId), ...s.steam]));
    const items = wanted.size > 0 ? await getStoreItems([...wanted], cc) : new Map<number, RawStoreItem>();

    /** Popular games in a genre, minus anything owned or ranked. */
    async function genrePicks(genre: Genre): Promise<RawStoreItem[]> {
      const tagId = genreIds.get(genre);
      if (tagId === undefined) return [];
      return (await popularInGenre(tagId, cc)).filter((item) => typeof item.id === 'number' && !exclude.has(item.id));
    }

    function toRecommendation(item: RawStoreItem | undefined, source: RecommendationSource, fans: number | null) {
      const game = item && mapStoreSearchItem(item);
      if (!item || !game) return null;
      return { ...game, headerImageUrl: assetUrl(item, item.assets?.header), source, fans } satisfies RecommendedGame;
    }

    /** Collects up to ROW_SIZE unique recommendations. */
    function rowBuilder() {
      const picks: RecommendedGame[] = [];
      const add = (rec: RecommendedGame | null) => {
        if (rec && picks.length < ROW_SIZE && !picks.some((p) => p.appId === rec.appId)) picks.push(rec);
      };
      return { picks, add };
    }

    const rows: RecommendationRow[] = [];
    for (const { seed, community, steam } of sources) {
      const { picks, add } = rowBuilder();
      community.forEach((c) => add(toRecommendation(items.get(c.appId), 'community', c.fans)));
      steam.forEach((id) => add(toRecommendation(items.get(id), 'steam', null)));

      // Few close matches (a niche or brand-new game): top up with popular games of its main genre.
      const genre = picks.length < MIN_CLOSE_MATCHES ? (keyGenres(seed.item, tagNames)[0] ?? null) : null;
      if (genre) (await genrePicks(genre)).forEach((item) => add(toRecommendation(item, 'genre', null)));
      if (picks.length === 0) continue;

      const seedGame = mapStoreSearchItem(seed.item)!;
      const ref = { appId: seed.appId, name: seedGame.name, imageUrl: seedGame.imageUrl };
      rows.push({ game: ref, genre, recommendations: picks });
    }

    // Only a game or two to go on: add a row for each game's next genre (MapleStory: Platformer, then RPG).
    if (seeds.length < FEW_GAMES) {
      for (const seed of seeds) {
        const used = rows.find((r) => r.game.appId === seed.appId)?.genre;
        const genre = keyGenres(seed.item, tagNames).find((g) => g !== used);
        if (!genre) continue;
        const { picks, add } = rowBuilder();
        (await genrePicks(genre)).forEach((item) => add(toRecommendation(item, 'genre', null)));
        const seedGame = mapStoreSearchItem(seed.item)!;
        const ref = { appId: seed.appId, name: seedGame.name, imageUrl: seedGame.imageUrl };
        if (picks.length > 0) rows.push({ game: ref, genre, recommendations: picks });
      }
    }

    // Discover: well-reviewed games in genres unlike the ones the user mostly plays.
    const shown = new Set(rows.flatMap((r) => r.recommendations.map((g) => g.appId)));
    const profile = genreProfile(
      games.map((g) => g.item),
      tagNames,
    );
    const discover: DiscoverRow[] = [];
    // Some genres turn up nothing new (all owned, or poorly reviewed), so try more until the rows fill.
    for (const { genre, insteadOf } of discoverGenres(profile, games.length)) {
      if (discover.length >= DISCOVER_ROWS) break;
      const { picks, add } = rowBuilder();
      for (const item of await genrePicks(genre)) {
        const rec = toRecommendation(item, 'genre', null);
        if (rec && !shown.has(rec.appId) && (rec.reviews?.percentPositive ?? 0) >= DISCOVER_MIN_POSITIVE) add(rec);
      }
      picks.forEach((p) => shown.add(p.appId));
      if (picks.length > 0) discover.push({ genre, insteadOf, games: picks });
    }

    return { basedOn, rows, discover };
  }

  return { recommend };
}

export type Recommender = ReturnType<typeof createRecommender>;
