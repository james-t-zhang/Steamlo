import type { ApiError } from '@steamlo/shared';
import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { createDiscordExchanger, type DiscordExchanger } from './auth/discord';
import { createGoogleVerifier, type GoogleVerifier } from './auth/google';
import { createMailer, type Mailer } from './auth/mailer';
import { createAuthService } from './auth/service';
import { createSteamVerifier, type SteamVerifier } from './auth/steam';
import { config } from './config';
import { db as defaultDb, type Db } from './db/prisma';
import { HttpError } from './lib/errors';
import { authRouter } from './routes/auth';
import { browseRouter } from './routes/browse';
import { gamesRouter } from './routes/games';
import { playersRouter } from './routes/players';
import { rankingsRouter } from './routes/rankings';
import { recommendationsRouter } from './routes/recommendations';
import { createRankingService } from './rankings/service';
import { createRecommender } from './recommendations/recommender';
import { getPlayerSummary } from './steam/webApi';

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } } satisfies ApiError);
    return;
  }
  // express.json() parse errors
  if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
    res.status(400).json({ error: { code: 'bad_request', message: 'Malformed JSON body' } } satisfies ApiError);
    return;
  }
  console.error(err);
  res
    .status(500)
    .json({ error: { code: 'internal', message: 'Something went wrong' } } satisfies ApiError);
};

export interface AppOptions {
  db?: Db;
  mailer?: Mailer;
  /** Overrides Google sign-in: a verifier, or null to disable it. Defaults to config.googleClientId. */
  google?: { clientId: string; verify: GoogleVerifier } | null;
  /** Overrides Steam sign-in. Defaults to real OpenID verification for config.corsOrigins. */
  steam?: SteamVerifier | null;
  /** Overrides Discord sign-in. Defaults to config.discordClientId/Secret. */
  discord?: { clientId: string; exchange: DiscordExchanger } | null;
  authRateLimit?: number;
}

/** Builds the Express app. Kept separate from index.ts so tests can use it without listening. */
export function createApp(options: AppOptions = {}) {
  const google =
    options.google !== undefined
      ? options.google
      : config.googleClientId
        ? { clientId: config.googleClientId, verify: createGoogleVerifier(config.googleClientId) }
        : null;
  const steam =
    options.steam !== undefined
      ? options.steam
      : createSteamVerifier({
          allowedOrigins: config.corsOrigins,
          lookupProfile: config.steamApiKey ? getPlayerSummary : undefined,
        });
  const discord =
    options.discord !== undefined
      ? options.discord
      : config.discordClientId && config.discordClientSecret
        ? {
            clientId: config.discordClientId,
            exchange: createDiscordExchanger({
              clientId: config.discordClientId,
              clientSecret: config.discordClientSecret,
              allowedOrigins: config.corsOrigins,
            }),
          }
        : null;
  const db = options.db ?? defaultDb;
  const auth = createAuthService({
    db,
    mailer: options.mailer ?? createMailer(),
    google: google?.verify ?? null,
    steam,
    discord: discord?.exchange ?? null,
  });

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);
  app.use(cors({ origin: config.corsOrigins }));
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, steamApiKey: config.steamApiKey !== null });
  });
  app.use(
    '/api/auth',
    authRouter(auth, options.authRateLimit ?? config.authRateLimit, {
      google: google ? { clientId: google.clientId } : null,
      steam: steam !== null,
      discord: discord ? { clientId: discord.clientId } : null,
    }),
  );
  // Before /api/games, whose /:appId would claim it.
  app.use('/api/games/browse', browseRouter(db));
  app.use('/api/games', gamesRouter);
  app.use('/api/players', playersRouter);
  app.use('/api/rankings', rankingsRouter(auth, createRankingService(db)));
  app.use('/api/recommendations', recommendationsRouter(auth, createRecommender(db)));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'No such endpoint' } } satisfies ApiError);
  });
  app.use(errorHandler);
  return app;
}
