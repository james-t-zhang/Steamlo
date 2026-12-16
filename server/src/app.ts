import type { ApiError } from '@steamlo/shared';
import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { config } from './config';
import { HttpError } from './lib/errors';
import { gamesRouter } from './routes/games';
import { playersRouter } from './routes/players';

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } } satisfies ApiError);
    return;
  }
  console.error(err);
  res
    .status(500)
    .json({ error: { code: 'internal', message: 'Something went wrong' } } satisfies ApiError);
};

/** Builds the Express app. Kept separate from index.ts so tests can use it without listening. */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, steamApiKey: config.steamApiKey !== null });
  });
  app.use('/api/games', gamesRouter);
  app.use('/api/players', playersRouter);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'No such endpoint' } } satisfies ApiError);
  });
  app.use(errorHandler);
  return app;
}
