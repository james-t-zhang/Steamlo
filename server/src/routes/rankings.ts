import type { LibraryResponse, RankedGame, RankingsResponse, RankResponse } from '@steamlo/shared';
import { Router } from 'express';
import { currentAuth, requireAuth } from '../auth/middleware';
import type { AuthService } from '../auth/service';
import { parseAnswers, parseAppId, parseCategory, parseUpdate, type RankingService } from '../rankings/service';
import { parseCountry } from './games';

export function rankingsRouter(auth: AuthService, rankings: RankingService) {
  const router = Router();
  router.use(requireAuth(auth));

  // GET /api/rankings -> the user's games, best first, with scores
  router.get('/', async (req, res) => {
    const result = await rankings.list(currentAuth(res).user, parseCountry(req.query.cc));
    res.json(result satisfies RankingsResponse);
  });

  // GET /api/rankings/library -> played games from the linked Steam library, for setup
  router.get('/library', async (req, res) => {
    const result = await rankings.library(currentAuth(res).user, parseCountry(req.query.cc));
    res.json(result satisfies LibraryResponse);
  });

  // POST /api/rankings { appId, category, answers, rerank? } -> the next comparison, or the saved ranking
  router.post('/', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await rankings.rank(
      currentAuth(res).user,
      {
        appId: parseAppId(body.appId),
        category: parseCategory(body.category),
        answers: parseAnswers(body.answers),
        rerank: body.rerank === true,
      },
      parseCountry(req.query.cc),
    );
    res.status(result.status === 'ranked' ? 201 : 200).json(result satisfies RankResponse);
  });

  // PATCH /api/rankings/:appId { review?, hours? }
  router.patch('/:appId', async (req, res) => {
    const result = await rankings.update(
      currentAuth(res).user,
      parseAppId(req.params.appId),
      parseUpdate(req.body),
      parseCountry(req.query.cc),
    );
    res.json(result satisfies RankedGame);
  });

  return router;
}
