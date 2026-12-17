import { Router } from 'express';
import { badRequest } from '../lib/errors';
import { getTrending } from '../steam/charts';
import { getGameDetails, searchGames } from '../steam/store';

const MAX_QUERY_LENGTH = 100;

/** Parses an optional `cc` (two-letter country code) query param. */
export function parseCountry(value: unknown): string {
  if (value === undefined) return 'us';
  if (typeof value !== 'string' || !/^[a-z]{2}$/i.test(value)) {
    throw badRequest('cc must be a two-letter country code');
  }
  return value.toLowerCase();
}

export const gamesRouter = Router();

// GET /api/games/search?q=hades&cc=us
gamesRouter.get('/search', async (req, res) => {
  const q = req.query.q;
  if (typeof q !== 'string' || q.trim().length === 0) {
    throw badRequest('q is required');
  }
  if (q.length > MAX_QUERY_LENGTH) {
    throw badRequest(`q must be at most ${MAX_QUERY_LENGTH} characters`);
  }
  res.json(await searchGames(q, parseCountry(req.query.cc)));
});

// GET /api/games/trending?cc=us -> Steam's weekly most-played chart, games only
gamesRouter.get('/trending', async (req, res) => {
  res.json(await getTrending(parseCountry(req.query.cc)));
});

// GET /api/games/1145360?cc=us
gamesRouter.get('/:appId', async (req, res) => {
  const { appId } = req.params;
  if (!/^\d{1,10}$/.test(appId)) {
    throw badRequest('appId must be a positive integer');
  }
  res.json(await getGameDetails(Number(appId), parseCountry(req.query.cc)));
});
