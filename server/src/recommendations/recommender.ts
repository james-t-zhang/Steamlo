// "You played X => consider ..." recommendations.
//
// For each of the user's top games (from their Steamlo ranking, or else their most played Steam
// games), recommendations come from two sources:
//   1. Community: Steamlo players who rank that game in their own top 10 have similar taste.
//      The games those players most often also have in their top 10 are recommended, up to 5.
//   2. Steam: the rest of the row is filled from Steam's "More like this" list for the game.
// Games the user already ranked or owns are never recommended.

import type { RecommendationRow, RecommendationsResponse, RecommendedGame } from '@steamlo/shared';
import type { Db } from '../db/prisma';
import type { User } from '../generated/prisma/client';
import { getSimilarApps } from '../steam/similar';
import { assetUrl, getStoreItems, mapStoreSearchItem, type RawStoreItem } from '../steam/storeService';
import { getOwnedGames } from '../steam/webApi';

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
    if (!basedOn) return { basedOn, rows: [] };
    const candidates =
      basedOn === 'rankings'
        ? ranked.slice(0, SEED_COUNT * 2).map((r) => r.appId)
        : library!
            .filter((g) => g.playtimeMinutes > 0)
            .slice(0, LIBRARY_CANDIDATES)
            .map((g) => g.appId);

    // Only actual games make sense as "you played": skips tools like Wallpaper Engine.
    const seedItems = await getStoreItems(candidates, cc);
    const seeds: Seed[] = candidates
      .map((appId) => ({ appId, item: seedItems.get(appId)! }))
      .filter((s) => s.item && mapStoreSearchItem(s.item))
      .slice(0, SEED_COUNT);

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

    function toRecommendation(appId: number, fans: number | null): RecommendedGame | null {
      const item = items.get(appId);
      const game = item && mapStoreSearchItem(item);
      if (!item || !game) return null;
      return { ...game, headerImageUrl: assetUrl(item, item.assets?.header), source: fans ? 'community' : 'steam', fans };
    }

    const rows: RecommendationRow[] = [];
    for (const { seed, community, steam } of sources) {
      const picks: RecommendedGame[] = [];
      const add = (appId: number, fans: number | null) => {
        if (picks.length >= ROW_SIZE || picks.some((p) => p.appId === appId)) return;
        const rec = toRecommendation(appId, fans);
        if (rec) picks.push(rec);
      };
      community.forEach((c) => add(c.appId, c.fans));
      steam.forEach((id) => add(id, null));
      if (picks.length === 0) continue;

      const seedGame = mapStoreSearchItem(seed.item)!;
      rows.push({ game: { appId: seed.appId, name: seedGame.name, imageUrl: seedGame.imageUrl }, recommendations: picks });
    }
    return { basedOn, rows };
  }

  return { recommend };
}

export type Recommender = ReturnType<typeof createRecommender>;
