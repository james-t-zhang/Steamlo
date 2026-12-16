import type { ResolvedProfile } from '@steamlo/shared';
import { Router } from 'express';
import { badRequest } from '../lib/errors';
import { getOwnedGames, getPlayerSummary, isSteamId64, resolveSteamId } from '../steam/webApi';

// Public Steam profile data. Once Steam login lands, the app will call these
// with the signed-in user's own SteamID.
export const playersRouter = Router();

function requireSteamId(value: string): string {
  if (!isSteamId64(value)) throw badRequest('steamId must be a 17-digit SteamID64');
  return value;
}

// GET /api/players/resolve?q=https://steamcommunity.com/id/gabelogannewell
// Accepts a SteamID64, a profile URL, or a custom profile name.
playersRouter.get('/resolve', async (req, res) => {
  const q = req.query.q;
  if (typeof q !== 'string' || q.trim().length === 0 || q.length > 200) {
    throw badRequest('q is required (max 200 characters)');
  }
  res.json({ steamId: await resolveSteamId(q) } satisfies ResolvedProfile);
});

// GET /api/players/76561197960287930
playersRouter.get('/:steamId', async (req, res) => {
  res.json(await getPlayerSummary(requireSteamId(req.params.steamId)));
});

// GET /api/players/76561197960287930/games
playersRouter.get('/:steamId/games', async (req, res) => {
  res.json(await getOwnedGames(requireSteamId(req.params.steamId)));
});
