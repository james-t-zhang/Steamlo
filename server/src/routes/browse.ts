import type { BrowseResponse, Genre } from '@steamlo/shared';
import { Router } from 'express';
import type { Db } from '../db/prisma';
import { badRequest } from '../lib/errors';
import { browseGames } from '../steam/rising';
import { GENRE_TAGS } from '../steam/tags';
import { parseCountry } from './games';

const MAX_GENRES = 5;

/** Parses `genres=RPG,Platformer`. Empty or absent means none. */
export function parseGenres(value: unknown): Genre[] {
  if (value === undefined || value === '') return [];
  if (typeof value !== 'string') throw badRequest('genres must be a comma-separated list');
  const known = new Set<string>(GENRE_TAGS);
  const genres = [...new Set(value.split(',').map((g) => g.trim()))];
  const unknown = genres.find((g) => !known.has(g));
  if (unknown !== undefined) throw badRequest(`Unknown genre: ${unknown.slice(0, 40)}`);
  if (genres.length > MAX_GENRES) throw badRequest(`Pick at most ${MAX_GENRES} genres`);
  return genres as Genre[];
}

export function browseRouter(db: Db) {
  const router = Router();

  // GET /api/games/browse?genres=RPG,Platformer&cc=us
  // No genres: games gaining players fastest. With genres: the most popular games in any of them.
  router.get('/', async (req, res) => {
    const result = await browseGames(db, parseCountry(req.query.cc), parseGenres(req.query.genres));
    res.json(result satisfies BrowseResponse);
  });

  return router;
}
