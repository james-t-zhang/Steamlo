import type {
  LibraryGame,
  LibraryResponse,
  PlayMode,
  RankAnswer,
  RankCategory,
  RankedGame,
  RankGameRef,
  RankingsResponse,
  RankResponse,
  RankVerdict,
  UpdateRankingRequest,
} from '@steamlo/shared';
import type { Db } from '../db/prisma';
import type { User } from '../generated/prisma/client';
import { badRequest, HttpError, notFound } from '../lib/errors';
import {
  CATEGORY_ORDER,
  insertEntry,
  placeGame,
  removeEntry,
  scoreEntries,
  StaleAnswersError,
  type Placement,
  type RankEntry,
} from '../models/RankingTree';
import { assetUrl, getStoreItems, mapStoreSearchItem, type RawStoreItem } from '../steam/storeService';
import { GENRE_TAGS, getTagNames } from '../steam/tags';
import { getOwnedGames } from '../steam/webApi';

export const REVIEW_MAX_LENGTH = 2000;
const HOURS_MAX = 100_000;
/** More answers than any placement could need means the request is junk. */
const MAX_ANSWERS = 64;
const VERDICTS: readonly RankVerdict[] = ['better', 'worse', 'same'];

// Steam store category ids (supported_player_categoryids and controller_categoryids).
const PLAY_MODES: Record<PlayMode, number[]> = {
  single: [2],
  multi: [1, 36, 47, 49],
  coop: [9, 38, 39, 48],
};
const FULL_CONTROLLER = 28;
const DECK_VERIFIED = 3;
const DECK_PLAYABLE = 2;

const rankingChanged = () =>
  new HttpError(409, 'ranking_changed', 'Your rankings changed while you were comparing. Start the comparisons again.');

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

export function parseAnswers(value: unknown): RankAnswer[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_ANSWERS) throw badRequest('answers must be a list of comparisons');
  return value.map((a: unknown) => {
    const { against, verdict } = (a ?? {}) as Partial<RankAnswer>;
    if (!isPositiveInt(against) || !VERDICTS.includes(verdict as RankVerdict)) {
      throw badRequest('Each answer needs an app id and a verdict of better, worse or same');
    }
    return { against, verdict: verdict as RankVerdict };
  });
}

export function parseCategory(value: unknown): RankCategory {
  if (!CATEGORY_ORDER.includes(value as RankCategory)) throw badRequest('category must be liked, okay or disliked');
  return value as RankCategory;
}

export function parseAppId(value: unknown): number {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!isPositiveInt(id)) throw badRequest('appId must be a positive integer');
  return id;
}

export function parseUpdate(body: unknown): UpdateRankingRequest {
  const { review, hours } = (body ?? {}) as Record<string, unknown>;
  const update: UpdateRankingRequest = {};
  if (review !== undefined) {
    if (review !== null && typeof review !== 'string') throw badRequest('review must be text');
    const text = review?.trim() ?? '';
    if (text.length > REVIEW_MAX_LENGTH) {
      throw badRequest(`Keep your review under ${REVIEW_MAX_LENGTH} characters. It's ${text.length} now.`);
    }
    update.review = text || null;
  }
  if (hours !== undefined) {
    if (hours !== null && (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 0 || hours > HOURS_MAX)) {
      throw badRequest('Enter hours played as a whole number, like 12.');
    }
    update.hours = hours;
  }
  return update;
}

function toRef(appId: number, item: RawStoreItem | undefined, hours: number | null): RankGameRef {
  return {
    appId,
    name: item?.name ?? `App ${appId}`,
    imageUrl: item ? assetUrl(item, item.assets?.header) : '',
    hours,
  };
}

const sameOrder = (a: RankEntry[], b: RankEntry[]) => a.length === b.length && a.every((e, i) => e.appId === b[i]?.appId);

export function createRankingService(db: Db) {
  async function entriesOf(userId: string, client: Pick<Db, 'ranking'> = db) {
    return client.ranking.findMany({
      where: { userId },
      orderBy: { position: 'asc' },
      select: { id: true, appId: true, tiedWithAbove: true, category: true, position: true, hours: true },
    });
  }

  /** Steam playtime in whole hours by app, or null without a readable linked library. */
  async function steamHours(user: User): Promise<Map<number, number> | null> {
    if (!user.steamId) return null;
    try {
      const { games } = await getOwnedGames(user.steamId);
      return new Map(games.map((g) => [g.appId, Math.round(g.playtimeMinutes / 60)]));
    } catch {
      return null; // No API key, or Steam is down: fall back to hours the user typed.
    }
  }

  async function list(user: User, cc: string): Promise<RankingsResponse> {
    const [rows, library] = await Promise.all([
      db.ranking.findMany({ where: { userId: user.id }, orderBy: { position: 'asc' } }),
      steamHours(user),
    ]);
    // Names and art are nice to have: if the store is down, still show the ranking.
    const items = rows.length
      ? await getStoreItems(
          rows.map((r) => r.appId),
          cc,
        ).catch(() => new Map<number, RawStoreItem>())
      : new Map<number, RawStoreItem>();
    const scores = scoreEntries(rows);

    const rankings: RankedGame[] = rows.map((row, i) => {
      const fromSteam = library?.get(row.appId);
      return {
        ...toRef(row.appId, items.get(row.appId), fromSteam ?? row.hours),
        position: i + 1,
        score: scores[i]!,
        category: row.category,
        review: row.review,
        hoursSource: fromSteam !== undefined ? 'steam' : row.hours !== null ? 'user' : null,
      };
    });
    return { rankings, steamLinked: Boolean(user.steamId) };
  }

  async function find(user: User, appId: number, cc: string): Promise<RankedGame> {
    const ranked = (await list(user, cc)).rankings.find((r) => r.appId === appId);
    if (!ranked) throw notFound("That game isn't in your rankings yet. Rank it from its game page.");
    return ranked;
  }

  function placementFor(entries: RankEntry[], category: RankCategory, answers: RankAnswer[]): Placement {
    try {
      return placeGame(entries, category, answers);
    } catch (err) {
      if (err instanceof StaleAnswersError) throw rankingChanged();
      throw err;
    }
  }

  /**
   * One step of placing a game: replays the answers so far against the user's ranking and
   * either asks the next comparison or, once placed, saves the game.
   */
  async function rank(
    user: User,
    request: { appId: number; category: RankCategory; answers: RankAnswer[]; rerank: boolean },
    cc: string,
  ): Promise<RankResponse> {
    const { appId, category, answers, rerank } = request;
    const rows = await entriesOf(user.id);
    if (!rerank && rows.some((e) => e.appId === appId)) {
      throw new HttpError(409, 'already_ranked', "You've already ranked this game. Find it on your Rankings page.");
    }
    // Re-ranking places the game among the others, as if it were new.
    const entries = removeEntry(rows, appId);
    const placement = placementFor(entries, category, answers);

    if (placement.kind === 'compare') {
      const [items, library] = await Promise.all([getStoreItems([appId, placement.against], cc), steamHours(user)]);
      assertRankable(items.get(appId));
      const hoursOf = (id: number) => library?.get(id) ?? rows.find((r) => r.appId === id)?.hours ?? null;
      return {
        status: 'compare',
        game: toRef(appId, items.get(appId), hoursOf(appId)),
        against: toRef(placement.against, items.get(placement.against), hoursOf(placement.against)),
        step: placement.step,
      };
    }

    // No comparisons were needed (first game, or an empty category at an end): check it's a game.
    if (answers.length === 0) assertRankable((await getStoreItems([appId], cc)).get(appId));
    await save(user.id, appId, rows, request);
    return { status: 'ranked', ranking: await find(user, appId, cc) };
  }

  /**
   * Re-runs the placement inside a transaction, so a concurrent change can't corrupt positions,
   * then writes every row whose position, tie or category changed in one statement.
   */
  async function save(userId: string, appId: number, seen: RankEntry[], request: { category: RankCategory; answers: RankAnswer[] }) {
    await db.$transaction(async (tx) => {
      const rows = await entriesOf(userId, tx);
      if (!sameOrder(rows, seen)) throw rankingChanged();
      const placement = placementFor(removeEntry(rows, appId), request.category, request.answers);
      if (placement.kind !== 'placed') throw rankingChanged();

      const next = insertEntry(
        removeEntry(rows, appId),
        { appId, tiedWithAbove: placement.tiedWithAbove, category: placement.category },
        placement.index,
      );

      const existing = new Map(rows.map((r) => [r.appId, r]));
      if (!existing.has(appId)) {
        const created = await tx.ranking.create({ data: { userId, appId, position: placement.index + 1 } });
        existing.set(appId, { ...created });
      }
      const changed = next
        .map((e, i) => ({ ...e, position: i + 1, row: existing.get(e.appId)! }))
        .filter(
          (e) =>
            e.row.position !== e.position ||
            e.row.tiedWithAbove !== e.tiedWithAbove ||
            e.row.category !== e.category ||
            e.appId === appId,
        );
      if (changed.length === 0) return;
      await tx.$executeRaw`
        UPDATE "Ranking" AS r
        SET "position" = v.position, "tiedWithAbove" = v.tied, "category" = v.category::"RankCategory"
        FROM unnest(
          ${changed.map((c) => c.row.id)}::text[],
          ${changed.map((c) => c.position)}::int[],
          ${changed.map((c) => c.tiedWithAbove)}::boolean[],
          ${changed.map((c) => c.category)}::text[]
        ) AS v(id, position, tied, category)
        WHERE r."id" = v.id`;
    });
  }

  async function update(user: User, appId: number, changes: UpdateRankingRequest, cc: string): Promise<RankedGame> {
    const { count } = await db.ranking.updateMany({ where: { userId: user.id, appId }, data: changes });
    if (count === 0) throw notFound("That game isn't in your rankings yet. Rank it from its game page.");
    return find(user, appId, cc);
  }

  /** The linked Steam library's played games, with what the setup filters need. */
  async function library(user: User, cc: string): Promise<LibraryResponse> {
    if (!user.steamId) {
      throw new HttpError(409, 'steam_not_linked', 'Connect Steam on the Account page to import your library.');
    }
    const [owned, ranked] = await Promise.all([
      getOwnedGames(user.steamId),
      db.ranking.findMany({ where: { userId: user.id }, select: { appId: true } }),
    ]);
    const played = owned.games.filter((g) => g.playtimeMinutes > 0);
    if (played.length === 0) return { private: owned.gameCount === 0, games: [], genres: [] };

    const [items, tagNames] = await Promise.all([
      getStoreItems(
        played.map((g) => g.appId),
        cc,
        { tags: true },
      ),
      getTagNames().catch(() => new Map<number, string>()),
    ]);
    const rankedIds = new Set(ranked.map((r) => r.appId));
    const genreSet = new Set(GENRE_TAGS);
    const genreCounts = new Map<string, number>();

    const games: LibraryGame[] = [];
    for (const g of played) {
      const item = items.get(g.appId);
      // Only games can be ranked: skip tools, soundtracks and delisted apps.
      if (!item || !mapStoreSearchItem(item)) continue;
      const genres = (item.tagids ?? []).map((id) => tagNames.get(id)).filter((n): n is string => !!n && genreSet.has(n));
      genres.forEach((name) => genreCounts.set(name, (genreCounts.get(name) ?? 0) + 1));
      const players = item.categories?.supported_player_categoryids ?? [];
      const deck = item.platforms?.steam_deck_compat_category;
      games.push({
        appId: g.appId,
        name: item.name ?? g.name,
        imageUrl: assetUrl(item, item.assets?.header),
        hours: Math.round(g.playtimeMinutes / 60),
        lastPlayed: g.lastPlayed ? new Date(g.lastPlayed * 1000).toISOString() : null,
        price: item.is_free ? 'Free' : (item.best_purchase_option?.formatted_final_price ?? null),
        genres,
        playModes: (Object.keys(PLAY_MODES) as PlayMode[]).filter((m) => PLAY_MODES[m].some((id) => players.includes(id))),
        steamDeck: deck === DECK_VERIFIED ? 'verified' : deck === DECK_PLAYABLE ? 'playable' : null,
        fullController: (item.categories?.controller_categoryids ?? []).includes(FULL_CONTROLLER),
        ranked: rankedIds.has(g.appId),
      });
    }
    const genres = [...genreCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
    return { private: false, games, genres };
  }

  return { list, rank, update, library };
}

function assertRankable(item: RawStoreItem | undefined) {
  if (!item) throw notFound("Steam doesn't list that game in your region, so it can't be ranked.");
  if (!mapStoreSearchItem(item)) throw badRequest('Only games can be ranked, not DLC, soundtracks or software.');
}

export type RankingService = ReturnType<typeof createRankingService>;
