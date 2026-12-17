import type { RequestHandler, Response } from 'express';
import type { User } from '../generated/prisma/client';
import { HttpError } from '../lib/errors';
import type { AuthService } from './service';

declare global {
  namespace Express {
    interface Locals {
      auth?: { user: User; sessionId: string };
    }
  }
}

const unauthorized = () => new HttpError(401, 'unauthorized', 'Sign in to continue');

/** Reads `Authorization: Bearer <token>`. */
function bearerToken(header: string | undefined): string | null {
  const match = header?.match(/^Bearer ([A-Za-z0-9_-]{20,100})$/);
  return match?.[1] ?? null;
}

/** Rejects the request with 401 unless it carries a valid session token. */
export function requireAuth(auth: AuthService): RequestHandler {
  return async (req, res, next) => {
    const token = bearerToken(req.get('authorization'));
    const session = token ? await auth.authenticate(token) : null;
    if (!session) throw unauthorized();
    res.locals.auth = session;
    next();
  };
}

/** The signed-in user. Only valid in handlers behind requireAuth. */
export function currentAuth(res: Response): { user: User; sessionId: string } {
  if (!res.locals.auth) throw unauthorized();
  return res.locals.auth;
}
