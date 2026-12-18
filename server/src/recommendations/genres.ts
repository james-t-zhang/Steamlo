// Genre-based suggestions: the fallback when a game has few close matches, and "Discover".

import type { Genre } from '@steamlo/shared';
import { TtlCache } from '../lib/TtlCache';
import { queryPopularByTags, type RawStoreItem } from '../steam/storeService';
import { genresOf } from '../steam/tags';

/** Too broad to say much about taste: nearly everything is one of these. */
const BROAD: ReadonlySet<Genre> = new Set(['Indie', 'Action', 'Adventure', 'Casual']);

/**
 * Genres that play very differently from the key one: pace, skill, mood or structure.
 * Used to suggest something outside what the user mostly plays.
 */
export const CONTRASTS: Readonly<Record<Genre, readonly Genre[]>> = {
  Shooter: ['Puzzle', 'Visual Novel', 'Card Game', 'Simulation'],
  Action: ['Puzzle', 'Visual Novel', 'Strategy', 'Card Game'],
  Fighting: ['Puzzle', 'Simulation', 'Visual Novel', 'Sandbox'],
  RPG: ['Racing', 'Sports', 'Rhythm', 'Puzzle'],
  MMORPG: ['Puzzle', 'Rhythm', 'Racing', 'Roguelike'],
  Strategy: ['Platformer', 'Racing', 'Rhythm', 'Fighting'],
  'Tower Defense': ['Racing', 'Platformer', 'Rhythm', 'Horror'],
  Simulation: ['Shooter', 'Platformer', 'Fighting', 'Rhythm'],
  Sandbox: ['Puzzle', 'Roguelike', 'Visual Novel', 'Fighting'],
  Survival: ['Puzzle', 'Visual Novel', 'Rhythm', 'Sports'],
  Horror: ['Sports', 'Rhythm', 'Puzzle', 'Racing'],
  'Open World': ['Puzzle', 'Roguelike', 'Card Game', 'Rhythm'],
  Adventure: ['Strategy', 'Sports', 'Card Game', 'Racing'],
  Casual: ['Strategy', 'Roguelike', 'Survival', 'Shooter'],
  Puzzle: ['Shooter', 'Open World', 'Survival', 'Racing'],
  Platformer: ['Strategy', 'Simulation', 'Card Game', 'Visual Novel'],
  Metroidvania: ['Strategy', 'Simulation', 'Racing', 'Card Game'],
  Roguelike: ['Open World', 'Simulation', 'Visual Novel', 'Sandbox'],
  Racing: ['RPG', 'Puzzle', 'Strategy', 'Visual Novel'],
  Sports: ['RPG', 'Puzzle', 'Horror', 'Visual Novel'],
  'Card Game': ['Shooter', 'Open World', 'Racing', 'Platformer'],
  'Visual Novel': ['Shooter', 'Racing', 'Sports', 'Fighting'],
  Rhythm: ['Strategy', 'RPG', 'Survival', 'Open World'],
  Indie: ['Strategy', 'Shooter', 'Racing', 'Sports'],
};

/** A game's most telling genres: specific ones first, broad ones only if that's all it has. */
export function keyGenres(item: RawStoreItem, names: Map<number, string>): Genre[] {
  const genres = genresOf(item.tagids, names);
  const specific = genres.filter((g) => !BROAD.has(g));
  return specific.length > 0 ? specific : genres;
}

/** Genre to how many of the games have it among their top 3 key genres, most common first. */
export function genreProfile(items: RawStoreItem[], names: Map<number, string>): [Genre, number][] {
  const counts = new Map<Genre, number>();
  for (const item of items) {
    for (const genre of keyGenres(item, names).slice(0, 3)) counts.set(genre, (counts.get(genre) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** A genre counts as "already played" at this share of the user's games. */
const PLAYED_SHARE = 0.2;

/**
 * Genres unlike the user's most played ones, best first, each with the genre it contrasts with.
 * Genres the user already plays a fair amount are skipped: that wouldn't be discovering anything.
 */
export function discoverGenres(profile: [Genre, number][], games: number): { genre: Genre; insteadOf: Genre }[] {
  const played = new Set(profile.filter(([, n]) => n >= Math.max(1, games * PLAYED_SHARE)).map(([g]) => g));
  const picks: { genre: Genre; insteadOf: Genre }[] = [];
  for (const [main] of profile.slice(0, 3)) {
    for (const genre of CONTRASTS[main]) {
      if (!played.has(genre) && !picks.some((p) => p.genre === genre)) picks.push({ genre, insteadOf: main });
    }
  }
  return picks;
}

/** Popular games per genre change slowly: an hour is fresh enough. */
const popularCache = new TtlCache<RawStoreItem[]>(60 * 60_000, 200);

export function clearGenreCaches(): void {
  popularCache.clear();
}

/** The genre's most popular games, or none if Steam can't be reached. */
export function popularInGenre(tagId: number, cc: string): Promise<RawStoreItem[]> {
  return popularCache.getOrLoad(`${cc}:${tagId}`, () => queryPopularByTags([tagId], cc, 60)).catch(() => []);
}
