import { Router } from 'express';
import { badRequest } from '../lib/errors';
import { getOwnedGames, getPlayerSummary, isSteamId64 } from '../steam/webApi';

// Public Steam profile data. Once Steam login lands, the app will call these
// with the signed-in user's own SteamID.
export const playersRouter = Router();

function requireSteamId(value: string): string {
  if (!isSteamId64(value)) throw badRequest('steamId must be a 17-digit SteamID64');
  return value;
}

// GET /api/players/76561197960287930
playersRouter.get('/:steamId', async (req, res) => {
  res.json(await getPlayerSummary(requireSteamId(req.params.steamId)));
});

// GET /api/players/76561197960287930/games
playersRouter.get('/:steamId/games', async (req, res) => {
  res.json(await getOwnedGames(requireSteamId(req.params.steamId)));
});
