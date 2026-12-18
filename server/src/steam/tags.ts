// Steam store tag names. Store items list tags by id only; the names come from one list.

import type { Genre } from '@steamlo/shared';
import { TtlCache } from '../lib/TtlCache';
import { getJson } from './http';

const tagCache = new TtlCache<Map<number, string>>(24 * 60 * 60_000, 2);

/** Tags that work as genres, the way Steam's own library filter groups games. */
export const GENRE_TAGS: readonly Genre[] = [
  'Action',
  'Adventure',
  'RPG',
  'Strategy',
  'Simulation',
  'Casual',
  'Puzzle',
  'Platformer',
  'Shooter',
  'Roguelike',
  'Survival',
  'Horror',
  'Open World',
  'Sandbox',
  'Racing',
  'Sports',
  'Fighting',
  'Card Game',
  'Visual Novel',
  'Rhythm',
  'Metroidvania',
  'MMORPG',
  'Tower Defense',
  'Indie',
];

export function clearTagCache(): void {
  tagCache.clear();
}

/** Tag id to English name. */
export async function getTagNames(): Promise<Map<number, string>> {
  return tagCache.getOrLoad('english', async () => {
    const url = new URL('https://api.steampowered.com/IStoreService/GetTagList/v1/');
    url.searchParams.set('language', 'english');
    const raw = await getJson<{ response?: { tags?: { tagid?: number; name?: string }[] } }>(url);
    return new Map(
      (raw.response?.tags ?? [])
        .filter((t): t is { tagid: number; name: string } => typeof t.tagid === 'number' && typeof t.name === 'string')
        .map((t) => [t.tagid, t.name]),
    );
  });
}

/** Genre name to Steam tag id, for the genres Steam knows. */
export async function getGenreTagIds(): Promise<Map<Genre, number>> {
  const names = await getTagNames();
  const ids = new Map<string, number>([...names].map(([id, name]) => [name, id]));
  return new Map(GENRE_TAGS.flatMap((genre) => (ids.has(genre) ? [[genre, ids.get(genre)!] as const] : [])));
}

/** A game's genres, most voted first, from its tag ids (also most voted first). */
export function genresOf(tagIds: readonly number[] | undefined, names: Map<number, string>): Genre[] {
  const genres = new Set<string>(GENRE_TAGS);
  return (tagIds ?? []).map((id) => names.get(id)).filter((name): name is Genre => !!name && genres.has(name));
}
