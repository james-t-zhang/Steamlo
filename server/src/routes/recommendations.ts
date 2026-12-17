import type { RecommendationsResponse } from '@steamlo/shared';
import { Router } from 'express';
import { currentAuth, requireAuth } from '../auth/middleware';
import type { AuthService } from '../auth/service';
import type { Recommender } from '../recommendations/recommender';
import { parseCountry } from './games';

export function recommendationsRouter(auth: AuthService, recommender: Recommender) {
  const router = Router();
  router.use(requireAuth(auth));

  // GET /api/recommendations?cc=us -> one row per game the user played
  router.get('/', async (req, res) => {
    const result = await recommender.recommend(currentAuth(res).user, parseCountry(req.query.cc));
    res.json(result satisfies RecommendationsResponse);
  });

  return router;
}
